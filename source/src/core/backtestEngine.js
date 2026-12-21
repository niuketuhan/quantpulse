import { computeEMA, computeBollinger, computeRSI } from './indicators.js';

/**
 * Strategy Definitions & Parameter Ranges (drives both UI sliders and 10x10 Grid Optimizer)
 */
export const STRATEGY_DEFS = {
  dual_ma: {
    id: 'dual_ma',
    name: '双均线趋势跟踪',
    code: 'DUAL EMA',
    summary: '快线上穿慢线做多，下穿平仓；捕捉大波段趋势。',
    params: [
      { key: 'fast', label: '快线周期', min: 5, max: 60, step: 1, default: 16, optRange: [6, 42] },
      { key: 'slow', label: '慢线周期', min: 20, max: 200, step: 2, default: 72, optRange: [24, 150] },
    ],
  },
  bollinger: {
    id: 'bollinger',
    name: '布林带均值回归',
    code: 'BOLLINGER MR',
    summary: '价格跌破下轨低吸，回归中轨/触及上轨止盈；适合震荡行情。',
    params: [
      { key: 'period', label: '布林周期', min: 10, max: 80, step: 2, default: 24, optRange: [12, 66] },
      { key: 'mult', label: '标准差倍数', min: 1.2, max: 3.2, step: 0.1, default: 2.1, optRange: [1.4, 3.0] },
    ],
  },
  rsi_revert: {
    id: 'rsi_revert',
    name: 'RSI 超买超卖反转',
    code: 'RSI REVERSAL',
    summary: 'RSI 跌入超卖区后拐头做多，进入超买区止盈离场。',
    params: [
      { key: 'period', label: 'RSI 周期', min: 6, max: 36, step: 1, default: 14, optRange: [6, 30] },
      { key: 'oversold', label: '超卖阈值', min: 18, max: 42, step: 1, default: 28, optRange: [20, 40] },
    ],
  },
  grid: {
    id: 'grid',
    name: '动态网格交易',
    code: 'DYNAMIC GRID',
    summary: '围绕中枢价格按固定间距分批低买高卖，尝试捕捉震荡价差。',
    params: [
      { key: 'stepPct', label: '网格间距 (%)', min: 0.6, max: 5.0, step: 0.2, default: 1.8, optRange: [0.8, 4.4] },
      { key: 'levels', label: '最大仓位格数', min: 2, max: 10, step: 1, default: 5, optRange: [2, 10] },
    ],
  },
};

function computeWelfordSharpe(count, mean, m2, barsPerYear) {
  const std = count > 1 ? Math.sqrt(m2 / (count - 1)) : 0;
  return std > 1e-9 ? Number(((mean / std) * Math.sqrt(barsPerYear)).toFixed(2)) : 0;
}

/**
 * Strict Zero-Look-Ahead Backtest Engine
 * Rules:
 *  1. Signal is evaluated strictly on bar[i] close using only data <= i.
 *  2. Order is executed strictly at bar[i + 1].open with slippage & commission.
 *  3. Optional conservative intrabar Stop-Loss / Take-Profit (checks SL before TP).
 *  4. Supports 70/30 In-Sample / Out-of-Sample split metrics for anti-overfitting verification.
 */
