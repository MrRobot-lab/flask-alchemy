/**
 * Yandex Games SDK v2 integration.
 * Moderation-compliant architecture:
 * - Official /sdk.js loader (no async race, no fake production ads)
 * - Bounded startup timeouts so stalled SDK/cloud promises never block Game Ready
 * - Debounced cloud saves (respects Yandex 100 req / 5 min limit) with immediate flush on wins & rewards
 * - Official 'game_api_pause' / 'game_api_resume' events + separate SDK/Ad pause ownership
 * - Idempotent completion guards on all ad callbacks
 * - Modern ysdk.leaderboards.setScore() API with safe fallback
 */

const STORAGE_KEY = 'flask_alchemy_water_sort_save_v2';
const LEGACY_STORAGE_KEY = 'flask_alchemy_water_sort_save_v1';
const INTERSTITIAL_COOLDOWN_MS = 90000;
const CLOUD_DEBOUNCE_MS = 6000;
const CLOUD_WINDOW_MS = 300000; // 5 minutes
const CLOUD_MAX_WRITES_PER_WINDOW = 85; // safely under Yandex's 100 req / 5 min quota

function isLocalHost() {
  if (typeof window === 'undefined') return false;
  const host = window.location?.hostname || '';
  return host === 'localhost' || host === '127.0.0.1' || window.location?.protocol === 'file:';
}

function withTimeout(promise, ms, fallbackValue = null) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).catch(() => fallbackValue),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(fallbackValue), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

export class YandexPlatform {
  constructor() {
    this.ysdk = null;
    this.vk = null;
    this.tg = null;
    this.platformName = 'web'; // 'yandex' | 'vk' | 'telegram' | 'web'
    this.player = null;
    this.leaderboards = null;
    this.isYandexEnv = false;
    this.readyCalled = false;
    this.gameplayActive = false;
    this.adOpen = false;
    this.lastInterstitialAt = 0;

    this._cloudTimer = null;
    this._pendingCloudPayload = null;
    this._lastCloudFlushAt = 0;
    this._cloudWriteTimestamps = [];
    this._cloudReadSucceeded = false; // prevents overwriting cloud save if initial getData() timed out/failed!
    this._tgBackHandler = null;

    this.onSdkPause = null;
    this.onAdPause = null;
    this.onLocalTestAd = null;
  }

  _detectVkParams() {
    if (typeof window === 'undefined') return false;
    const qs = window.location?.search || '';
    return /[?&](vk_app_id|vk_user_id|vk_platform)=/i.test(qs);
  }

  _detectTelegram() {
    if (typeof window === 'undefined') return null;
    const tg = window.Telegram?.WebApp;
    if (!tg) return null;
    const hasInit = Boolean(tg.initData && tg.initData.length > 0);
    const hasUser = Boolean(tg.initDataUnsafe?.user);
    const hasKnownPlatform = Boolean(tg.platform && tg.platform !== 'unknown');
    return hasInit || hasUser || hasKnownPlatform ? tg : null;
  }

