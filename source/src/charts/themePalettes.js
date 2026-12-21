/**
 * Shared Dual-Theme Chart Palettes (Obsidian Dark & Leica Silver Industrial)
 * + Zero-allocation formatting helpers for Canvas 2D financial charts.
 */

export const CHART_PALETTES = {
  dark: {
    bg: '#07090d',
    bgAlt: '#0a0d13',
    grid: 'rgba(255, 255, 255, 0.048)',
    axisLine: 'rgba(255, 255, 255, 0.10)',
    axisText: '#6f7a8e',
    crosshair: 'rgba(226, 232, 240, 0.34)',
    pillBg: '#f2f4f8',
    pillText: '#090b10',
    up: '#10b981',          // Emerald
    upFill: 'rgba(16, 185, 129, 0.88)',
    upVol: 'rgba(16, 185, 129, 0.22)',
    down: '#f43f5e',        // Vermilion / Rose
    downFill: 'rgba(244, 63, 94, 0.88)',
    downVol: 'rgba(244, 63, 94, 0.22)',
    buyMarker: '#10b981',
    sellMarker: '#f43f5e',
    markerStroke: '#07090d',
    equityLine: '#38bdf8',
    equityFillTop: 'rgba(56, 189, 248, 0.22)',
    equityFillBot: 'rgba(56, 189, 248, 0.0)',
    benchLine: 'rgba(148, 163, 184, 0.55)',
    ddFill: 'rgba(244, 63, 94, 0.16)',
    ddLine: 'rgba(244, 63, 94, 0.45)',
    labelMuted: '#64748b',
    labelBright: '#e2e8f0',
    overlayPrimary: '#38bdf8',
    overlaySecondary: '#cbd5e1',
    overlayBand: 'rgba(148, 163, 184, 0.52)',
    heatmapBestStroke: '#38bdf8',
    heatmapSelectStroke: '#f8fafc',
    heatmapInvalidBg: 'rgba(255, 255, 255, 0.03)',
  },
  silver: {
    bg: '#f5f6f8',
    bgAlt: '#eceef2',
    grid: 'rgba(15, 23, 42, 0.065)',
    axisLine: 'rgba(15, 23, 42, 0.14)',
    axisText: '#5b6475',
    crosshair: 'rgba(15, 23, 42, 0.38)',
    pillBg: '#14171f',
    pillText: '#f8fafc',
    up: '#059669',
    upFill: 'rgba(5, 150, 105, 0.90)',
    upVol: 'rgba(5, 150, 105, 0.20)',
    down: '#e11d48',
    downFill: 'rgba(225, 29, 72, 0.88)',
    downVol: 'rgba(225, 29, 72, 0.18)',
    buyMarker: '#059669',
    sellMarker: '#e11d48',
    markerStroke: '#ffffff',
    equityLine: '#0284c7',
    equityFillTop: 'rgba(2, 132, 199, 0.18)',
    equityFillBot: 'rgba(2, 132, 199, 0.0)',
    benchLine: 'rgba(71, 85, 105, 0.48)',
    ddFill: 'rgba(225, 29, 72, 0.13)',
    ddLine: 'rgba(225, 29, 72, 0.40)',
    labelMuted: '#64748b',
    labelBright: '#14171f',
    overlayPrimary: '#0284c7',
    overlaySecondary: '#334155',
    overlayBand: 'rgba(71, 85, 105, 0.48)',
    heatmapBestStroke: '#0284c7',
    heatmapSelectStroke: '#0f172a',
    heatmapInvalidBg: 'rgba(15, 23, 42, 0.06)',
  },
};

export function formatPrice(val) {
  if (!Number.isFinite(val)) return '--';
  const abs = Math.abs(val);
  if (abs >= 10000) return val.toFixed(1);
  if (abs >= 100) return val.toFixed(2);
  if (abs >= 1) return val.toFixed(3);
  return val.toFixed(4);
}

export function formatTimestamp(epochSec, compact = false, daily = false) {
  if (!Number.isFinite(epochSec)) return '--';
  const d = new Date(epochSec * 1000);
  const yyyy = d.getUTCFullYear();
  const yy = String(yyyy).slice(2);
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  if (daily) {
    return compact ? `${yy}-${mm}-${dd}` : `${yyyy}-${mm}-${dd}`;
  }
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  if (compact) return `${mm}-${dd} ${hh}:${mi}`;
  return `${yy}-${mm}-${dd} ${hh}:${mi}`;
}

export function formatMoney(val) {
  if (!Number.isFinite(val)) return '--';
  if (Math.abs(val) >= 1e6) return `$${(val / 1e6).toFixed(2)}M`;
  if (Math.abs(val) >= 1e3) return `$${(val / 1e3).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

export function formatReturnPct(val, digits = 1) {
  if (!Number.isFinite(val)) return '--';
  const sign = val > 0 ? '+' : '';
  const abs = Math.abs(val);
  if (abs >= 10000) return `${sign}${(val / 1000).toFixed(1)}K%`;
  if (abs >= 1000) return `${sign}${Math.round(val)}%`;
  return `${sign}${val.toFixed(digits)}%`;
}

/**
 * Compute nice human-readable grid tick step for a given numeric range.
 */
export function niceTickStep(range, targetTicks = 6) {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const rough = range / Math.max(2, targetTicks);
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  let nice = 1;
  if (norm < 1.5) nice = 1;
  else if (norm < 3) nice = 2;
  else if (norm < 7) nice = 5;
  else nice = 10;
  return nice * mag;
}
