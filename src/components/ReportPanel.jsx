// [報告模組] Popup 上方的 HTML 報告面板：狀態、一鍵產生（模式 B）、自動模式開關、寫入檢查、管制藥對照表匯入。
import { useCallback, useEffect, useState } from 'react';
import { Box, Button, Chip, FormControlLabel, Stack, Switch, Typography } from '@mui/material';
import { validateControlledTable } from '../report/controlledDrugs.js';
import { DEBUG_LOG_KEY } from '../report/debugLog.js';
import { buildDemoSnapshot } from '../report/demoData.js';
import { generateReport } from '../report/index.js';
import { buildReportFileName } from '../report/fileNaming.js';
import { reportBuild } from '../report/version.js';

const SOURCE_LABEL = { medication: '西藥', chronicMed: '慢箋', labdata: '檢驗', medDays: '餘藥', allergy: '過敏', patientsummary: '摘要', chinesemed: '中醫', surgery: '手術', discharge: '出院' };
const SOURCE_TEXT = { success: '完成', no_data: '無資料', failed: '失敗', unauthorized: '未授權', timeout: '逾時' };
const SOURCE_COLOR = { success: 'success', no_data: 'default', failed: 'error', unauthorized: 'warning', timeout: 'error' };
const STATE_COLOR = { COMPLETED: 'success.main', PARTIAL: 'warning.main', FAILED: 'error.main' };
const TABLE_KEY = 'nhitwControlledDrugTable';

function withActiveTab(fn, onNhi) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    const isNhi = !!(tab && tab.url && tab.url.startsWith('https://medcloud2.nhi.gov.tw/'));
    if (onNhi) onNhi(isNhi);
    fn(isNhi ? tab.id : null);
  });
}

