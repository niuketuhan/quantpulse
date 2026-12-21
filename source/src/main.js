import { generatePresetDataset, parseOHLCVCSV } from './core/marketData.js';
import { STRATEGY_DEFS } from './core/backtestEngine.js';
import {validateStrategy,storageKey} from './core/aiStrategy.js';
import {readStrategies,saveStrategy,deleteStrategy} from './core/strategyLibrary.js';
import { BacktestWorkerClient } from './worker/workerClient.js';
import { KLineChart } from './charts/klineChart.js';
import { EquityChart } from './charts/equityChart.js';
import { HeatmapCanvas } from './charts/heatmapCanvas.js';
import { formatMoney, formatPrice, formatReturnPct, formatTimestamp } from './charts/themePalettes.js';

const THEME_STORAGE_KEY = 'quantpulse_theme';

const state = {
  theme: 'dark',
  assetId: 'BTC_1H',
  dataset: null,
  strategyId: 'dual_ma',
  customId: null,
  params: {},
  feeRate: 0.0005,
  slippage: 0.0002,
  stopLoss: 0,
  takeProfit: 0,
  oosSplitRatio: 1.0,
  heatmapMetric: 'sharpe',
  backtestResult: null,
  gridResult: null,
  hoverIdx: -1,
  activeTab: 'strategy',
  isOptimizing: false,
  returnMode: 'cumulative',
  showDrawdown: true,
  returnTop: false,
  returnExpanded: false,
  returnPanePct: 38,
  tdxAvailable: false,
  tdxStatus: null,
  tdxAdj: 'qfq',
  tdxFilterMarket: 'all',
  tdxFilterType: 'all',
  tdxFilterPreset: 'all',
  tdxResults: [],
  tdxSelectedRowIdx: 0,
  macroData: null,
};

const dom = {
  assetSelector: document.getElementById('asset-selector'),
  assetButtons: Array.from(document.querySelectorAll('#asset-selector .seg-btn')),
  btnTdxPicker: document.getElementById('btn-tdx-picker'),
  tdxPickerLabel: document.getElementById('tdx-picker-label'),
  adjSeg: document.getElementById('adj-seg'),
  adjButtons: Array.from(document.querySelectorAll('#adj-seg .mini-seg-btn')),
  tdxModal: document.getElementById('tdx-modal'),
  tdxModalSub: document.getElementById('tdx-modal-sub'),
  btnTdxClose: document.getElementById('btn-tdx-close'),
  tdxSearchInput: document.getElementById('tdx-search-input'),
  tdxMarketButtons: Array.from(document.querySelectorAll('#tdx-market-seg .mini-seg-btn')),
  tdxTypeButtons: Array.from(document.querySelectorAll('#tdx-type-seg .mini-seg-btn')),
  tdxPresetButtons: Array.from(document.querySelectorAll('#tdx-preset-seg .mini-seg-btn')),
  tdxResults: document.getElementById('tdx-results'),
  quantSecInd: document.getElementById('quant-sec-ind'),
  quantSecFactors: document.getElementById('quant-sec-factors'),
  quantMacroDate: document.getElementById('quant-macro-date'),
  quantMacroGrid: document.getElementById('quant-macro-grid'),
  quantIndustriesList: document.getElementById('quant-industries-list'),
  quantLhbDate: document.getElementById('quant-lhb-date'),
  quantLhbList: document.getElementById('quant-lhb-list'),
  quantCatalogList: document.getElementById('quant-catalog-list'),
  telBars: document.getElementById('tel-bars'),
  telCanvas: document.getElementById('tel-canvas'),
  telWorker: document.getElementById('tel-worker'),
  csvInput: document.getElementById('csv-file-input'),
  btnImportCsv: document.getElementById('btn-import-csv'),
  btnSampleCsv: document.getElementById('btn-sample-csv'),
  btnTheme: document.getElementById('btn-theme-toggle'),
  themeLabel: document.getElementById('theme-label'),
  hudSymbol: document.getElementById('hud-symbol'),
  hudTime: document.getElementById('hud-time'),
  hudO: document.getElementById('hud-o'),
  hudH: document.getElementById('hud-h'),
  hudL: document.getElementById('hud-l'),
  hudC: document.getElementById('hud-c'),
  hudChg: document.getElementById('hud-chg'),
  hudV: document.getElementById('hud-v'),
  hudOverlays: document.getElementById('hud-overlays'),
  btnZoomIn: document.getElementById('btn-zoom-in'),
  btnZoomOut: document.getElementById('btn-zoom-out'),
  btnResetView: document.getElementById('btn-reset-view'),
  btnFitAll: document.getElementById('btn-fit-all'),
  stage: document.querySelector('.stage'),
  stageSplitter: document.getElementById('stage-splitter'),
  equityPanel: document.getElementById('equity-panel'),
  subRet: document.getElementById('sub-ret'),
  subBench: document.getElementById('sub-bench'),
  subDd: document.getElementById('sub-dd'),
  returnModeButtons: Array.from(document.querySelectorAll('#return-mode-seg .mini-seg-btn')),
  btnToggleDd: document.getElementById('btn-toggle-dd'),
  btnPinTop: document.getElementById('btn-pin-top'),
  btnExpandReturn: document.getElementById('btn-expand-return'),
  klineWrap: document.getElementById('kline-wrap'),
  equityWrap: document.getElementById('equity-wrap'),
  heatmapWrap: document.getElementById('heatmap-wrap'),
  klineCanvas: document.getElementById('kline-canvas'),
  equityCanvas: document.getElementById('equity-canvas'),
  heatmapCanvas: document.getElementById('heatmap-canvas'),
  kpiReturn: document.getElementById('kpi-return'),
  kpiAlpha: document.getElementById('kpi-alpha'),
  kpiAnnual: document.getElementById('kpi-annual'),
  kpiBench: document.getElementById('kpi-bench'),
  kpiDd: document.getElementById('kpi-dd'),
  kpiEquity: document.getElementById('kpi-equity'),
  kpiSharpe: document.getElementById('kpi-sharpe'),
  kpiWinrate: document.getElementById('kpi-winrate'),
  kpiPf: document.getElementById('kpi-pf'),
  kpiTrades: document.getElementById('kpi-trades'),
  kpiFees: document.getElementById('kpi-fees'),
  tabButtons: Array.from(document.querySelectorAll('.panel-tabs .tab-btn')),
  tabPanels: {
    strategy: document.getElementById('panel-strategy'),
    optimize: document.getElementById('panel-optimize'),
    trades: document.getElementById('panel-trades'),
    quant: document.getElementById('panel-quant'),
  },
  strategyGrid: document.getElementById('strategy-grid'),
  strategySummary: document.getElementById('strategy-summary'),
  paramList: document.getElementById('param-list'),
  sliderFee: document.getElementById('slider-fee'),
  sliderSlip: document.getElementById('slider-slip'),
  sliderSl: document.getElementById('slider-sl'),
  sliderTp: document.getElementById('slider-tp'),
  valFee: document.getElementById('val-fee'),
  valSlip: document.getElementById('val-slip'),
  valSl: document.getElementById('val-sl'),
  valTp: document.getElementById('val-tp'),
  frictionPreview: document.getElementById('friction-preview'),
  oosButtons: Array.from(document.querySelectorAll('#oos-mode-seg .mini-seg-btn')),
  metricButtons: Array.from(document.querySelectorAll('#heatmap-metric-seg .mini-seg-btn')),
  legendLo: document.getElementById('legend-lo'),
  legendHi: document.getElementById('legend-hi'),
  btnRunOptimize: document.getElementById('btn-run-optimize'),
  optMeta: document.getElementById('opt-meta'),
  axisXLabel: document.getElementById('axis-x-label'),
  axisYLabel: document.getElementById('axis-y-label'),
  inspectorTitle: document.getElementById('inspector-title'),
  inspectorStats: document.getElementById('inspector-stats'),
  btnApplyBest: document.getElementById('btn-apply-best'),
  tradesCountBadge: document.getElementById('trades-count-badge'),
  btnExportTrades: document.getElementById('btn-export-trades'),
  tradesList: document.getElementById('trades-list'),
  dropOverlay: document.getElementById('drop-overlay'),
  toastHost: document.getElementById('toast-host'),
};

