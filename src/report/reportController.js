// 換人後自動產生報告的狀態機（M4-A／M4-B）。
//
// 所有外部能力（token、設定、存檔、badge）都由 deps 注入，方便在 Node 以模擬環境測試；
// 實際接線在 contentReport.js。
//
// 狀態：IDLE → SWITCHING → FETCHING → VALIDATING → READY → GENERATING → SAVING → COMPLETED / PARTIAL / FAILED
// 規則：
//   - 每個擷取批次一個 requestId；只有「目前的」requestId 可以改變顯示狀態。
//   - 批次起訖與當下的病患識別必須一致，且沒有任何 stale 結果，才建立快照；否則丟棄等下一批。
//   - 同一份快照只存一次（重複按按鈕不會產生重複檔案），除非明確 force。
//   - 產生中或存檔中不接受另一個產生要求。
//   - 舊批次即使晚完成也照樣存檔：檔名用它自己的擷取時間、寫入端永不覆蓋，不會蓋掉新病患報告。

import { buildSnapshotFromBatch } from './batchSnapshot.js';
import { validateSnapshot, evaluateCompleteness } from './snapshot.js';
import { buildReportFileName } from './fileNaming.js';

export const REPORT_STATE = Object.freeze({
  IDLE: 'IDLE',
  SWITCHING: 'SWITCHING',
  FETCHING: 'FETCHING',
  VALIDATING: 'VALIDATING',
  READY: 'READY',
  GENERATING: 'GENERATING',
  SAVING: 'SAVING',
  COMPLETED: 'COMPLETED',
  PARTIAL: 'PARTIAL',
  FAILED: 'FAILED',
});

export const STATE_LABEL = Object.freeze({
  IDLE: '等待病患', SWITCHING: '換人中', FETCHING: '擷取中', VALIDATING: '核對資料', READY: '資料已取得',
  GENERATING: '報告產生中', SAVING: '儲存中', COMPLETED: '報告已儲存', PARTIAL: '已儲存（部分資料失敗）', FAILED: '失敗',
});

const BADGE = {
  FETCHING: ['…', '#9E9E9E'], VALIDATING: ['…', '#9E9E9E'], GENERATING: ['…', '#1565C0'], SAVING: ['…', '#1565C0'],
  COMPLETED: ['OK', '#2E7D32'], PARTIAL: ['!', '#EF6C00'], FAILED: ['X', '#C62828'], READY: ['✓', '#4CAF50'],
};

