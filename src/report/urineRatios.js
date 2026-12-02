import { dayNumberToISO, labResultText, normalizeLabName, parseLabValue, redactFreeText, strictLabDay } from './util.js';

const NHI_ORDER = /^\d{5}[A-Z]$/;
const URINE_ORDERS = new Set(['09016C', '12111C', '09040C']);
const URINE_NAME = /\b(?:(?:24\s*(?:hours?|hrs?|h))?urin(?:e|ary)|u|ucr|ucre)\b|尿/;
const BLOOD_NAME = /\b(?:serum|plasma|blood|s (?:alb(?:umin)?|cr(?:e|eatinine)?|protein)|(?:alb(?:umin)?|cr(?:e|eatinine)?|protein) [bs])\b|血清|血漿|血液|全血|血中/;
const OTHER_SPECIMEN = /\b(?:csf|dialysate|(?:body )?fluids?|ascites|pleural|peritoneal|synovial|amniotic|saliva|sputum|stool|semen|sweat|bile)\b|腦脊髓?液|透析液|腹水|胸水|胸膜液|體液|唾液|痰液|糞便|關節液|羊水|精液|汗液|膽汁|引流液/;
const SAMPLING_TYPES = [
  ['24h', /\b24\s*(?:hours?|hrs?|h)(?=\b|urine|urinary)|24\s*小時|全日(?=\s*尿)/],
  ['spot', /\b(?:spot|random)\b|隨機|單次/],
  ['morning', /\b(?:first )?morning\b|(?:首|清)?晨尿/],
];
const SAMPLING_TERMS = new RegExp(SAMPLING_TYPES.map(([, pattern]) => pattern.source).join('|'), 'g');
const ALBUMIN = /^(?:micro ?albumin|albumin|alb|mau|(?:微量?)?白蛋白)$/;
const MICROALBUMIN = /^(?:micro ?albumin|mau|微量?白蛋白)$/;
const PROTEIN = /^(?:(?:micro )?total protein|t ?protein|protein|tp|(?:總|全)?蛋白)$/;
const CREATININE = /^(?:creatinine|cre|cr|ucr|ucre|肌酸?酐)$/;
const UACR_NAME = /^(?:(?:u ?)?acr(?: ratio)?|(?:micro ?albumin|albumin|alb|mau) (?:creatinine|cre|cr)(?: ratio)?(?: (?:u ?)?acr)?|(?:微量?)?白蛋白\s*(?:對\s*)?肌酸?酐\s*(?:比值|比率|比)?\s*(?:(?:u ?)?acr)?)$/;
const UPCR_NAME = /^(?:u?pcr(?: ratio)?|(?:total protein|t ?protein|protein|tp) (?:creatinine|cre|cr)(?: ratio)?(?: u?pcr)?|(?:總|全)?蛋白\s*(?:對\s*)?肌酸?酐\s*(?:比值|比率|比)?\s*(?:u?pcr)?)$/;
const BARE_RATIO = /^(?:acr|pcr)(?: ratio)?$/;
const RATIO_ORDERS = { UACR: '12111C', UPCR: '09040C' };
const RATIO_FACTORS = { 'mg/mmol': [884n, -2], 'g/g': [1n, 3] };
const DERIVATION = {
  UACR: '由尿微量白蛋白與尿肌酸酐推算',
  UPCR: '由尿總蛋白與尿肌酸酐推算',
};

const normalizedUnit = (unit) => String(unit ?? '').normalize('NFKC').toLowerCase().replace(/\s/g, '');
const mgPerGUnit = (unit) => /^(?:mg\/g|[uμ]g\/mg)$/.test(unit);
const ratioUnit = (unit) => mgPerGUnit(unit) || Object.hasOwn(RATIO_FACTORS, unit);
const analyteName = (name) => name.replace(SAMPLING_TERMS, ' ')
  .replace(/\b(?:urine|urinary|u(?!\s+acr\b))\b|尿(?:液|中)?/g, ' ').replace(/\s+/g, ' ').trim();
