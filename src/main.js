import { UI_ICONS, getThemeForLevel } from './art.js';
import { SoundEngine } from './audio.js';
import { getCampaignLevel } from './campaign.js';
import {
  MAX_EXTRA_TUBES,
  TUBE_CAPACITY,
  applyPour,
  canPour,
  cloneTubes,
  computeLevelStars,
  generateLevel,
  getDeadlockDistance,
  getTopRun,
  isTubeComplete,
  isWinState,
} from './engine.js';
import { createI18n } from './i18n.js';
import { AmbientMusicEngine, getTrackIdForLevel } from './music.js';
import { GameRenderer } from './renderer.js';
import { YandexPlatform } from './yandexSdk.js';

const FREE_UNDOS_PER_LEVEL = 3;

function isValidTubeMatrix(tubes, expectedMinCount, capacity) {
  if (!Array.isArray(tubes) || tubes.length < expectedMinCount || tubes.length > expectedMinCount + MAX_EXTRA_TUBES) {
    return false;
  }
  for (const t of tubes) {
    if (!Array.isArray(t) || t.length > capacity) return false;
    for (const c of t) {
      if (!Number.isInteger(c) || c < 0 || c > 20) return false;
    }
  }
  return true;
}

class WaterSortApp {
  constructor() {
    this.platform = new YandexPlatform();
    this.sound = new SoundEngine();
    this.music = new AmbientMusicEngine();
    this.i18n = createI18n('ru');

    this.canvas = document.getElementById('game-canvas');
    this.stageWrap = document.getElementById('stage-wrap');
    this.topBar = document.querySelector('.top-bar');
    this.actionDock = document.querySelector('.action-dock');
    this.renderer = new GameRenderer(this.canvas);

    this.initialized = false;
    this.levelNumber = 1;
    this.highestUnlockedLevel = 1;
    this.completedCount = 0;
    this.levelStars = {}; // { [levelNum]: 1|2|3 }
    this.levelMeta = null;
    this.capacity = TUBE_CAPACITY;
    this.initialTubes = [];
    this.tubes = [];
    this.revealedFrom = [];
    this.sealedIndex = -1;
    this.filterTubeIndex = -1;
    this.filterColor = -1;
    this.history = []; // array of { tubes, revealedFrom, sealedIndex }
    this.moves = 0;
    this.undosLeft = FREE_UNDOS_PER_LEVEL;
    this.extraTubesUsed = 0;
    this.selectedIndex = -1;
    this.showSymbols = false;
    this.muted = false;
    this.musicEnabled = true;
    this.musicTrackLocked = false;
    this.deadlockDistance = -1;
    this.isWon = false;
    this.isBusy = false;

    this.pauseReasons = new Set();
    this._toastTimer = null;
    this._winModalTimer = null;
    this._confirmResolve = null;

    this._cacheDom();
  }

  _cacheDom() {
    this.el = {
      btnMenu: document.getElementById('btn-menu'),
      levelLabel: document.getElementById('level-label'),
      levelNum: document.getElementById('level-num'),
      layersBadge: document.getElementById('layers-badge'),
      hardBadge: document.getElementById('hard-badge'),
      movesPill: document.getElementById('moves-pill'),
      movesLabel: document.getElementById('moves-label'),
      movesNum: document.getElementById('moves-num'),
      btnLeaderboard: document.getElementById('btn-leaderboard'),
      btnSymbols: document.getElementById('btn-symbols'),
      btnMusic: document.getElementById('btn-music'),
      btnSound: document.getElementById('btn-sound'),
      btnLang: document.getElementById('btn-lang'),
      hintStrip: document.getElementById('hint-strip'),
      deadlockBanner: document.getElementById('deadlock-banner'),
      deadlockIcon: document.getElementById('deadlock-icon'),
      deadlockTitle: document.getElementById('deadlock-title'),
      deadlockDesc: document.getElementById('deadlock-desc'),
      toast: document.getElementById('toast'),
      btnUndo: document.getElementById('btn-undo'),
      badgeUndo: document.getElementById('badge-undo'),
      iconUndo: document.getElementById('icon-undo'),
      labelUndo: document.getElementById('label-undo'),
      btnExtra: document.getElementById('btn-extra'),
      badgeExtra: document.getElementById('badge-extra'),
      iconExtra: document.getElementById('icon-extra'),
      labelExtra: document.getElementById('label-extra'),
      btnRestart: document.getElementById('btn-restart'),
      iconRestart: document.getElementById('icon-restart'),
      labelRestart: document.getElementById('label-restart'),
      btnSkip: document.getElementById('btn-skip'),
      badgeSkip: document.getElementById('badge-skip'),
      iconSkip: document.getElementById('icon-skip'),
      labelSkip: document.getElementById('label-skip'),
      // Menu modal
      menuModal: document.getElementById('menu-modal'),
      menuEmblem: document.getElementById('menu-emblem'),
      menuTitle: document.getElementById('menu-title'),
      menuStarsVal: document.getElementById('menu-stars-val'),
      btnMenuPlay: document.getElementById('btn-menu-play'),
      btnMenuMap: document.getElementById('btn-menu-map'),
      btnMenuLb: document.getElementById('btn-menu-lb'),
      btnMenuMusic: document.getElementById('btn-menu-music'),
      btnMusicNext: document.getElementById('btn-music-next'),
      menuMusicLabel: document.getElementById('menu-music-label'),
      menuMusicTrack: document.getElementById('menu-music-track'),
      btnMenuSymbols: document.getElementById('btn-menu-symbols'),
      btnMenuSound: document.getElementById('btn-menu-sound'),
      btnMenuLang: document.getElementById('btn-menu-lang'),
      // Map modal (Illustrated Alchemy Tower)
      mapModal: document.getElementById('map-modal'),
      mapTitle: document.getElementById('map-title'),
      mapStarsVal: document.getElementById('map-stars-val'),
      towerPinsLayer: document.getElementById('tower-pins-layer'),
      towerFloorBanner: document.getElementById('tower-floor-banner'),
      mapScroll: document.getElementById('map-scroll'),
      btnMapClose: document.getElementById('btn-map-close'),
      // Win modal
      winModal: document.getElementById('win-modal'),
      winStars: document.getElementById('win-stars'),
      winTitle: document.getElementById('win-title'),
      winMovesLabel: document.getElementById('win-moves-label'),
      winMovesVal: document.getElementById('win-moves-val'),
      winParHint: document.getElementById('win-par-hint'),
      btnNextLevel: document.getElementById('btn-next-level'),
      btnReplayLevel: document.getElementById('btn-replay-level'),
      btnWinLeaderboard: document.getElementById('btn-win-leaderboard'),
      // Leaderboard modal
      lbModal: document.getElementById('leaderboard-modal'),
      lbEmblem: document.getElementById('lb-emblem'),
      lbTitle: document.getElementById('lb-title'),
      lbSubtitle: document.getElementById('lb-subtitle'),
      lbList: document.getElementById('lb-list'),
      lbNote: document.getElementById('lb-note'),
      btnLbClose: document.getElementById('btn-lb-close'),
      // Confirm modal
      confirmModal: document.getElementById('reward-confirm-modal'),
      confirmTitle: document.getElementById('confirm-title'),
      confirmDesc: document.getElementById('confirm-desc'),
      btnConfirmWatch: document.getElementById('btn-confirm-watch'),
      btnConfirmCancel: document.getElementById('btn-confirm-cancel'),
    };
  }