const workerClient = new BacktestWorkerClient();

let lastTelemetryTime = 0;
const klineChart = new KLineChart(dom.klineCanvas, {
  onViewportChange: (s, e) => {
    equityChart.setViewport(s, e);
  },
  onHover: (idx) => {
    state.hoverIdx = idx;
    equityChart.setHover(idx);
    updateHudSnapshot(idx);
  },
  onTelemetry: ({ renderMs, lodMode, cached }) => {
    const now = performance.now();
    if (now - lastTelemetryTime < 90) return;
    lastTelemetryTime = now;
    const tag = cached ? ' · CACHE' : lodMode ? ' · LOD' : '';
    const msText = `${renderMs.toFixed(2)} ms${tag}`;
    dom.telCanvas.textContent = msText;
    dom.telCanvas.classList.toggle('fast', renderMs < 4);
  },
});

const equityChart = new EquityChart(dom.equityCanvas, {
  onHover: (idx) => {
    state.hoverIdx = idx;
    klineChart.setExternalHover(idx);
    updateHudSnapshot(idx);
  },
  onWheel: (anchorRatio, factor) => {
    klineChart.zoomAround(anchorRatio, factor);
  },
  onPan: (deltaBars) => {
    klineChart.panBy(deltaBars);
  },
  onReadout: ({ strategyRet, benchRet, drawdown }) => {
    dom.subRet.textContent = formatReturnPct(strategyRet, 2);
    dom.subRet.className = strategyRet >= 0 ? 'pos' : 'neg';
    dom.subBench.textContent = formatReturnPct(benchRet, 2);
    dom.subDd.textContent = `${drawdown.toFixed(2)}%`;
    dom.subDd.className = drawdown < -15 ? 'high' : '';
  },
});

const heatmapChart = new HeatmapCanvas(dom.heatmapCanvas, {
  onHoverCell: (cell) => {
    updateOptInspector(cell || heatmapChart.getBestCellForMetric() || null, Boolean(cell));
  },
  onSelectCell: (cell) => {
    applyOptimizerCell(cell);
  },
});

function showToast(message, kind = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = message;
  dom.toastHost.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3200);
}

function applyTheme(nextTheme, animate = true) {
  const target = nextTheme === 'silver' ? 'silver' : 'dark';
  const commit = () => {
    state.theme = target;
    document.documentElement.setAttribute('data-theme', target);
    dom.themeLabel.textContent = target === 'dark' ? 'SILVER' : 'OBSIDIAN';
    localStorage.setItem(THEME_STORAGE_KEY, target);
    klineChart.setTheme(target);
    equityChart.setTheme(target);
    heatmapChart.setTheme(target);
  };

  if (animate && typeof document.startViewTransition === 'function') {
    document.startViewTransition(commit);
  } else {
    commit();
  }
}

function defaultParamsFor(strategyId) {
  const def = STRATEGY_DEFS[strategyId] || STRATEGY_DEFS.dual_ma;
  const out = {};
  for (const spec of def.params) {
    out[spec.key] = spec.default;
  }
  return out;
}

function formatParamValue(spec, val) {
  const decimals = String(spec.step).includes('.') ? String(spec.step).split('.')[1].length : 0;
  const num = Number(val).toFixed(decimals);
  return spec.key === 'stepPct' ? `${num}%` : num;
}

function renderStrategyCards() {
  dom.strategyGrid.innerHTML = '';
  for (const def of Object.values(STRATEGY_DEFS)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `strat-card${!state.customId && def.id === state.strategyId ? ' active' : ''}`;
    btn.dataset.strategy = def.id;
    btn.innerHTML = `
      <div class="strat-code">${def.code}</div>
      <div class="strat-name">${def.name}</div>
    `;
    btn.addEventListener('click', () => selectStrategy(def.id));
    dom.strategyGrid.appendChild(btn);
  }
  for(const saved of readStrategies()){
    const btn=document.createElement('button');
    btn.type='button';
    btn.className='strat-card'+(state.customId===saved.id?' active':'');
    btn.dataset.custom=saved.id;
    const code=document.createElement('div');code.className='strat-code';code.textContent='CUSTOM · '+STRATEGY_DEFS[saved.strategyId].code;
    const name=document.createElement('div');name.className='strat-name';name.textContent=saved.name;
    btn.append(code,name);btn.title=saved.explanation;
    btn.onclick=async()=>{
      state.customId=saved.id;state.strategyId=saved.strategyId;state.params={...saved.params};
      renderStrategyCards();renderParamSliders();resetOptimizerState();await triggerBacktest();
    };
    dom.strategyGrid.appendChild(btn);
  }
  const action=(text,fn)=>{const b=document.createElement('button');b.type='button';b.className='strat-card';b.textContent=text;b.onclick=fn;dom.strategyGrid.appendChild(b)};
  action('＋ 新建策略',openStrategyDialog);
  action('AI 生成策略 ↗',()=>{location.href='./ai.html'});
  if(state.customId){
    action('保存当前参数',()=>{
      try{
        const old=readStrategies().find(r=>r.id===state.customId);
        saveStrategy({strategyId:state.strategyId,params:state.params,explanation:old?.explanation||'手动配置'},old?.name,state.customId);
        renderStrategyCards();showToast('参数已保存','info');
      }catch(e){showToast(e.message,'error')}
    });
    action('删除当前策略',async()=>{
      if(!confirm('删除当前自定义策略？'))return;
      try{deleteStrategy(state.customId);state.customId=null;await selectStrategy('dual_ma',true)}catch(e){showToast(e.message,'error')}
    });
  }
  const activeDef = STRATEGY_DEFS[state.strategyId];
  dom.strategySummary.textContent = readStrategies().find(r=>r.id===state.customId)?.explanation||activeDef.summary;
}

