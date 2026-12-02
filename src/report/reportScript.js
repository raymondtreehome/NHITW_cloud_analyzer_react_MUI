// 報告 HTML 內嵌的互動腳本（以字串輸出；CSP 以 sha256 允許此段）。
// 規則：只讀 DOM 屬性與 textContent，不使用 innerHTML，不連網。
// PREVENT 計算器：係數與計算函式由 prevent.js 原樣嵌入（同一份程式碼，Node 測試過）。
import { computePrevent, PREVENT_BASE_10YR } from './prevent.js';
import { computeChildPugh } from './childPugh.js';
import { bmiFromHeightWeight, judgeObesity } from './bmi.js';

const HW_SNIPPET = `
  var bmiFromHeightWeight = ${bmiFromHeightWeight.toString()};
  var judgeObesity = ${judgeObesity.toString()};
  function hwBmi() {
    var h = document.querySelector('input.hw-h'), w = document.querySelector('input.hw-w');
    if (!h || !w || h.value === '' || w.value === '') return null;
    return bmiFromHeightWeight(parseFloat(h.value), parseFloat(w.value));
  }
  function hwUpdate() {
    var b = hwBmi();
    document.querySelectorAll('.bmi-val').forEach(function (el) { el.textContent = b === null ? '—' : (Math.round(b * 10) / 10).toFixed(1); });
    var pvOut = document.getElementById('pv-out');
    if (pvOut && pvOut.textContent) pvOut.textContent = '（身高體重已變更，請重新計算）';
    var box = document.getElementById('flu-bmi');
    var out = document.getElementById('flu-bmi-out');
    if (!box || !out) return;
    var rule = box.getAttribute('data-rule');
    var thr = parseFloat(box.getAttribute('data-threshold'));
    var j = judgeObesity(b === null ? NaN : b, rule !== 'adult', thr);
    if (b === null) { out.textContent = ''; out.className = ''; }
    else if (j.obese === true) { out.textContent = '符合「肥胖之類流感患者」（' + (j.by === 'bmi30' ? 'BMI ≧ 30' : '≧ 同齡第 95 百分位 ' + thr) + '）'; out.className = 'bmi-hit'; }
    else if (j.obese === false) { out.textContent = '未達肥胖條件（門檻 ' + (rule === 'adult' ? 30 : thr) + '）'; out.className = 'bmi-no'; }
    else { out.textContent = 'BMI < 30；未滿 18 歲第 95 百分位無法判定：' + (box.getAttribute('data-error') || ''); out.className = ''; }
  }
  document.querySelectorAll('input.hw-h, input.hw-w').forEach(function (el) {
    el.addEventListener('input', function () {
      var cls = el.classList.contains('hw-h') ? 'input.hw-h' : 'input.hw-w';
      document.querySelectorAll(cls).forEach(function (o) { if (o !== el) o.value = el.value; });
      hwUpdate();
    });
  });
`;

const PREVENT_SNIPPET = `
  var PREVENT_COEF = ${JSON.stringify(PREVENT_BASE_10YR)};
  var computePrevent = ${computePrevent.toString()};
  var pvBtn = document.getElementById('pv-calc');
  var pvConfirm = document.getElementById('pv-confirm');
  // 任何 PREVENT 輸入改變後，舊結果改成待重算提示
  document.querySelectorAll('.pvform input, .pvform select, #pv-confirm').forEach(function (el) {
    if (el.closest && el.closest('.riskcard') && !el.closest('.riskcard').querySelector('#pv-calc')) return;
    var stale = function () {
      var o = document.getElementById('pv-out');
      if (o && o.textContent && o.textContent.indexOf('請重新計算') < 0) o.textContent = '（輸入已變更，請重新計算）';
    };
    el.addEventListener('change', stale);
    el.addEventListener('input', stale);
  });
  if (pvBtn) {
    pvBtn.addEventListener('click', function () {
      var out = document.getElementById('pv-out');
      if (pvConfirm && !pvConfirm.checked) {
        out.textContent = '部分診斷來源未取得，請先確認 PREVENT 適用性。';
        return;
      }
      function num(id) { var el = document.getElementById(id); return el && el.value !== '' ? parseFloat(el.value) : NaN; }
      function tri(id) { var y = document.getElementById(id + '-y'), n = document.getElementById(id + '-n'); return y && y.checked ? true : (n && n.checked ? false : null); }
      function pct(x) { return (Math.round(x * 1000) / 10).toFixed(1) + '%'; }
      var y = document.getElementById('pv-smk-y'), n = document.getElementById('pv-smk-n');
      var input = {
        sex: document.getElementById('pv-sex').value, age: num('pv-age'), tcMgDl: num('pv-tc'), hdlMgDl: num('pv-hdl'),
        sbp: num('pv-sbp'), egfr: num('pv-egfr'), dm: tri('pv-dm'), bpTx: tri('pv-bptx'), statin: tri('pv-statin'),
        smoking: y && y.checked ? true : (n && n.checked ? false : null)
      };
      var bmi = hwBmi(); if (bmi !== null) input.bmi = bmi;
      var res = computePrevent(input, PREVENT_COEF);
      out.textContent = res.ok
        ? '10 年整體心血管疾病 ' + pct(res.totalCvd) + '\u3000ASCVD ' + pct(res.ascvd) + (res.heartFailure !== null ? '\u3000心衰竭 ' + pct(res.heartFailure) : '') + (res.notes.length ? '（' + res.notes.join('；') + '）' : '')
        : '無法計算：' + res.errors.join('；');
    });
  }
`;

