import {
  LIQUID_PALETTE,
  MYSTERY_COLOR,
  clipFlaskInner,
  createFlaskGeometry,
  drawBackground,
  drawCork,
  drawFlaskBack,
  drawFlaskFront,
  drawFlaskShadow,
  drawLiquidMeniscus,
  drawLiquidSegment,
  drawPourStream,
  getThemeForLevel,
} from './art.js';
import { TUBE_CAPACITY, canPour, isTubeComplete } from './engine.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
}

function easeInOutCubic(t) {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function mergeColorRuns(colors, fracs, hiddenBelow = 0) {
  const runs = [];
  for (let i = 0; i < colors.length; i++) {
    const f = fracs ? fracs[i] : 1;
    if (f <= 0.002) continue;
    const isMystery = i < hiddenBelow;
    const color = isMystery ? -1 : colors[i];
    const prev = runs[runs.length - 1];
    if (prev && prev.color === color && prev.isMystery === isMystery) {
      prev.totalFrac += f;
    } else {
      runs.push({ color, totalFrac: f, isMystery });
    }
  }
  return runs;
}

/**
 * Splits `count` tubes across `numRows` balanced rows (top rows slightly fuller).
 */
function buildRowSplit(count, numRows) {
  const rows = [];
  let rem = count;
  for (let r = 0; r < numRows; r++) {
    const c = Math.ceil(rem / (numRows - r));
    rows.push(c);
    rem -= c;
  }
  return rows;
}

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 800;
    this.height = 600;
    this.topInset = 60;
    this.bottomInset = 88;
    this.dpr = 1;

    this.slots = [];
    this.shelfYs = [];

    this.tubes = [];
    this.revealedFrom = [];
    this.sealedIndex = -1;
    this.filterTubeIndex = -1;
    this.filterColor = -1;
    this.levelNumber = 1;
    this.capacity = TUBE_CAPACITY;
    this.selectedIndex = -1;
    this.hoverIndex = -1;
    this.showSymbols = false;

    this.tubeAnim = [];
    this.pourAnim = null;
    this.particles = [];
    this.confetti = [];

    this._paused = false;
    this._animTime = 0;
    this._lastTime = performance.now();
    this._rafId = null;
    this._running = false;
  }

  resize(cssWidth, cssHeight, topInset = 60, bottomInset = 88) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(240, Math.floor(cssWidth));
    this.height = Math.max(240, Math.floor(cssHeight));
    this.topInset = Math.max(28, Math.ceil(topInset));
    this.bottomInset = Math.max(40, Math.ceil(bottomInset));
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.computeLayout();
    // Immediately render one frame after resize even if paused
    this.render(this._animTime);
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this._paused === next) return;
    this._paused = next;
    if (this._paused) {
      if (this._rafId != null) {
        cancelAnimationFrame(this._rafId);
        this._rafId = null;
      }
    } else if (this._running && this._rafId == null) {
      this._lastTime = performance.now();
      this._scheduleFrame();
    }
  }

  setState({ tubes, revealedFrom, sealedIndex = -1, filterTubeIndex = -1, filterColor = -1, levelNumber, capacity, selectedIndex, showSymbols }) {
    const prevCount = this.tubes.length;
    const prevCap = this.capacity;
    this.tubes = tubes;
    this.revealedFrom = Array.isArray(revealedFrom) ? revealedFrom : [];
    this.sealedIndex = typeof sealedIndex === 'number' ? sealedIndex : -1;
    this.filterTubeIndex = typeof filterTubeIndex === 'number' ? filterTubeIndex : -1;
    this.filterColor = typeof filterColor === 'number' ? filterColor : -1;
    this.levelNumber = levelNumber;
    this.capacity = Math.max(4, Number(capacity || TUBE_CAPACITY));
    this.selectedIndex = selectedIndex;
    this.showSymbols = showSymbols;

    while (this.tubeAnim.length < tubes.length) {
      const idx = this.tubeAnim.length;
      const done = isTubeComplete(tubes[idx], this.capacity);
      this.tubeAnim.push({
        lift: 0,
        shake: 0,
        corkProgress: done ? 1 : 0,
        ripple: 0,
        pulse: 0,
      });
    }
    if (this.tubeAnim.length > tubes.length) {
      this.tubeAnim.length = tubes.length;
    }

    if (prevCount !== tubes.length || prevCap !== this.capacity) {
      this.computeLayout();
    }
  }

  syncCorkStates() {
    for (let i = 0; i < this.tubes.length; i++) {
      const done = isTubeComplete(this.tubes[i], this.capacity);
      if (this.tubeAnim[i]) {
        this.tubeAnim[i].corkProgress = done ? 1 : 0;
      }
    }
  }

  triggerShake(tubeIdx) {
    if (this.tubeAnim[tubeIdx]) this.tubeAnim[tubeIdx].shake = 1;
  }

  triggerPulse(tubeIdx) {
    if (this.tubeAnim[tubeIdx]) this.tubeAnim[tubeIdx].pulse = 1;
  }

  spawnTubeCompleteBurst(tubeIdx, colorId) {
    const slot = this.slots[tubeIdx];
    if (!slot) return;
    const colorDef = LIQUID_PALETTE[colorId % LIQUID_PALETTE.length];
    const cx = slot.cx;
    const cy = slot.cy - slot.h * 0.25;
    for (let i = 0; i < 24; i++) {
      const angle = (Math.PI * 2 * i) / 24 + (Math.random() - 0.5) * 0.3;
      const speed = 70 + Math.random() * 140;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * slot.w * 0.6,
        y: cy + (Math.random() - 0.5) * slot.h * 0.2,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 65,
        size: 3 + Math.random() * 4.5,
        color: i % 3 === 0 ? '#ffe79e' : colorDef.top,
        life: 0,
        maxLife: 0.65 + Math.random() * 0.45,
        star: i % 2 === 0,
      });
    }
  }

  spawnWinConfetti() {
    this.confetti = [];
    for (let i = 0; i < 80; i++) {
      const pal = LIQUID_PALETTE[i % LIQUID_PALETTE.length];
      this.confetti.push({
        x: Math.random() * this.width,
        y: -20 - Math.random() * this.height * 0.4,
        vx: (Math.random() - 0.5) * 90,
        vy: 110 + Math.random() * 160,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
        w: 6 + Math.random() * 6,
        h: 4 + Math.random() * 4,
        color: i % 4 === 0 ? '#ffd875' : pal.top,
        life: 0,
        maxLife: 2.8 + Math.random() * 1.4,
      });
    }
  }

  clearConfetti() {
    this.confetti = [];
  }

  animatePour({ from, to, color, amount, srcBefore, dstBefore, onStreamStart, onCommit }) {
    return new Promise((resolve) => {
      const srcSlot = this.slots[from];
      const dstSlot = this.slots[to];
      if (!srcSlot || !dstSlot) {
        if (typeof onCommit === 'function') onCommit();
        resolve();
        return;
      }

      const pourDuration = 0.26 + amount * 0.11;
      const moveDuration = 0.2;
      const returnDuration = 0.2;

      let side = srcSlot.cx <= dstSlot.cx ? -1 : 1;
      if (dstSlot.cx + side * dstSlot.w * 1.35 < dstSlot.w * 0.85) side = 1;
      if (dstSlot.cx + side * dstSlot.w * 1.35 > this.width - dstSlot.w * 0.85) side = -1;
      const tiltSign = -side;

      this.pourAnim = {
        from,
        to,
        color,
        amount,
        srcBefore: srcBefore.slice(),
        dstBefore: dstBefore.slice(),
        side,
        tiltSign,
        elapsed: 0,
        moveDuration,
        pourDuration,
        returnDuration,
        streamStarted: false,
        onStreamStart,
        onCommit,
        resolve,
      };
    });
  }

  isAnimatingPour() {
    return Boolean(this.pourAnim);
  }

  computeLayout() {
    const count = this.tubes.length;
    this.slots = [];
    this.shelfYs = [];
    if (count === 0) return;

    const W = this.width;
    const H = this.height;
    const isShortLandscape = H <= 480 && W > H;
    const isWide = W >= 900 && W > H * 1.15;

    // Reserve clean headroom for hint strip, lifted flask & cork stopper pop-in
    const extraTop = isShortLandscape ? 16 : Math.max(36, H * 0.065);
    const extraBottom = isShortLandscape ? 12 : Math.max(18, H * 0.032);
    const boardTop = this.topInset + extraTop;
    const boardBottom = H - this.bottomInset - extraBottom;
    const availH = Math.max(84, boardBottom - boardTop);

    const padX = Math.max(12, Math.min(64, W * 0.045));
    const availW = Math.max(140, W - padX * 2);

    const baseAspect = isShortLandscape ? 2.8 : 3.2;
    const aspect = baseAspect + Math.min(0.42, Math.max(0, this.capacity - 4) * 0.1);
    const desktopCap = isWide ? clamp(W * 0.082, 82, 102) : 78;

    // Evaluate candidate row counts (1, 2, and 3 on portrait with >= 13 flasks OR wide screens with >= 15 flasks)
    const candidateRowCounts = [1];
    if (count >= 6) candidateRowCounts.push(2);
    if ((count >= 13 && H > W * 1.1) || count >= 15) candidateRowCounts.push(3);

    let bestLayout = null;
    for (const numRows of candidateRowCounts) {
      const rows = buildRowSplit(count, numRows);
      const maxCols = Math.max(...rows);
      // Avoid cramming > 9 flasks into 1 row on non-ultra-wide screens
      if (numRows === 1 && maxCols > (isShortLandscape ? 10 : isWide ? 8 : 5)) continue;

      const gapRatioX = maxCols >= 7 ? 0.34 : 0.44;
      const rowGapH = numRows > 1 ? clamp(availH * (numRows === 3 ? 0.1 : 0.13), 14, 52) : 0;

      const maxTubeWByWidth = availW / (maxCols + (maxCols - 1) * gapRatioX);
      const maxTubeHByHeight = (availH - rowGapH * (numRows - 1)) / numRows;
      const maxTubeWByHeight = maxTubeHByHeight / aspect;

      const tubeW = Math.max(16, Math.min(maxTubeWByWidth, maxTubeWByHeight, desktopCap));
      const tubeH = tubeW * aspect;
      const idealGapX = tubeW * (isWide && count <= 6 ? 0.58 : 0.44);
      const maxAllowedGapX = maxCols > 1 ? Math.max(5, (availW - maxCols * tubeW) / (maxCols - 1)) : 0;
      const gapX = Math.min(idealGapX, maxAllowedGapX);

      // Score maximizes usable center-to-center spacing and flask width (with a gentle preference for cleaner 1-2 row balance)
      const centerSpacing = tubeW + gapX;
      const score = tubeW * 1.35 + centerSpacing * 0.65 - (numRows === 3 ? 6 : 0);

      if (!bestLayout || score > bestLayout.score) {
        bestLayout = { rows, numRows, maxCols, tubeW, tubeH, gapX, rowGapH, score };
      }
    }

    // Fallback guarantee if all candidates filtered
    if (!bestLayout) {
      const rows = buildRowSplit(count, count > 5 ? 2 : 1);
      const maxCols = Math.max(...rows);
      const rowGapH = rows.length > 1 ? 16 : 0;
      const tubeW = Math.max(14, Math.min(availW / (maxCols * 1.35), ((availH - rowGapH) / rows.length) / aspect));
      bestLayout = {
        rows,
        numRows: rows.length,
        maxCols,
        tubeW,
        tubeH: tubeW * aspect,
        gapX: Math.max(4, tubeW * 0.3),
        rowGapH,
      };
    }

    const { rows, numRows, tubeW, tubeH, gapX, rowGapH } = bestLayout;
    const totalGridH = numRows * tubeH + (numRows - 1) * rowGapH;
    const startY = boardTop + Math.max(0, (availH - totalGridH) * 0.52);

    let idx = 0;
    for (let r = 0; r < numRows; r++) {
      const cols = rows[r];
      const rowW = cols * tubeW + (cols - 1) * gapX;
      const startX = (W - rowW) / 2;
      const cy = startY + r * (tubeH + rowGapH) + tubeH / 2;

      const shelfPad = Math.min(46, tubeW * 0.62);
      this.shelfYs.push({
        y: cy + tubeH / 2 + 4,
        left: Math.max(10, startX - shelfPad),
        right: Math.min(W - 10, startX + rowW + shelfPad),
      });

      for (let c = 0; c < cols; c++) {
        const cx = startX + c * (tubeW + gapX) + tubeW / 2;
        this.slots.push({
          index: idx,
          row: r,
          col: c,
          cx,
          cy,
          w: tubeW,
          h: tubeH,
        });
        idx++;
      }
    }
  }

  hitTest(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      const liftY = (this.tubeAnim[i]?.lift || 0) * Math.min(24, s.h * 0.13);
      const padX = Math.max(7, s.w * 0.22);
      const padY = Math.max(9, s.h * 0.1);
      const left = s.cx - s.w / 2 - padX;
      const right = s.cx + s.w / 2 + padX;
      const top = s.cy - s.h / 2 - liftY - padY;
      const bottom = s.cy + s.h / 2 - liftY + padY;
      if (x >= left && x <= right && y >= top && y <= bottom) {
        const dx = x - s.cx;
        const dy = y - (s.cy - liftY);
        const dist = dx * dx + dy * dy;
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
    }
    return bestIdx;
  }

  getSlotScreenPoint(index) {
    const s = this.slots[index];
    if (!s) return null;
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: rect.left + s.cx,
      y: rect.top + s.cy,
      w: s.w,
      h: s.h,
    };
  }

  start() {
    if (this._running) return;
    this._running = true;
    this._lastTime = performance.now();
    if (!this._paused) {
      this._scheduleFrame();
    }
  }

  _scheduleFrame() {
    const tick = (now) => {
      this._rafId = null;
      if (!this._running || this._paused) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this._lastTime) / 1000));
      this._lastTime = now;
      this._animTime += dt;
      this.update(dt);
      this.render(this._animTime);
      this._rafId = requestAnimationFrame(tick);
    };
    this._rafId = requestAnimationFrame(tick);
  }

  stop() {
    this._running = false;
    if (this._rafId != null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
  }

  update(dt) {
    for (let i = 0; i < this.tubes.length; i++) {
      const a = this.tubeAnim[i];
      if (!a) continue;

      const isComplete = isTubeComplete(this.tubes[i], this.capacity);
      const wantLift =
        this.selectedIndex === i
          ? 1
          : this.hoverIndex === i && !this.pourAnim && !isComplete && this.tubes[i].length > 0
            ? 0.2
            : 0;
      a.lift += (wantLift - a.lift) * Math.min(1, dt * 16);

      if (a.shake > 0) a.shake = Math.max(0, a.shake - dt * 3.4);
      if (a.ripple > 0) a.ripple = Math.max(0, a.ripple - dt * 2.2);
      if (a.pulse > 0) a.pulse = Math.max(0, a.pulse - dt * 1.8);

      const isDone = isComplete && (!this.pourAnim || this.pourAnim.to !== i);
      const targetCork = isDone ? 1 : 0;
      if (targetCork > a.corkProgress) {
        a.corkProgress = Math.min(1, a.corkProgress + dt * 4.2);
      } else if (targetCork < a.corkProgress) {
        a.corkProgress = Math.max(0, a.corkProgress - dt * 6);
      }
    }

    if (this.pourAnim) {
      const p = this.pourAnim;
      p.elapsed += dt;
      if (!p.streamStarted && p.elapsed >= p.moveDuration) {
        p.streamStarted = true;
        if (this.tubeAnim[p.to]) this.tubeAnim[p.to].ripple = 1;
        if (typeof p.onStreamStart === 'function') p.onStreamStart();
      }
      if (p.streamStarted && p.elapsed < p.moveDuration + p.pourDuration) {
        if (this.tubeAnim[p.to]) this.tubeAnim[p.to].ripple = 0.85;
      }
      const total = p.moveDuration + p.pourDuration + p.returnDuration;
      if (p.elapsed >= total) {
        const commitCb = p.onCommit;
        const doneCb = p.resolve;
        if (typeof commitCb === 'function') commitCb();
        this.pourAnim = null;
        doneCb();
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life += dt;
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy += 260 * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
    }

    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const cf = this.confetti[i];
      cf.life += dt;
      if (cf.life >= cf.maxLife || cf.y > this.height + 40) {
        this.confetti.splice(i, 1);
        continue;
      }
      cf.x += cf.vx * dt + Math.sin(cf.life * 5 + i) * 18 * dt;
      cf.y += cf.vy * dt;
      cf.rot += cf.vrot * dt;
    }
  }

  _drawTubeLiquid(ctx, geom, colors, fillFractions, timeSec, ripple, seedOffset, tiltAngle = 0, hiddenBelow = 0) {
    if (colors.length === 0) return geom.innerBottom;

    const runs = mergeColorRuns(colors, fillFractions, hiddenBelow);
    if (runs.length === 0) return geom.innerBottom;

    const unitH = geom.innerH / this.capacity;

    ctx.save();
    clipFlaskInner(ctx, geom);

    if (Math.abs(tiltAngle) > 0.03) {
      const sinT = Math.sin(tiltAngle);
      const cosT = Math.cos(tiltAngle);
      const halfW = geom.innerW * 0.5;
      const topY = geom.top + geom.lipHeight * 0.55;
      const botArcCenterY = geom.innerBottom - halfW;

      const topCornersY = [
        -halfW * sinT + topY * cosT,
        halfW * sinT + topY * cosT,
      ];
      const bottomCenterWorldY = botArcCenterY * cosT;
      const bottomLowestWorldY = bottomCenterWorldY + halfW;
      const bottomHighestWorldY = bottomCenterWorldY - halfW;

      const worldMinY = Math.min(topCornersY[0], topCornersY[1], bottomHighestWorldY);
      const worldMaxY = Math.max(topCornersY[0], topCornersY[1], bottomLowestWorldY);
      const lipPourWorldY = Math.max(topCornersY[0], topCornersY[1]);

      const totalUnits = runs.reduce((acc, r) => acc + r.totalFrac, 0);
      const fillRatio = clamp(totalUnits / this.capacity, 0, 1);

      let freeSurfaceWorldY;
      if (ripple > 0.1) {
        const lipSpan = Math.max(8, worldMaxY - lipPourWorldY);
        freeSurfaceWorldY = worldMaxY - lipSpan;
      } else {
        const activeSpan = Math.max(12, worldMaxY - Math.min(lipPourWorldY, worldMinY + (worldMaxY - worldMinY) * 0.25));
        freeSurfaceWorldY = worldMaxY - activeSpan * Math.pow(fillRatio, 0.85);
      }
      const liquidHeight = Math.max(6, worldMaxY - freeSurfaceWorldY);

      ctx.save();
      ctx.rotate(-tiltAngle);

      const bandSpanW = geom.h * 2.4;
      const bandLeft = -bandSpanW * 0.5;

      let curBottom = worldMaxY + 12;
      for (let rIdx = 0; rIdx < runs.length; rIdx++) {
        const run = runs[rIdx];
        const share = run.totalFrac / totalUnits;
        const rawH = liquidHeight * share;
        const segH = rawH + (rIdx === 0 ? 12 : 0);
        const segTop = curBottom - segH;
        const colorDef = run.isMystery ? MYSTERY_COLOR : LIQUID_PALETTE[run.color % LIQUID_PALETTE.length];

        drawLiquidSegment(
          ctx,
          bandLeft,
          segTop - 0.6,
          bandSpanW,
          segH + 1.4,
          colorDef,
          {
            timeSec,
            seed: seedOffset * 31 + rIdx * 13 + run.color,
            showSymbol: !run.isMystery && this.showSymbols && rawH >= 16,
            isMystery: run.isMystery,
            units: 1,
          }
        );
        curBottom = segTop;
      }

      const topRun = runs[runs.length - 1];
      const topColorDef = topRun.isMystery ? MYSTERY_COLOR : LIQUID_PALETTE[topRun.color % LIQUID_PALETTE.length];
      drawLiquidMeniscus(ctx, 0, freeSurfaceWorldY, bandSpanW * 0.45, topColorDef, {
        ripple,
        timeSec,
      });

      ctx.restore();
      ctx.restore();
      return freeSurfaceWorldY;
    }

    let currentBottom = geom.innerBottom;
    for (let rIdx = 0; rIdx < runs.length; rIdx++) {
      const run = runs[rIdx];
      const segH = unitH * run.totalFrac;
      const segTop = currentBottom - segH;
      const colorDef = run.isMystery ? MYSTERY_COLOR : LIQUID_PALETTE[run.color % LIQUID_PALETTE.length];

      drawLiquidSegment(
        ctx,
        geom.innerLeft - 1,
        segTop - 0.5,
        geom.innerW + 2,
        segH + 1.5,
        colorDef,
        {
          timeSec,
          seed: seedOffset * 31 + rIdx * 13 + run.color,
          showSymbol: !run.isMystery && this.showSymbols && run.totalFrac > 0.45,
          isMystery: run.isMystery,
          units: run.totalFrac,
          isBottom: rIdx === 0,
          isTop: rIdx === runs.length - 1,
        }
      );

      currentBottom = segTop;
    }

    const topRun = runs[runs.length - 1];
    const topColorDef = topRun.isMystery ? MYSTERY_COLOR : LIQUID_PALETTE[topRun.color % LIQUID_PALETTE.length];
    drawLiquidMeniscus(ctx, geom.cx, currentBottom, geom.innerW, topColorDef, {
      ripple,
      timeSec,
    });

    ctx.restore();
    return currentBottom;
  }

  _clampRotatedPose(x, y, angle, w, h) {
    const absCos = Math.abs(Math.cos(angle));
    const absSin = Math.abs(Math.sin(angle));
    const boundHalfW = (w * 0.5) * absCos + (h * 0.5) * absSin;
    const boundHalfH = (w * 0.5) * absSin + (h * 0.5) * absCos;
    const marginX = 8;
    const minTopY = Math.max(8, this.topInset * 0.25);
    return {
      x: clamp(x, boundHalfW + marginX, this.width - boundHalfW - marginX),
      y: clamp(y, boundHalfH + minTopY, this.height - this.bottomInset - boundHalfH * 0.2),
    };
  }

  _computePourPose() {
    const p = this.pourAnim;
    const srcSlot = this.slots[p.from];
    const dstSlot = this.slots[p.to];
    if (!srcSlot || !dstSlot) return null;

    const srcLift = Math.min(24, srcSlot.h * 0.13);
    const startX = srcSlot.cx;
    const startY = srcSlot.cy - srcLift;

    const remainingAfter = Math.max(0, p.srcBefore.length - p.amount);
    const fillFracBefore = p.srcBefore.length / this.capacity;
    const fillFracAfter = remainingAfter / this.capacity;
    const baseTilt = p.tiltSign * clamp(0.96 + (1 - fillFracBefore) * 0.48, 0.96, 1.38);
    const endTilt = p.tiltSign * clamp(1.14 + (1 - fillFracAfter) * 0.36, 1.14, 1.48);

    // Position pouring spout directly above destination flask mouth!
    const spoutLocalX = p.tiltSign * (srcSlot.w * 0.44);
    const spoutLocalY = -srcSlot.h * 0.46;
    const desiredSpoutX = dstSlot.cx + p.side * (dstSlot.w * 0.08);
    const desiredSpoutY = dstSlot.cy - dstSlot.h * 0.5 - Math.max(12, dstSlot.w * 0.28);

    // Compute exact flask center for desired spout at `baseTilt`, then clamp full rotated bounding box inside viewport
    const cosB = Math.cos(baseTilt);
    const sinB = Math.sin(baseTilt);
    const rawPourX = desiredSpoutX - (spoutLocalX * cosB - spoutLocalY * sinB);
    const rawPourY = desiredSpoutY - (spoutLocalX * sinB + spoutLocalY * cosB);
    const clampedPour = this._clampRotatedPose(rawPourX, rawPourY, baseTilt, srcSlot.w, srcSlot.h);

    let curX = startX;
    let curY = startY;
    let angle = 0;
    let pourProgress = 0;
    let streamActive = false;

    if (p.elapsed < p.moveDuration) {
      const t = easeInOutCubic(p.elapsed / p.moveDuration);
      curX = lerp(startX, clampedPour.x, t);
      curY = lerp(startY, clampedPour.y, t) - Math.sin(t * Math.PI) * 14;
      // Continuous angle: reaches exact `baseTilt` at end of approach (0° jump!)
      angle = lerp(0, baseTilt, t);
    } else if (p.elapsed < p.moveDuration + p.pourDuration) {
      const t = (p.elapsed - p.moveDuration) / p.pourDuration;
      pourProgress = easeInOutCubic(t);
      angle = lerp(baseTilt, endTilt, easeOutCubic(t));
      // Keep the pouring lip anchored cleanly over the destination mouth as the flask tilts deeper!
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      curX = desiredSpoutX - (spoutLocalX * cosA - spoutLocalY * sinA);
      curY = desiredSpoutY - (spoutLocalX * sinA + spoutLocalY * cosA);
      const remainingNow = Math.max(0, p.srcBefore.length - p.amount * pourProgress);
      // Synchronize stream cutoff with remaining source liquid so stream NEVER draws from empty glass!
      streamActive = remainingNow > 0.04 && pourProgress < 0.96;
      const streamTaper = remainingNow < 0.22 ? clamp((remainingNow - 0.04) / 0.18, 0.25, 1) : 1;
      return {
        curX: this._clampRotatedPose(curX, curY, angle, srcSlot.w, srcSlot.h).x,
        curY: this._clampRotatedPose(curX, curY, angle, srcSlot.w, srcSlot.h).y,
        angle,
        pourProgress,
        streamActive,
        streamTaper,
        spoutX:
          this._clampRotatedPose(curX, curY, angle, srcSlot.w, srcSlot.h).x +
          spoutLocalX * Math.cos(angle) -
          spoutLocalY * Math.sin(angle),
        spoutY:
          this._clampRotatedPose(curX, curY, angle, srcSlot.w, srcSlot.h).y +
          spoutLocalX * Math.sin(angle) +
          spoutLocalY * Math.cos(angle),
        srcSlot,
        dstSlot,
      };
    } else {
      const t = easeInOutCubic((p.elapsed - p.moveDuration - p.pourDuration) / p.returnDuration);
      pourProgress = 1;
      angle = lerp(endTilt, 0, t);
      const cosE = Math.cos(endTilt);
      const sinE = Math.sin(endTilt);
      const endX = desiredSpoutX - (spoutLocalX * cosE - spoutLocalY * sinE);
      const endY = desiredSpoutY - (spoutLocalX * sinE + spoutLocalY * cosE);
      curX = lerp(endX, srcSlot.cx, t);
      curY = lerp(endY, srcSlot.cy, t) - Math.sin(t * Math.PI) * 12;
    }

    // Clamp entire rotated flask silhouette inside viewport on EVERY frame!
    const safePose = this._clampRotatedPose(curX, curY, angle, srcSlot.w, srcSlot.h);
    curX = safePose.x;
    curY = safePose.y;

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const spoutX = curX + spoutLocalX * cosA - spoutLocalY * sinA;
    const spoutY = curY + spoutLocalX * sinA + spoutLocalY * cosA;

    return {
      curX,
      curY,
      angle,
      pourProgress,
      streamActive,
      spoutX,
      spoutY,
      srcSlot,
      dstSlot,
    };
  }

  render(timeSec) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const theme = getThemeForLevel(this.levelNumber);
    drawBackground(ctx, this.width, this.height, timeSec, theme, this.shelfYs);

    const pourPose = this.pourAnim ? this._computePourPose() : null;

    for (let i = 0; i < this.slots.length; i++) {
      if (this.pourAnim && this.pourAnim.from === i) continue;
      if (this.pourAnim && this.pourAnim.to === i && pourPose) {
        this._renderTargetFlaskWithStream(ctx, i, pourPose, timeSec);
      } else {
        this._renderStaticFlask(ctx, i, timeSec);
      }
    }

    if (this.pourAnim && pourPose) {
      this._renderPouringFlask(ctx, pourPose, timeSec);
    }

    for (const pt of this.particles) {
      const alpha = clamp(1 - pt.life / pt.maxLife, 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.translate(pt.x, pt.y);
      if (pt.star) {
        const s = pt.size;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.32, -s * 0.32);
        ctx.lineTo(s, 0);
        ctx.lineTo(s * 0.32, s * 0.32);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.32, s * 0.32);
        ctx.lineTo(-s, 0);
        ctx.lineTo(-s * 0.32, -s * 0.32);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, pt.size * 0.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const cf of this.confetti) {
      const alpha = clamp(1 - Math.max(0, cf.life - cf.maxLife * 0.7) / (cf.maxLife * 0.3), 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(cf.x, cf.y);
      ctx.rotate(cf.rot);
      ctx.fillStyle = cf.color;
      ctx.fillRect(-cf.w / 2, -cf.h / 2, cf.w, cf.h);
      ctx.restore();
    }

    ctx.restore();
  }

  _buildFlaskState(idx, timeSec) {
    const anim = this.tubeAnim[idx] || { lift: 0, shake: 0, corkProgress: 0, ripple: 0, pulse: 0 };
    const isSealed = idx === this.sealedIndex;
    const rules =
      this.sealedIndex >= 0 || (this.filterTubeIndex >= 0 && this.filterColor >= 0)
        ? {
            sealedIndex: this.sealedIndex,
            filterTubeIndex: this.filterTubeIndex,
            filterColor: this.filterColor,
          }
        : null;
    const isCompleted = isTubeComplete(this.tubes[idx], this.capacity) && (!this.pourAnim || this.pourAnim.to !== idx);
    const isValidTarget =
      !this.pourAnim &&
      !isSealed &&
      this.selectedIndex !== -1 &&
      this.selectedIndex !== idx &&
      canPour(this.tubes, this.selectedIndex, idx, this.capacity, rules);

    return {
      anim,
      state: {
        selected: this.selectedIndex === idx,
        hovered: this.hoverIndex === idx,
        completed: isCompleted,
        sealed: isSealed,
        filterColor: idx === this.filterTubeIndex ? this.filterColor : -1,
        isEmpty: (this.tubes[idx]?.length || 0) === 0,
        showSymbols: this.showSymbols,
        isValidTarget,
        pulse: anim.pulse,
        capacity: this.capacity,
        timeSec,
      },
    };
  }

  _renderStaticFlask(ctx, idx, timeSec) {
    const slot = this.slots[idx];
    const { anim, state } = this._buildFlaskState(idx, timeSec);
    const liftPx = anim.lift * Math.min(24, slot.h * 0.13);
    const shakePx = anim.shake > 0 ? Math.sin(anim.shake * Math.PI * 6) * 7 * anim.shake : 0;

    const baseGeom = createFlaskGeometry(slot.cx + shakePx, slot.cy, slot.w, slot.h);
    drawFlaskShadow(ctx, baseGeom, anim.lift);

    const geom = createFlaskGeometry(slot.cx + shakePx, slot.cy - liftPx, slot.w, slot.h);
    drawFlaskBack(ctx, geom, state);
    const hiddenBelow = this.revealedFrom[idx] || 0;
    this._drawTubeLiquid(ctx, geom, this.tubes[idx], null, timeSec, anim.ripple, idx + 1, 0, hiddenBelow);
    drawFlaskFront(ctx, geom, state);

    if (anim.corkProgress > 0.01) {
      drawCork(ctx, geom, anim.corkProgress);
    }
  }

  _renderTargetFlaskWithStream(ctx, idx, pose, timeSec) {
    const p = this.pourAnim;
    const slot = this.slots[idx];
    const { anim, state } = this._buildFlaskState(idx, timeSec);

    const geom = createFlaskGeometry(slot.cx, slot.cy, slot.w, slot.h);
    drawFlaskShadow(ctx, geom, 0);
    drawFlaskBack(ctx, geom, state);

    const pourT = clamp((p.elapsed - p.moveDuration) / p.pourDuration, 0, 1);
    const addedUnits = p.amount * easeInOutCubic(pourT);
    const colors = p.dstBefore.slice();
    const fracs = colors.map(() => 1);
    const fullUnits = Math.floor(addedUnits);
    const partial = addedUnits - fullUnits;
    for (let k = 0; k < fullUnits; k++) {
      colors.push(p.color);
      fracs.push(1);
    }
    if (partial > 0.01) {
      colors.push(p.color);
      fracs.push(partial);
    }

    const hiddenBelowDst = this.revealedFrom[idx] || 0;
    const surfaceY = this._drawTubeLiquid(ctx, geom, colors, fracs, timeSec, anim.ripple, idx + 1, 0, hiddenBelowDst);

    // Split pour stream cleanly at destination opening:
    // 1) Upper external segment above the flask rim
    // 2) Lower internal segment clipped strictly to the destination cavity (behind front glass!)
    if (pose.streamActive) {
      const colorDef = LIQUID_PALETTE[p.color % LIQUID_PALETTE.length];
      const streamThick = Math.max(3, slot.w * 0.13 * (pose.streamTaper ?? 1));
      const lipY = geom.top + geom.lipHeight * 0.55;

      // External arc above destination lip
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, this.width, lipY + 2);
      ctx.clip();
      drawPourStream(ctx, pose.spoutX, pose.spoutY, slot.cx, surfaceY, colorDef, streamThick, timeSec);
      ctx.restore();

      // Internal falling stream + splash droplets clipped cleanly inside destination glass cavity
      ctx.save();
      clipFlaskInner(ctx, geom);
      drawPourStream(ctx, pose.spoutX, pose.spoutY, slot.cx, surfaceY, colorDef, streamThick, timeSec);
      ctx.restore();
    }

    drawFlaskFront(ctx, geom, state);
  }

  _renderPouringFlask(ctx, pose, timeSec) {
    const p = this.pourAnim;
    const { curX, curY, angle, pourProgress, streamActive, srcSlot } = pose;

    // Keep visible thin film while stream is still tapering, then clear cleanly once stream stops
    const totalBefore = p.srcBefore.length;
    const rawRem = Math.max(0, totalBefore - p.amount * pourProgress);
    const remainingTotal = streamActive ? Math.max(0.05, rawRem) : rawRem;
    const keepColors = [];
    const keepFracs = [];
    for (let k = 0; k < totalBefore; k++) {
      const remForThis = clamp(remainingTotal - k, 0, 1);
      if (remForThis > 0.01) {
        keepColors.push(p.srcBefore[k]);
        keepFracs.push(remForThis);
      }
    }

    ctx.save();
    ctx.translate(curX, curY);
    ctx.rotate(angle);
    const localGeom = createFlaskGeometry(0, 0, srcSlot.w, srcSlot.h);
    drawFlaskBack(ctx, localGeom, { selected: true, timeSec });
    const hiddenBelowSrc = this.revealedFrom[p.from] || 0;
    this._drawTubeLiquid(ctx, localGeom, keepColors, keepFracs, timeSec, streamActive ? 0.65 : 0, p.from + 1, angle, hiddenBelowSrc);
    drawFlaskFront(ctx, localGeom, { selected: true, capacity: this.capacity, timeSec });
    ctx.restore();
  }
}