function openStrategyDialog(){
  document.getElementById('new-strategy-dialog')?.remove();
  const dialog=document.createElement('dialog');dialog.id='new-strategy-dialog';
  dialog.style.cssText='background:var(--bg,#101923);color:var(--text,#e4edf7);border:1px solid #52677c;border-radius:12px;padding:22px;max-width:94vw;width:460px';
  dialog.innerHTML='<form method="dialog"><h2>新建策略</h2><label>策略名称<input id="custom-name" maxlength="40" required value="我的策略" style="display:block;width:100%;margin:8px 0;padding:8px"></label><label>基础策略<select id="custom-base" style="display:block;width:100%;margin:8px 0;padding:8px"></select></label><div id="custom-params"></div><p id="custom-error" role="status"></p><button value="cancel">取消</button> <button type="button" id="custom-create">创建并回测</button></form>';
  document.body.appendChild(dialog);
  const select=dialog.querySelector('#custom-base');
  for(const d of Object.values(STRATEGY_DEFS)){const o=document.createElement('option');o.value=d.id;o.textContent=d.name;select.append(o)}
  const fields=()=>{
    const box=dialog.querySelector('#custom-params');box.replaceChildren();
    for(const p of STRATEGY_DEFS[select.value].params){
      const label=document.createElement('label');label.textContent=p.label;
      const input=document.createElement('input');Object.assign(input,{type:'number',min:p.min,max:p.max,step:p.step,value:p.default});input.dataset.param=p.key;input.required=true;input.style.cssText='display:block;width:100%;padding:8px;margin:8px 0';label.append(input);box.append(label);
    }
  };
  select.onchange=fields;fields();
  dialog.querySelector('#custom-create').onclick=async()=>{
    if(!dialog.querySelector('form').reportValidity())return;
    try{
      const saved=saveStrategy({strategyId:select.value,params:Object.fromEntries([...dialog.querySelectorAll('[data-param]')].map(i=>[i.dataset.param,Number(i.value)])),explanation:'手动创建。'+STRATEGY_DEFS[select.value].summary},dialog.querySelector('#custom-name').value);
      state.customId=saved.id;state.strategyId=saved.strategyId;state.params={...saved.params};
      dialog.close();renderStrategyCards();renderParamSliders();resetOptimizerState();await triggerBacktest();
    }catch(e){dialog.querySelector('#custom-error').textContent=e.message}
  };
  dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
}

function renderParamSliders() {
  const def = STRATEGY_DEFS[state.strategyId];
  dom.paramList.innerHTML = '';

  for (const spec of def.params) {
    const curVal = state.params[spec.key] ?? spec.default;
    const item = document.createElement('div');
    item.className = 'param-item';

    const top = document.createElement('div');
    top.className = 'param-top';
    const label = document.createElement('label');
    label.htmlFor = `param-${spec.key}`;
    label.textContent = spec.label;

    const valSpan = document.createElement('span');
    valSpan.className = 'param-val';
    valSpan.id = `param-val-${spec.key}`;
    valSpan.textContent = formatParamValue(spec, curVal);

    top.append(label, valSpan);

    const input = document.createElement('input');
    input.type = 'range';
    input.id = `param-${spec.key}`;
    input.min = String(spec.min);
    input.max = String(spec.max);
    input.step = String(spec.step);
    input.value = String(curVal);

    input.addEventListener('input', () => {
      let nextVal = Number(input.value);
      state.params[spec.key] = nextVal;

      // Keep Dual EMA invariant: fast <= slow - 2
      if (state.strategyId === 'dual_ma') {
        if (spec.key === 'fast' && nextVal >= state.params.slow - 2) {
          const bumpedSlow = Math.min(200, nextVal + 2);
          state.params.slow = bumpedSlow;
          const slowInput = document.getElementById('param-slow');
          const slowVal = document.getElementById('param-val-slow');
          if (slowInput) slowInput.value = String(bumpedSlow);
          if (slowVal) slowVal.textContent = String(bumpedSlow);
          if (nextVal >= bumpedSlow - 2) {
            nextVal = bumpedSlow - 2;
            state.params.fast = nextVal;
            input.value = String(nextVal);
          }
        } else if (spec.key === 'slow' && nextVal <= state.params.fast + 2) {
          const loweredFast = Math.max(5, nextVal - 2);
          state.params.fast = loweredFast;
          const fastInput = document.getElementById('param-fast');
          const fastVal = document.getElementById('param-val-fast');
          if (fastInput) fastInput.value = String(loweredFast);
          if (fastVal) fastVal.textContent = String(loweredFast);
        }
      }

      valSpan.textContent = formatParamValue(spec, state.params[spec.key]);
      if (state.gridResult) {
        const [p1, p2] = def.params;
        heatmapChart.syncSelection(state.params[p1.key], state.params[p2.key]);
      }
      triggerBacktest();
    });

    const hints = document.createElement('div');
    hints.className = 'param-range-hints';
    hints.innerHTML = `<span>${spec.min}</span><span>${spec.max}</span>`;

    item.append(top, input, hints);
    dom.paramList.appendChild(item);
  }

  const [p1, p2] = def.params;
  dom.axisXLabel.textContent = `X: ${p1.label}`;
  dom.axisYLabel.textContent = `Y: ${p2.label}`;
}

function updateHudSnapshot(idx = -1) {
  const snap = klineChart.getBarSnapshot(idx);
  if (!snap) return;

  const isDaily = (state.dataset?.stepSec || 3600) >= 86400;
  dom.hudTime.textContent = formatTimestamp(snap.time, false, isDaily);
  dom.hudO.textContent = formatPrice(snap.open);
  dom.hudH.textContent = formatPrice(snap.high);
  dom.hudL.textContent = formatPrice(snap.low);
  dom.hudC.textContent = formatPrice(snap.close);
  dom.hudV.textContent = Math.round(snap.volume).toLocaleString();

  const chgStr = `${snap.changePct >= 0 ? '+' : ''}${snap.changePct.toFixed(2)}%`;
  dom.hudChg.textContent = chgStr;
  dom.hudChg.className = `hud-chg ${snap.changePct >= 0 ? 'up' : 'down'}`;

  dom.hudOverlays.innerHTML = '';
  for (const ov of snap.overlays) {
    if (!Number.isFinite(ov.value)) continue;
    const span = document.createElement('span');
    span.className = `hud-ov-item ${ov.role === 'primary' ? 'primary' : ''}`;
    span.textContent = `${ov.name}: ${formatPrice(ov.value)}`;
    dom.hudOverlays.appendChild(span);
  }
  if (snap.extra && Number.isFinite(snap.extra.value)) {
    const span = document.createElement('span');
    span.className = 'hud-ov-item primary';
    span.textContent = `${snap.extra.name}: ${snap.extra.value.toFixed(1)}`;
    dom.hudOverlays.appendChild(span);
  }
}

function renderKPIs(metrics) {
  if (!metrics) return;
  const fmtSigned = (v) => {
    const abs = Math.abs(v);
    const digits = abs >= 1000 ? 0 : 2;
    return `${v >= 0 ? '+' : ''}${v.toFixed(digits)}%`;
  };

  dom.kpiReturn.textContent = fmtSigned(metrics.totalReturn);
  dom.kpiReturn.className = `kpi-value ${metrics.totalReturn >= 0 ? 'pos' : 'neg'}`;
  dom.kpiAlpha.textContent = `Alpha ${fmtSigned(metrics.alpha)}`;

  dom.kpiAnnual.textContent = fmtSigned(metrics.annualizedReturn);
  dom.kpiAnnual.className = `kpi-value ${metrics.annualizedReturn >= 0 ? 'pos' : 'neg'}`;
  dom.kpiBench.textContent = `基准 ${fmtSigned(metrics.benchmarkReturn)}`;

  dom.kpiDd.textContent = `${metrics.maxDrawdown.toFixed(2)}%`;
  dom.kpiDd.className = `kpi-value ${metrics.maxDrawdown < -25 ? 'neg' : ''}`;
  dom.kpiEquity.textContent = `期末 ${formatMoney(metrics.finalEquity)}`;

  dom.kpiSharpe.textContent = metrics.sharpeRatio.toFixed(2);
  dom.kpiSharpe.className = `kpi-value ${metrics.sharpeRatio >= 1 ? 'pos' : metrics.sharpeRatio < 0 ? 'neg' : 'accent'}`;

  dom.kpiWinrate.textContent = `${metrics.winRate.toFixed(1)}%`;
  dom.kpiPf.textContent = `PF ${metrics.profitFactor.toFixed(2)}`;

  dom.kpiTrades.textContent = `${metrics.tradeCount} 笔`;
  dom.kpiFees.textContent = `Fee ${formatMoney(metrics.totalFees)}`;
}

