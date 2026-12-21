import { CHART_PALETTES } from './themePalettes.js';

/**
 * Interactive 10x10 Parameter Grid Optimization Heatmap Canvas
 * Supports 3 coloring dimensions: 'sharpe' | 'totalReturn' | 'maxDrawdown'
 * Hovering inspects metrics; clicking any cell applies that parameter pair immediately.
 */
export class HeatmapCanvas {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.callbacks = callbacks;

    this.grid = null;
    this.metric = 'sharpe'; // 'sharpe' | 'totalReturn' | 'maxDrawdown'
    this.theme = 'dark';
    this.hoverCell = null;
    this.selectedKey = null;

    this.width = 280;
    this.height = 220;
    this.pad = { top: 10, right: 10, bottom: 26, left: 38 };

    this.canvas.style.cursor = 'pointer';
    this._bindEvents();
    this.resize();
  }

  _bindEvents() {
    const getCellAt = (clientX, clientY) => {
      if (!this.grid) return null;
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const plotW = Math.max(1, this.width - this.pad.left - this.pad.right);
      const plotH = Math.max(1, this.height - this.pad.top - this.pad.bottom);

      if (
        x < this.pad.left ||
        x > this.width - this.pad.right ||
        y < this.pad.top ||
        y > this.height - this.pad.bottom
      ) {
        return null;
      }

      const cols = this.grid.xParam.values.length;
      const rows = this.grid.yParam.values.length;
      const xi = Math.min(cols - 1, Math.floor(((x - this.pad.left) / plotW) * cols));
      const yi = Math.min(rows - 1, Math.floor(((y - this.pad.top) / plotH) * rows));
      return this.grid.cells.find((c) => c.xi === xi && c.yi === yi) || null;
    };

    this.canvas.addEventListener('pointermove', (e) => {
      const cell = getCellAt(e.clientX, e.clientY);
      if (cell !== this.hoverCell) {
        this.hoverCell = cell;
        this.callbacks.onHoverCell?.(cell);
        this.render();
      }
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoverCell = null;
      this.callbacks.onHoverCell?.(null);
      this.render();
    });

    this.canvas.addEventListener('click', (e) => {
      const cell = getCellAt(e.clientX, e.clientY);
      if (cell && cell.valid) {
        this.selectedKey = `${cell.xi},${cell.yi}`;
        this.callbacks.onSelectCell?.(cell);
        this.render();
      }
    });
  }

  setTheme(theme) {
    this.theme = theme === 'silver' ? 'silver' : 'dark';
    this.render();
  }

  setMetric(metric) {
    this.metric = ['sharpe', 'totalReturn', 'maxDrawdown'].includes(metric) ? metric : 'sharpe';
    this.render();
  }

  setGrid(gridResult) {
    this.grid = gridResult;
    this.selectedKey = gridResult?.best ? `${gridResult.best.xi},${gridResult.best.yi}` : null;
    this.render();
  }

  clearSelection() {
    if (this.selectedKey !== null) {
      this.selectedKey = null;
      this.render();
    }
  }

  syncSelection(v1, v2) {
    if (!this.grid) return;
    const match = this.grid.cells.find(
      (c) => c.valid && Math.abs(c.v1 - v1) < 1e-6 && Math.abs(c.v2 - v2) < 1e-6
    );
    const nextKey = match ? `${match.xi},${match.yi}` : null;
    if (nextKey !== this.selectedKey) {
      this.selectedKey = nextKey;
      this.render();
    }
  }

  getBestCellForMetric() {
    if (!this.grid) return null;
    if (this.metric === 'sharpe') return this.grid.best;
    let best = null;
    for (const c of this.grid.cells) {
      if (!c.valid) continue;
      const val = c[this.metric];
      const score = c.tradeCount >= 5 ? val : val - 500;
      if (!best || score > best._score) {
        best = { ...c, _score: score };
      }
    }
    return best;
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.floor(rect.width);
    this.height = 216;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.render();
  }

  _cellColor(cell, minV, maxV) {
    if (this.metric === 'maxDrawdown') {
      // Drawdown is negative (-90% to 0%). Closer to 0 is better (emerald), deep drawdown is crimson.
      const span = Math.max(10, Math.abs(minV));
      const ratio = Math.max(0, Math.min(1, 1 - Math.abs(cell.maxDrawdown) / span));
      const r = Math.round(220 - ratio * 204);
      const g = Math.round(45 + ratio * 155);
      const b = Math.round(68 + ratio * 65);
      return `rgb(${r}, ${g}, ${b})`;
    }

    const val = cell[this.metric];
    if (val >= 0) {
      const t = Math.min(1, val / Math.max(this.metric === 'sharpe' ? 0.4 : 15, maxV));
      const r = Math.round(16 + (1 - t) * 28);
      const g = Math.round(85 + t * 115);
      const b = Math.round(74 + t * 68);
      return `rgb(${r}, ${g}, ${b})`;
    }
    const t = Math.min(1, Math.abs(val) / Math.max(this.metric === 'sharpe' ? 0.4 : 15, Math.abs(minV)));
    const r = Math.round(95 + t * 145);
    const g = Math.round(42 - t * 14);
    const b = Math.round(58 - t * 12);
    return `rgb(${r}, ${g}, ${b})`;
  }

  render() {
    const ctx = this.ctx;
    const pal = CHART_PALETTES[this.theme];
    const w = this.width;
    const h = this.height;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    if (!this.grid) {
      ctx.fillStyle = pal.labelMuted;
      ctx.font = '11.5px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('点击上方「运行 10×10 百组参数寻优」生成热力图', w / 2, h / 2);
      return;
    }

    const { xParam, yParam, cells } = this.grid;
    const best = this.getBestCellForMetric();
    const cols = xParam.values.length;
    const rows = yParam.values.length;
    const plotL = this.pad.left;
    const plotT = this.pad.top;
    const plotW = Math.max(1, w - this.pad.left - this.pad.right);
    const plotH = Math.max(1, h - this.pad.top - this.pad.bottom);
    const cellW = plotW / cols;
    const cellH = plotH / rows;

    let minV = this.metric === 'sharpe' ? -0.5 : -25;
    let maxV = this.metric === 'sharpe' ? 0.5 : 25;
    for (const c of cells) {
      if (!c.valid) continue;
      const v = c[this.metric];
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    // Draw cells
    for (const c of cells) {
      const x = plotL + c.xi * cellW;
      const y = plotT + c.yi * cellH;
      const pad = 1.2;

      if (!c.valid) {
        ctx.fillStyle = pal.heatmapInvalidBg;
        ctx.beginPath();
        ctx.roundRect(x + pad, y + pad, cellW - pad * 2, cellH - pad * 2, 2.5);
        ctx.fill();
        continue;
      }

      ctx.fillStyle = this._cellColor(c, minV, maxV);
      ctx.beginPath();
      ctx.roundRect(x + pad, y + pad, cellW - pad * 2, cellH - pad * 2, 2.5);
      ctx.fill();

      const key = `${c.xi},${c.yi}`;
      const isBest = best && best.xi === c.xi && best.yi === c.yi;
      const isHover = this.hoverCell === c;
      const isSelected = this.selectedKey === key;

      if (isBest || isSelected || isHover) {
        const bw = cellW - pad * 2 - 1;
        const bh = cellH - pad * 2 - 1;
        ctx.strokeStyle = isBest ? pal.heatmapBestStroke : pal.heatmapSelectStroke;
        ctx.lineWidth = isBest || isHover ? 2 : 1.4;
        ctx.beginPath();
        ctx.roundRect(x + pad + 0.5, y + pad + 0.5, bw, bh, 2.5);
        ctx.stroke();

        if (isBest) {
          ctx.strokeStyle = pal.heatmapSelectStroke;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.roundRect(x + pad + 2, y + pad + 2, Math.max(2, bw - 3), Math.max(2, bh - 3), 1.5);
          ctx.stroke();

          ctx.fillStyle = pal.heatmapSelectStroke;
          ctx.beginPath();
          ctx.arc(x + cellW - pad - 4.5, y + pad + 4.5, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Axis ticks (every 2nd step)
    ctx.fillStyle = pal.axisText;
    ctx.font = '9.5px "JetBrains Mono", Consolas, monospace';

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (let xi = 0; xi < cols; xi += 2) {
      const x = plotL + (xi + 0.5) * cellW;
      ctx.fillText(String(xParam.values[xi]), x, plotT + plotH + 6);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let yi = 0; yi < rows; yi += 2) {
      const y = plotT + (yi + 0.5) * cellH;
      ctx.fillText(String(yParam.values[yi]), plotL - 5, y);
    }
  }
}