export function runBacktest(dataset, options = {}) {
  const {
    strategyId = 'dual_ma',
    params = {},
    initialCapital = 100000,
    feeRate = 0.0005, // 0.05% per side
    slippage = 0.0002, // 0.02% execution slippage
    stopLoss = 0, // fraction, e.g. 0.05 = 5%
    takeProfit = 0, // fraction, e.g. 0.15 = 15%
    oosSplitRatio = 1.0,
    includeSeries = true,
  } = options;

  const { open, high, low, close, stepSec } = dataset;
  const n = close.length;
  if (n < 30) {
    throw new Error('K 线数量不足 30 根，无法执行回测');
  }

  const hasSplit = oosSplitRatio >= 0.5 && oosSplitRatio < 0.99 && n >= 40;
  const splitIdx = hasSplit ? Math.floor(n * oosSplitRatio) : -1;

  // Merge defaults
  const def = STRATEGY_DEFS[strategyId] || STRATEGY_DEFS.dual_ma;
  const p = {};
  for (const spec of def.params) {
    p[spec.key] = params[spec.key] ?? spec.default;
  }

  // Compute indicators & chart overlays
  let overlays = [];
  let extraSeries = null;
  let fastArr, slowArr, bb, rsiArr;
  let gridAnchorArr, gridUpperArr, gridLowerArr;

  if (strategyId === 'dual_ma') {
    const fastP = Math.max(2, Math.round(p.fast));
    const slowP = Math.max(fastP + 2, Math.round(p.slow));
    fastArr = computeEMA(close, fastP);
    slowArr = computeEMA(close, slowP);
    if (includeSeries) {
      overlays = [
        { name: `EMA ${fastP}`, role: 'primary', color: '#38bdf8', values: fastArr },
        { name: `EMA ${slowP}`, role: 'secondary', color: '#cbd5e1', values: slowArr },
      ];
    }
  } else if (strategyId === 'bollinger') {
    const period = Math.max(5, Math.round(p.period));
    const mult = Number(p.mult);
    bb = computeBollinger(close, period, mult);
    if (includeSeries) {
      overlays = [
        { name: `BB Upper`, role: 'band', color: 'rgba(148, 163, 184, 0.55)', values: bb.upper, dashed: true },
        { name: `BB Mid`, role: 'primary', color: '#38bdf8', values: bb.mid },
        { name: `BB Lower`, role: 'band', color: 'rgba(148, 163, 184, 0.55)', values: bb.lower, dashed: true },
      ];
    }
  } else if (strategyId === 'rsi_revert') {
    const period = Math.max(3, Math.round(p.period));
    rsiArr = computeRSI(close, period);
    const refEma = computeEMA(close, 30);
    if (includeSeries) {
      overlays = [{ name: 'EMA 30', role: 'primary', color: '#38bdf8', values: refEma }];
      extraSeries = { name: `RSI(${period})`, values: rsiArr };
    }
  } else if (strategyId === 'grid') {
    if (includeSeries) {
      gridAnchorArr = new Float64Array(n);
      gridUpperArr = new Float64Array(n);
      gridLowerArr = new Float64Array(n);
      overlays = [
        { name: 'Grid Upper', role: 'band', color: 'rgba(148, 163, 184, 0.55)', values: gridUpperArr, dashed: true },
        { name: 'Grid Anchor', role: 'primary', color: '#38bdf8', values: gridAnchorArr },
        { name: 'Grid Lower', role: 'band', color: 'rgba(148, 163, 184, 0.55)', values: gridLowerArr, dashed: true },
      ];
    }
  }

  // Portfolio state
  let cash = initialCapital;
  let qty = 0;
  let entryPrice = 0;
  let buyFees = 0;
  let entryIdx = -1;
  let totalFees = 0;

  // Grid-specific state
  let gridAnchor = close[0];
  let gridTranches = 0;
  const maxLevels = Math.max(1, Math.round(p.levels || 5));
  const gridStep = Math.max(0.002, (p.stepPct || 1.8) / 100);

  // Pending order scheduled from bar[i] to execute on bar[i+1].open
  let pendingOrder = 0; // +1 = buy, -1 = sell, 0 = none

  const equity = includeSeries ? new Float64Array(n) : null;
  const benchmark = includeSeries ? new Float64Array(n) : null;
  const drawdown = includeSeries ? new Float64Array(n) : null;
  const trades = [];

  const benchQty = initialCapital / Math.max(open[0], 1e-6);
  let peakEquity = initialCapital;
  let maxDrawdown = 0;

  // Online Sharpe statistics (Welford's algorithm for O(1) memory)
  let prevEq = initialCapital;
  let retCount = 0;
  let retMean = 0;
  let retM2 = 0;

  // Split In-Sample / Out-of-Sample accumulators
  let isEndEq = initialCapital;
  let isPeak = initialCapital;
  let isMaxDD = 0;
  let isRetCount = 0;
  let isRetMean = 0;
  let isRetM2 = 0;
  let isTradeCount = 0;

  let oosStartEq = initialCapital;
  let oosPeak = initialCapital;
  let oosMaxDD = 0;
  let oosRetCount = 0;
  let oosRetMean = 0;
  let oosRetM2 = 0;
  let oosTradeCount = 0;

  let winningTrades = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let closedTradeCount = 0;

  const recordSellStats = (barIndex, pnl) => {
    closedTradeCount++;
    if (hasSplit) {
      if (barIndex < splitIdx) isTradeCount++;
      else oosTradeCount++;
    }
    if (pnl > 0) {
      winningTrades++;
      grossProfit += pnl;
    } else {
      grossLoss += Math.abs(pnl);
    }
  };

  for (let i = 0; i < n; i++) {
    // 1. Execute any pending order strictly at bar[i].open (NO look-ahead!)
    if (pendingOrder !== 0) {
      const execOpen = open[i];
      if (strategyId === 'grid') {
        if (pendingOrder > 0 && gridTranches < maxLevels) {
          const trancheCash = cash / Math.max(1, maxLevels - gridTranches);
          if (trancheCash > 10) {
            const fillPrice = execOpen * (1 + slippage);
            const fee = trancheCash * feeRate / (1 + feeRate);
            buyFees += fee;
            const bought = (trancheCash - fee) / fillPrice;
            const prevCost = qty * entryPrice;
            qty += bought;
            entryPrice = qty > 0 ? (prevCost + bought * fillPrice) / qty : fillPrice;
            if (entryIdx === -1) entryIdx = i;
            cash -= trancheCash;
            totalFees += fee;
            gridTranches++;
            gridAnchor = execOpen;
            if (includeSeries) {
              trades.push({ type: 'BUY', reason: 'SIGNAL', index: i, price: fillPrice, pnlPct: null });
            }
          }
        } else if (pendingOrder < 0 && gridTranches > 0 && qty > 0) {
          const sellQty = qty / gridTranches;
          const fillPrice = execOpen * (1 - slippage);
          const proceeds = sellQty * fillPrice;
          const fee = proceeds * feeRate;
          const netProceeds = proceeds - fee;
          const allocated = buyFees / gridTranches;
          buyFees -= allocated;
          const costBasis = sellQty * entryPrice + allocated;
          const pnl = netProceeds - costBasis;
          const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;

          recordSellStats(i, pnl);

          qty -= sellQty;
          cash += netProceeds;
          totalFees += fee;
          gridTranches--;
          gridAnchor = execOpen;
          if (gridTranches === 0) {
            qty = 0;
            entryPrice = 0;
            entryIdx = -1;
          }
          if (includeSeries) {
            trades.push({ type: 'SELL', reason: 'SIGNAL', index: i, price: fillPrice, pnlPct });
          }
        }
      } else {
        // Full-position directional execution
        if (pendingOrder > 0 && qty === 0) {
          const fillPrice = execOpen * (1 + slippage);
          const fee = cash * feeRate / (1 + feeRate);
          buyFees = fee;
          qty = (cash - fee) / fillPrice;
          entryPrice = fillPrice;
          entryIdx = i;
          cash = 0;
          totalFees += fee;
          if (includeSeries) {
            trades.push({ type: 'BUY', reason: 'SIGNAL', index: i, price: fillPrice, pnlPct: null });
          }
        } else if (pendingOrder < 0 && qty > 0) {
          const fillPrice = execOpen * (1 - slippage);
          const proceeds = qty * fillPrice;
          const fee = proceeds * feeRate;
          const netProceeds = proceeds - fee;
          const costBasis = qty * entryPrice + buyFees;
        buyFees = 0;
          const pnl = netProceeds - costBasis;
          const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;

          recordSellStats(i, pnl);

          cash = netProceeds;
          qty = 0;
          totalFees += fee;
          if (includeSeries) {
            trades.push({ type: 'SELL', reason: 'SIGNAL', index: i, price: fillPrice, entryIdx, pnlPct });
          }
          entryPrice = 0;
          entryIdx = -1;
        }
      }
      pendingOrder = 0;
    }

    // 1b. Conservative Intrabar Stop-Loss / Take-Profit check (SL checked before TP)
    let closedByRisk = false;
    if (qty > 0 && entryPrice > 0 && (stopLoss > 0 || takeProfit > 0)) {
      const slTrigger = stopLoss > 0 ? entryPrice * (1 - stopLoss) : -Infinity;
      const tpTrigger = takeProfit > 0 ? entryPrice * (1 + takeProfit) : Infinity;
      let exitRaw = 0;
      let reason = '';

      if (stopLoss > 0 && low[i] <= slTrigger) {
        exitRaw = Math.min(open[i], slTrigger);
        reason = 'SL';
      } else if (takeProfit > 0 && high[i] >= tpTrigger) {
        exitRaw = Math.max(open[i], tpTrigger);
        reason = 'TP';
      }

      if (reason) {
        const fillPrice = exitRaw * (1 - slippage);
        const proceeds = qty * fillPrice;
        const fee = proceeds * feeRate;
        const netProceeds = proceeds - fee;
        const costBasis = qty * entryPrice + buyFees;
        buyFees = 0;
        const pnl = netProceeds - costBasis;
        const pnlPct = costBasis > 0 ? (pnl / costBasis) * 100 : 0;

        recordSellStats(i, pnl);

        cash = netProceeds;
        qty = 0;
        totalFees += fee;
        if (strategyId === 'grid') {
          gridTranches = 0;
          gridAnchor = close[i];
        }
        if (includeSeries) {
          trades.push({ type: 'SELL', reason, index: i, price: fillPrice, entryIdx, pnlPct });
        }
        entryPrice = 0;
        entryIdx = -1;
        closedByRisk = true;
      }
    }

    // 2. Mark-to-market at bar[i].close
    const curEq = cash + qty * close[i];
    if (curEq > peakEquity) peakEquity = curEq;
    const dd = peakEquity > 0 ? (curEq - peakEquity) / peakEquity : 0;
    if (dd < maxDrawdown) maxDrawdown = dd;

    if (i > 0 && prevEq > 0) {
      const r = (curEq - prevEq) / prevEq;
      retCount++;
      const delta = r - retMean;
      retMean += delta / retCount;
      retM2 += delta * (r - retMean);

      if (hasSplit) {
        if (i < splitIdx) {
          isRetCount++;
          const d = r - isRetMean;
          isRetMean += d / isRetCount;
          isRetM2 += d * (r - isRetMean);
        } else {
          oosRetCount++;
          const d = r - oosRetMean;
          oosRetMean += d / oosRetCount;
          oosRetM2 += d * (r - oosRetMean);
        }
      }
    }

    if (hasSplit) {
      if (i < splitIdx) {
        if (curEq > isPeak) isPeak = curEq;
        const isdd = isPeak > 0 ? (curEq - isPeak) / isPeak : 0;
        if (isdd < isMaxDD) isMaxDD = isdd;
        isEndEq = curEq;
        if (i === splitIdx - 1) {
          oosStartEq = curEq;
          oosPeak = curEq;
        }
      } else {
        if (curEq > oosPeak) oosPeak = curEq;
        const oosdd = oosPeak > 0 ? (curEq - oosPeak) / oosPeak : 0;
        if (oosdd < oosMaxDD) oosMaxDD = oosdd;
      }
    }

    prevEq = curEq;

    if (includeSeries) {
      equity[i] = curEq;
      benchmark[i] = benchQty * close[i];
      drawdown[i] = dd * 100;
    }

    // 3. Evaluate strategy signal on bar[i].close -> schedule for bar[i+1].open
    if (i < n - 1 && !closedByRisk) {
      if (strategyId === 'dual_ma') {
        if (i > 0 && !Number.isNaN(slowArr[i - 1])) {
          const prevDiff = fastArr[i - 1] - slowArr[i - 1];
          const curDiff = fastArr[i] - slowArr[i];
          if (prevDiff <= 0 && curDiff > 0 && qty === 0) pendingOrder = 1;
          else if (prevDiff >= 0 && curDiff < 0 && qty > 0) pendingOrder = -1;
        }
      } else if (strategyId === 'bollinger') {
        if (!Number.isNaN(bb.lower[i])) {
          if (qty === 0 && close[i] < bb.lower[i]) pendingOrder = 1;
          else if (qty > 0 && close[i] >= bb.mid[i]) pendingOrder = -1;
        }
      } else if (strategyId === 'rsi_revert') {
        const oversold = Number(p.oversold);
        const overbought = Math.min(88, 100 - oversold);
        if (i > 0 && !Number.isNaN(rsiArr[i - 1])) {
          if (qty === 0 && rsiArr[i - 1] < oversold && rsiArr[i] >= oversold) {
            pendingOrder = 1;
          } else if (qty > 0 && rsiArr[i] >= overbought) {
            pendingOrder = -1;
          }
        }
      } else if (strategyId === 'grid') {
        if (close[i] <= gridAnchor * (1 - gridStep) && gridTranches < maxLevels) {
          pendingOrder = 1;
        } else if (close[i] >= gridAnchor * (1 + gridStep) && gridTranches > 0) {
          pendingOrder = -1;
        } else if (gridTranches === 0 && close[i] > gridAnchor * (1 + gridStep * 1.5)) {
          gridAnchor = close[i];
        }
      }
    }

    if (strategyId === 'grid' && includeSeries) {
      gridAnchorArr[i] = gridAnchor;
      gridUpperArr[i] = gridAnchor * (1 + gridStep);
      gridLowerArr[i] = gridAnchor * (1 - gridStep);
    }
  }

  // Final metrics
  const finalEquity = cash + qty * close[n - 1];
  const totalReturn = ((finalEquity - initialCapital) / initialCapital) * 100;
  const benchmarkReturn = ((close[n - 1] - open[0]) / Math.max(open[0], 1e-6)) * 100;

  const tradingDaysPerYear = dataset.tradingDaysPerYear || 0;
  const barsPerYear =
    tradingDaysPerYear > 0
      ? tradingDaysPerYear
      : (365 * 24 * 3600) / Math.max(stepSec, 60);
  const totalYears = Math.max(0.01, n / barsPerYear);
  const annualizedReturn =
    finalEquity > 0
      ? (Math.pow(finalEquity / initialCapital, 1 / totalYears) - 1) * 100
      : -100;

  const sharpeRatio = computeWelfordSharpe(retCount, retMean, retM2, barsPerYear);

  const tradeCount = closedTradeCount;
  const winRate = tradeCount > 0 ? (winningTrades / tradeCount) * 100 : 0;
  const profitFactor =
    grossLoss > 1e-6 ? grossProfit / grossLoss : grossProfit > 0 ? 9.99 : 0;

  let splitMetrics = null;
  if (hasSplit) {
    const isReturn = ((isEndEq - initialCapital) / initialCapital) * 100;
    const oosReturn = ((finalEquity - oosStartEq) / Math.max(oosStartEq, 1e-6)) * 100;
    splitMetrics = {
      splitIdx,
      splitRatio: oosSplitRatio,
      inSample: {
        totalReturn: Number(isReturn.toFixed(2)),
        maxDrawdown: Number((isMaxDD * 100).toFixed(2)),
        sharpeRatio: computeWelfordSharpe(isRetCount, isRetMean, isRetM2, barsPerYear),
        tradeCount: isTradeCount,
      },
      outOfSample: {
        totalReturn: Number(oosReturn.toFixed(2)),
        maxDrawdown: Number((oosMaxDD * 100).toFixed(2)),
        sharpeRatio: computeWelfordSharpe(oosRetCount, oosRetMean, oosRetM2, barsPerYear),
        tradeCount: oosTradeCount,
      },
    };
  }

  return {
    strategyId,
    params: p,
    metrics: {
      finalEquity: Number(finalEquity.toFixed(2)),
      totalReturn: Number(totalReturn.toFixed(2)),
      annualizedReturn: Number(annualizedReturn.toFixed(2)),
      benchmarkReturn: Number(benchmarkReturn.toFixed(2)),
      alpha: Number((totalReturn - benchmarkReturn).toFixed(2)),
      maxDrawdown: Number((maxDrawdown * 100).toFixed(2)),
      sharpeRatio,
      tradeCount,
      winRate: Number(winRate.toFixed(1)),
      profitFactor: Number(Math.min(99.9, profitFactor).toFixed(2)),
      totalFees: Number(totalFees.toFixed(2)),
    },
    splitMetrics,
    equity,
    benchmark,
    drawdown,
    trades: includeSeries ? trades : [],
    overlays,
    extraSeries,
  };
}