function renderTrades(trades) {
  const closedCount = trades.filter((t) => t.type === 'SELL').length;
  dom.tradesCountBadge.textContent = `平仓 ${closedCount} · 总成交 ${trades.length}`;
  dom.tradesList.innerHTML = '';

  if (trades.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'inspector-stats';
    empty.style.padding = '12px 4px';
    empty.textContent = '当前参数下无撮合记录，请调小周期或切换策略。';
    dom.tradesList.appendChild(empty);
    return;
  }

  const recent = trades.slice(-80).reverse();
  const frag = document.createDocumentFragment();
  const isDaily = (state.dataset?.stepSec || 3600) >= 86400;
  for (const tr of recent) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'trade-row';
    const isBuy = tr.type === 'BUY';
    const ts = state.dataset ? formatTimestamp(state.dataset.time[tr.index], true, isDaily) : '--';
    const pnlText = Number.isFinite(tr.pnlPct)
      ? `${tr.pnlPct >= 0 ? '+' : ''}${tr.pnlPct.toFixed(2)}%`
      : '建仓';
    const pnlCls = Number.isFinite(tr.pnlPct) ? (tr.pnlPct >= 0 ? 'pos' : 'neg') : 'open';

    row.innerHTML = `
      <span class="trade-side ${tr.reason === 'SL' || tr.reason === 'TP' ? 'risk' : isBuy ? 'buy' : 'sell'}">${tr.reason === 'SL' || tr.reason === 'TP' ? tr.reason : tr.type}</span>
      <span>${ts}</span>
      <span>${formatPrice(tr.price)}</span>
      <span class="trade-pnl ${pnlCls}">${pnlText}</span>
    `;
    row.addEventListener('click', () => {
      klineChart.focusBar(tr.index, 180);
      updateHudSnapshot(tr.index);
    });
    frag.appendChild(row);
  }
  dom.tradesList.appendChild(frag);
}

function updateOptInspector(cell, isHover = false) {
  if (!cell || !cell.valid || !state.gridResult) {
    dom.inspectorTitle.textContent = isHover ? '无效参数组合（快线须小于慢线）' : '最优 / 悬停参数组合';
    if (!state.gridResult) {
      dom.inspectorStats.textContent =
        state.oosSplitRatio < 1
          ? '已开启 70/30 防过拟合验证：仅用前 70% 数据寻优，后 30% 独立样本外检验'
          : '点击上方按钮在 Worker 中并行扫描 100 组参数组合';
    }
    return;
  }
  const { xParam, yParam, oosSplitRatio } = state.gridResult;
  const metricName =
    state.heatmapMetric === 'totalReturn'
      ? '最高收益'
      : state.heatmapMetric === 'maxDrawdown'
        ? '最低回撤'
        : '最优夏普';
  dom.inspectorTitle.textContent = isHover
    ? '悬停格参数组合'
    : `${oosSplitRatio < 1 ? '样本内(70%) ' : '全局'}${metricName}组合`;

  let oosLine = '';
  if (!isHover && cell.oos && oosSplitRatio < 1) {
    oosLine = `<br/>样本外(30%)验证: Sharpe <b>${cell.oos.sharpeRatio.toFixed(2)}</b> · 收益 <b>${cell.oos.totalReturn >= 0 ? '+' : ''}${cell.oos.totalReturn.toFixed(2)}%</b> · 回撤 <b>${cell.oos.maxDrawdown.toFixed(2)}%</b>`;
  }

  dom.inspectorStats.innerHTML = `
    ${xParam.label}: <b>${cell.v1}</b> · ${yParam.label}: <b>${cell.v2}</b><br/>
    Sharpe: <b>${cell.sharpe.toFixed(2)}</b> · 收益: <b>${cell.totalReturn >= 0 ? '+' : ''}${cell.totalReturn.toFixed(2)}%</b> · 回撤: <b>${cell.maxDrawdown.toFixed(2)}%</b> <span style="white-space:nowrap">(${cell.tradeCount} 笔)</span>${oosLine}
  `;
}

function resetOptimizerState() {
  state.gridResult = null;
  heatmapChart.setGrid(null);
  dom.optMeta.textContent = '未运行';
  dom.btnApplyBest.disabled = true;
  updateOptInspector(null, false);
}

async function triggerBacktest() {
  if (!state.dataset) return;
  try {
    const res = await workerClient.runBacktest({
      strategyId: state.strategyId,
      params: { ...state.params },
      feeRate: state.feeRate,
      slippage: state.slippage,
      stopLoss: state.stopLoss,
      takeProfit: state.takeProfit,
      oosSplitRatio: state.oosSplitRatio,
    });
    if (res.isStale) return;

    state.backtestResult = res.result;
    dom.telWorker.textContent = `${res.elapsedMs.toFixed(2)} ms`;
    dom.telWorker.classList.toggle('fast', res.elapsedMs < 25);

    const splitIdx = res.result.splitMetrics?.splitIdx ?? -1;
    klineChart.setOosSplitIndex(splitIdx);
    equityChart.setOosSplitIndex(splitIdx);

    klineChart.setBacktestResult(res.result);
    equityChart.setData({
      equity: res.result.equity,
      benchmark: res.result.benchmark,
      drawdown: res.result.drawdown,
    });
    renderKPIs(res.result.metrics);
    renderTrades(res.result.trades);
    updateHudSnapshot(state.hoverIdx);
  } catch (err) {
    showToast(`回测执行失败：${err.message}`, 'error');
  }
}

async function loadDataset(dataset, activeAssetId = null) {
  state.dataset = dataset;
  state.assetId = activeAssetId || dataset.id;
  state.hoverIdx = -1;

  for (const btn of dom.assetButtons) {
    const key = btn.dataset.tdx || btn.dataset.asset;
    btn.classList.toggle('active', key === activeAssetId);
  }

  const showAdj = dataset.assetType === 'stock';
  dom.adjSeg.hidden = !showAdj;
  if (showAdj) {
    for (const b of dom.adjButtons) {
      b.classList.toggle('active', b.dataset.adj === (dataset.adj || state.tdxAdj));
    }
  }

  dom.hudSymbol.textContent = dataset.symbol;
  dom.telBars.textContent = dataset.length.toLocaleString();

  klineChart.setDataset(dataset, true);
  resetOptimizerState();
  updateHudSnapshot(-1);
  refreshSecurityFactors(dataset.tdxCode || null);

  await workerClient.setDataset(dataset);
  await triggerBacktest();
}

function makeFactorCard(label, val, cls = '', sub = '') {
  const card = document.createElement('div');
  card.className = 'qf-card';
  card.innerHTML = `
    <div class="qf-label">${label}</div>
    <div class="qf-val ${cls}">${val}</div>
    ${sub ? `<div class="qf-sub">${sub}</div>` : ''}
  `;
  return card;
}

