/**
 * High-Performance Market Data Generator & CSV Parser
 * Stores OHLCV in Structure-of-Arrays (SoA) Float64Arrays for:
 *  - Zero GC pressure on 20,000+ bars
 *  - Instant zero-copy / compact transfer to Web Workers
 *  - Cache-friendly O(N) indicator calculation
 */

// Deterministic PRNG (Mulberry32) so preset assets are reproducible during defense demos
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boxMuller(rng) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

export const PRESET_ASSETS = {
  BTC_1H: {
    id: 'BTC_1H',
    symbol: 'BTC/USDT · 1H',
    label: '比特币 1小时 (20,000根 · 高波趋势)',
    bars: 20000,
    stepSec: 3600,
    startPrice: 28500,
    baseVol: 0.0095,
    seed: 20261217,
    regimes: [
      { len: 3200, drift: 0.00018, volMult: 0.9 },
      { len: 2400, drift: -0.00022, volMult: 1.45 },
      { len: 3600, drift: 0.00003, volMult: 0.65 },
      { len: 4200, drift: 0.00024, volMult: 1.15 },
      { len: 2600, drift: -0.00019, volMult: 1.6 },
      { len: 4000, drift: 0.00014, volMult: 1.0 },
    ],
  },
  NVDA_15M: {
    id: 'NVDA_15M',
    symbol: 'NVDA · 15M',
    label: '英伟达 15分钟 (12,000根 · 科技长牛)',
    bars: 12000,
    stepSec: 900,
    startPrice: 92.5,
    baseVol: 0.0052,
    seed: 900015,
    regimes: [
      { len: 3000, drift: 0.00016, volMult: 0.9 },
      { len: 2000, drift: -0.00012, volMult: 1.35 },
      { len: 4000, drift: 0.00019, volMult: 0.95 },
      { len: 3000, drift: 0.00002, volMult: 0.8 },
    ],
  },
  GOLD_1H: {
    id: 'GOLD_1H',
    symbol: 'XAU/USD · 1H',
    label: '现货黄金 1小时 (10,000根 · 震荡均值回归)',
    bars: 10000,
    stepSec: 3600,
    startPrice: 2320,
    baseVol: 0.0028,
    seed: 791979,
    regimes: [
      { len: 2500, drift: 0.00002, volMult: 0.85, meanRevert: 0.0035 },
      { len: 2500, drift: 0.00006, volMult: 1.1, meanRevert: 0.002 },
      { len: 2500, drift: -0.00004, volMult: 1.2, meanRevert: 0.003 },
      { len: 2500, drift: 0.00005, volMult: 0.9, meanRevert: 0.0035 },
    ],
  },
};

export function generatePresetDataset(presetId = 'BTC_1H') {
  const cfg = PRESET_ASSETS[presetId] || PRESET_ASSETS.BTC_1H;
  const n = cfg.bars;
  const rng = createRng(cfg.seed);

  const time = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);

  const endEpoch = Math.floor(Date.UTC(2026, 11, 17, 12, 0, 0) / 1000);
  const startEpoch = endEpoch - n * cfg.stepSec;

  let price = cfg.startPrice;
  let anchor = cfg.startPrice;
  let regimeIdx = 0;
  let regimeBar = 0;

  for (let i = 0; i < n; i++) {
    const reg = cfg.regimes[regimeIdx % cfg.regimes.length];
    regimeBar++;
    if (regimeBar >= reg.len) {
      regimeBar = 0;
      regimeIdx++;
      anchor = price;
    }

    const vol = cfg.baseVol * reg.volMult;
    const z = boxMuller(rng);
    // Occasional fat-tail shock (0.3% probability) for realistic stress testing
    const shock = rng() < 0.003 ? boxMuller(rng) * vol * 3.2 : 0;
    const mrPull = reg.meanRevert ? ((anchor - price) / Math.max(anchor, 1e-6)) * reg.meanRevert : 0;

    const o = price;
    const ret = reg.drift + mrPull + z * vol + shock;
    const c = Math.max(cfg.startPrice * 0.12, o * Math.exp(ret));

    const bodyMax = Math.max(o, c);
    const bodyMin = Math.min(o, c);
    const upperWick = Math.abs(boxMuller(rng)) * vol * 0.55 * bodyMax;
    const lowerWick = Math.abs(boxMuller(rng)) * vol * 0.55 * bodyMin;

    const h = bodyMax + upperWick;
    const l = Math.max(cfg.startPrice * 0.08, bodyMin - lowerWick);

    // Volume spikes with absolute return
    const vBase = 800 + Math.abs(ret / Math.max(vol, 1e-6)) * 1800 + rng() * 600;

    time[i] = startEpoch + i * cfg.stepSec;
    open[i] = Number(o.toFixed(2));
    high[i] = Number(h.toFixed(2));
    low[i] = Number(l.toFixed(2));
    close[i] = Number(c.toFixed(2));
    volume[i] = Math.round(vBase);

    price = c;
  }

  return {
    id: cfg.id,
    symbol: cfg.symbol,
    length: n,
    stepSec: cfg.stepSec,
    time,
    open,
    high,
    low,
    close,
    volume,
  };
}