  async init() {
    // 1. Yandex Games SDK v2
    if (typeof window !== 'undefined' && typeof window.YaGames !== 'undefined') {
      let initPromise = null;
      try {
        initPromise = window.YaGames.init();
      } catch {
        initPromise = null;
      }
      const sdk = initPromise ? await withTimeout(initPromise, 3500, null) : null;
      if (sdk) {
        this.ysdk = sdk;
        this.isYandexEnv = true;
        this.platformName = 'yandex';

        if (typeof this.ysdk.on === 'function') {
          const pauseEvent = this.ysdk.EVENTS?.GAME_API_PAUSE || 'game_api_pause';
          const resumeEvent = this.ysdk.EVENTS?.GAME_API_RESUME || 'game_api_resume';
          try {
            this.ysdk.on(pauseEvent, () => {
              if (typeof this.onSdkPause === 'function') this.onSdkPause(true);
            });
            this.ysdk.on(resumeEvent, () => {
              if (typeof this.onSdkPause === 'function') this.onSdkPause(false);
            });
          } catch {
            // ignore unsupported hook
          }
        }

        // Bounded timeout + sync exception guard prevents startup hang
        try {
          this.player = await withTimeout(this.ysdk.getPlayer({ scopes: false }), 2500, null);
        } catch {
          this.player = null;
        }
      }
    }

    // 2. VK Games / VK Mini Apps (VK Bridge)
    if (
      !this.ysdk &&
      typeof window !== 'undefined' &&
      window.vkBridge &&
      (this._detectVkParams() || window.vkBridge.isWebView?.() || window.vkBridge.isIframe?.())
    ) {
      this.vk = window.vkBridge;
      this.platformName = 'vk';
      try {
        await withTimeout(this.vk.send('VKWebAppInit'), 2500, null);
      } catch {
        // continue gracefully
      }
      try {
        this.vk.subscribe?.((e) => {
          const type = e?.detail?.type;
          if (type === 'VKWebAppViewHide') {
            if (typeof this.onSdkPause === 'function') this.onSdkPause(true);
          } else if (type === 'VKWebAppViewRestore') {
            if (typeof this.onSdkPause === 'function') this.onSdkPause(false);
          }
        });
      } catch {
        // ignore unsupported hook
      }
    }

    // 3. Telegram Mini Apps (WebApp SDK)
    if (!this.ysdk && !this.vk) {
      const tg = this._detectTelegram();
      if (tg) {
        this.tg = tg;
        this.platformName = 'telegram';
        try {
          tg.ready?.();
          tg.expand?.();
          tg.disableVerticalSwipes?.();
          tg.setHeaderColor?.('#1e1526');
          tg.setBackgroundColor?.('#1e1526');
          const syncSafe = () => {
            const topInset =
              Number(tg.contentSafeAreaInset?.top || 0) + Number(tg.safeAreaInset?.top || 0);
            const botInset =
              Number(tg.contentSafeAreaInset?.bottom || 0) + Number(tg.safeAreaInset?.bottom || 0);
            if (topInset > 0) document.documentElement.style.setProperty('--safe-top', `${topInset}px`);
            if (botInset > 0) document.documentElement.style.setProperty('--safe-bottom', `${botInset}px`);
          };
          syncSafe();
          tg.onEvent?.('safeAreaChanged', syncSafe);
          tg.onEvent?.('contentSafeAreaChanged', syncSafe);
          tg.onEvent?.('deactivated', () => {
            if (typeof this.onSdkPause === 'function') this.onSdkPause(true);
          });
          tg.onEvent?.('activated', () => {
            if (typeof this.onSdkPause === 'function') this.onSdkPause(false);
          });
        } catch {
          // ignore unsupported TG WebApp method
        }
      }
    }

    return {
      isYandexEnv: this.isYandexEnv,
      platform: this.platformName,
      lang: this.getLang(),
    };
  }

  triggerHaptic(kind = 'light') {
    const hf = this.tg?.HapticFeedback;
    if (!hf) return;
    try {
      if (kind === 'select') hf.selectionChanged?.();
      else if (kind === 'success') hf.notificationOccurred?.('success');
      else if (kind === 'error') hf.notificationOccurred?.('error');
      else if (kind === 'medium') hf.impactOccurred?.('medium');
      else hf.impactOccurred?.('light');
    } catch {
      // ignore haptic failure
    }
  }

  setBackButton(visible, onClick = null) {
    const bb = this.tg?.BackButton;
    if (!bb) return;
    try {
      if (this._tgBackHandler) {
        bb.offClick?.(this._tgBackHandler);
        this._tgBackHandler = null;
      }
      if (visible && typeof onClick === 'function') {
        this._tgBackHandler = onClick;
        bb.onClick?.(onClick);
        bb.show?.();
      } else {
        bb.hide?.();
      }
    } catch {
      // ignore
    }
  }

  async initLeaderboardsLazy() {
    if (!this.ysdk) return;
    if (this.ysdk.leaderboards && typeof this.ysdk.leaderboards.setScore === 'function') {
      this.leaderboards = this.ysdk.leaderboards;
      return;
    }
    if (typeof this.ysdk.getLeaderboards === 'function') {
      this.leaderboards = await withTimeout(this.ysdk.getLeaderboards(), 3000, null);
    }
  }