const CHILD_PUGH_SNIPPET = `
  var computeChildPugh = ${computeChildPugh.toString()};
  var cpBtn = document.getElementById('cp-calc');
  if (cpBtn) {
    var cpOut = document.getElementById('cp-out');
    var cpBil = document.getElementById('cp-bil');
    var cpBiliary = document.getElementById('cp-biliary');
    var cpBilStatus = document.getElementById('cp-bil-status');
    var cpBilStandard = document.getElementById('cp-bil-standard');
    var cpBilBiliary = document.getElementById('cp-bil-biliary');
    if (cpBil && cpBiliary && cpBilStatus && cpBilStandard && cpBilBiliary) {
      var cpBilEdited = false;
      var markBilEdited = function () {
        cpBilEdited = true;
        cpBilStatus.textContent = '';
      };
      cpBil.addEventListener('input', markBilEdited);
      cpBil.addEventListener('change', markBilEdited);
      cpBiliary.addEventListener('change', function () {
        var source = cpBiliary.checked ? cpBilBiliary : cpBilStandard;
        cpBilStandard.hidden = cpBiliary.checked;
        cpBilBiliary.hidden = !cpBiliary.checked;
        if (cpBilEdited) {
          cpBilStatus.textContent = '切點已變更，請確認膽紅素';
          return;
        }
        cpBil.value = source.getAttribute('data-prefill');
        cpBilStatus.textContent = source.getAttribute('data-pending') === 'true'
          ? cpBilStatus.getAttribute('data-pending-message') : '';
      });
    }
    document.querySelectorAll('#cp-bil, #cp-alb, #cp-inr, #cp-biliary, input[name="cp-asc"], input[name="cp-he"]').forEach(function (el) {
      var stale = function () {
        if (cpOut.textContent) cpOut.textContent = '（輸入已變更，請重新計算）';
      };
      el.addEventListener('change', stale);
      el.addEventListener('input', stale);
    });
    cpBtn.addEventListener('click', function () {
      function num(id) { var el = document.getElementById(id); return el && el.value !== '' ? parseFloat(el.value) : NaN; }
      function radio(name) { var el = document.querySelector('input[name="' + name + '"]:checked'); return el ? el.value : null; }
      var res = computeChildPugh({
        bilirubin: num('cp-bil'), albumin: num('cp-alb'), inr: num('cp-inr'),
        ascites: radio('cp-asc'), encephalopathy: radio('cp-he'), biliary: !!(cpBiliary && cpBiliary.checked)
      });
      cpOut.textContent = res.ok ? res.score + ' 分，Class ' + res.cls : '無法計算：' + res.errors.join('；');
    });
  }
`;

const EGFR_SNIPPET = `
  document.querySelectorAll('input[name="egfr-option"]').forEach(function (radio) {
    radio.addEventListener('change', function () {
      if (!radio.checked) return;
      var g = radio.getAttribute('data-g');
      var a = radio.getAttribute('data-a');
      var risk = radio.getAttribute('data-risk');
      var selection = document.getElementById('kdigo-selection');
      selection.textContent = '依所選 eGFR：' + radio.getAttribute('data-stage') + ' / ' + (a || 'A ?');
      selection.classList.remove('warn-text');
      document.querySelectorAll('#kdigo-heatmap td').forEach(function (cell) {
        var here = cell.getAttribute('data-g') === g && (!a || cell.getAttribute('data-a') === a);
        cell.classList.toggle('here', here);
        cell.textContent = here ? '●' : '';
      });
      var badge = document.getElementById('kdigo-risk');
      badge.textContent = radio.getAttribute('data-risk-label');
      badge.className = risk ? 'lvl h-' + risk : 'lvl';
      badge.hidden = !risk;
      document.getElementById('kdigo-chronic').textContent = radio.getAttribute('data-chronic');
      document.getElementById('kdigo-stage-hint').textContent = radio.getAttribute('data-stage-hint');
      var input = document.getElementById('pv-egfr');
      if (input) {
        input.value = radio.getAttribute('data-exact');
        var source = document.getElementById('pv-egfr-source');
        source.textContent = '依所選 eGFR（' + radio.getAttribute('data-source') + '）'
          + (input.value === '' ? '，結果僅有界限，請手動填寫' : '');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      document.querySelectorAll('[data-egfr-outcomes]').forEach(function (row) {
        var result = row.querySelector('[data-egfr-result="' + radio.value + '"]');
        var selected = row.querySelector('[data-egfr-selected]');
        selected.textContent = '依所選 eGFR：' + result.textContent;
        selected.hidden = false;
        row.querySelector('[data-egfr-original]').hidden = true;
        row.querySelector('[data-egfr-preview]').hidden = true;
      });
    });
  });
`;