export default function ReportPanel() {
  const [status, setStatus] = useState(null);
  const [auto, setAuto] = useState(true);
  const [chip, setChip] = useState(true);
  const [debugOn, setDebugOn] = useState(true);
  const [logCount, setLogCount] = useState(0);
  const [note, setNote] = useState('');
  const [tableInfo, setTableInfo] = useState(null);
  const [pending, setPending] = useState(false);
  const [onNhiTab, setOnNhiTab] = useState(false);
  const [writerVersion, setWriterVersion] = useState('檢查中…');

  const refresh = useCallback(() => {
    withActiveTab((tabId) => {
      if (tabId === null) { setStatus(null); return; }
      chrome.tabs.sendMessage(tabId, { action: 'nhitwReportGetStatus' }, (resp) => {
        if (chrome.runtime.lastError) { setStatus(null); return; }
        setStatus(resp || null);
      });
    }, setOnNhiTab);
  }, []);

  useEffect(() => {
    chrome.storage.sync.get({ autoGenerateReport: true, reportPageIndicator: true, reportDebugLog: true }, (items) => {
      setAuto(items.autoGenerateReport !== false);
      setChip(items.reportPageIndicator !== false);
      setDebugOn(items.reportDebugLog !== false);
    });
    chrome.storage.local.get(DEBUG_LOG_KEY, (items) => setLogCount((items[DEBUG_LOG_KEY] || []).length));
    chrome.storage.local.get(TABLE_KEY, (items) => {
      const t = items[TABLE_KEY];
      setTableInfo(t ? { source: t.source, version: t.version, count: Object.keys(t.entries || {}).length, demo: !!t.demo } : null);
    });
    refresh();
    chrome.runtime.sendMessage({ action: 'nhitwReportPingWriter' }, (resp) => {
      if (chrome.runtime.lastError || !resp) setWriterVersion('未連上');
      else setWriterVersion(resp.ok ? resp.version : `未連上（${resp.error}）`);
    });
    const onMsg = (msg) => { if (msg && msg.action === 'nhitwReportStatusChanged') setStatus(msg.status); };
    chrome.runtime.onMessage.addListener(onMsg);
    return () => chrome.runtime.onMessage.removeListener(onMsg);
  }, [refresh]);

  const toggleAuto = (e) => {
    const v = e.target.checked;
    setAuto(v);
    chrome.storage.sync.set({ autoGenerateReport: v });
  };

  const toggleSetting = (key, setter) => (e) => {
    setter(e.target.checked);
    chrome.storage.sync.set({ [key]: e.target.checked });
  };

  const downloadLog = () => {
    chrome.storage.local.get(DEBUG_LOG_KEY, (items) => {
      const entries = items[DEBUG_LOG_KEY] || [];
      const payload = { exportedAt: new Date().toISOString(), extensionVersion: chrome.runtime.getManifest().version, entries };
      const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 1)], { type: 'application/json' }));
      const a = document.createElement('a');
      const d = new Date();
      const p2 = (n) => String(n).padStart(2, '0');
      a.href = url;
      a.download = `nhitw-report-debug-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNote(`已下載除錯紀錄（${entries.length} 筆）`);
    });
  };

  const applyUpdate = () => {
    if (!window.confirm('套用更新：會開啟擴充功能頁，請在「更好的健保雲端 2.0（HTML 報告版）」卡片上按 ↻ 重新載入，健保雲端分頁會自動重新整理。\n請先完成 update.bat 再按確定。')) return;
    chrome.runtime.sendMessage({ action: 'nhitwReportApplyUpdate' }, () => window.close());
  };

  const clearLog = () => {
    chrome.storage.local.remove(DEBUG_LOG_KEY, () => { setLogCount(0); setNote('已清除除錯紀錄'); });
  };

  const generate = (force) => {
    if (pending) return;
    if (force && !window.confirm('此份資料已存過報告，確定要再存一份？')) return;
    setPending(true);
    withActiveTab((tabId) => {
      if (tabId === null) { setPending(false); setNote('請在健保雲端分頁使用'); return; }
      chrome.tabs.sendMessage(tabId, { action: 'nhitwReportGenerate', force }, (resp) => {
        setPending(false);
        if (chrome.runtime.lastError || !resp) { setNote('無法連到健保雲端分頁'); return; }
        if (resp.already) setNote(`已存過：${resp.fileName}`);
        else if (resp.ok) setNote(`已儲存：${resp.fileName}`);
        else setNote(`未完成：${resp.reason}${resp.error ? `（${resp.error}）` : ''}`);
        refresh();
      });
    });
  };

  // 沒有健保雲端環境時的整合測試：合成假資料 → 產生 HTML → Native Messaging → 寫入
  const writeDemo = async () => {
    if (pending) return;
    setPending(true);
    setNote('產生測試報告中…');
    try {
      const snap = buildDemoSnapshot();
      const table = await new Promise((resolve) => chrome.storage.local.get(TABLE_KEY, (i) => resolve(i[TABLE_KEY] || null)));
      const t0 = performance.now();
      const { html } = await generateReport(snap, { controlledTable: table, generatorVersion: reportBuild() });
      const genMs = Math.round(performance.now() - t0);
      const fileName = buildReportFileName({ name: snap.patient.name, age: snap.patient.age, sex: snap.patient.sex, time: snap.fetch.completedAt });
      const t1 = performance.now();
      chrome.runtime.sendMessage({ action: 'nhitwReportSave', requestId: snap.requestId, fileName, html }, (resp) => {
        setPending(false);
        const saveMs = Math.round(performance.now() - t1);
        if (chrome.runtime.lastError || !resp) setNote(`測試報告未存：${chrome.runtime.lastError?.message || '無回應'}`);
        else if (resp.ok) setNote(`測試報告已存：${resp.fileName}（產生 ${genMs} ms、儲存 ${saveMs} ms）`);
        else setNote(`測試報告未存：${resp.error}${resp.message ? `（${resp.message}）` : ''}`);
      });
    } catch (err) {
      setPending(false);
      setNote(`測試報告產生失敗：${err?.message || err}`);
    }
  };

  const checkWriter = () => {
    setNote('檢查中…');
    chrome.runtime.sendMessage({ action: 'nhitwReportCheckWriter' }, (resp) => {
      if (chrome.runtime.lastError || !resp) setNote('檢查失敗');
      else if (resp.ok) setNote('共用資料夾可寫入');
      else setNote(`無法寫入：${resp.error}${resp.message ? `（${resp.message}）` : ''}`);
    });
  };

  const importTable = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    file.text().then((text) => {
      let table;
      try { table = JSON.parse(text); } catch { setNote('對照表不是有效的 JSON'); return; }
      const v = validateControlledTable(table);
      if (!v.ok) { setNote(`對照表格式錯誤：${v.errors.slice(0, 2).join('；')}`); return; }
      chrome.storage.local.set({ [TABLE_KEY]: table }, () => {
        setTableInfo({ source: table.source, version: table.version, count: Object.keys(table.entries).length, demo: !!table.demo });
        setNote('已匯入管制藥品對照表');
      });
    });
  };

  const s = status;
  const canGenerate = !!s && s.hasSnapshot && !s.busy && !pending;
  return (
    <Box sx={{ px: 2, py: 1, borderBottom: 1, borderColor: 'divider', bgcolor: '#f7f9fc' }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between">
        <Box>
          <Typography variant="subtitle2" component="span">HTML 報告</Typography>
          <Typography variant="caption" color="text.secondary" component="div">{reportBuild()}｜寫入程式 {writerVersion}</Typography>
        </Box>
        <FormControlLabel control={<Switch size="small" checked={auto} onChange={toggleAuto} />} label={<Typography variant="caption">換人後自動產生</Typography>} />
      </Stack>
      {s ? (
        <>
          <Typography variant="body2" sx={{ color: STATE_COLOR[s.state] || 'text.primary' }}>
            {s.label}{s.patientName ? `：${s.patientName}` : ''}{s.message ? `（${s.message}）` : ''}
          </Typography>
          {s.sources && (
            <Stack direction="row" spacing={0.5} sx={{ my: 0.5, flexWrap: 'wrap' }}>
              {Object.entries(s.sources).map(([k, v]) => (
                <Chip key={k} size="small" color={SOURCE_COLOR[v] || 'default'} label={`${SOURCE_LABEL[k] || k}：${SOURCE_TEXT[v] || v}`} />
              ))}
            </Stack>
          )}
          {s.progress && s.progress.total > 0 && ['FETCHING', 'VALIDATING'].includes(s.state) && (
            <Typography variant="caption" display="block">擷取進度 {s.progress.done}/{s.progress.total}</Typography>
          )}
          {s.cardReleasable && <Typography variant="caption" display="block" sx={{ color: 'success.main' }}>資料已擷取，可取出健保卡</Typography>}
          {s.savedFileName && <Typography variant="caption" display="block">檔案：{s.savedFileName}</Typography>}
        </>
      ) : (
        onNhiTab
          ? <Typography variant="body2" sx={{ color: 'error.main' }}>此分頁的擴充套件程式未啟動（擴充套件更新或重新載入後需重新整理）。請按 F5 重新整理健保雲端頁面</Typography>
          : <Typography variant="body2" color="text.secondary">請在健保雲端分頁開啟</Typography>
      )}
      <Stack direction="row" spacing={1} sx={{ mt: 0.5 }}>
        <Button size="small" variant="contained" disabled={!canGenerate} onClick={() => generate(!!s?.saved)}>
          {s?.saved ? '再存一份' : '產生 HTML 報告'}
        </Button>
        <Button size="small" onClick={checkWriter}>檢查共用資料夾</Button>
        <Button size="small" onClick={writeDemo} disabled={pending}>寫入測試報告（假資料）</Button>
        <Button size="small" component="label">
          匯入管制藥表
          <input hidden type="file" accept="application/json,.json" onChange={importTable} />
        </Button>
      </Stack>
      <Typography variant="caption" color="text.secondary" display="block">
        管制藥對照表：{tableInfo ? `${tableInfo.source} ${tableInfo.version}（${tableInfo.count} 項${tableInfo.demo ? '，示範用' : ''}）` : '未匯入（報告將顯示無法辨識）'}
      </Typography>
      <Stack direction="row" alignItems="center" spacing={1} sx={{ flexWrap: 'wrap' }}>
        <FormControlLabel control={<Switch size="small" checked={chip} onChange={toggleSetting('reportPageIndicator', setChip)} />} label={<Typography variant="caption">頁面狀態條</Typography>} />
        <FormControlLabel control={<Switch size="small" checked={debugOn} onChange={toggleSetting('reportDebugLog', setDebugOn)} />} label={<Typography variant="caption">除錯紀錄（{logCount}）</Typography>} />
        <Button size="small" onClick={downloadLog}>下載除錯紀錄</Button>
        <Button size="small" onClick={clearLog}>清除</Button>
        <Button size="small" color="secondary" onClick={applyUpdate}>套用更新</Button>
      </Stack>
      <Typography variant="caption" color="text.secondary" display="block">
        除錯紀錄不含姓名和身分證號。requestId 可對應到報告，請當作院內資料處理。
      </Typography>
      {note && <Typography variant="caption" display="block">{note}</Typography>}
    </Box>
  );
}