  async init() {
    this._injectIcons();
    this._bindEvents();
    this.i18n.setLang(this.platform.getLang());
    this._applyLocalization();

    this.platform.onSdkPause = (paused) => this._setPauseReason('sdk', paused);
    this.platform.onAdPause = (paused) => this._setPauseReason('ad', paused);

    const { lang } = await this.platform.init();
    this.i18n.setLang(lang);

    const saved = await this.platform.loadSave({
      level: 1,
      highestLevel: 1,
      completedCount: 0,
      levelStars: {},
      muted: false,
      musicEnabled: true,
      showSymbols: false,
      lang: null,
      activeRun: null,
    });

    this.highestUnlockedLevel = Math.max(1, Number(saved.highestLevel || saved.level || 1));
    this.completedCount = Math.max(0, Number(saved.completedCount || 0));
    this.levelStars = saved.levelStars && typeof saved.levelStars === 'object' ? { ...saved.levelStars } : {};
    this.levelNumber = Math.max(1, Number(saved.level || this.highestUnlockedLevel));
    this.muted = Boolean(saved.muted);
    this.musicEnabled = saved.musicEnabled === undefined ? true : Boolean(saved.musicEnabled);
    this.showSymbols = Boolean(saved.showSymbols);
    if (saved.lang === 'ru' || saved.lang === 'en') {
      this.i18n.setLang(saved.lang);
    }
    this.sound.setMuted(this.muted);
    this.music.setMuted(this.muted);
    this.music.setEnabled(this.musicEnabled);

    this.loadLevel(this.levelNumber, false, saved.activeRun);

    this._handleResize();
    this.renderer.render(0);

    // Show clean Game Menu at startup (skip if query ?play=1 is passed by automated QA)
    const autoPlay = new URLSearchParams(window.location.search).get('play') === '1';
    if (!autoPlay) {
      this._openMenu();
    }

    this.initialized = true;
    this.renderer.start();

    if (document.hidden) this.pauseReasons.add('visibility');
    this.platform.signalReady();
    this._syncExecutionState();

    this.platform.initLeaderboardsLazy();

    window.__WATER_SORT__ = {
      getState: () => ({
        initialized: this.initialized,
        level: this.levelNumber,
        highestUnlockedLevel: this.highestUnlockedLevel,
        completedCount: this.completedCount,
        totalStars: this._getTotalStars(),
        levelStars: { ...this.levelStars },
        capacity: this.capacity,
        modifier: this.levelMeta?.modifier || null,
        levelTitle: this._getLevelTitle(),
        moveLimit: this.levelMeta?.moveLimit || null,
        sealedIndex: this.sealedIndex,
        filterTubeIndex: this.filterTubeIndex,
        filterColor: this.filterColor,
        moves: this.moves,
        undosLeft: this.undosLeft,
        extraTubesUsed: this.extraTubesUsed,
        selectedIndex: this.selectedIndex,
        isWon: this.isWon,
        isBusy: this.isBusy,
        menuOpen: !this.el.menuModal.classList.contains('hidden'),
        mapOpen: !this.el.mapModal.classList.contains('hidden'),
        isPaused: this._isSystemPaused(),
        pauseReasons: Array.from(this.pauseReasons),
        deadlocked: !this.el.deadlockBanner.classList.contains('hidden'),
        deadlockDistance: this.deadlockDistance,
        lang: this.i18n.lang,
        muted: this.muted,
        musicEnabled: this.musicEnabled,
        musicTrack: this.music.getCurrentTrack(),
        showSymbols: this.showSymbols,
        tubes: cloneTubes(this.tubes),
        slots: this.renderer.slots.map((s) => this.renderer.getSlotScreenPoint(s.index)),
      }),
      setSdkPauseForTest: (flag) => this._setPauseReason('sdk', Boolean(flag)),
    };
  }

  _getTotalStars() {
    let sum = 0;
    for (const v of Object.values(this.levelStars)) {
      sum += Math.max(0, Math.min(3, Math.floor(Number(v) || 0)));
    }
    return sum;
  }

  _injectIcons() {
    this.el.btnMenu.innerHTML = UI_ICONS.menu;
    this.el.iconUndo.innerHTML = UI_ICONS.undo;
    this.el.iconExtra.innerHTML = UI_ICONS.extraTube;
    this.el.iconRestart.innerHTML = UI_ICONS.restart;
    this.el.iconSkip.innerHTML = UI_ICONS.skip;
    this.el.btnLeaderboard.innerHTML = UI_ICONS.trophy;
    this.el.lbEmblem.innerHTML = UI_ICONS.trophy;
    this.el.btnSymbols.innerHTML = UI_ICONS.symbols;
    this.el.btnMenuSymbols.innerHTML = UI_ICONS.symbols;
    this.el.btnMusicNext.innerHTML = UI_ICONS.musicNext;
    this.el.deadlockIcon.innerHTML = UI_ICONS.warning;

    this.el.menuEmblem.innerHTML = `<svg viewBox="0 0 64 64" width="56" height="56" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <g transform="rotate(-14 24 34)">
        <rect x="18" y="8" width="12" height="6" rx="2" fill="#e69e4f" stroke="#ffe3a3" stroke-width="1.4"/>
        <path d="M15 15h18v24a9 9 0 0 1-18 0V15Z" fill="rgba(255,255,255,0.1)" stroke="#fff2d6" stroke-width="2.2"/>
        <path d="M17 31h14v8a7 7 0 0 1-14 0v-8Z" fill="#00cfee"/>
        <path d="M17 24h14v7H17Z" fill="#ffd317"/>
        <path d="M17 18h14v6H17Z" fill="#f42245"/>
        <path d="M13 15h22" stroke="#fff6df" stroke-width="2.6" stroke-linecap="round"/>
      </g>
      <g transform="rotate(14 42 36)">
        <rect x="36" y="10" width="12" height="6" rx="2" fill="#e69e4f" stroke="#ffe3a3" stroke-width="1.4"/>
        <path d="M33 17h18v24a9 9 0 0 1-18 0V17Z" fill="rgba(255,255,255,0.1)" stroke="#fff2d6" stroke-width="2.2"/>
        <path d="M35 33h14v8a7 7 0 0 1-14 0v-8Z" fill="#ff7514"/>
        <path d="M35 26h14v7H35Z" fill="#9336e9"/>
        <path d="M35 20h14v6H35Z" fill="#00af68"/>
        <path d="M31 17h22" stroke="#fff6df" stroke-width="2.6" stroke-linecap="round"/>
      </g>
      <path d="M32 4l1.6 5.2L38.8 11l-5.2 1.6L32 18l-1.6-5.4L25.2 11l5.2-1.8Z" fill="#ffe67a"/>
    </svg>`;

    this._syncUtilityIcons();
  }

  _unlockAudio() {
    this.sound.unlock();
    if (this.sound.ctx && !this.music.ctx) {
      this.music.attachContext(this.sound.ctx);
    }
    this.music.unlock();
  }

  _getRules() {
    if (this.sealedIndex < 0 && (this.filterTubeIndex < 0 || this.filterColor < 0)) {
      return null;
    }
    return {
      sealedIndex: this.sealedIndex,
      filterTubeIndex: this.filterTubeIndex,
      filterColor: this.filterColor,
    };
  }

  _getLevelTitle() {
    if (!this.levelMeta) return '';
    return this.i18n.lang === 'en'
      ? this.levelMeta.titleEn || this.levelMeta.titleRu || ''
      : this.levelMeta.titleRu || this.levelMeta.titleEn || '';
  }

  _syncUtilityIcons() {
    const soundSvg = this.muted ? UI_ICONS.soundOff : UI_ICONS.soundOn;
    const soundTitle = this.i18n.t(this.muted ? 'soundOff' : 'soundOn');
    for (const btn of [this.el.btnSound, this.el.btnMenuSound]) {
      btn.innerHTML = soundSvg;
      btn.title = soundTitle;
      btn.classList.toggle('is-active', !this.muted);
    }

    const musicActive = this.musicEnabled && !this.muted;
    const musicSvg = musicActive ? UI_ICONS.musicOn : UI_ICONS.musicOff;
    const musicTitle = this.i18n.t(musicActive ? 'musicOn' : 'musicOff');
    for (const btn of [this.el.btnMusic, this.el.btnMenuMusic]) {
      if (!btn) continue;
      btn.innerHTML = musicSvg;
      btn.title = musicTitle;
      btn.classList.toggle('is-active', musicActive);
    }

    if (this.el.menuMusicLabel) {
      this.el.menuMusicLabel.textContent = this.i18n.t('musicTrackLabel');
    }
    if (this.el.btnMusicNext) {
      this.el.btnMusicNext.title = this.i18n.t('musicNext');
    }
    if (this.el.menuMusicTrack) {
      const tr = this.music.getCurrentTrack();
      this.el.menuMusicTrack.textContent = this.i18n.lang === 'en' ? tr.nameEn : tr.nameRu;
    }

    const symTitle = this.i18n.t(this.showSymbols ? 'symbolsOn' : 'symbolsOff');
    for (const btn of [this.el.btnSymbols, this.el.btnMenuSymbols]) {
      btn.title = symTitle;
      btn.classList.toggle('is-active', this.showSymbols);
    }

    this.el.btnMenu.title = this.i18n.t('menuBtn');
    this.el.btnLeaderboard.title = this.i18n.t('leaderboardBtn');
    this.el.btnLang.textContent = this.i18n.t('langToggle');
    this.el.btnMenuLang.textContent = this.i18n.t('langToggle');
  }