async function refreshSecurityFactors(tdxCode) {
  dom.quantSecFactors.innerHTML = '';
  if (!tdxCode || !state.tdxAvailable) {
    dom.quantSecInd.textContent = state.dataset?.symbol || '--';
    dom.quantSecFactors.appendChild(
      makeFactorCard('当前标的', '非 A 股基本面标的', '', '切换任意 A 股即可查看 PE/PB/ROE/增长因子')
    );
    return;
  }

  try {
    const resp = await fetch(`/api/tdx/security?code=${encodeURIComponent(tdxCode)}`);
    const data = await resp.json();
    const m = data?.meta;
    if (!m) {
      dom.quantSecInd.textContent = tdxCode.toUpperCase();
      return;
    }

    dom.quantSecInd.textContent = m.industry || (m.asset_type === 'etf' ? 'ETF基金' : 'A股');
    const fmtNum = (v, digits = 2, suffix = '') =>
      Number.isFinite(v) && v !== 0 ? `${v.toFixed(digits)}${suffix}` : '--';
    const fmtSigned = (v, suffix = '%') =>
      Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(1)}${suffix}` : '--';

    dom.quantSecFactors.append(
      makeFactorCard('PE (TTM)', fmtNum(m.pe_ttm, 2), m.pe_ttm > 0 && m.pe_ttm < 20 ? 'pos' : '', `PB ${fmtNum(m.pb, 2)}`),
      makeFactorCard('总市值', Number.isFinite(m.total_cap_yi) && m.total_cap_yi > 0 ? `${Math.round(m.total_cap_yi).toLocaleString()}亿` : '--', 'accent', `换手 ${fmtNum(m.turnover_pct, 2, '%')}`),
      makeFactorCard('ROE (净资产收益率)', fmtNum(m.roe, 2, '%'), m.roe >= 15 ? 'pos' : '', m.report_date ? `财报 ${m.report_date}` : '暂无财报'),
      makeFactorCard('归母净利同比', fmtSigned(m.profit_yoy), m.profit_yoy > 0 ? 'pos' : m.profit_yoy < 0 ? 'neg' : '', `营收同比 ${fmtSigned(m.rev_yoy)}`),
      makeFactorCard('每股收益 / 净资产', Number.isFinite(m.eps) ? `${m.eps.toFixed(2)} 元` : '--', '', `BPS ${fmtNum(m.bps, 2, '元')}`),
      makeFactorCard('毛利率 / 股息率', fmtNum(m.gross_margin, 1, '%'), '', `股息率 ${fmtNum(m.div_yield, 2, '%')}`)
    );
  } catch {
    dom.quantSecInd.textContent = tdxCode.toUpperCase();
  }
}

async function loadMacroSnapshot() {
  if (!state.tdxAvailable) return;
  try {
    const resp = await fetch('/api/tdx/macro');
    const data = await resp.json();
    state.macroData = data;
    renderMacroPanel(data);
  } catch {
    // ignore macro fetch error
  }
}

function renderMacroPanel(data) {
  if (!data) return;
  dom.quantMacroGrid.innerHTML = '';
  const m = data.margin;
  const b = data.bond;
  const n = data.north;
  const e = data.economy;

  dom.quantMacroDate.textContent = m?.trade_date || b?.trade_date || '--';

  const rzyeTril = m?.rzye ? `${(m.rzye / 1e12).toFixed(2)}万亿` : '--';
  const rzjmeYi = Number.isFinite(m?.rzjme) ? `${(m.rzjme / 1e8) >= 0 ? '+' : ''}${(m.rzjme / 1e8).toFixed(1)}亿` : '--';
  const spread = b && Number.isFinite(b.cn_10y) && Number.isFinite(b.us_10y) ? `${(b.cn_10y - b.us_10y).toFixed(2)}%` : '--';
  const northYi = n?.northDealAmtM ? `${(n.northDealAmtM / 100).toFixed(0)}亿` : '--';
  const southNet = Number.isFinite(n?.southNetAmtM) ? `${(n.southNetAmtM / 100) >= 0 ? '+' : ''}${(n.southNetAmtM / 100).toFixed(1)}亿` : '--';

  dom.quantMacroGrid.append(
    makeFactorCard('全市场融资余额', rzyeTril, 'accent', `单日净买 ${rzjmeYi}`),
    makeFactorCard('中债10Y / 美债10Y', b ? `${b.cn_10y?.toFixed(2)}% / ${b.us_10y?.toFixed(2)}%` : '--', '', `利差 ${spread}`),
    makeFactorCard('北向 / 南向成交', northYi, '', `南向净买 ${southNet}`),
    makeFactorCard('制造业 PMI / CPI', e?.pmi ? `${e.pmi.pmi_mfg} / ${e.cpi?.cpi_yoy ?? '--'}%` : '--', e?.pmi?.pmi_mfg >= 50 ? 'pos' : 'neg', `M2同比 ${e?.m2?.m2_yoy ?? '--'}%`)
  );

  dom.quantIndustriesList.innerHTML = '';
  for (const ind of (data.industries || []).slice(0, 6)) {
    const row = document.createElement('div');
    row.className = 'qm-row';
    row.innerHTML = `
      <span class="qm-left">
        <span class="qm-title">${ind.board_name}</span>
        <span class="qm-sub">PB ${ind.pb_mrq?.toFixed(2) ?? '--'} · 市值 ${ind.total_cap ? Math.round(ind.total_cap / 1e8).toLocaleString() + '亿' : '--'}</span>
      </span>
      <span class="qm-right pos">PE ${ind.pe_ttm?.toFixed(1)}</span>
    `;
    dom.quantIndustriesList.appendChild(row);
  }

  dom.quantLhbDate.textContent = data.dragonTigerTop?.[0]?.trade_date || '--';
  dom.quantLhbList.innerHTML = '';
  for (const item of (data.dragonTigerTop || []).slice(0, 6)) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'qm-row';
    const netYi = Number.isFinite(item.net_amt) ? `${(item.net_amt / 1e8) >= 0 ? '+' : ''}${(item.net_amt / 1e8).toFixed(2)}亿` : '--';
    btn.innerHTML = `
      <span class="qm-left">
        <span class="qm-title">${item.name} (${item.raw_code})</span>
        <span class="qm-sub">${item.explanation || '龙虎榜异动'}</span>
      </span>
      <span class="qm-right ${item.net_amt >= 0 ? 'pos' : 'neg'}">${netYi}</span>
    `;
    btn.addEventListener('click', () => loadTdxSecurity(item.code, state.tdxAdj));
    dom.quantLhbList.appendChild(btn);
  }

  dom.quantCatalogList.innerHTML = '';
  for (const c of data.catalog || []) {
    const row = document.createElement('div');
    row.className = 'qm-row';
    row.innerHTML = `
      <span class="qm-left">
        <span class="qm-title">${c.title}</span>
        <span class="qm-sub">${c.source} · ${c.date_range}</span>
      </span>
      <span class="qm-right">${Number(c.row_count).toLocaleString()}</span>
    `;
    dom.quantCatalogList.appendChild(row);
  }
}

async function loadTdxSecurity(code, adj = state.tdxAdj) {
  try {
    const resp = await fetch(`/api/tdx/bars?code=${encodeURIComponent(code)}&adj=${encodeURIComponent(adj)}`);
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error || `加载 ${code} 失败`);
    }
    if (data.count < 30) {
      throw new Error(`${data.name} (${data.code}) 仅 ${data.count} 根 K 线，不足 30 根无法回测`);
    }

    const displayName = data.name && data.name !== data.rawCode ? `${data.name} ${data.code.toUpperCase()}` : data.code.toUpperCase();
    const adjLabel = data.assetType === 'stock' ? (data.adj === 'qfq' ? '前复权' : '不复权') : data.assetType === 'etf' ? 'ETF' : '指数';
    const dataset = {
      id: `TDX_${data.code}`,
      tdxCode: data.code,
      assetType: data.assetType,
      adj: data.adj,
      symbol: `${displayName} · 日K(${adjLabel})`,
      length: data.count,
      stepSec: data.stepSec || 86400,
      tradingDaysPerYear: data.tradingDaysPerYear || 242,
      time: Float64Array.from(data.time),
      open: Float64Array.from(data.open),
      high: Float64Array.from(data.high),
      low: Float64Array.from(data.low),
      close: Float64Array.from(data.close),
      volume: Float64Array.from(data.volume),
    };

    await loadDataset(dataset, data.code);
  } catch (err) {
    showToast(err.message || `加载 ${code} 失败`, 'error');
  }
}

function setupTdxAssetButtons() {
  const presets = [
    { tdx: 'sh000300', label: '沪深300' },
    { tdx: 'sh600519', label: '茅台 600519' },
    { tdx: 'sz300750', label: '宁德 300750' },
    { asset: 'BTC_1H', label: '模拟 BTC 20K' },
  ];
  dom.assetSelector.innerHTML = '';
  for (const item of presets) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn';
    if (item.tdx) btn.dataset.tdx = item.tdx;
    if (item.asset) btn.dataset.asset = item.asset;
    btn.textContent = item.label;
    btn.addEventListener('click', () => {
      if (item.tdx) {
        if (state.dataset?.tdxCode === item.tdx) return;
        loadTdxSecurity(item.tdx, state.tdxAdj);
      } else if (item.asset) {
        if (state.assetId === item.asset) return;
        loadDataset(generatePresetDataset(item.asset), item.asset);
      }
    });
    dom.assetSelector.appendChild(btn);
  }
  dom.assetButtons = Array.from(dom.assetSelector.querySelectorAll('.seg-btn'));
}

async function refreshTdxSearch() {
  if (!state.tdxAvailable) return;
  const q = dom.tdxSearchInput.value.trim();
  const params = new URLSearchParams({
    q,
    market: state.tdxFilterMarket,
    type: state.tdxFilterType,
    preset: state.tdxFilterPreset,
    limit: '60',
  });
  try {
    const resp = await fetch(`/api/tdx/search?${params.toString()}`);
    const data = await resp.json();
    state.tdxResults = data.items || [];
    state.tdxSelectedRowIdx = 0;
    renderTdxResults();
  } catch (err) {
    dom.tdxResults.innerHTML = `<div class="inspector-stats">检索失败：${err.message}</div>`;
  }
}

function renderTdxResults() {
  dom.tdxResults.innerHTML = '';
  if (state.tdxResults.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'inspector-stats';
    empty.style.padding = '16px 8px';
    empty.textContent = '未匹配到证券，请尝试输入 6 位代码（如 600519、000001、bj899050）或简称。';
    dom.tdxResults.appendChild(empty);
    return;
  }

  const frag = document.createDocumentFragment();
  state.tdxResults.forEach((item, idx) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = `tdx-row${idx === state.tdxSelectedRowIdx ? ' active' : ''}`;
    const typeLabel = item.assetType === 'stock' ? '股票' : item.assetType === 'etf' ? 'ETF' : '指数';
    const tags = [];
    if (Number.isFinite(item.peTtm) && item.peTtm > 0) tags.push(`PE ${item.peTtm.toFixed(1)}`);
    if (Number.isFinite(item.roe)) tags.push(`ROE ${item.roe.toFixed(1)}%`);
    if (Number.isFinite(item.totalCapYi) && item.totalCapYi > 0) tags.push(`${Math.round(item.totalCapYi)}亿`);
    const metricsText = tags.length > 0 ? tags.join(' · ') : typeLabel;

    row.innerHTML = `
      <span class="tdx-row-left">
        <span class="tdx-mkt">${item.market}</span>
        <span class="tdx-code">${item.rawCode}</span>
        <span class="tdx-name">${item.name || item.code.toUpperCase()}${item.industry && item.assetType === 'stock' ? ` · ${item.industry}` : ''}</span>
      </span>
      <span class="tdx-metrics">${metricsText}</span>
    `;
    row.addEventListener('click', () => {
      closeTdxModal();
      loadTdxSecurity(item.code, state.tdxAdj);
    });
    frag.appendChild(row);
  });
  dom.tdxResults.appendChild(frag);
}

function openTdxModal() {
  if (!state.tdxAvailable) return;
  dom.tdxModal.hidden = false;
  dom.tdxSearchInput.focus();
  dom.tdxSearchInput.select();
  refreshTdxSearch();
}

function closeTdxModal() {
  dom.tdxModal.hidden = true;
}

async function selectStrategy(strategyId,force=false) {
  if (!force && !state.customId && state.strategyId === strategyId) return;
  state.customId=null;
  state.strategyId = strategyId;
  state.params = defaultParamsFor(strategyId);
  renderStrategyCards();
  renderParamSliders();
  resetOptimizerState();
  await triggerBacktest();
}

async function runOptimization() {
  if (!state.dataset || state.isOptimizing) return;
  state.isOptimizing = true;
  dom.btnRunOptimize.disabled = true;
  dom.optMeta.textContent = '寻优计算中...';

  try {
    const res = await workerClient.runOptimize({
      strategyId: state.strategyId,
      gridSize: 10,
      feeRate: state.feeRate,
      slippage: state.slippage,
      stopLoss: state.stopLoss,
      takeProfit: state.takeProfit,
      oosSplitRatio: state.oosSplitRatio,
    });
    if (res.isStale) return;

    state.gridResult = res.result;
    heatmapChart.setGrid(res.result);
    const oosTag = res.result.oosSplitRatio < 1 ? ' · 70/30' : '';
    dom.optMeta.textContent = `${res.result.totalRuns} 组 · ${res.elapsedMs.toFixed(1)} ms${oosTag}`;
    dom.telWorker.textContent = `${res.elapsedMs.toFixed(1)} ms`;
    dom.btnApplyBest.disabled = !res.result.best;
    updateOptInspector(heatmapChart.getBestCellForMetric(), false);
  } catch (err) {
    dom.optMeta.textContent = '寻优失败';
    showToast(`参数寻优失败：${err.message}`, 'error');
  } finally {
    state.isOptimizing = false;
    dom.btnRunOptimize.disabled = false;
  }
}

function exportTradesCsv() {
  const trades = state.backtestResult?.trades || [];
  if (trades.length === 0 || !state.dataset) {
    showToast('当前无可导出的成交记录', 'error');
    return;
  }
  const isDaily = (state.dataset?.stepSec || 3600) >= 86400;
  const rows = ['bar_index,type,reason,time_utc,price,pnl_pct'];
  for (const tr of trades) {
    const tStr = isDaily
      ? formatTimestamp(state.dataset.time[tr.index], false, true)
      : new Date(state.dataset.time[tr.index] * 1000).toISOString();
    const pnl = Number.isFinite(tr.pnlPct) ? tr.pnlPct.toFixed(2) : '';
    rows.push(`${tr.index},${tr.type},${tr.reason || 'SIGNAL'},${tStr},${tr.price.toFixed(4)},${pnl}`);
  }
  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `quantpulse_${state.strategyId}_trades.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`已导出 ${trades.length} 条成交明细 CSV`, 'ok');
}