export function createReportController(deps) {
  const {
    getTokenPayload, now = () => new Date(), loadSettings, loadControlledTable, saveReport, generateReport,
    setBadge = () => {}, onChange = () => {}, debug = () => {}, clock = () => Date.now(),
    setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id), watchdogMs = 90000,
  } = deps;

  let state = REPORT_STATE.IDLE;
  let currentRequestId = null;
  let job = null; // { requestId, snapshot, completeness, fileName, busy, saved, savedFileName, error }
  // 計時與進度（除錯紀錄與頁面狀態用）
  let clickAt = null;
  let batchStartAt = null;
  let progress = { done: 0, total: 0, batchId: null };
  // 看門狗：換人或開始擷取後若遲遲沒有結果，明確顯示失敗，不讓畫面停在「換人中／擷取中」
  let watchdog = null;
  function armWatchdog(phase) {
    if (watchdog !== null) clearTimer(watchdog);
    watchdog = setTimer(() => {
      watchdog = null;
      if (state !== REPORT_STATE.SWITCHING && state !== REPORT_STATE.FETCHING) return;
      const sec = Math.round(watchdogMs / 1000);
      const msg = phase === 'switch'
        ? `按下換卡後 ${sec} 秒內沒有開始擷取（可能未取得新病患的登入資訊），請確認健保雲端畫面已換成新病患`
        : `擷取開始後 ${sec} 秒仍未完成（完成 ${progress.done}/${progress.total} 項），可能是健保雲端回應過慢或中斷`;
      debug('watchdog_timeout', { reason: phase, state, progress: progress.done, total: progress.total, msSinceClick: clickAt ? clock() - clickAt : null });
      setState(REPORT_STATE.FAILED, undefined, msg);
    }, watchdogMs);
  }
  function disarmWatchdog() {
    if (watchdog !== null) { clearTimer(watchdog); watchdog = null; }
  }
  let message = '';

  function setState(next, requestId, msg = '') {
    if (requestId !== undefined && requestId !== currentRequestId) return; // 舊批次不改顯示
    state = next;
    message = msg;
    debug('state', { requestId: currentRequestId, state: next });
    const b = BADGE[next];
    if (b) setBadge(b[0], b[1]);
    else if (next === REPORT_STATE.IDLE || next === REPORT_STATE.SWITCHING) setBadge('', null);
    onChange(getStatus());
  }

  function getStatus() {
    return {
      state,
      label: STATE_LABEL[state],
      message,
      requestId: currentRequestId,
      hasSnapshot: !!job,
      patientName: job?.snapshot.patient.name || '',
      completeness: job?.completeness.level || null,
      issues: job?.completeness.issues || [],
      sources: job ? Object.fromEntries(Object.entries(job.snapshot.sources).map(([k, v]) => [k, v.status])) : null,
      fetchedAt: job?.snapshot.fetch.completedAt || null,
      saved: !!job?.saved,
      savedFileName: job?.savedFileName || '',
      busy: !!job?.busy,
      progress: { done: progress.done, total: progress.total },
      // 資料已擷取且核對通過：可以取出健保卡（產生與儲存不需要卡片）
      cardReleasable: !!job && [REPORT_STATE.READY, REPORT_STATE.GENERATING, REPORT_STATE.SAVING, REPORT_STATE.COMPLETED, REPORT_STATE.PARTIAL].includes(state),
    };
  }

  function handleSwitchClicked(at) {
    clickAt = at ?? clock();
    debug('switch_clicked', {});
  }

  function handleSwitching() {
    currentRequestId = null;
    job = null;
    progress = { done: 0, total: 0, batchId: null };
    setState(REPORT_STATE.SWITCHING);
    armWatchdog('switch');
  }

  function handleSourceDone(detail) {
    if (!detail || detail.batchId !== progress.batchId) return;
    progress.done += 1;
    debug('source_done', { batchId: detail.batchId, dataType: detail.dataType, status: detail.status, httpStatus: detail.httpStatus, durationMs: detail.durationMs, recordCount: detail.recordCount, progress: progress.done, total: progress.total });
    onChange(getStatus());
  }

  // 前一份若仍在存檔，會在背景完成；顯示改追蹤新批次
  function handleBatchStarted(detail = {}) {
    currentRequestId = null;
    job = null;
    batchStartAt = detail.at ?? clock();
    progress = { done: 0, total: detail.total || 0, batchId: detail.batchId ?? null };
    debug('batch_started', { batchId: detail.batchId, total: progress.total, msSinceClick: clickAt ? batchStartAt - clickAt : null });
    setState(REPORT_STATE.FETCHING);
    armWatchdog('fetch');
  }

  function tokenStateOf(payload, expectedId) {
    if (!payload || !payload.UserID) return 'missing';
    if (payload.exp && payload.exp * 1000 < clock()) return 'expired';
    if (payload.UserID !== expectedId) return 'changed';
    return 'ok';
  }

  function sourceSummary(results) {
    const out = {};
    for (const r of results || []) {
      if (r?.dataType) out[r.dataType] = { status: r.status, httpStatus: r.httpStatus ?? null, durationMs: r.durationMs ?? null, recordCount: r.recordCount ?? 0 };
    }
    return out;
  }

  async function handleBatch(detail) {
    disarmWatchdog();
    const requestId = `r${detail.batchId}`;
    currentRequestId = requestId;
    setState(REPORT_STATE.VALIDATING, requestId);

    const payload = getTokenPayload();
    const stale = (detail.results || []).some((r) => r?.status === 'stale');
    const tokenState = tokenStateOf(payload, detail.patientIdAtStart);
    const fetchMs = detail.startedAt && detail.completedAt ? Date.parse(detail.completedAt) - Date.parse(detail.startedAt) : null;
    const logBase = {
      requestId, batchId: detail.batchId, tokenState, stale, fetchMs,
      msSinceClick: clickAt ? clock() - clickAt : null, sources: sourceSummary(detail.results),
      samePatient: !!detail.patientIdAtStart && detail.patientIdAtStart === detail.patientIdAtEnd,
    };
    if (tokenState === 'missing' || tokenState === 'expired') {
      // 擷取期間健保卡被取出或登入失效：已抓到的資料可能不完整，不產生報告
      job = null;
      debug('batch_discarded', { ...logBase, reason: `token_${tokenState}` });
      setState(REPORT_STATE.FAILED, requestId, '擷取期間健保卡被取出或登入失效，未產生報告；請重新插卡後按「請換卡再按我」');
      return { ok: false, reason: `token_${tokenState}` };
    }
    if (!detail.patientIdAtStart || detail.patientIdAtStart !== detail.patientIdAtEnd || tokenState === 'changed' || stale) {
      job = null;
      debug('batch_discarded', { ...logBase, reason: 'patient_changed' });
      setState(REPORT_STATE.SWITCHING, requestId, '擷取期間病患已變更，等待新病患資料');
      armWatchdog('switch');
      return { ok: false, reason: 'patient_changed' };
    }

    const snapshot = buildSnapshotFromBatch({ detail, payload, requestId, now: now(), trigger: 'auto' });
    const v = validateSnapshot(snapshot);
    if (!v.ok) {
      setState(REPORT_STATE.FAILED, requestId, '資料格式檢查失敗');
      return { ok: false, reason: 'invalid_snapshot', errors: v.errors };
    }
    const completeness = evaluateCompleteness(snapshot);
    debug('batch_completed', { ...logBase, completeness: completeness.level, issueCount: completeness.issues.length });
    // 這次換人的計時到此為止；之後若沒有再按換卡（例如 token 輪詢偵測到換人），不沿用舊的按鈕時間
    const clickAtForSave = clickAt;
    clickAt = null;
    if (completeness.level === 'unusable') {
      job = null;
      setState(REPORT_STATE.FAILED, requestId, completeness.issues.join('；'));
      return { ok: false, reason: 'unusable' };
    }
    job = {
      requestId, snapshot, completeness, saved: false, savedFileName: '', clickAt: clickAtForSave,
      fileName: buildReportFileName({ name: snapshot.patient.name, age: snapshot.patient.age, sex: snapshot.patient.sex, time: snapshot.fetch.completedAt }),
    };
    setState(REPORT_STATE.READY, requestId);

    const settings = await loadSettings();
    if (settings.autoGenerateReport !== false) {
      return generateNow({ trigger: 'auto' });
    }
    return { ok: true, waitingForManual: true };
  }

  async function generateNow({ force = false, trigger = 'manual' } = {}) {
    if (!job) return { ok: false, reason: 'no_snapshot' };
    if (job.busy) return { ok: false, reason: 'busy' };
    if (job.saved && !force) return { ok: true, already: true, fileName: job.savedFileName };
    const myJob = job;
    const rid = myJob.requestId;
    myJob.busy = true;
    try {
      setState(REPORT_STATE.GENERATING, rid);
      const g0 = clock();
      const table = await loadControlledTable();
      const snapshot = { ...myJob.snapshot, fetch: { ...myJob.snapshot.fetch, trigger } };
      const { html } = await generateReport(snapshot, { controlledTable: table });
      const generateMs = clock() - g0;
      setState(REPORT_STATE.SAVING, rid);
      const s0 = clock();
      const resp = await saveReport({ requestId: rid, fileName: myJob.fileName, html });
      debug('save_done', {
        requestId: rid, trigger, generateMs, saveMs: clock() - s0, htmlBytes: html.length,
        writerStatus: resp?.status || null, error: resp?.ok ? null : (resp?.error || 'unknown_error'),
        totalMs: myJob.clickAt ? clock() - myJob.clickAt : null,
      });
      if (!resp || !resp.ok) {
        myJob.error = resp?.error || 'unknown_error';
        setState(REPORT_STATE.FAILED, rid, `儲存失敗：${describeError(myJob.error)}`);
        return { ok: false, reason: 'save_failed', error: myJob.error };
      }
      myJob.saved = true;
      myJob.savedFileName = resp.fileName || myJob.fileName;
      setState(myJob.completeness.level === 'partial' ? REPORT_STATE.PARTIAL : REPORT_STATE.COMPLETED, rid,
        myJob.completeness.level === 'partial' ? myJob.completeness.issues.join('；') : '');
      return { ok: true, fileName: myJob.savedFileName };
    } catch (err) {
      debug('generate_failed', { requestId: rid, error: String(err?.name || 'Error') });
      setState(REPORT_STATE.FAILED, rid, `產生失敗：${err?.message || err}`);
      return { ok: false, reason: 'exception', error: String(err?.message || err) };
    } finally {
      myJob.busy = false;
      onChange(getStatus());
    }
  }

  return { handleSwitchClicked, handleSwitching, handleBatchStarted, handleSourceDone, handleBatch, generateNow, getStatus };
}

const ERROR_TEXT = {
  host_unavailable: '找不到本機寫入程式（尚未安裝或未允許此擴充套件）',
  output_path_not_configured: '未設定共用資料夾路徑',
  output_path_missing: '共用資料夾無法連線',
  access_denied: '沒有共用資料夾寫入權限',
  io_error: '寫入時發生 I/O 錯誤',
  too_large: '報告過大',
  too_many_conflicts: '同名檔案過多',
};

export function describeError(code) {
  return ERROR_TEXT[code] || code;
}