  _isSystemPaused() {
    return (
      this.pauseReasons.has('sdk') ||
      this.pauseReasons.has('ad') ||
      this.pauseReasons.has('visibility') ||
      this.pauseReasons.has('blur')
    );
  }

  _hasAnyModalOpen() {
    return (
      this.pauseReasons.has('modal') ||
      !this.el.menuModal.classList.contains('hidden') ||
      !this.el.mapModal.classList.contains('hidden') ||
      !this.el.winModal.classList.contains('hidden') ||
      !this.el.lbModal.classList.contains('hidden')
    );
  }

  _isBoardBlocked() {
    return !this.initialized || this._isSystemPaused() || this._hasAnyModalOpen();
  }

  _setPauseReason(reason, active) {
    if (active) this.pauseReasons.add(reason);
    else this.pauseReasons.delete(reason);
    this._syncExecutionState();
  }

  _syncExecutionState() {
    const sysPaused = this._isSystemPaused();
    const modalOpen = this._hasAnyModalOpen();
    const shouldPlayGameplay = this.initialized && !this.isWon && !sysPaused && !modalOpen && !this.platform.adOpen;

    this.sound.setSystemPaused(sysPaused);
    this.music.setSystemPaused(sysPaused);
    this.renderer.setPaused(sysPaused);
    this.platform.setGameplayActive(shouldPlayGameplay);

    // Native Telegram BackButton closes open modals cleanly
    const mapOpenNow = !this.el.mapModal.classList.contains('hidden');
    const lbOpenNow = !this.el.lbModal.classList.contains('hidden');
    const menuOpenNow = !this.el.menuModal.classList.contains('hidden');
    if (lbOpenNow) {
      this.platform.setBackButton(true, () => this._closeLeaderboard());
    } else if (mapOpenNow) {
      this.platform.setBackButton(true, () => this._closeMap());
    } else if (menuOpenNow) {
      this.platform.setBackButton(true, () => this._closeMenu());
    } else {
      this.platform.setBackButton(false);
    }

    const disableBackground = sysPaused || modalOpen;
    if (this.topBar) this.topBar.inert = disableBackground;
    if (this.actionDock) this.actionDock.inert = disableBackground;

    const lbOpen = !this.el.lbModal.classList.contains('hidden');
    const mapOpen = !this.el.mapModal.classList.contains('hidden');
    if (this.el.menuModal && !this.el.menuModal.classList.contains('hidden')) {
      this.el.menuModal.inert = sysPaused || lbOpen || mapOpen;
    }
    if (this.el.mapModal && mapOpen) {
      this.el.mapModal.inert = sysPaused;
    }
    if (this.el.winModal && !this.el.winModal.classList.contains('hidden')) {
      this.el.winModal.inert = sysPaused || lbOpen;
    }
    if (this.el.lbModal && lbOpen) {
      this.el.lbModal.inert = sysPaused;
    }
    if (this.el.confirmModal && !this.el.confirmModal.classList.contains('hidden')) {
      this.el.confirmModal.inert = sysPaused;
    }
  }

  _applyThemeCss() {
    const theme = getThemeForLevel(this.levelNumber);
    if (theme?.cssVars) {
      const root = document.documentElement.style;
      for (const [k, v] of Object.entries(theme.cssVars)) {
        root.setProperty(k, v);
      }
    }
  }

  _getBadgeLabel() {
    const t = (k) => this.i18n.t(k);
    const narrow = window.innerWidth <= 375;
    const mod = this.levelMeta?.modifier;
    if (mod === 'mystery') return narrow ? '?' : t('modMystery');
    if (mod === 'color_filter') return narrow ? '💎' : t('modColorFilter');
    if (mod === 'move_limit') return narrow ? '⚡' : t('modMoveLimit');
    if (mod === 'sealed_flask') return narrow ? '🔒' : t('modSealed');
    if (mod === 'master_trial') return narrow ? '★' : t('modMaster');
    if (this.levelMeta?.isHard) return narrow ? '👑' : t('hardLevel');
    return '';
  }

  _applyLocalization() {
    const t = (k) => this.i18n.t(k);
    document.documentElement.lang = this.i18n.lang;
    document.title = `${t('gameTitle')} — ${t('subtitle')}`;

    this.el.levelLabel.textContent = t('level');
    this.el.hardBadge.textContent = this._getBadgeLabel();
    this.el.movesLabel.textContent = t('moves');
    this.el.labelUndo.textContent = t('undo');
    this.el.labelExtra.textContent = t('extraTube');
    this.el.labelRestart.textContent = t('restart');
    this.el.labelSkip.textContent = t('skip');
    this.el.badgeExtra.textContent = t('adBadge');
    this.el.badgeSkip.textContent = t('adBadge');

    this.el.menuTitle.textContent = t('gameTitle');
    this.el.btnMenuMap.textContent = t('menuMap');
    this.el.btnMenuLb.textContent = t('leaderboardBtn');
    this.el.mapTitle.textContent = t('mapTitle');
    this.el.btnMapClose.textContent = t('mapClose');

    this.el.winTitle.textContent = t('winTitle');
    this.el.winMovesLabel.textContent = t('winMoves');
    this.el.btnNextLevel.textContent = t('nextLevel');
    this.el.btnReplayLevel.textContent = t('replay');
    this.el.btnWinLeaderboard.textContent = t('leaderboardBtn');

    this.el.lbTitle.textContent = t('leaderboardTitle');
    this.el.lbSubtitle.textContent = t('leaderboardSubtitle');
    this.el.btnLbClose.textContent = t('leaderboardClose');

    this.el.confirmTitle.textContent = t('confirmUndoTitle');
    this.el.confirmDesc.textContent = t('confirmUndoDesc');
    this.el.btnConfirmWatch.textContent = t('confirmWatchAd');
    this.el.btnConfirmCancel.textContent = t('confirmCancel');

    this._syncUtilityIcons();
    this._syncMenuView();
    if (!this.el.mapModal.classList.contains('hidden')) {
      this._renderLevelMap();
    }
    this._syncHud();
  }

  _syncMenuView() {
    const t = (k) => this.i18n.t(k);
    const totalStars = this._getTotalStars();
    this.el.menuStarsVal.textContent = String(totalStars);
    this.el.mapStarsVal.textContent = String(totalStars);
    const verb = this.moves > 0 || this.highestUnlockedLevel > 1 ? t('menuContinue') : t('menuPlay');
    this.el.btnMenuPlay.textContent = `${verb} — ${t('level')} ${this.levelNumber}`;
  }

  _openMenu() {
    this._syncMenuView();
    this.el.menuModal.classList.remove('hidden');
    this._syncExecutionState();
  }

  _closeMenu() {
    this.el.menuModal.classList.add('hidden');
    this._syncExecutionState();
  }

  _openMap() {
    const chapters = this.i18n.t('mapChapters');
    const activeIdx = chapters.findIndex((c) => this.levelNumber >= c.from && this.levelNumber <= c.to);
    this.selectedMapChapter = activeIdx >= 0 ? activeIdx : 0;
    this._syncMenuView();
    this._renderLevelMap();
    this.el.mapModal.classList.remove('hidden');
    this._syncExecutionState();
    const curNode = this.el.mapScroll.querySelector('.map-node.is-current');
    if (curNode) {
      curNode.scrollIntoView({ block: 'center', behavior: 'instant' });
    }
  }

  _closeMap() {
    this.el.mapModal.classList.add('hidden');
    this._syncExecutionState();
  }