function applyOptimizerCell(cell) {
  if (!cell || !cell.valid || !state.gridResult) return;
  const { xParam, yParam } = state.gridResult;
  state.params[xParam.key] = cell.v1;
  state.params[yParam.key] = cell.v2;
  renderParamSliders();
  triggerBacktest();
  showToast(`已套用参数 (${xParam.label}=${cell.v1}, ${yParam.label}=${cell.v2})`, 'ok');
}

function switchTab(tabName) {
  state.activeTab = tabName;
  for (const btn of dom.tabButtons) {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const [key, panel] of Object.entries(dom.tabPanels)) {
    panel.hidden = key !== tabName;
    panel.classList.toggle('active', key === tabName);
  }
  if (tabName === 'optimize') {
    requestAnimationFrame(() => heatmapChart.resize());
  }
}

async function handleCsvFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const dataset = parseOHLCVCSV(text, file.name);
    await loadDataset(dataset, null);
    showToast(`已导入 ${file.name}（${dataset.length.toLocaleString()} 根 K 线）`, 'ok');
  } catch (err) {
    showToast(err.message || 'CSV 解析失败', 'error');
  }
}

function downloadSampleCsv() {
  const sample = generatePresetDataset('GOLD_1H');
  const count = 240;
  const start = sample.length - count;
  const rows = ['time,open,high,low,close,volume'];
  for (let i = start; i < sample.length; i++) {
    const iso = new Date(sample.time[i] * 1000).toISOString();
    rows.push(`${iso},${sample.open[i]},${sample.high[i]},${sample.low[i]},${sample.close[i]},${sample.volume[i]}`);
  }
  const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'quantpulse_sample_ohlcv.csv';
  a.click();
  URL.revokeObjectURL(url);
  showToast('已下载示例 OHLCV CSV 模板（240 根）', 'ok');
}

