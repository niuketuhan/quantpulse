/**
 * Promise-based Web Worker Client with Latest-Wins Cancellation
 * Ensures rapid slider drags never queue stale backtests or block the UI.
 */
export class BacktestWorkerClient {
  constructor() {
    this.worker = new Worker(new URL('./backtest.worker.js', import.meta.url), {
      type: 'module',
    });
    this._reqId = 0;
    this._pending = new Map();
    this._latestBacktestId = 0;
    this._latestOptimizeId = 0;

    this.worker.onmessage = (event) => {
      const { type, requestId, message, ...rest } = event.data;
      const entry = this._pending.get(requestId);
      if (!entry) return;
      this._pending.delete(requestId);

      if (type === 'ERROR') {
        entry.reject(new Error(message || 'Worker 执行失败'));
      } else {
        entry.resolve({ type, ...rest });
      }
    };

    this.worker.onerror = (err) => {
      for (const entry of this._pending.values()) {
        entry.reject(err);
      }
      this._pending.clear();
    };
  }

  _send(type, payload) {
    const requestId = ++this._reqId;
    return new Promise((resolve, reject) => {
      this._pending.set(requestId, { resolve, reject });
      this.worker.postMessage({ type, requestId, payload });
    });
  }

  async setDataset(dataset) {
    // Send compact copies so main thread keeps dataset for 60fps Canvas rendering
    return this._send('SET_DATASET', {
      id: dataset.id,
      symbol: dataset.symbol,
      length: dataset.length,
      stepSec: dataset.stepSec,
      tradingDaysPerYear: dataset.tradingDaysPerYear || 0,
      time: dataset.time,
      open: dataset.open,
      high: dataset.high,
      low: dataset.low,
      close: dataset.close,
      volume: dataset.volume,
    });
  }

  async runBacktest(options) {
    const tag = ++this._latestBacktestId;
    const res = await this._send('RUN_BACKTEST', options);
    return { ...res, isStale: tag !== this._latestBacktestId };
  }

  async runOptimize(options) {
    const tag = ++this._latestOptimizeId;
    const res = await this._send('RUN_OPTIMIZE', options);
    return { ...res, isStale: tag !== this._latestOptimizeId };
  }

  dispose() {
    this.worker.terminate();
    this._pending.clear();
  }
}