const nonUrineSpecimen = (field) => BLOOD_NAME.test(field) || OTHER_SPECIMEN.test(field);
const namedRatio = (name) => UACR_NAME.test(name) ? 'UACR' : UPCR_NAME.test(name) ? 'UPCR' : null;

// 以十進位整數換算，避免等值換算出現浮點尾差。
export function toMgPerG(value, unit, raw) {
  const u = normalizedUnit(unit);
  if (mgPerGUnit(u)) return value;
  if (!Object.hasOwn(RATIO_FACTORS, u)) return null;
  const [factor, power] = RATIO_FACTORS[u];
  const [, whole, fraction = '', exponent = '0'] = raw.match(/(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
  const scaled = BigInt(whole + fraction) * factor;
  return scaled === 0n ? 0 : Number(`${scaled}e${Number(exponent) - fraction.length + power}`);
}

function excludesUrineSpecimen(names, specimens, urineOrder) {
  // 尿檢專用碼只覆蓋檢體欄中的「血液」預設值。
  return names.some(nonUrineSpecimen)
    || specimens.some((field) => nonUrineSpecimen(field) && !(urineOrder && /^(?:血液|blood)$/.test(field)));
}

export function reportedUrineRatio(row) {
  const urineOrder = URINE_ORDERS.has(row.orderCode);
  if (!urineOrder && NHI_ORDER.test(row.orderCode)) return null;
  const names = [row.itemName, row.orderName].map(normalizeLabName);
  const specimens = (row.specimens || []).map(normalizeLabName);
  if (excludesUrineSpecimen(names, specimens, urineOrder)) return null;
  const [item, order] = names;
  const name = analyteName(item || order);
  const urine = [...names, ...specimens].some((field) => URINE_NAME.test(field));
  const hasRatioUnit = ratioUnit(normalizedUnit(row.unit));
  const ratio = namedRatio(name);
  if (ratio) {
    if (!BARE_RATIO.test(name) || hasRatioUnit || row.orderCode === RATIO_ORDERS[ratio]) return ratio;
    // 尿液只是檢體。裸 PCR／ACR 還需要醫令名明確指出同一比值。
    const orderAnalyte = analyteName(order);
    return !BARE_RATIO.test(orderAnalyte) && namedRatio(orderAnalyte) === ratio ? ratio : null;
  }
  // 已知名稱或上游縮寫的比值，即使單位不明，也應交給同日選值標為待確認。
  if (row.abbr === 'UACR' || row.abbr === 'UPCR') return row.abbr;
  if (!hasRatioUnit) return null;
  if (MICROALBUMIN.test(name)
    || (ALBUMIN.test(name) && (row.orderCode === '12111C' || urine))) return 'UACR';
  if (PROTEIN.test(name) && (row.orderCode === '09040C' || urine)) return 'UPCR';
  return null;
}

function concentration(row) {
  const urineOrder = URINE_ORDERS.has(row.orderCode);
  if (!urineOrder && NHI_ORDER.test(row.orderCode)) return null;
  const names = [row.itemName, row.orderName].map(normalizeLabName);
  const specimens = (row.specimens || []).map(normalizeLabName);
  if (excludesUrineSpecimen(names, specimens, urineOrder)) return null;
  if (!urineOrder && !names.some((name) => URINE_NAME.test(name))) return null;

  const name = analyteName(names[0] || names[1]);
  const kind = ALBUMIN.test(name) ? 'UACR' : PROTEIN.test(name) ? 'UPCR' : CREATININE.test(name) ? 'creatinine' : null;
  if (!kind || row.multiple) return null;
  const unit = normalizedUnit(row.unit).replace(/^μ/, 'u');
  // 分子係數包含 ×1000 換算 mg/g；分母係數是換算至 mg/dL 的倒數。
  const units = kind === 'creatinine'
    ? { 'mg/dl': [1n, 0], 'umol/l': [884n, -1], 'mmol/l': [884n, -4] }
    : { 'mg/dl': [1n, 3], 'mg/l': [1n, 2] };
  if (!Object.hasOwn(units, unit)) return null;
  const raw = labResultText(row.value);
  const result = parseLabValue(raw);
  if (result?.op !== '=' || result.value <= 0) return null;
  const samplingFields = [...names, ...specimens, normalizeLabName(row.method)];
  const samplingTypes = SAMPLING_TYPES.filter(([, pattern]) => samplingFields.some((field) => pattern.test(field)));
  if (samplingTypes.length > 1) return null;
  const sampling = samplingTypes[0]?.[0] ?? null;
  const [factor, unitExponent] = units[unit];
  const [, whole, fraction = '', exponent = '0'] = raw.match(/(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
  return { kind, sampling, digits: BigInt(whole + fraction), exponent: Number(exponent) - fraction.length, factor, unitExponent, raw };
}

function ratioValue(numerator, denominator) {
  // 以十進位整數運算保留分期切點。商保留至少 20 位有效數字後才轉成 Number。
  const scaledNumerator = numerator.digits * numerator.factor * denominator.factor;
  const scale = 20 + Math.max(0, denominator.digits.toString().length - scaledNumerator.toString().length);
  const digits = scaledNumerator * 10n ** BigInt(scale) / denominator.digits;
  const exponent = numerator.exponent - denominator.exponent + numerator.unitExponent + denominator.unitExponent - scale;
  return Number(`${digits}e${exponent}`);
}

function sameHospital(a, b) {
  if (a.hospId && b.hospId) return a.hospId === b.hospId;
  return Boolean(a.hospital && a.hospital === b.hospital);
}

export function derivedUrineRatios(lab, refDay) {
  const collections = new Map();
  for (const row of lab?.rows || []) {
    const day = strictLabDay(row.collectionDate ?? row.date);
    if (day === null || (refDay !== undefined && day > refDay)) continue;
    const hospital = String(row.hosp ?? '').trim();
    const id = row.hospId ?? row.hospitalKey?.split('|', 1)[0].trim() ?? '';
    const hospId = /^0+$/.test(id) ? '' : id;
    if (!hospital && !hospId) continue;
    const result = concentration(row);
    if (!result) continue;

    // 缺時間的紀錄只與同樣缺時間的紀錄配對。
    const time = row.time ?? null;
    // 院所代碼缺漏時要逐對比名稱，不能用單一院所鍵分組。
    const key = JSON.stringify([day, time]);
    if (!collections.has(key)) collections.set(key, { day, time, UACR: [], UPCR: [], creatinine: [] });
    collections.get(key)[result.kind].push({
      ...result,
      hospId,
      hospital,
      source: {
        itemName: redactFreeText(row.itemName || row.orderName || ''), date: dayNumberToISO(day),
        hosp: redactFreeText(row.hosp || ''), raw: result.raw, unit: redactFreeText(row.unit || ''),
      },
    });
  }

  const ratios = { UACR: new Map(), UPCR: new Map() };
  for (const { day, time, creatinine, ...numerators } of collections.values()) {
    for (const [kind, tests] of Object.entries(numerators)) {
      for (const numerator of tests) {
        for (const denominator of creatinine) {
          if (!sameHospital(numerator, denominator)) continue;
          if (numerator.sampling && denominator.sampling && numerator.sampling !== denominator.sampling) continue;
          const value = ratioValue(numerator, denominator);
          if (!Number.isFinite(value) || value <= 0) continue;
          if (!ratios[kind].has(day)) ratios[kind].set(day, []);
          ratios[kind].get(day).push({
            value, op: '=', day, time, date: numerator.source.date, hosp: numerator.source.hosp,
            unit: 'mg/g', derived: true, sourceLabel: DERIVATION[kind], sources: [numerator.source, denominator.source],
          });
        }
      }
    }
  }
  // 時間、比值和院所都相同時，來源也須穩定，避免因雲端回傳列序不同而改變。
  for (const days of Object.values(ratios)) {
    for (const points of days.values()) {
      points.sort((a, b) => JSON.stringify(a.sources).localeCompare(JSON.stringify(b.sources)));
    }
  }
  return ratios;
}