  _renderLevelMap() {
    const chapters = this.i18n.t('mapChapters');
    const selectedIdx = Math.max(0, Math.min(chapters.length - 1, this.selectedMapChapter ?? 0));
    const currentFloorIdx = chapters.findIndex((c) => this.levelNumber >= c.from && this.levelNumber <= c.to);

    // Exact S-curve golden road waypoints on assets/map_alchemy_tower.webp (bottom Floor 1 -> top Floor 8 Dome)
    const floorCoords = [
      { x: 48, y: 88, badge: '' },     // 1-10: Apothecary workshop
      { x: 26, y: 59, badge: '' },     // 11-20: Emerald conservatory
      { x: 74, y: 48, badge: '' },     // 21-40: Potion forge
      { x: 26, y: 37, badge: '' },     // 41-60: Twilight observatory
      { x: 70, y: 29.5, badge: ' 💎' }, // 61-70: Crystal filter
      { x: 28, y: 22.2, badge: ' ⚡' },// 71-80: Clockwork move limit
      { x: 69, y: 15.2, badge: ' 🔒' },// 81-90: Crystal rune seal
      { x: 50, y: 8.6, badge: ' ★' },  // 91-100: Golden astrolabe dome
    ];

    // 1. Render 8 interactive Floor Medallions directly along the Alchemy Tower golden path
    const pinsFrag = document.createDocumentFragment();
    chapters.forEach((ch, idx) => {
      const pos = floorCoords[idx] || { x: 50, y: 50, badge: '' };
      let earned = 0;
      const total = (ch.to - ch.from + 1) * 3;
      for (let l = ch.from; l <= ch.to; l++) {
        earned += Math.max(0, Math.min(3, Number(this.levelStars[String(l)] || 0)));
      }
      const floorUnlocked = this.highestUnlockedLevel >= ch.from;

      const pin = document.createElement('button');
      pin.type = 'button';
      pin.className = `tower-floor-pin${idx === selectedIdx ? ' is-selected' : ''}${idx === currentFloorIdx ? ' is-current-floor' : ''}${floorUnlocked ? '' : ' is-locked'}`;
      pin.style.left = `${pos.x}%`;
      pin.style.top = `${pos.y}%`;
      pin.dataset.chapter = String(idx);
      pin.title = `${ch.from}–${ch.to} · ${ch.name} (${ch.meta})`;
      const rightBadge = floorUnlocked ? `★${earned}` : pos.badge.includes('🔒') ? '' : '🔒';
      pin.innerHTML = `<span>${ch.from}–${ch.to}${pos.badge}</span>${rightBadge ? `<span class="tower-pin-stars">${rightBadge}</span>` : ''}`;

      pin.addEventListener('click', () => {
        if (this._isSystemPaused()) return;
        this._unlockAudio();
        this.sound.playClick();
        this.selectedMapChapter = idx;
        this._renderLevelMap();
      });
      pinsFrag.appendChild(pin);
    });
    if (this.el.towerPinsLayer) {
      this.el.towerPinsLayer.innerHTML = '';
      this.el.towerPinsLayer.appendChild(pinsFrag);
    }

    // 2. Render selected floor banner + 5-level difficulty tiers with Astra-directed level titles & stars
    const ch = chapters[selectedIdx];
    let chEarned = 0;
    const chMax = (ch.to - ch.from + 1) * 3;
    for (let l = ch.from; l <= ch.to; l++) {
      chEarned += Math.max(0, Math.min(3, Number(this.levelStars[String(l)] || 0)));
    }
    if (this.el.towerFloorBanner) {
      this.el.towerFloorBanner.innerHTML = `
        <div class="tower-banner-left">
          <span class="tower-banner-title">${ch.from}–${ch.to} · ${ch.name}</span>
          <span class="tower-banner-sub">${ch.meta}</span>
        </div>
        <span class="tower-banner-stars">★ ${chEarned} / ${chMax}</span>
      `;
    }

    const modIcons = {
      mystery: '?',
      color_filter: '💎',
      move_limit: '⚡',
      sealed_flask: '🔒',
      master_trial: '★',
    };
    const tierWord = this.i18n.t('tierLabel');
    const frag = document.createDocumentFragment();

    for (let tStart = ch.from; tStart <= ch.to; tStart += 5) {
      const tEnd = Math.min(ch.to, tStart + 4);
      const tierNum = Math.floor((tStart - 1) / 5) + 1;
      const sampleStart = getCampaignLevel(tStart);
      const sampleEnd = getCampaignLevel(tEnd);
      const cMin = sampleStart?.colorCount ?? 4;
      const cMax = sampleEnd?.colorCount ?? cMin;
      const colorsTxt = cMin === cMax ? `${cMin}` : `${cMin}–${cMax}`;

      const group = document.createElement('section');
      group.className = 'tower-tier-group';
      group.innerHTML = `<div class="tower-tier-head"><span>${tierWord} ${tierNum} · ${tStart}–${tEnd}</span><span class="tower-tier-colors">🎨 ${colorsTxt}</span></div>`;

      const grid = document.createElement('div');
      grid.className = 'map-grid';

      for (let lvl = tStart; lvl <= tEnd; lvl++) {
        const meta = getCampaignLevel(lvl);
        const unlocked = lvl <= this.highestUnlockedLevel;
        const isCurrent = lvl === this.levelNumber;
        const isBoss = Boolean(meta?.isTierBoss);
        const stars = Math.max(0, Math.min(3, Number(this.levelStars[String(lvl)] || 0)));
        const title = this.i18n.lang === 'en' ? meta?.titleEn || '' : meta?.titleRu || '';
        const tag = meta?.modifier ? modIcons[meta.modifier] || '' : isBoss ? '👑' : '';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `map-node${isCurrent ? ' is-current' : ''}${isBoss ? ' is-boss' : ''}${unlocked ? '' : ' is-locked'}`;
        btn.disabled = !unlocked;
        btn.dataset.level = String(lvl);
        if (title) btn.title = `${lvl}. ${title}`;

        if (tag) {
          const tagEl = document.createElement('span');
          tagEl.className = 'map-node-tag';
          tagEl.textContent = tag;
          btn.appendChild(tagEl);
        }

        const numEl = document.createElement('span');
        numEl.className = 'map-node-num';
        numEl.textContent = String(lvl);
        btn.appendChild(numEl);

        if (title) {
          const titleEl = document.createElement('span');
          titleEl.className = 'map-node-title';
          titleEl.textContent = title;
          btn.appendChild(titleEl);
        }

        if (unlocked) {
          const starsEl = document.createElement('span');
          starsEl.className = 'map-node-stars';
          let html = '';
          for (let s = 1; s <= 3; s++) {
            html += `<span class="${s <= stars ? 's-on' : 's-off'}">★</span>`;
          }
          starsEl.innerHTML = html;
          btn.appendChild(starsEl);

          btn.addEventListener('click', () => {
            if (this._isSystemPaused()) return;
            this._unlockAudio();
            this.sound.playClick();
            this.el.mapModal.classList.add('hidden');
            this.el.menuModal.classList.add('hidden');
            if (lvl !== this.levelNumber || this.isWon) {
              this.loadLevel(lvl, true);
            }
            this._syncExecutionState();
          });
        } else {
          const lockEl = document.createElement('span');
          lockEl.className = 'map-node-lock';
          lockEl.textContent = '🔒';
          btn.appendChild(lockEl);
        }

        grid.appendChild(btn);
      }

      group.appendChild(grid);
      frag.appendChild(group);
    }

    this.el.mapScroll.innerHTML = '';
    this.el.mapScroll.appendChild(frag);
  }

  _bindEvents() {
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('dragstart', (e) => e.preventDefault());

    document.addEventListener('visibilitychange', () => {
      this._setPauseReason('visibility', document.hidden);
    });
    window.addEventListener('blur', () => {
      this._setPauseReason('blur', true);
    });
    window.addEventListener('focus', () => {
      this._setPauseReason('blur', false);
    });

    const ro = new ResizeObserver(() => this._handleResize());
    ro.observe(document.documentElement);
    window.addEventListener('resize', () => this._handleResize());

    this.canvas.addEventListener('pointerdown', (e) => {
      if (this._isBoardBlocked()) return;
      if (!e.isPrimary) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this._unlockAudio();
      this._onCanvasTap(e.clientX, e.clientY);
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || this._isBoardBlocked()) return;
      const idx = this.renderer.hitTest(e.clientX, e.clientY);
      this.renderer.hoverIndex = idx;
      this.canvas.style.cursor = idx !== -1 ? 'pointer' : 'default';
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.renderer.hoverIndex = -1;
    });

    window.addEventListener('keydown', (e) => {
      if (e.repeat || !this.initialized || this._isSystemPaused()) return;
      if (!this.el.lbModal.classList.contains('hidden')) {
        if (e.code === 'Escape') this._closeLeaderboard();
        return;
      }
      if (!this.el.mapModal.classList.contains('hidden')) {
        if (e.code === 'Escape') this._closeMap();
        return;
      }
      if (!this.el.menuModal.classList.contains('hidden')) {
        if (e.code === 'Escape') this._closeMenu();
        return;
      }
      if (!this.el.confirmModal.classList.contains('hidden')) {
        if (e.code === 'Escape') this._closeRewardConfirm(false);
        return;
      }
      if (!this.el.winModal.classList.contains('hidden')) return;

      if (e.code === 'Escape' && this.selectedIndex !== -1) {
        this.selectedIndex = -1;
        this._syncRenderer();
        this._syncHud();
      } else if (e.code === 'KeyZ' && !e.altKey && !e.shiftKey) {
        if (!this.isWon && !this.isBusy) this.handleUndo();
      } else if (e.code === 'KeyR' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (!this.isWon && !this.isBusy) this.handleRestart();
      }
    });