export const REPORT_SCRIPT = `
(function () {
  'use strict';
  var body = document.body;
  // 0. 固定頂列高度 → 表格欄位標題與錨點捲動位置
  var topbar = document.getElementById('topbar');
  function syncTopbar() {
    if (topbar) document.documentElement.style.setProperty('--topbar-h', topbar.offsetHeight + 'px');
  }
  syncTopbar();
  window.addEventListener('resize', syncTopbar);
  // 1. 報告過期提示（以開啟當下時間計算）
  var gen = Date.parse(body.getAttribute('data-generated') || '');
  var staleHours = Number(body.getAttribute('data-stale-hours') || '12');
  if (!isNaN(gen)) {
    var ageH = (Date.now() - gen) / 3600000;
    var el = document.getElementById('stale-banner');
    if (el && ageH > staleHours) {
      el.hidden = false;
      var t = document.getElementById('stale-age');
      if (t) t.textContent = String(Math.floor(ageH));
    }
  }
  // 2. 檢視切換（依商品／依成分）
  document.querySelectorAll('[data-view-group]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var group = btn.getAttribute('data-view-group');
      var target = btn.getAttribute('data-view-target');
      document.querySelectorAll('[data-view-panel="' + group + '"]').forEach(function (p) {
        p.hidden = p.id !== target;
      });
      document.querySelectorAll('[data-view-group="' + group + '"]').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
    });
  });
  // 3. 管制藥品期間篩選
  var refDay = Number(body.getAttribute('data-ref-day'));
  document.querySelectorAll('[data-window-btn]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var w = btn.getAttribute('data-window-btn');
      document.querySelectorAll('[data-window-btn]').forEach(function (b) { b.classList.toggle('active', b === btn); });
      document.querySelectorAll('#ctl-records tbody tr').forEach(function (tr) {
        var d = Number(tr.getAttribute('data-day'));
        tr.hidden = !(w === 'all' || d >= refDay - Number(w) + 1);
      });
      document.querySelectorAll('[data-window-col]').forEach(function (c) {
        c.hidden = c.getAttribute('data-window-col') !== w;
      });
    });
  });
  // 4. 表格搜尋與日期篩選
  function applyFilters(tableId) {
    var table = document.getElementById(tableId);
    if (!table) return;
    var q = (document.querySelector('[data-filter-text="' + tableId + '"]') || {}).value || '';
    var from = (document.querySelector('[data-filter-from="' + tableId + '"]') || {}).value || '';
    var to = (document.querySelector('[data-filter-to="' + tableId + '"]') || {}).value || '';
    q = q.trim().toLowerCase();
    var shown = 0;
    table.querySelectorAll('tbody tr').forEach(function (tr) {
      var date = tr.getAttribute('data-date') || '';
      var ok = (!q || tr.textContent.toLowerCase().indexOf(q) >= 0)
        && (!from || date >= from) && (!to || date <= to);
      tr.hidden = !ok;
      if (ok) shown++;
    });
    var counter = document.querySelector('[data-filter-count="' + tableId + '"]');
    if (counter) counter.textContent = String(shown);
  }
  document.querySelectorAll('[data-filter-text],[data-filter-from],[data-filter-to]').forEach(function (inp) {
    var id = inp.getAttribute('data-filter-text') || inp.getAttribute('data-filter-from') || inp.getAttribute('data-filter-to');
    inp.addEventListener('input', function () { applyFilters(id); });
  });
  // 5. 點欄位標題排序
  document.querySelectorAll('table.sortable th[data-sort]').forEach(function (th, idx) {
    th.addEventListener('click', function () {
      var table = th.closest('table');
      var tbody = table.tBodies[0];
      var col = Array.prototype.indexOf.call(th.parentNode.children, th);
      var asc = th.getAttribute('data-dir') !== 'asc';
      table.querySelectorAll('th[data-sort]').forEach(function (h) { h.removeAttribute('data-dir'); });
      th.setAttribute('data-dir', asc ? 'asc' : 'desc');
      var numeric = th.getAttribute('data-sort') === 'num';
      var rows = Array.prototype.slice.call(tbody.rows);
      rows.sort(function (a, b) {
        var x = a.cells[col] ? (a.cells[col].getAttribute('data-v') || a.cells[col].textContent) : '';
        var y = b.cells[col] ? (b.cells[col].getAttribute('data-v') || b.cells[col].textContent) : '';
        if (numeric) { x = parseFloat(x); y = parseFloat(y); if (isNaN(x)) x = -Infinity; if (isNaN(y)) y = -Infinity; return asc ? x - y : y - x; }
        return asc ? String(x).localeCompare(String(y)) : String(y).localeCompare(String(x));
      });
      rows.forEach(function (r) { tbody.appendChild(r); });
    });
  });
${HW_SNIPPET}
${PREVENT_SNIPPET}
${CHILD_PUGH_SNIPPET}
${EGFR_SNIPPET}
})();
`;
