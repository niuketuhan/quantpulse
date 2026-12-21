import { CHART_PALETTES, formatReturnPct, niceTickStep } from './themePalettes.js';

/**
 * Linked Strategy Return (%) vs. Buy-and-Hold Benchmark (%) + Underwater Drawdown Canvas
 * - Y-axis displays Return (%) instead of raw currency for direct strategy comparison
 * - Supports 'cumulative' (since inception) & 'viewport' (rebased to 0.0% at left edge) modes
 * - Full pointer drag-pan, wheel zoom, and crosshair sync with KLineChart
 */
export class EquityChart {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.callbacks = callbacks;

    this.equity = null;
    this.benchmark = null;
    this.drawdown = null;

    this.initialCapital = 100000;
    this.returnMode = 'cumulative'; // 'cumulative' | 'viewport'
    this.showDrawdown = true;
    this.oosSplitIdx = -1;

    this.viewStart = 0;
    this.viewEnd = 200;
    this.hoverIdx = -1;
    this.theme = 'dark';

    this.isDragging = false;
    this.lastDragX = 0;

    this.width = 800;
    this.height = 180;
    this.pad = { top: 10, right: 74, bottom: 12, left: 10 };
    this._rafScheduled = false;

    this._bindEvents();
    this.resize();
  }

  _bindEvents() {
    this.canvas.style.cursor = 'crosshair';

    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.equity) return;
        e.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const plotW = Math.max(1, this.width - this.pad.left - this.pad.right);
        const anchorRatio = Math.max(0, Math.min(1, (x - this.pad.left) / plotW));
        const zoomFactor = e.deltaY > 0 ? 1.16 : 0.86;
        this.callbacks.onWheel?.(anchorRatio, zoomFactor);
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.equity) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const rect = this.canvas.getBoundingClientRect();
      this.isDragging = true;
      this.lastDragX = e.clientX - rect.left;
      this.canvas.style.cursor = 'grabbing';
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.equity) return;
      const rect = this.canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const plotW = Math.max(1, this.width - this.pad.left - this.pad.right);

      if (this.isDragging) {
        const span = Math.max(1, this.viewEnd - this.viewStart);
        const deltaBars = -((x - this.lastDragX) / plotW) * span;
        this.lastDragX = x;
        this.callbacks.onPan?.(deltaBars);
        return;
      }

      if (x < this.pad.left || x > this.width - this.pad.right) return;
      const ratio = (x - this.pad.left) / plotW;
      const rawIdx = Math.floor(this.viewStart + ratio * (this.viewEnd - this.viewStart));
      const idx = Math.max(0, Math.min(this.equity.length - 1, rawIdx));
      if (idx !== this.hoverIdx) {
        this.hoverIdx = idx;
        this.callbacks.onHover?.(idx);
        this.scheduleRender();
      }
    });

    const endDrag = (e) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      this.canvas.style.cursor = 'crosshair';
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener('pointerleave', () => {
      if (this.isDragging) return;
      this.hoverIdx = -1;
      this.callbacks.onHover?.(-1);
      this.scheduleRender();
    });
  }

  setTheme(theme) {
    this.theme = theme === 'silver' ? 'silver' : 'dark';
    this.scheduleRender();
  }

  setReturnMode(mode) {
    this.returnMode = mode === 'viewport' ? 'viewport' : 'cumulative';
    this.scheduleRender();
  }

  setShowDrawdown(visible) {
    this.showDrawdown = Boolean(visible);
    this.scheduleRender();
  }

  setOosSplitIndex(idx) {
    const next = Number.isInteger(idx) && idx > 0 ? idx : -1;
    if (this.oosSplitIdx === next) return;
    this.oosSplitIdx = next;
    this.scheduleRender();
  }

  setData({ equity, benchmark, drawdown, initialCapital = 100000 }) {
    this.equity = equity || null;
    this.benchmark = benchmark || null;
    this.drawdown = drawdown || null;
    this.initialCapital = Math.max(1, initialCapital);
    this.scheduleRender();
  }

  setViewport(start, end) {
    this.viewStart = start;
    this.viewEnd = end;
    this.scheduleRender();
  }

  setHover(idx) {
    if (this.hoverIdx === idx) return;
    this.hoverIdx = idx;
    this.scheduleRender();
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.floor(rect.width);
    this.height = Math.floor(rect.height);
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.scheduleRender();
  }

  scheduleRender() {
    if (this._rafScheduled) return;
    this._rafScheduled = true;
    requestAnimationFrame(() => {
      this._rafScheduled = false;
      this.render();
    });
  }

  render() {
    const ctx = this.ctx;
    const pal = CHART_PALETTES[this.theme];
    const w = this.width;
    const h = this.height;

    ctx.fillStyle = pal.bgAlt;
    ctx.fillRect(0, 0, w, h);

    if (!this.equity || this.equity.length === 0) return;

    const n = this.equity.length;
    const plotL = this.pad.left;
    const plotR = w - this.pad.right;
    const plotT = this.pad.top;
    const plotB = h - this.pad.bottom;
    const plotW = Math.max(1, plotR - plotL);
    const plotH = Math.max(1, plotB - plotT);

    const span = Math.max(1, this.viewEnd - this.viewStart);
    const startIdx = Math.max(0, Math.floor(this.viewStart));
    const endIdx = Math.min(n - 1, Math.ceil(this.viewEnd));
    const step = Math.max(1, Math.floor((endIdx - startIdx) / plotW));

    const eqBase =
      this.returnMode === 'viewport'
        ? Math.max(this.equity[startIdx], 1e-6)
        : this.initialCapital;
    const benchBase =
      this.benchmark && this.returnMode === 'viewport'
        ? Math.max(this.benchmark[startIdx], 1e-6)
        : this.initialCapital;

    const eqRetAt = (i) => ((this.equity[i] - eqBase) / eqBase) * 100;
    const benchRetAt = (i) =>
      this.benchmark ? ((this.benchmark[i] - benchBase) / benchBase) * 100 : eqRetAt(i);

    let minRet = Infinity;
    let maxRet = -Infinity;
    let minDD = 0;

    for (let i = startIdx; i <= endIdx; i += step) {
      const er = eqRetAt(i);
      const br = benchRetAt(i);
      if (er < minRet) minRet = er;
      if (er > maxRet) maxRet = er;
      if (br < minRet) minRet = br;
      if (br > maxRet) maxRet = br;
      if (this.drawdown && this.drawdown[i] < minDD) minDD = this.drawdown[i];
    }
    // Always include final visible bar
    const erLast = eqRetAt(endIdx);
    const brLast = benchRetAt(endIdx);
    if (erLast < minRet) minRet = erLast;
    if (erLast > maxRet) maxRet = erLast;
    if (brLast < minRet) minRet = brLast;
    if (brLast > maxRet) maxRet = brLast;

    if (!Number.isFinite(minRet) || !Number.isFinite(maxRet)) {
      minRet = -10;
      maxRet = 10;
    }
    if (maxRet - minRet < 2) {
      const mid = (maxRet + minRet) * 0.5;
      minRet = mid - 1.5;
      maxRet = mid + 1.5;
    }

    const padVal = (maxRet - minRet) * 0.15;
    minRet -= padVal;
    maxRet += padVal;

    const retToY = (r) => plotT + ((maxRet - r) / (maxRet - minRet)) * plotH;
    const idxToX = (i) => plotL + ((i - this.viewStart + 0.5) / span) * plotW;

    // Horizontal grid & % axis
    const tickCount = Math.max(3, Math.floor(plotH / 40));
    const tickStep = niceTickStep(maxRet - minRet, tickCount);
    const firstTick = Math.ceil(minRet / tickStep) * tickStep;
    ctx.font = '10px "JetBrains Mono", Consolas, monospace';
    ctx.textBaseline = 'middle';

    for (let v = firstTick; v <= maxRet; v += tickStep) {
      const y = Math.round(retToY(v)) + 0.5;
      if (y < plotT + 6 || y > plotB - 6) continue;
      const isZero = Math.abs(v) < tickStep * 0.12;
      ctx.save();
      ctx.strokeStyle = isZero ? pal.axisLine : pal.grid;
      ctx.lineWidth = 1;
      if (isZero) ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(plotL, y);
      ctx.lineTo(plotR, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = isZero ? pal.labelBright : pal.axisText;
      ctx.textAlign = 'left';
      const label = Math.abs(v) < 0.05 ? '0.0%' : formatReturnPct(v, tickStep < 1 ? 1 : 1);
      ctx.fillText(label, plotR + 8, y);
    }

    // Ensure 0.0% baseline is drawn even if grid ticks skipped 0
    if (minRet < 0 && maxRet > 0) {
      const y0 = Math.round(retToY(0)) + 0.5;
      if (y0 >= plotT + 4 && y0 <= plotB - 4) {
        ctx.save();
        ctx.strokeStyle = pal.axisLine;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(plotL, y0);
        ctx.lineTo(plotR, y0);
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.strokeStyle = pal.axisLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotR + 0.5, 0);
    ctx.lineTo(plotR + 0.5, h);
    ctx.stroke();

    // Clip curves to plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotL, plotT, plotW, plotH);
    ctx.clip();

    // 0. OOS Split Shading & Divider
    if (this.oosSplitIdx > 0 && this.oosSplitIdx < n) {
      const sx = idxToX(this.oosSplitIdx);
      if (sx < plotR) {
        const shadeX = Math.max(plotL, sx);
        ctx.fillStyle = this.theme === 'silver' ? 'rgba(2, 132, 199, 0.045)' : 'rgba(56, 189, 248, 0.04)';
        ctx.fillRect(shadeX, plotT, plotR - shadeX, plotH);
      }
      if (sx >= plotL && sx <= plotR) {
        ctx.save();
        ctx.strokeStyle = pal.equityLine;
        ctx.globalAlpha = 0.72;
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(Math.round(sx) + 0.5, plotT);
        ctx.lineTo(Math.round(sx) + 0.5, plotB);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 1. Underwater Drawdown Area (compact top 22% so strategy curve stays centered)
    if (this.showDrawdown && this.drawdown && minDD < -0.5) {
      const ddScale = Math.max(20, Math.abs(minDD));
      const ddMaxH = plotH * 0.22;
      ctx.beginPath();
      let lastDrawIdx = startIdx;
      for (let i = startIdx; i <= endIdx; i += step) {
        const x = idxToX(i);
        const y = plotT + (Math.abs(this.drawdown[i]) / ddScale) * ddMaxH;
        if (i === startIdx) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        lastDrawIdx = i;
      }
      if (lastDrawIdx < endIdx) {
        ctx.lineTo(idxToX(endIdx), plotT + (Math.abs(this.drawdown[endIdx]) / ddScale) * ddMaxH);
      }
      ctx.strokeStyle = pal.ddLine;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.lineTo(idxToX(endIdx), plotT);
      ctx.lineTo(idxToX(startIdx), plotT);
      ctx.closePath();
      ctx.fillStyle = pal.ddFill;
      ctx.fill();
    }

    // 2. Benchmark Curve (%)
    if (this.benchmark) {
      ctx.save();
      ctx.strokeStyle = pal.benchLine;
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let lastBenchIdx = startIdx;
      for (let i = startIdx; i <= endIdx; i += step) {
        const x = idxToX(i);
        const y = retToY(benchRetAt(i));
        if (i === startIdx) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
        lastBenchIdx = i;
      }
      if (lastBenchIdx < endIdx) {
        ctx.lineTo(idxToX(endIdx), retToY(benchRetAt(endIdx)));
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Strategy Return Curve (%) + Gradient Fill
    const grad = ctx.createLinearGradient(0, plotT, 0, plotB);
    grad.addColorStop(0, pal.equityFillTop);
    grad.addColorStop(1, pal.equityFillBot);

    ctx.beginPath();
    let firstX = idxToX(startIdx);
    let lastX = firstX;
    let lastEqIdx = startIdx;
    for (let i = startIdx; i <= endIdx; i += step) {
      const x = idxToX(i);
      const y = retToY(eqRetAt(i));
      if (i === startIdx) {
        ctx.moveTo(x, y);
        firstX = x;
      } else {
        ctx.lineTo(x, y);
      }
      lastX = x;
      lastEqIdx = i;
    }
    if (lastEqIdx < endIdx) {
      lastX = idxToX(endIdx);
      ctx.lineTo(lastX, retToY(eqRetAt(endIdx)));
    }
    ctx.strokeStyle = pal.equityLine;
    ctx.lineWidth = 1.85;
    ctx.stroke();

    ctx.lineTo(lastX, plotB);
    ctx.lineTo(firstX, plotB);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Crosshair vertical sync
    const activeIdx = this.hoverIdx >= 0 && this.hoverIdx < n ? this.hoverIdx : endIdx;
    const activeRet = eqRetAt(activeIdx);
    const activeBenchRet = benchRetAt(activeIdx);
    const activeDD = this.drawdown ? this.drawdown[activeIdx] : 0;

    if (this.hoverIdx >= 0 && this.hoverIdx < n) {
      const cx = Math.round(idxToX(this.hoverIdx)) + 0.5;
      ctx.strokeStyle = pal.crosshair;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(cx, plotT);
      ctx.lineTo(cx, plotB);
      ctx.stroke();
      ctx.setLineDash([]);

      const cy = retToY(activeRet);
      ctx.fillStyle = pal.equityLine;
      ctx.beginPath();
      ctx.arc(cx, cy, 3.8, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Right Y-axis current/hover Strategy Return (%) pill
    const pillY = Math.max(plotT + 9, Math.min(plotB - 9, retToY(activeRet)));
    ctx.fillStyle = pal.equityLine;
    ctx.fillRect(plotR + 1, pillY - 9, this.pad.right - 3, 18);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 10px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(formatReturnPct(activeRet, 1), plotR + 7, pillY + 0.5);

    this.callbacks.onReadout?.({
      strategyRet: activeRet,
      benchRet: activeBenchRet,
      drawdown: activeDD,
      equity: this.equity[activeIdx],
      mode: this.returnMode,
    });
  }
}