  getLang() {
    let vkLang = null;
    if (typeof window !== 'undefined' && window.location?.search) {
      vkLang = new URLSearchParams(window.location.search).get('vk_language');
    }
    const raw =
      this.ysdk?.environment?.i18n?.lang ||
      vkLang ||
      this.tg?.initDataUnsafe?.user?.language_code ||
      (typeof navigator !== 'undefined' ? navigator.language : 'ru') ||
      'ru';
    const code = String(raw).toLowerCase().slice(0, 2);
    if (['ru', 'be', 'kk', 'uk', 'uz'].includes(code)) return 'ru';
    return 'en';
  }

  signalReady() {
    if (this.readyCalled) return;
    this.readyCalled = true;
    try {
      this.ysdk?.features?.LoadingAPI?.ready?.();
    } catch {
      // safe no-op
    }
    if (this.vk) {
      try {
        Promise.resolve(this.vk.send('VKWebAppShowBannerAd', { banner_location: 'bottom' })).catch(() => {});
      } catch {
        // banner optional
      }
    }
  }

  setGameplayActive(active) {
    const want = Boolean(active);
    if (this.gameplayActive === want) return;
    this.gameplayActive = want;
    try {
      if (want) {
        this.ysdk?.features?.GameplayAPI?.start?.();
      } else {
        this.ysdk?.features?.GameplayAPI?.stop?.();
      }
    } catch {
      // safe no-op
    }
  }

  async loadSave(defaults) {
    let localData = null;
    try {
      const raw =
        window.localStorage.getItem(STORAGE_KEY) ||
        window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) localData = JSON.parse(raw);
    } catch {
      localData = null;
    }

    let cloudData = null;
    this._cloudReadSucceeded = false;
    if (this.player && typeof this.player.getData === 'function') {
      const READ_FAILED = Symbol('cloud_read_failed');
      let res = READ_FAILED;
      try {
        res = await withTimeout(this.player.getData(), 2500, READ_FAILED);
      } catch {
        res = READ_FAILED;
      }
      if (res !== READ_FAILED && res && typeof res === 'object') {
        this._cloudReadSucceeded = true;
        if (Object.keys(res).length > 0) {
          cloudData = res;
        }
      }
    } else if (this.vk) {
      try {
        const res = await withTimeout(this.vk.send('VKWebAppStorageGet', { keys: [STORAGE_KEY] }), 2500, null);
        const rawVal = res?.keys?.find?.((k) => k.key === STORAGE_KEY)?.value;
        if (res && Array.isArray(res.keys)) {
          this._cloudReadSucceeded = true;
          if (rawVal) cloudData = JSON.parse(rawVal);
        }
      } catch {
        // keep local
      }
    } else if (this.tg?.CloudStorage?.getItem) {
      try {
        const rawVal = await withTimeout(
          new Promise((resolve) => {
            this.tg.CloudStorage.getItem(STORAGE_KEY, (err, val) => resolve(err ? null : val || ''));
          }),
          2500,
          null
        );
        if (rawVal !== null) {
          this._cloudReadSucceeded = true;
          if (rawVal) cloudData = JSON.parse(rawVal);
        }
      } catch {
        // keep local
      }
    }

    const merged = { ...defaults };
    const highA = Number(localData?.highestLevel || localData?.level || 1);
    const highB = Number(cloudData?.highestLevel || cloudData?.level || 1);
    const timeA = Number(localData?.updatedAt || 0);
    const timeB = Number(cloudData?.updatedAt || 0);

    const winner =
      highA !== highB
        ? highA > highB
          ? localData
          : cloudData
        : timeA >= timeB
          ? localData || cloudData
          : cloudData;

