import {
  CHART_PALETTES,
  formatPrice,
  formatTimestamp,
  niceTickStep,
} from './themePalettes.js';

/**
 * Custom Native Canvas 2D High-Performance K-Line Engine
 * Designed for 20,000+ bars at 60fps without heavy charting libraries:
 *  - Strict Viewport Culling: iterates only [startIdx, endIdx] visible on screen
 *  - Adaptive LOD: switches from full candlesticks to high-speed OHLC bars when zoomed out > 600 bars
 *  - Mouse-anchored smooth wheel zoom & pointer drag pan
 *  - Synchronized crosshair + viewport callback for linked Equity/Drawdown sub-chart
 *  - Indicator overlays (EMA / Bollinger) & crisp BUY/SELL trade markers
 */
export class KLineChart {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.callbacks = callbacks;

    this.dataset = null;
    this.overlays = [];
    this.extraSeries = null;
    this.trades = [];
    this.tradeMap = new Map(); // barIndex -> trade[]
    this.oosSplitIdx = -1;

    this.theme = 'dark';
    this.width = 800;
    this.height = 420;
    this.dpr = 1;
    this.pad = { top: 14, right: 74, bottom: 26, left: 10 };

    // Offscreen static layer cache (candles, grid, overlays, markers)
    this.staticCanvas = document.createElement('canvas');
    this.staticCtx = this.staticCanvas.getContext('2d', { alpha: false });
    this._staticDirty = true;
    this._cachedBounds = null;

    // Viewport in floating bar-index coordinates [viewStart, viewEnd]
    this.viewStart = 0;
    this.viewEnd = 160;
    this.minVisibleBars = 24;

    // Interaction state
    this.isDragging = false;
    this.dragStartX = 0;
    this.dragStartViewStart = 0;
    this.dragStartViewEnd = 0;
    this.activePointers = new Map();
    this.pinchStartDist = 0;
    this.hoverX = null;
    this.hoverY = null;
    this.hoverIdx = -1;

    // Render scheduling & telemetry
    this._rafScheduled = false;
    this.lastRenderMs = 0;