function bindEvents() {
  for (const btn of dom.assetButtons) {
    btn.addEventListener('click', () => {
      const id = btn.dataset.asset;
      if (id === state.assetId) return;
      const ds = generatePresetDataset(id);
      loadDataset(ds, id);
    });
  }

  dom.btnTheme.addEventListener('click', () => {
    applyTheme(state.theme === 'dark' ? 'silver' : 'dark', true);
  });

  dom.btnZoomIn.addEventListener('click', () => klineChart.zoomAround(0.5, 0.78));
  dom.btnZoomOut.addEventListener('click', () => klineChart.zoomAround(0.5, 1.28));
  dom.btnResetView.addEventListener('click', () => klineChart.resetView(220));
  dom.btnFitAll.addEventListener('click', () => klineChart.fitAll());

  // Return subchart controls (Cumulative % vs Viewport %, Drawdown, Pin Top, Expand, Splitter Drag)
  for (const btn of dom.returnModeButtons) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode === 'viewport' ? 'viewport' : 'cumulative';
      state.returnMode = mode;
      for (const b of dom.returnModeButtons) {
        b.classList.toggle('active', b.dataset.mode === mode);
      }
      equityChart.setReturnMode(mode);
    });
  }

  dom.btnToggleDd.addEventListener('click', () => {
    state.showDrawdown = !state.showDrawdown;
    dom.btnToggleDd.classList.toggle('active', state.showDrawdown);
    equityChart.setShowDrawdown(state.showDrawdown);
  });

  const applyReturnPanePct = (pct) => {
    const clamped = Math.max(24, Math.min(72, pct));
    state.returnPanePct = clamped;
    dom.stage.style.setProperty('--return-pane-pct', `${clamped.toFixed(1)}%`);
  };

  dom.btnPinTop.addEventListener('click', () => {
    state.returnTop = !state.returnTop;
    dom.btnPinTop.classList.toggle('active', state.returnTop);
    dom.stage.classList.toggle('return-top', state.returnTop);
    requestAnimationFrame(() => {
      klineChart.resize();
      equityChart.resize();
    });
  });

  dom.btnExpandReturn.addEventListener('click', () => {
    state.returnExpanded = !state.returnExpanded;
    dom.btnExpandReturn.classList.toggle('active', state.returnExpanded);
    dom.equityPanel.classList.toggle('expanded', state.returnExpanded);
    applyReturnPanePct(state.returnExpanded ? 58 : 38);
    requestAnimationFrame(() => {
      klineChart.resize();
      equityChart.resize();
    });
  });

  let splitting = false;
  dom.stageSplitter.addEventListener('pointerdown', (e) => {
    splitting = true;
    dom.stageSplitter.classList.add('dragging');
    try {
      dom.stageSplitter.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  });
  dom.stageSplitter.addEventListener('pointermove', (e) => {
    if (!splitting) return;
    const stageRect = dom.stage.getBoundingClientRect();
    const hudRect = document.querySelector('.chart-hud').getBoundingClientRect();
    const bodyTop = hudRect.bottom;
    const bodyH = Math.max(200, stageRect.bottom - bodyTop);
    const relY = e.clientY - bodyTop;
    const pct = state.returnTop ? (relY / bodyH) * 100 : ((bodyH - relY) / bodyH) * 100;
    state.returnExpanded = pct >= 50;
    dom.btnExpandReturn.classList.toggle('active', state.returnExpanded);
    applyReturnPanePct(pct);
  });
  const endSplit = (e) => {
    if (!splitting) return;
    splitting = false;
    dom.stageSplitter.classList.remove('dragging');
    try {
      dom.stageSplitter.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };
  dom.stageSplitter.addEventListener('pointerup', endSplit);
  dom.stageSplitter.addEventListener('pointercancel', endSplit);

  for (const btn of dom.tabButtons) {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  }

  const syncFriction = () => {
    const feePct = Number(dom.sliderFee.value);
    const slipPct = Number(dom.sliderSlip.value);
    const slPct = Number(dom.sliderSl.value);
    const tpPct = Number(dom.sliderTp.value);
    state.feeRate = feePct / 100;
    state.slippage = slipPct / 100;
    state.stopLoss = slPct / 100;
    state.takeProfit = tpPct / 100;
    dom.valFee.textContent = `${feePct.toFixed(2)}%`;
    dom.valSlip.textContent = `${slipPct.toFixed(2)}%`;
    dom.valSl.textContent = slPct > 0 ? `${slPct}%` : '关闭';
    dom.valTp.textContent = tpPct > 0 ? `${tpPct}%` : '关闭';
    const riskTags = [];
    if (slPct > 0) riskTags.push(`SL ${slPct}%`);
    if (tpPct > 0) riskTags.push(`TP ${tpPct}%`);
    dom.frictionPreview.textContent =
      `${feePct.toFixed(2)}% + ${slipPct.toFixed(2)}%` +
      (riskTags.length > 0 ? ` · ${riskTags.join(' ')}` : '');
    resetOptimizerState();
    triggerBacktest();
  };
  dom.sliderFee.addEventListener('input', syncFriction);
  dom.sliderSlip.addEventListener('input', syncFriction);
  dom.sliderSl.addEventListener('input', syncFriction);
  dom.sliderTp.addEventListener('input', syncFriction);

  for (const btn of dom.oosButtons) {
    btn.addEventListener('click', () => {
      const nextRatio = Number(btn.dataset.oos);
      if (nextRatio === state.oosSplitRatio) return;
      state.oosSplitRatio = nextRatio;
      for (const b of dom.oosButtons) {
        b.classList.toggle('active', Number(b.dataset.oos) === nextRatio);
      }
      resetOptimizerState();
      triggerBacktest();
    });
  }

  for (const btn of dom.metricButtons) {
    btn.addEventListener('click', () => {
      const metric = btn.dataset.metric;
      state.heatmapMetric = metric;
      for (const b of dom.metricButtons) {
        b.classList.toggle('active', b.dataset.metric === metric);
      }
      const labels = {
        sharpe: ['低夏普', '高夏普'],
        totalReturn: ['低收益', '高收益'],
        maxDrawdown: ['深回撤', '低回撤'],
      }[metric] || ['低', '高'];
      dom.legendLo.textContent = labels[0];
      dom.legendHi.textContent = labels[1];
      heatmapChart.setMetric(metric);
      updateOptInspector(heatmapChart.getBestCellForMetric(), false);
    });
  }

  dom.btnRunOptimize.addEventListener('click', runOptimization);
  dom.btnApplyBest.addEventListener('click', () => {
    const target = heatmapChart.getBestCellForMetric() || state.gridResult?.best;
    if (target) {
      applyOptimizerCell(target);
    }
  });
  dom.btnExportTrades.addEventListener('click', exportTradesCsv);

  dom.btnImportCsv.addEventListener('click', () => dom.csvInput.click());
  dom.csvInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleCsvFile(file);
    e.target.value = '';
  });
  dom.btnSampleCsv.addEventListener('click', downloadSampleCsv);

  // Full-window CSV Drag & Drop
  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) {
      dragDepth++;
      dom.dropOverlay.hidden = false;
    }
  });
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dom.dropOverlay.hidden = true;
  });
  window.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    dragDepth = 0;
    dom.dropOverlay.hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) handleCsvFile(file);
  });

  dom.btnTdxPicker.addEventListener('click', openTdxModal);
  dom.btnTdxClose.addEventListener('click', closeTdxModal);
  dom.tdxModal.addEventListener('click', (e) => {
    if (e.target === dom.tdxModal) closeTdxModal();
  });

  let searchDebounce = 0;
  dom.tdxSearchInput.addEventListener('input', () => {
    clearTimeout(searchDebounce);
    searchDebounce = setTimeout(refreshTdxSearch, 90);
  });
  dom.tdxSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeTdxModal();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (state.tdxResults.length > 0) {
        state.tdxSelectedRowIdx = Math.min(state.tdxResults.length - 1, state.tdxSelectedRowIdx + 1);
        renderTdxResults();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (state.tdxResults.length > 0) {
        state.tdxSelectedRowIdx = Math.max(0, state.tdxSelectedRowIdx - 1);
        renderTdxResults();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = state.tdxResults[state.tdxSelectedRowIdx];
      if (chosen) {
        closeTdxModal();
        loadTdxSecurity(chosen.code, state.tdxAdj);
      }
    }
  });

  for (const btn of dom.tdxMarketButtons) {
    btn.addEventListener('click', () => {
      state.tdxFilterMarket = btn.dataset.market;
      for (const b of dom.tdxMarketButtons) {
        b.classList.toggle('active', b.dataset.market === state.tdxFilterMarket);
      }
      refreshTdxSearch();
    });
  }

  for (const btn of dom.tdxTypeButtons) {
    btn.addEventListener('click', () => {
      state.tdxFilterType = btn.dataset.type;
      for (const b of dom.tdxTypeButtons) {
        b.classList.toggle('active', b.dataset.type === state.tdxFilterType);
      }
      refreshTdxSearch();
    });
  }

  for (const btn of dom.tdxPresetButtons) {
    btn.addEventListener('click', () => {
      state.tdxFilterPreset = btn.dataset.preset;
      for (const b of dom.tdxPresetButtons) {
        b.classList.toggle('active', b.dataset.preset === state.tdxFilterPreset);
      }
      refreshTdxSearch();
    });
  }

  for (const btn of dom.adjButtons) {
    btn.addEventListener('click', () => {
      const nextAdj = btn.dataset.adj === 'raw' ? 'raw' : 'qfq';
      if (nextAdj === state.tdxAdj) return;
      state.tdxAdj = nextAdj;
      for (const b of dom.adjButtons) {
        b.classList.toggle('active', b.dataset.adj === nextAdj);
      }
      if (state.dataset?.tdxCode && state.dataset.assetType === 'stock') {
        loadTdxSecurity(state.dataset.tdxCode, nextAdj);
      }
    });
  }

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !dom.tdxModal.hidden) {
      closeTdxModal();
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === '=' || e.key === '+') klineChart.zoomAround(0.5, 0.8);
    else if (e.key === '-') klineChart.zoomAround(0.5, 1.25);
    else if (e.key === '0') klineChart.resetView(220);
    else if (e.key.toLowerCase() === 'a') klineChart.fitAll();
    else if (e.key.toLowerCase() === 't') applyTheme(state.theme === 'dark' ? 'silver' : 'dark', true);
    else if ((e.key === '/' || e.key.toLowerCase() === 's') && state.tdxAvailable) {
      e.preventDefault();
      openTdxModal();
    }
  });

  // Responsive Canvas resizing
  const ro = new ResizeObserver(() => {
    klineChart.resize();
    equityChart.resize();
    if (state.activeTab === 'optimize') {
      heatmapChart.resize();
    }
  });
  ro.observe(dom.klineWrap);
  ro.observe(dom.equityWrap);
  ro.observe(dom.heatmapWrap);
}