/**
 * 10x10 Parameter Grid Optimization (100 combinations)
 * Supports full-sample or strict 70/30 In-Sample-only optimization (zero-copy subarray slice)
 * followed by Out-of-Sample verification on the winning parameter pair.
 */
export function runGridOptimization(dataset, options = {}) {
  const {
    strategyId = 'dual_ma',
    gridSize = 10,
    feeRate = 0.0005,
    slippage = 0.0002,
    stopLoss = 0,
    takeProfit = 0,
    oosSplitRatio = 1.0,
  } = options;
  const def = STRATEGY_DEFS[strategyId] || STRATEGY_DEFS.dual_ma;
  const [p1Spec, p2Spec] = def.params;

  const n = dataset.close.length;
  const hasSplit = oosSplitRatio >= 0.5 && oosSplitRatio < 0.99 && n >= 40;
  const splitIdx = hasSplit ? Math.floor(n * oosSplitRatio) : n;

  // Zero-copy TypedArray subarray view of In-Sample period only (prevents data snooping)
  if (splitIdx < 30) throw new Error("训练区间至少需要 30 根 K 线");
  const optDataset = hasSplit
    ? {
        id: dataset.id,
        symbol: dataset.symbol,
        length: splitIdx,
        tradingDaysPerYear: dataset.tradingDaysPerYear,
        stepSec: dataset.stepSec,
        time: dataset.time.subarray(0, splitIdx),
        open: dataset.open.subarray(0, splitIdx),
        high: dataset.high.subarray(0, splitIdx),
        low: dataset.low.subarray(0, splitIdx),
        close: dataset.close.subarray(0, splitIdx),
        volume: dataset.volume.subarray(0, splitIdx),
      }
    : dataset;

  const makeAxis = (spec) => {
    const [lo, hi] = spec.optRange;
    const arr = [];
    for (let i = 0; i < gridSize; i++) {
      const raw = lo + ((hi - lo) * i) / Math.max(1, gridSize - 1);
      const snapped = Math.round(raw / spec.step) * spec.step;
      arr.push(Number(snapped.toFixed(2)));
    }
    return arr;
  };

  const xValues = makeAxis(p1Spec);
  const yValues = makeAxis(p2Spec);
  const cells = [];
  let best = null;

  for (let yi = 0; yi < yValues.length; yi++) {
    for (let xi = 0; xi < xValues.length; xi++) {
      const v1 = xValues[xi];
      const v2 = yValues[yi];

      if (strategyId === 'dual_ma' && v1 >= v2 - 2) {
        cells.push({ xi, yi, v1, v2, valid: false, sharpe: null, totalReturn: null, maxDrawdown: null });
        continue;
      }

      const res = runBacktest(optDataset, {
        strategyId,
        params: { [p1Spec.key]: v1, [p2Spec.key]: v2 },
        feeRate,
        slippage,
        stopLoss,
        takeProfit,
        includeSeries: false,
      });

      const cell = {
        xi,
        yi,
        v1,
        v2,
        valid: true,
        sharpe: res.metrics.sharpeRatio,
        totalReturn: res.metrics.totalReturn,
        maxDrawdown: res.metrics.maxDrawdown,
        tradeCount: res.metrics.tradeCount,
      };
      cells.push(cell);

      const score = cell.tradeCount >= 5 ? cell.sharpe : cell.sharpe - 5;
      if (!best || score > best.score) {
        best = { ...cell, score };
      }
    }
  }

  if (hasSplit) {
    // Attach OOS verification metrics to top Sharpe, Return, and Drawdown winners
    const winners = new Set();
    if (best) winners.add(best);
    let bestRet = null;
    let bestDD = null;
    for (const c of cells) {
      if (!c.valid) continue;
      const rScore = c.tradeCount >= 5 ? c.totalReturn : c.totalReturn - 500;
      const dScore = c.tradeCount >= 5 ? c.maxDrawdown : c.maxDrawdown - 500;
      if (!bestRet || rScore > bestRet._rScore) bestRet = { cell: c, _rScore: rScore };
      if (!bestDD || dScore > bestDD._dScore) bestDD = { cell: c, _dScore: dScore };
    }
    if (bestRet) winners.add(bestRet.cell);
    if (bestDD) winners.add(bestDD.cell);

    for (const wCell of winners) {
      const verifyRes = runBacktest(dataset, {
        strategyId,
        params: { [p1Spec.key]: wCell.v1, [p2Spec.key]: wCell.v2 },
        feeRate,
        slippage,
        stopLoss,
        takeProfit,
        oosSplitRatio,
        includeSeries: false,
      });
      wCell.oos = verifyRes.splitMetrics?.outOfSample || null;
    }
    if (best) {
      const match = cells.find((c) => c.xi === best.xi && c.yi === best.yi);
      if (match?.oos) best.oos = match.oos;
    }
  }

  return {
    strategyId,
    oosSplitRatio: hasSplit ? oosSplitRatio : 1.0,
    splitIdx: hasSplit ? splitIdx : -1,
    xParam: { key: p1Spec.key, label: p1Spec.label, values: xValues },
    yParam: { key: p2Spec.key, label: p2Spec.label, values: yValues },
    totalRuns: cells.filter((c) => c.valid).length,
    cells,
    best,
  };
}