    this.canvas.style.cursor = 'crosshair';
    this._bindEvents();
    this.resize();
  }

  _bindEvents() {
    const getLocalPos = (e) => {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    };

    // Wheel Zoom anchored around cursor X
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        if (!this.dataset) return;
        e.preventDefault();
        const { x } = getLocalPos(e);
        const plotW = Math.max(1, this.width - this.pad.left - this.pad.right);
        const anchorRatio = Math.max(0, Math.min(1, (x - this.pad.left) / plotW));

        const zoomFactor = e.deltaY > 0 ? 1.16 : 0.86;
        this.zoomAround(anchorRatio, zoomFactor);
      },
      { passive: false }
    );

    // Drag Pan & Mobile Pinch-to-Zoom
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!this.dataset) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const pos = getLocalPos(e);
      this.activePointers.set(e.pointerId, pos);
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore if unsupported
      }

      if (this.activePointers.size === 1) {
        this.isDragging = true;
        this.dragStartX = pos.x;
        this.dragStartViewStart = this.viewStart;
        this.dragStartViewEnd = this.viewEnd;
        this.canvas.style.cursor = 'grabbing';
      } else if (this.activePointers.size === 2) {
        this.isDragging = false;
        const pts = Array.from(this.activePointers.values());
        this.pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.dataset) return;
      const pos = getLocalPos(e);
      const { x, y } = pos;
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, pos);
      }

      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.pinchStartDist > 4 && dist > 4) {
          const factor = this.pinchStartDist / dist;
          const midX = (pts[0].x + pts[1].x) * 0.5;
          const plotW = Math.max(1, this.width - this.pad.left - this.pad.right);
          const anchorRatio = Math.max(0, Math.min(1, (midX - this.pad.left) / plotW));
          this.zoomAround(anchorRatio, factor);
        }
        this.pinchStartDist = dist;
        return;
      }

      this.hoverX = x;
      this.hoverY = y;

      if (this.isDragging) {
        const plotW = Math.max(1, this.width - this.pad.left - this.pad.right);
        const span = this.dragStartViewEnd - this.dragStartViewStart;
        const deltaBars = -((x - this.dragStartX) / plotW) * span;
        this._setViewport(this.dragStartViewStart + deltaBars, this.dragStartViewEnd + deltaBars);
      } else {
        this._updateHoverIndex(x);
      }
      this.scheduleRender();
    });

    const endDrag = (e) => {
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.pinchStartDist = 0;
      }
      if (this.activePointers.size === 1) {
        const remaining = Array.from(this.activePointers.values())[0];
        this.isDragging = true;
        this.dragStartX = remaining.x;
        this.dragStartViewStart = this.viewStart;
        this.dragStartViewEnd = this.viewEnd;
      } else if (this.isDragging) {
        this.isDragging = false;
        this.canvas.style.cursor = 'crosshair';
      }
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if pointer already released
      }
    };
    this.canvas.addEventListener('pointerup', endDrag);
    this.canvas.addEventListener('pointercancel', endDrag);

    this.canvas.addEventListener('pointerleave', () => {
      this.hoverX = null;
      this.hoverY = null;
      this.hoverIdx = -1;
      this.callbacks.onHover?.(-1);
      this.scheduleRender();
    });

    // Double-click resets view to latest 220 bars
    this.canvas.addEventListener('dblclick', () => {
      if (!this.dataset) return;
      this.resetView();
    });
  }

  setTheme(theme) {
    this.theme = theme === 'silver' ? 'silver' : 'dark';
    this._staticDirty = true;
    this.scheduleRender();
  }

  setOosSplitIndex(idx) {
    const next = Number.isInteger(idx) && idx > 0 ? idx : -1;
    if (this.oosSplitIdx === next) return;
    this.oosSplitIdx = next;
    this._staticDirty = true;
    this.scheduleRender();
  }

  setDataset(dataset, resetViewport = true) {
    this.dataset = dataset;
    this.hoverIdx = -1;
    this.hoverX = null;
    this.hoverY = null;
    this._staticDirty = true;
    if (resetViewport && dataset) {
      this.resetView();
    } else {
      this.scheduleRender();
    }
  }

  setBacktestResult(result) {
    this.overlays = result?.overlays || [];
    this.extraSeries = result?.extraSeries || null;
    this.trades = result?.trades || [];
    this.tradeMap.clear();
    for (const tr of this.trades) {
      const list = this.tradeMap.get(tr.index);
      if (list) list.push(tr);
      else this.tradeMap.set(tr.index, [tr]);
    }
    this._staticDirty = true;
    this.scheduleRender();
  }

  setExternalHover(idx) {
    if (this.hoverIdx === idx) return;
    this.hoverIdx = idx;
    this.hoverX = idx >= 0 ? this._indexToX(idx) : null;
    this.hoverY = null;
    this.scheduleRender();
  }

  resetView(barsToShow = 220) {
    if (!this.dataset) return;
    const n = this.dataset.length;
    const count = Math.min(n, barsToShow);
    this._setViewport(Math.max(0, n - count), n + Math.max(2, count * 0.03));
  }

  fitAll() {
    if (!this.dataset) return;
    this._setViewport(0, this.dataset.length);
  }

  panBy(deltaBars) {
    if (!this.dataset) return;
    this._setViewport(this.viewStart + deltaBars, this.viewEnd + deltaBars);
  }

  focusBar(index, barsToShow = 180) {
    if (!this.dataset) return;
    const n = this.dataset.length;
    const idx = Math.max(0, Math.min(n - 1, index));
    const span = Math.min(n, Math.max(this.minVisibleBars, barsToShow));
    const start = idx - span * 0.5;
    this._setViewport(start, start + span);
    this.hoverIdx = idx;
    this.hoverX = this._indexToX(idx);
    this.hoverY = null;
    this.callbacks.onHover?.(idx);
    this.scheduleRender();
  }

  getBarSnapshot(idx) {
    if (!this.dataset || this.dataset.length === 0) return null;
    const n = this.dataset.length;
    const i = idx >= 0 && idx < n ? idx : n - 1;
    const o = this.dataset.open[i];
    const c = this.dataset.close[i];
    const changePct = o > 0 ? ((c - o) / o) * 100 : 0;
    const overlays = this.overlays.map((ov) => ({
      name: ov.name,
      role: ov.role,
      value: ov.values ? ov.values[i] : NaN,
    }));
    const extra =
      this.extraSeries && this.extraSeries.values
        ? { name: this.extraSeries.name, value: this.extraSeries.values[i] }
        : null;
    return {
      index: i,
      time: this.dataset.time[i],
      open: o,
      high: this.dataset.high[i],
      low: this.dataset.low[i],
      close: c,
      volume: this.dataset.volume[i],
      changePct,
      trades: this.tradeMap.get(i) || [],
      overlays,
      extra,
    };
  }

  zoomAround(anchorRatio, factor) {
    if (!this.dataset) return;
    const n = this.dataset.length;
    const curSpan = this.viewEnd - this.viewStart;
    const maxSpan = n * 1.05;
    const nextSpan = Math.max(this.minVisibleBars, Math.min(maxSpan, curSpan * factor));
    const anchorIdx = this.viewStart + anchorRatio * curSpan;
    const nextStart = anchorIdx - anchorRatio * nextSpan;
    const nextEnd = nextStart + nextSpan;
    this._setViewport(nextStart, nextEnd);
  }

  _setViewport(start, end) {
    if (!this.dataset) return;
    const n = this.dataset.length;
    const span = Math.max(this.minVisibleBars, Math.min(n * 1.05, end - start));
    const minStart = -span * 0.05;
    const maxEnd = n + span * 0.08;

    let s = start;
    let e = s + span;
    if (s < minStart) {
      s = minStart;
      e = s + span;
    }
    if (e > maxEnd) {
      e = maxEnd;
      s = Math.max(minStart, e - span);
    }

    this.viewStart = s;
    this.viewEnd = e;
    this._staticDirty = true;
    this.callbacks.onViewportChange?.(s, e);
    this.scheduleRender();
  }

  _indexToX(idx) {
    const plotW = Math.max(1, this.width - this.pad.left - this.pad.right);
    const span = Math.max(1, this.viewEnd - this.viewStart);
    return this.pad.left + ((idx - this.viewStart + 0.5) / span) * plotW;
  }

  _updateHoverIndex(x) {
    if (!this.dataset) return;
    const plotW = Math.max(1, this.width - this.pad.left - this.pad.right);
    if (x < this.pad.left || x > this.width - this.pad.right) {
      if (this.hoverIdx !== -1) {
        this.hoverIdx = -1;
        this.callbacks.onHover?.(-1);
      }
      return;
    }
    const ratio = (x - this.pad.left) / plotW;
    const rawIdx = Math.floor(this.viewStart + ratio * (this.viewEnd - this.viewStart));
    const clamped = Math.max(0, Math.min(this.dataset.length - 1, rawIdx));
    if (clamped !== this.hoverIdx) {
      this.hoverIdx = clamped;
      this.callbacks.onHover?.(clamped);
    }
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.width = Math.floor(rect.width);
    this.height = Math.floor(rect.height);
    const pw = Math.floor(this.width * dpr);
    const ph = Math.floor(this.height * dpr);
    this.canvas.width = pw;
    this.canvas.height = ph;
    this.staticCanvas.width = pw;
    this.staticCanvas.height = ph;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.staticCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._staticDirty = true;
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

  _renderStaticLayer() {
    const ctx = this.staticCtx;
    const pal = CHART_PALETTES[this.theme];
    const w = this.width;
    const h = this.height;

    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    if (!this.dataset || this.dataset.length === 0) {
      this._cachedBounds = null;
      return;
    }

    const { time, open, high, low, close, volume, length: n } = this.dataset;
    const plotL = this.pad.left;
    const plotR = w - this.pad.right;
    const plotT = this.pad.top;
    const plotB = h - this.pad.bottom;
    const plotW = Math.max(1, plotR - plotL);
    const plotH = Math.max(1, plotB - plotT);

    // Split vertical space: top 80% price, bottom 18% volume
    const priceH = plotH * 0.80;
    const volTop = plotT + plotH * 0.82;
    const volH = plotB - volTop;

    // 1. Viewport Culling — only inspect visible slice [startIdx, endIdx]
    const span = Math.max(1, this.viewEnd - this.viewStart);
    const startIdx = Math.max(0, Math.floor(this.viewStart) - 1);
    const endIdx = Math.min(n - 1, Math.ceil(this.viewEnd) + 1);
    const visibleCount = Math.max(1, endIdx - startIdx + 1);

    // Compute visible Min/Max Price & Max Volume
    let minP = Infinity;
    let maxP = -Infinity;
    let maxVol = 1;

    for (let i = startIdx; i <= endIdx; i++) {
      const lo = low[i];
      const hi = high[i];
      const v = volume[i];
      if (lo < minP) minP = lo;
      if (hi > maxP) maxP = hi;
      if (v > maxVol) maxVol = v;
    }

    // Include visible overlay bounds so Bollinger / Grid lines never clip
    for (const ov of this.overlays) {
      const arr = ov.values;
      if (!arr) continue;
      const step = visibleCount > 1200 ? Math.ceil(visibleCount / 600) : 1;
      for (let i = startIdx; i <= endIdx; i += step) {
        const val = arr[i];
        if (!Number.isNaN(val)) {
          if (val < minP) minP = val;
          if (val > maxP) maxP = val;
        }
      }
    }

    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
      minP = 0;
      maxP = 100;
    }
    const padP = (maxP - minP) * 0.08;
    minP -= padP;
    maxP += padP;
    const priceRange = maxP - minP;

    const priceToY = (p) => plotT + ((maxP - p) / priceRange) * priceH;
    const idxToX = (i) => plotL + ((i - this.viewStart + 0.5) / span) * plotW;

    // 2. Horizontal Price Grid & Right Price Axis
    const pStep = niceTickStep(priceRange, Math.max(4, Math.floor(priceH / 52)));
    const firstTick = Math.ceil(minP / pStep) * pStep;

    ctx.font = '10.5px "JetBrains Mono", Consolas, monospace';
    ctx.textBaseline = 'middle';

    for (let p = firstTick; p <= maxP; p += pStep) {
      const y = Math.round(priceToY(p)) + 0.5;
      if (y < plotT + 6 || y > plotT + priceH - 4) continue;

      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(plotL, y);
      ctx.lineTo(plotR, y);
      ctx.stroke();

      ctx.fillStyle = pal.axisText;
      ctx.textAlign = 'left';
      ctx.fillText(formatPrice(p), plotR + 8, y);
    }

    // 3. Vertical Time Grid & Bottom Time Axis
    const isDaily = (this.dataset.stepSec || 3600) >= 86400;
    const labelStride = Math.max(1, Math.ceil((span * 96) / plotW));
    const firstTimeIdx = Math.ceil(startIdx / labelStride) * labelStride;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';

    for (let i = firstTimeIdx; i <= endIdx; i += labelStride) {
      const x = Math.round(idxToX(i)) + 0.5;
      if (x < plotL + 36 || x > plotR - 36) continue;

      ctx.strokeStyle = pal.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, plotT);
      ctx.lineTo(x, plotB);
      ctx.stroke();

      ctx.fillStyle = pal.axisText;
      ctx.fillText(formatTimestamp(time[i], true, isDaily), x, plotB + 6);
    }

    // Axis separator lines
    ctx.strokeStyle = pal.axisLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(plotR + 0.5, plotT);
    ctx.lineTo(plotR + 0.5, plotB);
    ctx.moveTo(plotL, plotB + 0.5);
    ctx.lineTo(plotR, plotB + 0.5);
    ctx.stroke();

    // Clip drawing region to plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(plotL, plotT, plotW, plotH);
    ctx.clip();

    // OOS Split Shading & Divider (if 70/30 out-of-sample split is enabled)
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

        ctx.fillStyle = pal.equityLine;
        ctx.font = '600 9.5px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText('OOS 样本外', Math.min(plotR - 64, sx + 5), plotT + 4);
      }
    }

    // 4. Volume Histogram & Candlesticks (with LOD Path2D batching for 20,000-bar zoom-out)
    const pxPerBar = plotW / span;
    const barW = Math.max(1, Math.min(18, pxPerBar * 0.72));
    const isLod = pxPerBar < 1.35;

    if (isLod) {
      const pixelBuckets = Math.ceil(plotW);
      const upPath = new Path2D();
      const downPath = new Path2D();
      const upVolPath = new Path2D();
      const downVolPath = new Path2D();

      for (let px = 0; px < pixelBuckets; px++) {
        const bStart = Math.max(startIdx, Math.floor(this.viewStart + (px / plotW) * span));
        const bEnd = Math.min(endIdx, Math.floor(this.viewStart + ((px + 1) / plotW) * span));
        if (bStart > bEnd) continue;

        let bHigh = -Infinity;
        let bLow = Infinity;
        let bVol = 0;
        for (let i = bStart; i <= bEnd; i++) {
          if (high[i] > bHigh) bHigh = high[i];
          if (low[i] < bLow) bLow = low[i];
          if (volume[i] > bVol) bVol = volume[i];
        }
        const isUp = close[bEnd] >= open[bStart];
        const x = plotL + px + 0.5;

        const vh = (bVol / maxVol) * volH;
        if (vh >= 0.5) {
          (isUp ? upVolPath : downVolPath).rect(x, plotB - vh, 1, vh);
        }

        const targetPath = isUp ? upPath : downPath;
        targetPath.moveTo(x, priceToY(bHigh));
        targetPath.lineTo(x, priceToY(bLow));
      }

      ctx.fillStyle = pal.upVol;
      ctx.fill(upVolPath);
      ctx.fillStyle = pal.downVol;
      ctx.fill(downVolPath);

      ctx.lineWidth = 1;
      ctx.strokeStyle = pal.up;
      ctx.stroke(upPath);
      ctx.strokeStyle = pal.down;
      ctx.stroke(downPath);
    } else {
      // Standard Candlestick Mode
      const halfW = barW * 0.5;
      for (let i = startIdx; i <= endIdx; i++) {
        const x = idxToX(i);
        const o = open[i];
        const c = close[i];
        const isUp = c >= o;

        const vh = (volume[i] / maxVol) * volH;
        ctx.fillStyle = isUp ? pal.upVol : pal.downVol;
        ctx.fillRect(x - halfW, plotB - vh, barW, vh);

        const yHigh = priceToY(high[i]);
        const yLow = priceToY(low[i]);
        const yOpen = priceToY(o);
        const yClose = priceToY(c);

        const wickX = Math.round(x) + 0.5;
        ctx.strokeStyle = isUp ? pal.up : pal.down;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(wickX, yHigh);
        ctx.lineTo(wickX, yLow);
        ctx.stroke();

        const bodyTop = Math.min(yOpen, yClose);
        const bodyH = Math.max(1.2, Math.abs(yClose - yOpen));
        ctx.fillStyle = isUp ? pal.upFill : pal.downFill;
        ctx.fillRect(x - halfW, bodyTop, barW, bodyH);
      }
    }

    // 5. Strategy Indicator Overlays
    const ovStep = Math.max(1, Math.floor(visibleCount / plotW));
    for (const ov of this.overlays) {
      const arr = ov.values;
      if (!arr) continue;
      const ovColor =
        ov.role === 'primary'
          ? pal.overlayPrimary
          : ov.role === 'secondary'
            ? pal.overlaySecondary
            : ov.role === 'band'
              ? pal.overlayBand
              : ov.color;
      ctx.save();
      ctx.strokeStyle = ovColor;
      ctx.lineWidth = ov.dashed ? 1.15 : 1.5;
      if (ov.dashed) ctx.setLineDash([4, 4]);
      ctx.beginPath();
      let started = false;
      for (let i = startIdx; i <= endIdx; i += ovStep) {
        const val = arr[i];
        if (Number.isNaN(val)) {
          started = false;
          continue;
        }
        const x = idxToX(i);
        const y = priceToY(val);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }

    // 6. BUY / SELL Trade Execution Markers
    const showPnlTag = pxPerBar >= 6;
    let lastBuyMarkerX = -Infinity;
    let lastSellMarkerX = -Infinity;

    for (const tr of this.trades) {
      if (tr.index < startIdx || tr.index > endIdx) continue;
      const x = idxToX(tr.index);
      const isBuy = tr.type === 'BUY';

      if (isLod) {
        const prevX = isBuy ? lastBuyMarkerX : lastSellMarkerX;
        if (x - prevX < 10) continue;
        if (isBuy) lastBuyMarkerX = x;
        else lastSellMarkerX = x;

        const rawY = isBuy ? priceToY(low[tr.index]) + 6 : priceToY(high[tr.index]) - 6;
        const yDot = Math.max(plotT + 6, Math.min(plotT + priceH - 6, rawY));
        ctx.fillStyle = isBuy ? pal.buyMarker : pal.sellMarker;
        ctx.beginPath();
        ctx.arc(x, yDot, 2.3, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      const rawYAnchor = isBuy ? priceToY(low[tr.index]) + 11 : priceToY(high[tr.index]) - 11;
      const yAnchor = Math.max(plotT + 18, Math.min(plotT + priceH - 12, rawYAnchor));

      ctx.fillStyle = isBuy ? pal.buyMarker : pal.sellMarker;
      ctx.strokeStyle = pal.markerStroke;
      ctx.lineWidth = 1.2;

      ctx.beginPath();
      if (isBuy) {
        ctx.moveTo(x, yAnchor - 6);
        ctx.lineTo(x + 5, yAnchor + 4);
        ctx.lineTo(x - 5, yAnchor + 4);
      } else {
        ctx.moveTo(x, yAnchor + 6);
        ctx.lineTo(x + 5, yAnchor - 4);
        ctx.lineTo(x - 5, yAnchor - 4);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (showPnlTag && !isBuy && Number.isFinite(tr.pnlPct)) {
        const prefix = tr.reason === 'SL' ? 'SL ' : tr.reason === 'TP' ? 'TP ' : '';
        const txt = `${prefix}${tr.pnlPct >= 0 ? '+' : ''}${tr.pnlPct.toFixed(1)}%`;
        ctx.font = '600 9.5px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = tr.pnlPct >= 0 ? pal.up : pal.down;
        ctx.fillText(txt, x, yAnchor - 7);
      }
    }

    ctx.restore(); // end plot clip

    // 7. Last Price Horizontal Reference Tag
    const lastClose = close[n - 1];
    const lastY = priceToY(lastClose);
    if (lastY >= plotT && lastY <= plotT + priceH) {
      const isLastUp = close[n - 1] >= open[n - 1];
      ctx.save();
      ctx.strokeStyle = isLastUp ? pal.up : pal.down;
      ctx.globalAlpha = 0.45;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(plotL, lastY);
      ctx.lineTo(plotR, lastY);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = isLastUp ? pal.up : pal.down;
      ctx.fillRect(plotR + 1, lastY - 9, this.pad.right - 3, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 10.5px "JetBrains Mono", Consolas, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(formatPrice(lastClose), plotR + 7, lastY + 0.5);
    }

    this._cachedBounds = {
      plotL,
      plotR,
      plotT,
      plotB,
      plotW,
      priceH,
      minP,
      maxP,
      priceRange,
      span,
      visibleCount,
      isLod,
    };
  }

  render() {
    const t0 = performance.now();
    const ctx = this.ctx;
    const pal = CHART_PALETTES[this.theme];
    const w = this.width;
    const h = this.height;

    if (!this.dataset || this.dataset.length === 0) {
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, w, h);
      return;
    }

    const wasCached = !this._staticDirty;
    if (this._staticDirty) {
      this._renderStaticLayer();
      this._staticDirty = false;
    }

    // Blit offscreen static layer 1:1 in device pixels
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.staticCanvas, 0, 0);
    ctx.restore();

    const b = this._cachedBounds;
    if (!b) return;
    const { plotL, plotR, plotT, plotB, plotW, priceH, maxP, priceRange, span, visibleCount, isLod } = b;
    const { time, length: n } = this.dataset;
    const yToPrice = (y) => maxP - ((y - plotT) / priceH) * priceRange;
    const idxToX = (i) => plotL + ((i - this.viewStart + 0.5) / span) * plotW;

    // 8. Dynamic Interactive Crosshair & Axis Readout Pills
    if (this.hoverIdx >= 0 && this.hoverIdx < n) {
      const cx = Math.round(idxToX(this.hoverIdx)) + 0.5;
      if (cx >= plotL && cx <= plotR) {
        ctx.save();
        ctx.strokeStyle = pal.crosshair;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(cx, plotT);
        ctx.lineTo(cx, plotB);
        if (this.hoverY !== null && this.hoverY >= plotT && this.hoverY <= plotT + priceH) {
          const cy = Math.round(this.hoverY) + 0.5;
          ctx.moveTo(plotL, cy);
          ctx.lineTo(plotR, cy);
        }
        ctx.stroke();
        ctx.restore();

        // Bottom Time Pill
        const isDaily = (this.dataset.stepSec || 3600) >= 86400;
        const tsText = formatTimestamp(time[this.hoverIdx], false, isDaily);
        const pillW = 94;
        const pillX = Math.max(plotL, Math.min(plotR - pillW, cx - pillW / 2));
        ctx.fillStyle = pal.pillBg;
        ctx.beginPath();
        ctx.roundRect(pillX, plotB + 2, pillW, 20, 4);
        ctx.fill();
        ctx.fillStyle = pal.pillText;
        ctx.font = '600 10px "JetBrains Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tsText, pillX + pillW / 2, plotB + 12);

        // Right Price Pill
        if (this.hoverY !== null && this.hoverY >= plotT && this.hoverY <= plotT + priceH) {
          const hp = yToPrice(this.hoverY);
          ctx.fillStyle = pal.pillBg;
          ctx.fillRect(plotR + 1, this.hoverY - 10, this.pad.right - 3, 20);
          ctx.fillStyle = pal.pillText;
          ctx.textAlign = 'left';
          ctx.fillText(formatPrice(hp), plotR + 7, this.hoverY + 0.5);
        }
      }
    }

    this.lastRenderMs = performance.now() - t0;
    this.callbacks.onTelemetry?.({
      renderMs: this.lastRenderMs,
      visibleBars: visibleCount,
      totalBars: n,
      lodMode: isLod,
      cached: wasCached,
    });
  }
}
