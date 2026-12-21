import { runBacktest, runGridOptimization } from '../core/backtestEngine.js';

/**
 * Dedicated Web Worker for Off-Main-Thread Backtesting & 100-Combo Parameter Grid Search
 * Keeps the active dataset cached inside Worker memory so slider drags only send tiny JSON params.
 */
let cachedDataset = null;

self.onmessage = (event) => {
  const { type, requestId, payload } = event.data;
  const t0 = performance.now();

  try {
    if (type === 'SET_DATASET') {
      cachedDataset = payload;
      self.postMessage({
        type: 'DATASET_READY',
        requestId,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        length: cachedDataset.length,
      });
      return;
    }

    if (!cachedDataset) {
      throw new Error('Worker 尚未加载行情数据');
    }

    if (type === 'RUN_BACKTEST') {
      const result = runBacktest(cachedDataset, {
        ...payload,
        includeSeries: true,
      });

      const transferables = [];
      if (result.equity) transferables.push(result.equity.buffer);
      if (result.benchmark) transferables.push(result.benchmark.buffer);
      if (result.drawdown) transferables.push(result.drawdown.buffer);
      for (const ov of result.overlays) {
        if (ov.values?.buffer) transferables.push(ov.values.buffer);
      }
      if (result.extraSeries?.values?.buffer) {
        transferables.push(result.extraSeries.values.buffer);
      }

      self.postMessage(
        {
          type: 'BACKTEST_RESULT',
          requestId,
          elapsedMs: Number((performance.now() - t0).toFixed(2)),
          result,
        },
        transferables
      );
      return;
    }

    if (type === 'RUN_OPTIMIZE') {
      const gridResult = runGridOptimization(cachedDataset, payload);
      self.postMessage({
        type: 'OPTIMIZE_RESULT',
        requestId,
        elapsedMs: Number((performance.now() - t0).toFixed(2)),
        result: gridResult,
      });
      return;
    }
  } catch (err) {
    self.postMessage({
      type: 'ERROR',
      requestId,
      message: err?.message || String(err),
    });
  }
};
