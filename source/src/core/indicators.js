/**
 * O(N) Technical Indicators operating directly on Float64Arrays
 * NaN marks warmup periods where indicator values are not yet valid.
 */

export function computeSMA(close, period) {
  const n = close.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const p = Math.max(1, Math.floor(period));
  if (n < p) return out;

  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += close[i];
    if (i >= p) sum -= close[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}

export function computeEMA(close, period) {
  const n = close.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const p = Math.max(1, Math.floor(period));
  if (n < p) return out;

  let sum = 0;
  for (let i = 0; i < p; i++) sum += close[i];
  let ema = sum / p;
  out[p - 1] = ema;

  const k = 2 / (p + 1);
  for (let i = p; i < n; i++) {
    ema = close[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function computeBollinger(close, period = 20, mult = 2.0) {
  const n = close.length;
  const mid = new Float64Array(n);
  const upper = new Float64Array(n);
  const lower = new Float64Array(n);
  mid.fill(NaN);
  upper.fill(NaN);
  lower.fill(NaN);

  const p = Math.max(2, Math.floor(period));
  if (n < p) return { mid, upper, lower };

  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = close[i];
    sum += v;
    sumSq += v * v;
    if (i >= p) {
      const old = close[i - p];
      sum -= old;
      sumSq -= old * old;
    }
    if (i >= p - 1) {
      const mean = sum / p;
      const variance = Math.max(0, sumSq / p - mean * mean);
      const sd = Math.sqrt(variance);
      mid[i] = mean;
      upper[i] = mean + mult * sd;
      lower[i] = mean - mult * sd;
    }
  }
  return { mid, upper, lower };
}

export function computeRSI(close, period = 14) {
  const n = close.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  const p = Math.max(2, Math.floor(period));
  if (n <= p) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= p; i++) {
    const diff = close[i] - close[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= p;
  avgLoss /= p;
  out[p] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = p + 1; i < n; i++) {
    const diff = close[i] - close[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (p - 1) + gain) / p;
    avgLoss = (avgLoss * (p - 1) + loss) / p;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}