    if (winner) {
      Object.assign(merged, winner);
    }
    merged.highestLevel = Math.max(Number(defaults.highestLevel || 1), highA, highB);
    merged.completedCount = Math.max(
      Number(defaults.completedCount || 0),
      Number(localData?.completedCount || 0),
      Number(cloudData?.completedCount || 0)
    );
    // Merge per-level stars taking max stars per level across local & cloud!
    const mergedStars = {};
    for (const src of [localData?.levelStars, cloudData?.levelStars]) {
      if (src && typeof src === 'object') {
        for (const [k, v] of Object.entries(src)) {
          const s = Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));
          if (s > (mergedStars[k] || 0)) mergedStars[k] = s;
        }
      }
    }
    merged.levelStars = mergedStars;
    merged.level = Math.max(1, Number(merged.level || merged.highestLevel || 1));
    return merged;
  }

  /**
   * Always persists immediately to localStorage.
   * Cloud saves (player.setData) are ONLY written if initial cloud read succeeded (prevents
   * clobbering existing cloud progress after a timeout), and strictly enforce a shared rolling
   * 5-minute request quota across both ordinary and urgent writes.
   */
  saveProgress(data, urgent = false) {
    const payload = {
      ...data,
      version: 2,
      updatedAt: Date.now(),
    };
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // storage quota / private mode
    }

    const hasCloud =
      (this.player && typeof this.player.setData === 'function') ||
      Boolean(this.vk) ||
      Boolean(this.tg?.CloudStorage?.setItem);

    if (!hasCloud || !this._cloudReadSucceeded) {
      return;
    }

    this._pendingCloudPayload = payload;
    this._scheduleCloudFlush(urgent);
  }

  _pruneCloudWindow(now) {
    const cutoff = now - CLOUD_WINDOW_MS;
    while (this._cloudWriteTimestamps.length > 0 && this._cloudWriteTimestamps[0] <= cutoff) {
      this._cloudWriteTimestamps.shift();
    }
  }

  _scheduleCloudFlush(urgent = false) {
    const now = Date.now();
    this._pruneCloudWindow(now);

    // If rolling 5-minute quota is reached, wait until oldest timestamp exits the window
    if (this._cloudWriteTimestamps.length >= CLOUD_MAX_WRITES_PER_WINDOW) {
      const waitForSlot = Math.max(1000, this._cloudWriteTimestamps[0] + CLOUD_WINDOW_MS - now + 100);
      if (this._cloudTimer == null) {
        this._cloudTimer = setTimeout(() => {
          this._cloudTimer = null;
          this._flushCloudSave();
        }, waitForSlot);
      }
      return;
    }

    const minSpacingMs = urgent ? 3600 : CLOUD_DEBOUNCE_MS;
    const elapsed = now - this._lastCloudFlushAt;
    if (urgent && elapsed >= minSpacingMs) {
      this._flushCloudSave();
      return;
    }

    const delay = Math.max(500, minSpacingMs - elapsed);
    if (this._cloudTimer != null && urgent) {
      clearTimeout(this._cloudTimer);
      this._cloudTimer = null;
    }
    if (this._cloudTimer == null) {
      this._cloudTimer = setTimeout(() => {
        this._cloudTimer = null;
        this._flushCloudSave();
      }, delay);
    }
  }

  _flushCloudSave() {
    const hasCloud =
      (this.player && typeof this.player.setData === 'function') ||
      Boolean(this.vk) ||
      Boolean(this.tg?.CloudStorage?.setItem);
    if (!this._pendingCloudPayload || !hasCloud || !this._cloudReadSucceeded) {
      return;
    }
    if (this._cloudTimer != null) {
      clearTimeout(this._cloudTimer);
      this._cloudTimer = null;
    }
    const now = Date.now();
    this._pruneCloudWindow(now);
    if (this._cloudWriteTimestamps.length >= CLOUD_MAX_WRITES_PER_WINDOW) {
      this._scheduleCloudFlush(false);
      return;
    }
    const toSend = this._pendingCloudPayload;
    this._pendingCloudPayload = null;
    this._lastCloudFlushAt = now;
    this._cloudWriteTimestamps.push(now);
    try {
      if (this.player && typeof this.player.setData === 'function') {
        Promise.resolve(this.player.setData(toSend, true)).catch(() => {});
      } else {
        // Compact JSON (<4096 bytes) for VK Storage & Telegram CloudStorage
        const compact = { ...toSend, activeRun: null };
        const str = JSON.stringify(compact).slice(0, 4000);
        if (this.vk) {
          Promise.resolve(this.vk.send('VKWebAppStorageSet', { key: STORAGE_KEY, value: str })).catch(() => {});
        } else if (this.tg?.CloudStorage?.setItem) {
          this.tg.CloudStorage.setItem(STORAGE_KEY, str, () => {});
        }
      }
    } catch {
      // ignore cloud write error
    }
  }

  async submitScore(completedCount) {
    if (!this.ysdk) return;
    const score = Math.max(0, Math.floor(completedCount));
    try {
      if (this.ysdk.leaderboards && typeof this.ysdk.leaderboards.setScore === 'function') {
        const available = await withTimeout(this.ysdk.isAvailableMethod?.('leaderboards.setScore'), 2000, true);
        if (available !== false) {
          await withTimeout(this.ysdk.leaderboards.setScore('levels', score), 2500, null);
          return;
        }
      }
      if (this.leaderboards && typeof this.leaderboards.setLeaderboardScore === 'function') {
        const available = await withTimeout(
          this.ysdk.isAvailableMethod?.('leaderboards.setLeaderboardScore'),
          2000,
          true
        );
        if (available !== false) {
          await withTimeout(this.leaderboards.setLeaderboardScore('levels', score), 2500, null);
        }
      }
    } catch {
      // ignore if leaderboard not configured
    }
  }

  /**
   * Fetches Top-10 entries from Yandex Games Leaderboard ('levels_completed').
   * Falls back cleanly to local player record when offline / outside Yandex Games.
   */
  async getLeaderboardEntries(localCompletedCount = 0, localPlayerLabel = 'Вы', limit = 10) {
    const parseEntries = (res) => {
      if (!res || !Array.isArray(res.entries)) return null;
      const myUid = res.userRank ? this.player?.getUniqueID?.() : null;
      return {
        isLive: true,
        userRank: Number(res.userRank || 0),
        entries: res.entries.map((item) => {
          const uid = item.player?.uniqueID || '';
          const rawName = item.player?.publicName || '';
          const isMe = Boolean(myUid && uid && uid === myUid) || (res.userRank && item.rank === res.userRank);
          return {
            rank: Number(item.rank || 0),
            name: rawName || (isMe ? localPlayerLabel : `#${item.rank}`),
            score: Number(item.score || 0),
            avatar: typeof item.player?.getAvatarSrc === 'function' ? item.player.getAvatarSrc('small') : '',
            isUser: isMe,
          };
        }),
      };
    };

    if (this.ysdk) {
      try {
        if (this.ysdk.leaderboards && typeof this.ysdk.leaderboards.getEntries === 'function') {
          const res = await withTimeout(
            this.ysdk.leaderboards.getEntries('levels', {
              quantityTop: limit,
              includeUser: true,
              quantityAround: 2,
            }),
            3000,
            null
          );
          const parsed = parseEntries(res);
          if (parsed) return parsed;
        }
        if (this.leaderboards && typeof this.leaderboards.getLeaderboardEntries === 'function') {
          const res = await withTimeout(
            this.leaderboards.getLeaderboardEntries('levels', {
              quantityTop: limit,
              includeUser: true,
              quantityAround: 2,
            }),
            3000,
            null
          );
          const parsed = parseEntries(res);
          if (parsed) return parsed;
        }
      } catch {
        // fall through to local record
      }
    }

    return {
      isLive: false,
      userRank: 1,
      entries: [
        {
          rank: 1,
          name: localPlayerLabel,
          score: Math.max(0, Math.floor(localCompletedCount)),
          avatar: '',
          isUser: true,
        },
      ],
    };
  }

  showRewardedAd(reasonLabel = '') {
    if (this.adOpen) {
      return Promise.resolve({ rewarded: false, error: 'ad_already_open' });
    }

    if (this.ysdk?.adv?.showRewardedVideo) {
      return new Promise((resolve) => {
        let settled = false;
        let rewarded = false;
        this.adOpen = true;
        if (typeof this.onAdPause === 'function') this.onAdPause(true);

        const finish = (error = null) => {
          if (settled) return;
          settled = true;
          this.adOpen = false;
          if (typeof this.onAdPause === 'function') this.onAdPause(false);
          resolve({ rewarded, error });
        };

        try {
          this.ysdk.adv.showRewardedVideo({
            callbacks: {
              onOpen: () => {},
              onRewarded: () => {
                rewarded = true;
              },
              onClose: () => finish(null),
              onError: (err) => finish(String(err || 'ad_error')),
            },
          });
        } catch (err) {
          finish(String(err));
        }
      });
    }

    if (this.vk) {
      return new Promise((resolve) => {
        this.adOpen = true;
        if (typeof this.onAdPause === 'function') this.onAdPause(true);
        Promise.resolve(this.vk.send('VKWebAppShowNativeAds', { ad_format: 'reward' }))
          .then((res) => {
            this.adOpen = false;
            if (typeof this.onAdPause === 'function') this.onAdPause(false);
            resolve({ rewarded: Boolean(res?.result), error: res?.result ? null : 'vk_no_fill' });
          })
          .catch((err) => {
            this.adOpen = false;
            if (typeof this.onAdPause === 'function') this.onAdPause(false);
            resolve({ rewarded: false, error: String(err || 'vk_ad_error') });
          });
      });
    }

    if (this.tg && typeof window !== 'undefined' && window.Adsgram && window.__TG_AD_BLOCK_ID__) {
      return new Promise((resolve) => {
        this.adOpen = true;
        if (typeof this.onAdPause === 'function') this.onAdPause(true);
        try {
          const ctrl = window.Adsgram.init({ blockId: String(window.__TG_AD_BLOCK_ID__) });
          Promise.resolve(ctrl.show())
            .then(() => {
              this.adOpen = false;
              if (typeof this.onAdPause === 'function') this.onAdPause(false);
              resolve({ rewarded: true, error: null });
            })
            .catch(() => {
              this.adOpen = false;
              if (typeof this.onAdPause === 'function') this.onAdPause(false);
              resolve({ rewarded: false, error: 'tg_ad_skipped' });
            });
        } catch (err) {
          this.adOpen = false;
          if (typeof this.onAdPause === 'function') this.onAdPause(false);
          resolve({ rewarded: false, error: String(err) });
        }
      });
    }

    if (isLocalHost() && typeof window !== 'undefined' && window.__ALLOW_LOCAL_MOCK_AD__ === true) {
      return new Promise((resolve) => {
        let settled = false;
        this.adOpen = true;
        if (typeof this.onAdPause === 'function') this.onAdPause(true);

        const finish = (rewarded) => {
          if (settled) return;
          settled = true;
          this.adOpen = false;
          if (typeof this.onAdPause === 'function') this.onAdPause(false);
          resolve({ rewarded: Boolean(rewarded), error: null });
        };

        if (typeof this.onLocalTestAd === 'function') {
          this.onLocalTestAd(reasonLabel, finish);
        } else {
          setTimeout(() => finish(true), 60);
        }
      });
    }

    return Promise.resolve({ rewarded: false, error: 'sdk_unavailable' });
  }

  showInterstitialAd(force = false) {
    if (this.adOpen) return Promise.resolve({ shown: false });
    const now = Date.now();
    if (!force && now - this.lastInterstitialAt < INTERSTITIAL_COOLDOWN_MS) {
      return Promise.resolve({ shown: false, reason: 'cooldown' });
    }
    if (this.vk) {
      return new Promise((resolve) => {
        this.adOpen = true;
        if (typeof this.onAdPause === 'function') this.onAdPause(true);
        Promise.resolve(this.vk.send('VKWebAppShowNativeAds', { ad_format: 'interstitial' }))
          .then((res) => {
            this.adOpen = false;
            if (typeof this.onAdPause === 'function') this.onAdPause(false);
            const shown = Boolean(res?.result);
            if (shown) this.lastInterstitialAt = Date.now();
            resolve({ shown });
          })
          .catch(() => {
            this.adOpen = false;
            if (typeof this.onAdPause === 'function') this.onAdPause(false);
            resolve({ shown: false });
          });
      });
    }

    if (!this.ysdk?.adv?.showFullscreenAdv) {
      return Promise.resolve({ shown: false, reason: 'sdk_unavailable' });
    }

    return new Promise((resolve) => {
      let settled = false;
      this.adOpen = true;
      if (typeof this.onAdPause === 'function') this.onAdPause(true);

      const finish = (shown) => {
        if (settled) return;
        settled = true;
        this.adOpen = false;
        if (shown) this.lastInterstitialAt = Date.now();
        if (typeof this.onAdPause === 'function') this.onAdPause(false);
        resolve({ shown: Boolean(shown) });
      };

      try {
        this.ysdk.adv.showFullscreenAdv({
          callbacks: {
            onClose: (wasShown) => finish(Boolean(wasShown)),
            onError: () => finish(false),
            onOffline: () => finish(false),
          },
        });
      } catch {
        finish(false);
      }
    });
  }
}