/**
 * Split one CSV row respecting double-quoted fields (e.g. "54,121.85").
 */
function splitCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      cols.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur.trim());
  return cols;
}

function parseNumericField(raw) {
  if (!raw) return NaN;
  return Number(raw.replace(/,/g, ''));
}

/**
 * Parse standard OHLCV CSV (supports TradingView, Binance, Yahoo Finance headers)
 * Expected columns (case-insensitive): time/date/timestamp, open, high, low, close, [volume]
 */
export function parseOHLCVCSV(csvText, filename = 'CUSTOM.CSV') {
  const lines = csvText.trim().split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 31) {
    throw new Error('CSV 有效数据行不足（至少需要 30 根 K 线）');
  }

  const header = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/^"|"$/g, ''));
  const findCol = (names) => header.findIndex(h => names.includes(h));

  const idxTime = findCol(['time', 'date', 'timestamp', 'datetime', 'open time']);
  if (idxTime < 0) throw new Error('CSV 需要 time 或 date 时间列');
  const idxOpen = findCol(['open']);
  const idxHigh = findCol(['high']);
  const idxLow = findCol(['low']);
  const idxClose = findCol(['close']);
  const idxVol = findCol(['vol', 'volume']);

  if (idxOpen === -1 || idxHigh === -1 || idxLow === -1 || idxClose === -1) {
    throw new Error('CSV 缺少必需表头：需要包含 open, high, low, close 列');
  }

  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const o = parseNumericField(cols[idxOpen]);
    const h = parseNumericField(cols[idxHigh]);
    const l = parseNumericField(cols[idxLow]);
    const c = parseNumericField(cols[idxClose]);
    if (![o,h,l,c].every(Number.isFinite) || l<=0 || h<Math.max(o,c) || l>Math.min(o,c))
      throw new Error('CSV 第 '+(i+1)+' 行价格异常');

    let ts = NaN;
    if (idxTime !== -1 && cols[idxTime]) {
      const raw = cols[idxTime].replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
      const num = Number(raw);
      if (Number.isFinite(num)) {
        ts = num >= 1e11 ? Math.floor(num / 1000) : num;
      } else {
        const parsed = Date.parse(raw);
        if (Number.isFinite(parsed)) ts = Math.floor(parsed / 1000);
      }
    }

    const v = idxVol !== -1 ? parseNumericField(cols[idxVol]) : 0;
    if (!Number.isFinite(new Date(ts*1000).getTime()) || !Number.isFinite(v) || v<0)
      throw new Error('CSV 第 '+(i+1)+' 行日期或成交量异常');
    rows.push({ ts, o, h, l, c, v });
  }

  if (rows.length < 30) {
    throw new Error('成功解析的 K 线数量不足 30 根，请检查 CSV 数值格式');
  }

  // Sort chronologically in case CSV is newest-first
  rows.sort((a, b) => a.ts - b.ts);
  if(rows.some((r,i)=>i && r.ts===rows[i-1].ts)) throw new Error('CSV 存在重复时间');

  const n = rows.length;
  const time = new Float64Array(n);
  const open = new Float64Array(n);
  const high = new Float64Array(n);
  const low = new Float64Array(n);
  const close = new Float64Array(n);
  const volume = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    time[i] = rows[i].ts;
    open[i] = rows[i].o;
    high[i] = rows[i].h;
    low[i] = rows[i].l;
    close[i] = rows[i].c;
    volume[i] = rows[i].v;
  }

  const intervals = rows.slice(1).map((r,i)=>r.ts-time[i]).sort((a,b)=>a-b);
  const stepSec = Math.max(60,intervals[Math.floor(intervals.length/2)]);

  return {
    id: 'CUSTOM_CSV',
    symbol: filename.replace(/\.csv$/i, '').toUpperCase().slice(0, 18),
    length: n,
    stepSec,
    time,
    open,
    high,
    low,
    close,
    volume,
  };
}