async function init() {
  const savedTheme = localStorage.getItem(THEME_STORAGE_KEY);
  applyTheme(savedTheme === 'silver' ? 'silver' : 'dark', false);

  state.params = defaultParamsFor(state.strategyId);
  const aiConfig=sessionStorage.getItem(storageKey);
  if(aiConfig){
    sessionStorage.removeItem(storageKey);
    try{
      const generated=validateStrategy(JSON.parse(aiConfig));
      const saved=saveStrategy(generated,'AI · '+STRATEGY_DEFS[generated.strategyId].name);
      state.customId=saved.id;
      state.strategyId=generated.strategyId;
      state.params=generated.params;
    }catch{showToast('AI 策略配置无效，已加载默认策略','error')}
  }
  renderStrategyCards();
  renderParamSliders();
  bindEvents();

  try {
    const resp = {ok:false};
    if (resp.ok) {
      const status = await resp.json();
      if (status?.available) {
        state.tdxAvailable = true;
        state.tdxStatus = status;
        dom.btnTdxPicker.hidden = false;
        dom.tdxPickerLabel.textContent = `A股 ${status.totalSecurities.toLocaleString()}`;
        dom.tdxModalSub.textContent =
          `${status.totalSecurities.toLocaleString()} 只证券（股票 ${status.stocks.toLocaleString()} / 指数 ${status.indices.toLocaleString()} / ETF ${status.etfs || 0}）· ${status.dateRange[0]} ~ ${status.dateRange[1]}`;
        setupTdxAssetButtons();
        loadMacroSnapshot();
        await loadTdxSecurity(status.indices ? 'sh000300' : 'sh510300', state.tdxAdj);
        if (state.dataset) return;
      }
    }
  } catch {
    // Fallback to synthetic presets when offline / DB unavailable
  }

  const initialDataset = generatePresetDataset('BTC_1H');
  await loadDataset(initialDataset, 'BTC_1H');
}

init();