    // Top bar menu & utility buttons
    this.el.btnMenu.addEventListener('click', () => {
      if (this._isBoardBlocked()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._openMenu();
    });

    this.el.btnLeaderboard.addEventListener('click', () => {
      if (this._isBoardBlocked()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._openLeaderboard();
    });

    const toggleSound = () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this.muted = !this.muted;
      this.sound.setMuted(this.muted);
      this.music.setMuted(this.muted);
      if (!this.muted) {
        this._unlockAudio();
        this.sound.playClick();
      }
      this._syncUtilityIcons();
      this._persist();
    };
    const toggleMusic = () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this.musicEnabled = !this.musicEnabled;
      this.music.setEnabled(this.musicEnabled);
      if (this.musicEnabled && !this.muted) {
        this._unlockAudio();
        this.sound.playClick();
      }
      this._syncUtilityIcons();
      this._persist();
    };
    const nextMusicTrack = () => {
      if (!this.initialized || this._isSystemPaused()) return;
      if (!this.musicEnabled) {
        this.musicEnabled = true;
        this.music.setEnabled(true);
      }
      this._unlockAudio();
      this.sound.playClick();
      this.musicTrackLocked = true;
      const track = this.music.nextTrack();
      this._syncUtilityIcons();
      this._showToast(`♪ ${this.i18n.lang === 'en' ? track.nameEn : track.nameRu}`);
      this._persist();
    };
    const toggleSymbols = () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this.showSymbols = !this.showSymbols;
      this._syncUtilityIcons();
      this._syncRenderer();
      this._persist();
    };
    const toggleLang = () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this.i18n.setLang(this.i18n.lang === 'ru' ? 'en' : 'ru');
      this._applyLocalization();
      this._persist();
    };

    this.el.btnSound.addEventListener('click', () => { if (!this._isBoardBlocked()) toggleSound(); });
    this.el.btnMusic.addEventListener('click', () => { if (!this._isBoardBlocked()) toggleMusic(); });
    this.el.btnSymbols.addEventListener('click', () => { if (!this._isBoardBlocked()) toggleSymbols(); });
    this.el.btnLang.addEventListener('click', () => { if (!this._isBoardBlocked()) toggleLang(); });

    this.el.btnMenuSound.addEventListener('click', toggleSound);
    this.el.btnMenuMusic.addEventListener('click', toggleMusic);
    this.el.btnMusicNext.addEventListener('click', nextMusicTrack);
    this.el.btnMenuSymbols.addEventListener('click', toggleSymbols);
    this.el.btnMenuLang.addEventListener('click', toggleLang);

    // Menu actions
    this.el.btnMenuPlay.addEventListener('click', () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._closeMenu();
    });
    this.el.btnMenuMap.addEventListener('click', () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._openMap();
    });
    this.el.btnMenuLb.addEventListener('click', () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._openLeaderboard();
    });

    this.el.btnMapClose.addEventListener('click', () => {
      if (this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._closeMap();
    });

    // Leaderboard modal
    this.el.btnWinLeaderboard.addEventListener('click', () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._openLeaderboard();
    });
    this.el.btnLbClose.addEventListener('click', () => {
      if (this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._closeLeaderboard();
    });

    // Bottom dock buttons
    this.el.btnUndo.addEventListener('click', () => {
      if (this._isBoardBlocked()) return;
      this._unlockAudio();
      this.handleUndo();
    });
    this.el.btnExtra.addEventListener('click', () => {
      if (this._isBoardBlocked()) return;
      this._unlockAudio();
      this.handleExtraTube();
    });
    this.el.btnRestart.addEventListener('click', () => {
      if (this._isBoardBlocked()) return;
      this._unlockAudio();
      this.handleRestart();
    });
    this.el.btnSkip.addEventListener('click', () => {
      if (this._isBoardBlocked()) return;
      this._unlockAudio();
      this.handleSkipLevel();
    });

    // Victory modal buttons
    this.el.btnNextLevel.addEventListener('click', () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._advanceToNextLevel();
    });
    this.el.btnReplayLevel.addEventListener('click', () => {
      if (!this.initialized || this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      clearTimeout(this._winModalTimer);
      this.el.winModal.classList.add('hidden');
      this.loadLevel(this.levelNumber, true);
      this._syncExecutionState();
    });

    // Confirm modal buttons
    this.el.btnConfirmWatch.addEventListener('click', () => {
      if (this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._closeRewardConfirm(true);
    });
    this.el.btnConfirmCancel.addEventListener('click', () => {
      if (this._isSystemPaused()) return;
      this._unlockAudio();
      this.sound.playClick();
      this._closeRewardConfirm(false);
    });
  }

  _handleResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const topBottom = this.topBar ? this.topBar.getBoundingClientRect().bottom : 60;
    const dockTop = this.actionDock ? this.actionDock.getBoundingClientRect().top : h - 84;
    const bottomInset = Math.max(40, h - dockTop);
    if (this.el.hardBadge) {
      this.el.hardBadge.textContent = this._getBadgeLabel();
    }
    if (w > 0 && h > 0) {
      this.renderer.resize(w, h, topBottom, bottomInset);
    }
  }

  _computeInitialRevealed(tubes, mysteryMode) {
    if (!mysteryMode) return tubes.map(() => 0);
    return tubes.map((t) => {
      if (t.length <= 1) return 0;
      const { count } = getTopRun(t);
      return Math.max(0, t.length - count);
    });
  }

  _updateRevealsAfterPour(fromIdx) {
    if (!this.levelMeta?.mysteryMode) return false;
    const t = this.tubes[fromIdx];
    const prevHidden = this.revealedFrom[fromIdx] || 0;
    if (!t || t.length === 0) {
      this.revealedFrom[fromIdx] = 0;
      return false;
    }
    if (t.length <= prevHidden) {
      const { count } = getTopRun(t);
      this.revealedFrom[fromIdx] = Math.max(0, t.length - count);
      return true;
    }
    return false;
  }

  async _openLeaderboard() {
    this.el.lbModal.classList.remove('hidden');
    this.el.lbList.innerHTML = `<div class="lb-empty">${this.i18n.t('leaderboardLoading')}</div>`;
    this.el.lbNote.classList.add('hidden');
    this._syncExecutionState();

    const data = await this.platform.getLeaderboardEntries(
      this.completedCount,
      this.i18n.t('leaderboardYou')
    );

    if (this.el.lbModal.classList.contains('hidden')) return;

    this.el.lbList.innerHTML = '';
    if (!data.entries || data.entries.length === 0) {
      this.el.lbList.innerHTML = `<div class="lb-empty">${this.i18n.t('leaderboardEmpty')}</div>`;
    } else {
      for (const row of data.entries) {
        const div = document.createElement('div');
        div.className = `lb-row${row.isUser ? ' is-me' : ''}`;
        div.setAttribute('role', 'listitem');

        const rankEl = document.createElement('span');
        rankEl.className = `lb-rank${row.rank >= 1 && row.rank <= 3 ? ` rank-${row.rank}` : ''}`;
        rankEl.textContent = String(row.rank || '—');

        let avatarEl;
        if (row.avatar) {
          avatarEl = document.createElement('img');
          avatarEl.className = 'lb-avatar';
          avatarEl.src = row.avatar;
          avatarEl.alt = '';
          avatarEl.loading = 'lazy';
        } else {
          avatarEl = document.createElement('span');
          avatarEl.className = 'lb-avatar';
          avatarEl.textContent = (row.name || '?').trim().slice(0, 1).toUpperCase();
        }

        const nameEl = document.createElement('span');
        nameEl.className = 'lb-name';
        nameEl.textContent = row.name;

        const scoreEl = document.createElement('span');
        scoreEl.className = 'lb-score';
        scoreEl.textContent = String(row.score);

        div.append(rankEl, avatarEl, nameEl, scoreEl);
        this.el.lbList.appendChild(div);
      }
    }

    if (!data.isLive) {
      this.el.lbNote.textContent = this.i18n.t('leaderboardOfflineNote');
      this.el.lbNote.classList.remove('hidden');
    } else {
      this.el.lbNote.classList.add('hidden');
    }
  }

  _closeLeaderboard() {
    this.el.lbModal.classList.add('hidden');
    this._syncExecutionState();
  }

  loadLevel(levelNum, persist = true, savedRun = null) {
    clearTimeout(this._winModalTimer);
    this.levelNumber = Math.max(1, Math.floor(levelNum));
    const levelData = getCampaignLevel(this.levelNumber) || generateLevel(this.levelNumber);
    this.levelMeta = levelData;
    this.capacity = levelData.capacity;
    this.initialTubes = cloneTubes(levelData.tubes);
    this.tubes = cloneTubes(levelData.tubes);
    this.revealedFrom = this._computeInitialRevealed(this.tubes, levelData.mysteryMode);
    this.sealedIndex =
      typeof levelData.sealedIndex === 'number'
        ? levelData.sealedIndex
        : levelData.hasSealedFlask
          ? this.tubes.length - 1
          : -1;
    this.filterTubeIndex =
      typeof levelData.filterTubeIndex === 'number'
        ? levelData.filterTubeIndex
        : levelData.hasColorFilter
          ? this.tubes.length - 1
          : -1;
    this.filterColor =
      this.filterTubeIndex >= 0 && typeof levelData.filterColor === 'number' ? levelData.filterColor : -1;
    this.history = [];
    this.moves = 0;
    this.undosLeft = FREE_UNDOS_PER_LEVEL;
    this.extraTubesUsed = 0;
    this.deadlockDistance = -1;

    if (!this.musicTrackLocked) {
      this.music.setTrack(getTrackIdForLevel(this.levelNumber, levelData.modifier), true);
    }

    if (
      savedRun &&
      Number(savedRun.level) === this.levelNumber &&
      isValidTubeMatrix(savedRun.tubes, levelData.totalTubes, this.capacity) &&
      !isWinState(savedRun.tubes, this.capacity)
    ) {
      this.tubes = cloneTubes(savedRun.tubes);
      this.extraTubesUsed = Math.max(
        0,
        Math.min(MAX_EXTRA_TUBES, Number(savedRun.extraTubesUsed || this.tubes.length - levelData.totalTubes))
      );
      this.undosLeft = Math.max(0, Math.min(20, Number(savedRun.undosLeft ?? FREE_UNDOS_PER_LEVEL)));
      this.moves = Math.max(0, Number(savedRun.moves || 0));
      if (levelData.mysteryMode && Array.isArray(savedRun.revealedFrom) && savedRun.revealedFrom.length === this.tubes.length) {
        this.revealedFrom = savedRun.revealedFrom.map((v) => Math.max(0, Math.min(this.capacity, Number(v || 0))));
      } else {
        this.revealedFrom = this.tubes.map(() => 0);
      }
      if (typeof savedRun.sealedIndex === 'number') {
        this.sealedIndex = savedRun.sealedIndex;
      }
      if (Array.isArray(savedRun.history)) {
        this.history = savedRun.history
          .slice(-30)
          .map((snap) => {
            if (Array.isArray(snap) && isValidTubeMatrix(snap, levelData.totalTubes, this.capacity)) {
              return { tubes: cloneTubes(snap), revealedFrom: this.revealedFrom.slice(), sealedIndex: this.sealedIndex };
            }
            if (snap && Array.isArray(snap.tubes) && isValidTubeMatrix(snap.tubes, levelData.totalTubes, this.capacity)) {
              return {
                tubes: cloneTubes(snap.tubes),
                revealedFrom: Array.isArray(snap.revealedFrom) ? snap.revealedFrom.slice() : this.revealedFrom.slice(),
                sealedIndex: typeof snap.sealedIndex === 'number' ? snap.sealedIndex : -1,
              };
            }
            return null;
          })
          .filter(Boolean);
      }
    }

    this.selectedIndex = -1;
    this.isWon = false;
    this.isBusy = false;

    this.el.winModal.classList.add('hidden');
    this.el.lbModal.classList.add('hidden');
    this.el.deadlockBanner.classList.add('hidden');
    this._clearToast();
    this.renderer.clearConfetti();
    this._applyThemeCss();
    this._applyLocalization();
    this._syncRenderer();
    this.renderer.syncCorkStates();
    this._syncHud();

    if (persist) {
      this._persist();
    }
  }

  _syncRenderer() {
    this.renderer.setState({
      tubes: this.tubes,
      revealedFrom: this.revealedFrom,
      sealedIndex: this.sealedIndex,
      filterTubeIndex: this.filterTubeIndex,
      filterColor: this.filterColor,
      levelNumber: this.levelNumber,
      capacity: this.capacity,
      selectedIndex: this.selectedIndex,
      showSymbols: this.showSymbols,
    });
  }

  _isOutOfMoves() {
    return Boolean(this.levelMeta?.moveLimit && this.moves >= this.levelMeta.moveLimit && !this.isWon);
  }

  _syncHud() {
    const t = (k) => this.i18n.t(k);
    this.el.levelNum.textContent = String(this.levelNumber);

    // Show layers badge whenever capacity > 4 (Levels 11-100: 5, 6, 7, 8 layers!)
    const showLayers = this.capacity > 4;
    this.el.layersBadge.classList.toggle('hidden', !showLayers);
    if (showLayers) {
      this.el.layersBadge.textContent = `${this.capacity} ${t('layersShort')}`;
    }

    const badgeTxt = this._getBadgeLabel();
    this.el.hardBadge.textContent = badgeTxt;
    this.el.hardBadge.classList.toggle('hidden', !badgeTxt);

    // Moves display (shows X / Max on move_limit & master_trial levels!)
    const limit = this.levelMeta?.moveLimit;
    if (limit) {
      this.el.movesNum.textContent = `${this.moves}/${limit}`;
      this.el.movesPill.classList.toggle('is-warning', limit - this.moves <= 3);
    } else {
      this.el.movesNum.textContent = String(this.moves);
      this.el.movesPill.classList.remove('is-warning');
    }

    const canUndoMove = this.history.length > 0 && !this.isWon;
    this.el.btnUndo.disabled = !canUndoMove || this.isBusy;
    if (this.undosLeft > 0) {
      this.el.badgeUndo.textContent = String(this.undosLeft);
      this.el.badgeUndo.classList.remove('badge-ad');
    } else {
      this.el.badgeUndo.textContent = t('adBadge');
      this.el.badgeUndo.classList.add('badge-ad');
    }

    const extraAvailable = this.extraTubesUsed < MAX_EXTRA_TUBES && !this.isWon;
    this.el.btnExtra.disabled = !extraAvailable || this.isBusy;
    this.el.badgeExtra.classList.toggle('hidden', !extraAvailable);
    this.el.labelExtra.textContent = extraAvailable ? t('extraTube') : t('maxTubesReached');

    this.el.btnRestart.disabled = this.isBusy || this.isWon || (this.moves === 0 && this.extraTubesUsed === 0);
    this.el.btnSkip.disabled = this.isBusy || this.isWon;

    // Contextual hint strip for onboarding, directed level title, mystery, color filter, or endgame modifiers
    const mod = this.levelMeta?.modifier;
    const title = this._getLevelTitle();
    const prefix = title ? `«${title}» — ` : '';
    if (this.isWon) {
      this.el.hintStrip.textContent = '';
      this.el.hintStrip.classList.add('empty');
    } else if (this.moves === 0 && mod === 'mystery') {
      this.el.hintStrip.textContent = `${prefix}${t('modHintMystery')}`;
      this.el.hintStrip.classList.remove('empty');
    } else if (this.moves === 0 && mod === 'color_filter') {
      this.el.hintStrip.textContent = `${prefix}${t('modHintColorFilter')}`;
      this.el.hintStrip.classList.remove('empty');
    } else if (this.moves === 0 && mod === 'move_limit') {
      this.el.hintStrip.textContent = `${prefix}${t('modHintMoveLimit')}`;
      this.el.hintStrip.classList.remove('empty');
    } else if (this.moves === 0 && mod === 'sealed_flask') {
      this.el.hintStrip.textContent = `${prefix}${t('modHintSealed')}`;
      this.el.hintStrip.classList.remove('empty');
    } else if (this.moves === 0 && mod === 'master_trial') {
      this.el.hintStrip.textContent = `${prefix}${t('modHintMaster')}`;
      this.el.hintStrip.classList.remove('empty');
    } else if (this.levelMeta?.mysteryMode && this.moves === 0) {
      this.el.hintStrip.textContent = `${prefix}${t('mysteryHint')}`;
      this.el.hintStrip.classList.remove('empty');
    } else if (this.selectedIndex !== -1 && this.levelNumber <= 2) {
      this.el.hintStrip.textContent = t('hintPour');
      this.el.hintStrip.classList.remove('empty');
    } else if (this.levelNumber === 1 && this.moves === 0) {
      this.el.hintStrip.textContent = `${prefix}${t('hintTap')}`;
      this.el.hintStrip.classList.remove('empty');
    } else if (this.moves === 0 && title) {
      this.el.hintStrip.textContent = `«${title}»`;
      this.el.hintStrip.classList.remove('empty');
    } else {
      this.el.hintStrip.textContent = '';
      this.el.hintStrip.classList.add('empty');
    }

    // Out-of-moves OR 2-move Deadlock Warning (shown ONLY on Levels 1-50; disabled after Level 50!)
    if (!this.isWon && !this.isBusy) {
      if (this._isOutOfMoves()) {
        this.deadlockDistance = 0;
        this.el.deadlockTitle.textContent = t('outOfMovesTitle');
        this.el.deadlockDesc.textContent = t('outOfMovesDesc');
        this.el.deadlockBanner.classList.remove('hidden', 'is-soon');
      } else if (this.levelNumber <= 50) {
        const dist = getDeadlockDistance(this.tubes, this.capacity, 2, this._getRules());
        this.deadlockDistance = dist;
        if (dist === 0) {
          this.el.deadlockTitle.textContent = t('noMovesTitle');
          this.el.deadlockDesc.textContent = t('noMovesDesc');
          this.el.deadlockBanner.classList.remove('hidden', 'is-soon');
        } else if (dist === 1 || dist === 2) {
          this.el.deadlockTitle.textContent = t(dist === 1 ? 'deadlockIn1Title' : 'deadlockIn2Title');
          this.el.deadlockDesc.textContent = t('deadlockSoonDesc');
          this.el.deadlockBanner.classList.remove('hidden');
          this.el.deadlockBanner.classList.add('is-soon');
        } else {
          this.el.deadlockBanner.classList.add('hidden');
          this.el.deadlockBanner.classList.remove('is-soon');
        }
      } else {
        this.deadlockDistance = -1;
        this.el.deadlockBanner.classList.add('hidden');
        this.el.deadlockBanner.classList.remove('is-soon');
      }
    } else {
      this.deadlockDistance = -1;
      this.el.deadlockBanner.classList.add('hidden');
      this.el.deadlockBanner.classList.remove('is-soon');
    }
  }

  _clearToast() {
    clearTimeout(this._toastTimer);
    this.el.toast.classList.add('hidden');
  }

  _showToast(message) {
    this.el.toast.textContent = message;
    this.el.toast.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      this.el.toast.classList.add('hidden');
    }, 2000);
  }

  _openRewardConfirm() {
    return new Promise((resolve) => {
      this._confirmResolve = resolve;
      this.el.confirmModal.classList.remove('hidden');
      this._setPauseReason('modal', true);
    });
  }

  _closeRewardConfirm(accepted) {
    this.el.confirmModal.classList.add('hidden');
    this._setPauseReason('modal', false);
    if (typeof this._confirmResolve === 'function') {
      const cb = this._confirmResolve;
      this._confirmResolve = null;
      cb(Boolean(accepted));
    }
  }

  async _onCanvasTap(clientX, clientY) {
    if (this.isBusy || this.isWon || this._isBoardBlocked()) return;

    if (this._isOutOfMoves()) {
      this.sound.playInvalid();
      return;
    }

    const idx = this.renderer.hitTest(clientX, clientY);
    if (idx === -1) {
      if (this.selectedIndex !== -1) {
        this.selectedIndex = -1;
        this.sound.playDeselect();
        this._syncRenderer();
        this._syncHud();
      }
      return;
    }

    // Rune-sealed flask cannot be selected or poured into until 1st flask is completed!
    if (idx === this.sealedIndex) {
      this.renderer.triggerShake(idx);
      this.sound.playInvalid();
      this._showToast(this.i18n.t('toastSealedLocked'));
      return;
    }

    if (this.selectedIndex === -1) {
      if (this.tubes[idx].length === 0 || isTubeComplete(this.tubes[idx], this.capacity)) {
        this.renderer.triggerShake(idx);
        this.sound.playInvalid();
        return;
      }
      this._clearToast();
      this.selectedIndex = idx;
      this.sound.playSelect();
      this.platform.triggerHaptic('select');
      this._syncRenderer();
      this._syncHud();
      return;
    }

    if (this.selectedIndex === idx) {
      this.selectedIndex = -1;
      this.sound.playDeselect();
      this._syncRenderer();
      this._syncHud();
      return;
    }

    const from = this.selectedIndex;
    const to = idx;
    const rules = this._getRules();

    if (!canPour(this.tubes, from, to, this.capacity, rules)) {
      const dst = this.tubes[to];
      this.renderer.triggerShake(to);
      this.sound.playInvalid();
      if (to === this.filterTubeIndex && this.filterColor >= 0 && dst.length === 0) {
        this._showToast(this.i18n.t('toastFilterMismatch'));
      } else if (dst.length >= this.capacity) {
        this._showToast(this.i18n.t('toastTubeFull'));
      } else {
        this._showToast(this.i18n.t('toastInvalid'));
      }
      this._syncRenderer();
      this._syncHud();
      return;
    }

    const result = applyPour(this.tubes, from, to, this.capacity, rules);
    if (!result) return;

    const srcBefore = cloneTubes([this.tubes[from]])[0];
    const dstBefore = cloneTubes([this.tubes[to]])[0];

    this._clearToast();
    this.history.push({
      tubes: cloneTubes(this.tubes),
      revealedFrom: this.revealedFrom.slice(),
      sealedIndex: this.sealedIndex,
    });
    this.isBusy = true;
    this.selectedIndex = -1;
    this._syncRenderer();
    this._syncHud();

    let brokeSealAt = -1;
    await this.renderer.animatePour({
      from,
      to,
      color: result.move.color,
      amount: result.move.amount,
      srcBefore,
      dstBefore,
      onStreamStart: () => {
        this.sound.playPour(result.move.amount, dstBefore.length);
      },
      onCommit: () => {
        this.tubes = result.tubes;
        const revealed = this._updateRevealsAfterPour(from);
        if (revealed) {
          this.renderer.triggerPulse(from);
        }
        // Break rune seal automatically when player completes their 1st flask!
        if (result.move.completedTarget && this.sealedIndex >= 0) {
          brokeSealAt = this.sealedIndex;
          this.sealedIndex = -1;
        }
        this.renderer.setState({
          tubes: this.tubes,
          revealedFrom: this.revealedFrom,
          sealedIndex: this.sealedIndex,
          filterTubeIndex: this.filterTubeIndex,
          filterColor: this.filterColor,
          levelNumber: this.levelNumber,
          capacity: this.capacity,
          selectedIndex: -1,
          showSymbols: this.showSymbols,
        });
      },
    });

    this.moves += 1;
    this.isBusy = false;
    this._syncRenderer();

    if (result.move.completedTarget) {
      this.sound.playTubeComplete();
      this.platform.triggerHaptic('medium');
      this.renderer.spawnTubeCompleteBurst(to, result.move.color);
    }

    if (brokeSealAt >= 0) {
      this.renderer.triggerPulse(brokeSealAt);
      this.renderer.spawnTubeCompleteBurst(brokeSealAt, 1);
      this._showToast(this.i18n.t('toastSealBroken'));
    }

    if (isWinState(this.tubes, this.capacity)) {
      this._onLevelWin();
    } else {
      this._syncHud();
      this._persist();
    }
  }

  _onLevelWin() {
    this.isWon = true;
    this.selectedIndex = -1;
    this.el.deadlockBanner.classList.add('hidden');
    this._clearToast();
    this._syncExecutionState();
    this.sound.playWin();
    this.platform.triggerHaptic('success');
    this.renderer.spawnWinConfetti();

    const earnedStars = computeLevelStars(this.moves, this.levelMeta?.parMoves, this.extraTubesUsed);
    const key = String(this.levelNumber);
    const prevBest = Number(this.levelStars[key] || 0);
    if (prevBest === 0) {
      this.completedCount += 1;
    }
    this.levelStars[key] = Math.max(prevBest, earnedStars);

    this.highestUnlockedLevel = Math.max(this.highestUnlockedLevel, this.levelNumber + 1);
    this.platform.saveProgress(
      {
        level: this.highestUnlockedLevel,
        highestLevel: this.highestUnlockedLevel,
        completedCount: this.completedCount,
        levelStars: this.levelStars,
        muted: this.muted,
        musicEnabled: this.musicEnabled,
        showSymbols: this.showSymbols,
        lang: this.i18n.lang,
        activeRun: null,
      },
      true
    );
    this.platform.submitScore(this.completedCount);

    // Populate Victory modal with 1-3 earned stars + par moves hint (+ extra flask star deduction note)
    this.el.winMovesVal.textContent = String(this.moves);
    const par3 = (this.levelMeta?.parMoves || 10) + 2;
    const penaltyTxt =
      this.extraTubesUsed > 0
        ? ` · −${this.extraTubesUsed}★ ${this.i18n.t('winExtraPenalty')}`
        : '';
    this.el.winParHint.textContent = `${this.i18n.t('winParHint')}: ≤ ${par3}${penaltyTxt}`;
    for (const starEl of this.el.winStars.querySelectorAll('.win-star')) {
      const idx = Number(starEl.dataset.star);
      starEl.classList.toggle('is-earned', idx <= earnedStars);
    }

    this._syncMenuView();
    this._syncHud();

    this._winModalTimer = setTimeout(() => {
      if (this.isWon) {
        this.el.winModal.classList.remove('hidden');
        this._syncExecutionState();
      }
    }, 480);
  }

  async _advanceToNextLevel() {
    clearTimeout(this._winModalTimer);
    this.el.winModal.classList.add('hidden');
    if (this.levelNumber >= 2) {
      await this.platform.showInterstitialAd(false);
    }
    this.loadLevel(this.levelNumber + 1, true);
    this._syncExecutionState();
  }

  async handleUndo() {
    if (this.isBusy || this.isWon || this._isBoardBlocked()) return;
    if (this.history.length === 0) {
      this._showToast(this.i18n.t('toastUndoEmpty'));
      return;
    }

    let rewardedUndoRefilled = false;
    if (this.undosLeft <= 0) {
      const accepted = await this._openRewardConfirm();
      if (!accepted) return;

      this.isBusy = true;
      this._syncHud();
      const { rewarded, error } = await this.platform.showRewardedAd(this.i18n.t('adReasonUndo'));
      this.isBusy = false;
      if (!rewarded) {
        if (error && error !== 'ad_already_open') {
          this._showToast(this.i18n.t('toastAdUnavailable'));
        }
        this._syncHud();
        return;
      }
      this.undosLeft = FREE_UNDOS_PER_LEVEL;
      rewardedUndoRefilled = true;
      this._showToast(this.i18n.t('toastUndoRefilled'));
    }

    const prev = this.history.pop();
    if (!prev) {
      if (rewardedUndoRefilled) this._persist(true);
      this._syncHud();
      return;
    }
    this.undosLeft = Math.max(0, this.undosLeft - 1);
    this.moves = Math.max(0, this.moves - 1);
    this.tubes = prev.tubes;
    // Keep already-revealed mystery layers fair (never re-hide seen colors) while restoring seal state cleanly
    this.revealedFrom = this.revealedFrom.map((cur, i) =>
      Math.min(cur, prev.revealedFrom?.[i] ?? cur)
    );
    this.sealedIndex = prev.sealedIndex;
    this.selectedIndex = -1;
    this.sound.playDeselect();
    this._syncRenderer();
    this.renderer.syncCorkStates();
    this._syncHud();
    this._persist(rewardedUndoRefilled);
  }

  async handleExtraTube() {
    if (this.isBusy || this.isWon || this._isBoardBlocked()) return;
    if (this.extraTubesUsed >= MAX_EXTRA_TUBES) {
      this._showToast(this.i18n.t('toastMaxTubes'));
      return;
    }

    this.isBusy = true;
    this._syncHud();
    const { rewarded, error } = await this.platform.showRewardedAd(this.i18n.t('adReasonTube'));
    this.isBusy = false;

    if (rewarded) {
      this.extraTubesUsed += 1;
      this.history = this.history.map((snap) => ({
        tubes: [...snap.tubes, []],
        revealedFrom: [...snap.revealedFrom, 0],
        sealedIndex: snap.sealedIndex,
      }));
      this.tubes = [...this.tubes, []];
      this.revealedFrom = [...this.revealedFrom, 0];
      this.selectedIndex = -1;
      this._syncRenderer();
      this.renderer.triggerPulse(this.tubes.length - 1);
      this.sound.playTubeComplete();
      this._showToast(this.i18n.t('toastTubeAdded'));
      this._persist(true);
    } else if (error && error !== 'ad_already_open') {
      this._showToast(this.i18n.t('toastAdUnavailable'));
    }
    this._syncHud();
  }

  handleRestart() {
    if (this.isBusy || this.isWon || this._isBoardBlocked()) return;
    this.sound.playClick();
    this.tubes = cloneTubes(this.initialTubes);
    for (let i = 0; i < this.extraTubesUsed; i++) {
      this.tubes.push([]);
    }
    this.revealedFrom = this._computeInitialRevealed(this.tubes, this.levelMeta?.mysteryMode);
    this.sealedIndex =
      typeof this.levelMeta?.sealedIndex === 'number'
        ? this.levelMeta.sealedIndex
        : this.levelMeta?.hasSealedFlask
          ? this.initialTubes.length - 1
          : -1;
    this.filterTubeIndex =
      typeof this.levelMeta?.filterTubeIndex === 'number'
        ? this.levelMeta.filterTubeIndex
        : this.levelMeta?.hasColorFilter
          ? this.initialTubes.length - 1
          : -1;
    this.filterColor =
      this.filterTubeIndex >= 0 && typeof this.levelMeta?.filterColor === 'number'
        ? this.levelMeta.filterColor
        : -1;
    this.history = [];
    this.moves = 0;
    this.undosLeft = FREE_UNDOS_PER_LEVEL;
    this.selectedIndex = -1;
    this.isWon = false;
    this.el.winModal.classList.add('hidden');
    this._syncRenderer();
    this.renderer.syncCorkStates();
    this._syncHud();
    this._showToast(this.i18n.t('toastRestarted'));
    this._persist();
    this._syncExecutionState();
  }

  async handleSkipLevel() {
    if (this.isBusy || this.isWon || this._isBoardBlocked()) return;
    this.isBusy = true;
    this._syncHud();
    const { rewarded, error } = await this.platform.showRewardedAd(this.i18n.t('adReasonSkip'));
    this.isBusy = false;

    if (rewarded) {
      this.sound.playClick();
      this.highestUnlockedLevel = Math.max(this.highestUnlockedLevel, this.levelNumber + 1);
      this.loadLevel(this.levelNumber + 1, false);
      this._showToast(this.i18n.t('toastSkipped'));
      this._persist(true);
      this._syncExecutionState();
    } else {
      if (error && error !== 'ad_already_open') {
        this._showToast(this.i18n.t('toastAdUnavailable'));
      }
      this._syncHud();
    }
  }

  _persist(urgent = false) {
    this.highestUnlockedLevel = Math.max(this.highestUnlockedLevel, this.levelNumber);
    const activeRun =
      !this.isWon && (this.moves > 0 || this.extraTubesUsed > 0 || this.undosLeft !== FREE_UNDOS_PER_LEVEL)
        ? {
            level: this.levelNumber,
            tubes: cloneTubes(this.tubes),
            revealedFrom: this.revealedFrom.slice(),
            sealedIndex: this.sealedIndex,
            history: this.history.slice(-20).map((snap) => ({
              tubes: cloneTubes(snap.tubes),
              revealedFrom: snap.revealedFrom.slice(),
              sealedIndex: snap.sealedIndex,
            })),
            moves: this.moves,
            undosLeft: this.undosLeft,
            extraTubesUsed: this.extraTubesUsed,
          }
        : null;

    this.platform.saveProgress(
      {
        level: activeRun ? this.levelNumber : this.highestUnlockedLevel,
        highestLevel: this.highestUnlockedLevel,
        completedCount: this.completedCount,
        levelStars: this.levelStars,
        muted: this.muted,
        musicEnabled: this.musicEnabled,
        showSymbols: this.showSymbols,
        lang: this.i18n.lang,
        activeRun,
      },
      urgent
    );
  }
}

const app = new WaterSortApp();
app.init();
