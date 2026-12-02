// Third-party attribution and CC BY 4.0 license: see THIRD-PARTY-NOTICES.md.
// STOPP/START 第 3 版原文（逐條轉錄）。
// 出處：O'Mahony D, Cherubini A, Guiteras AR, et al. STOPP/START criteria for potentially inappropriate
//   prescribing in older people: version 3. Eur Geriatr Med. 2023;14(4):625-632. doi:10.1007/s41999-023-00777-y
//   Appendix 1（Supplementary file 1，41999_2023_777_MOESM1_ESM.pdf，md5 e273153358757093ce6ad59be29d59fa，經 Europe PMC PMC10447584 取得）
// 授權：Creative Commons Attribution 4.0 International（https://creativecommons.org/licenses/by/4.0/）
// 變更（依 CC BY 4.0 標示）：由 PDF 擷取文字；還原 4 個跨行連字號（potassium-conserving、life-threatening、
//   non-pharmacological、xanthine-oxidase）；修正 STOPP-D21 因分欄造成的語序；STOPP-D14 的註腳併入條文。
//   未改寫文意。報告中另以程式規則自動判斷其中一部分條文（見 stoppRules.js）。
export const STOPP_START_V3_SOURCE = Object.freeze({
  citation: "O'Mahony D, et al. STOPP/START criteria for potentially inappropriate prescribing in older people: version 3. Eur Geriatr Med. 2023;14(4):625-632.",
  doi: '10.1007/s41999-023-00777-y',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  changes: '由 PDF 擷取文字並修正排版；部分條文轉為依健保雲端資料自動判斷的規則',
});

export const STOPP_START_V3 = Object.freeze([
 {
  "id": "STOPP-A1",
  "part": "STOPP",
  "section": "A",
  "text": "Any drug prescribed without a clinical indication."
 },
 {
  "id": "STOPP-A2",
  "part": "STOPP",
  "section": "A",
  "text": "Any drug prescribed beyond the recommended duration, where treatment duration is well defined."
 },
 {
  "id": "STOPP-A3",
  "part": "STOPP",
  "section": "A",
  "text": "Any duplicate drug class prescription for daily regular use (as distinct from PRN use) e.g., two concurrent NSAIDs, SSRIs, loop diuretics, ACE inhibitors, anticoagulants, antipsychotics, opioid analgesics (optimisation of monotherapy within a single drug class should be observed prior to considering a new agent)."
 },
 {
  "id": "STOPP-B1",
  "part": "STOPP",
  "section": "B",
  "text": "Digoxin for heart failure with normal systolic ventricular function (no clear evidence of benefit)"
 },
 {
  "id": "STOPP-B2",
  "part": "STOPP",
  "section": "B",
  "text": "Verapamil or diltiazem with NYHA Class III or IV heart failure (may worsen heart failure with reduced ejection fraction i.e., HFREF)."
 },
 {
  "id": "STOPP-B3",
  "part": "STOPP",
  "section": "B",
  "text": "Beta-blocker in combination with verapamil or diltiazem (risk of heart block)."
 },
 {
  "id": "STOPP-B4",
  "part": "STOPP",
  "section": "B",
  "text": "Ventricular rate-limiting drugs i.e., beta blocker, verapamil, diltiazem, digoxin with bradycardia (< 50/min), type II heart block or complete heart block (risk of complete heart block, asystole)."
 },
 {
  "id": "STOPP-B5",
  "part": "STOPP",
  "section": "B",
  "text": "Beta-blocker as monotherapy for uncomplicated hypertension i.e., not associated with angina pectoris, aortic aneurysm or other condition where beta-blocker therapy is indicated (no firm evidence of efficacy)."
 },
 {
  "id": "STOPP-B6",
  "part": "STOPP",
  "section": "B",
  "text": "Amiodarone as first-line antiarrhythmic therapy in supraventricular tachyarrhythmias (higher risk of major side-effects than beta-blockers, digoxin, verapamil or diltiazem)."
 },
 {
  "id": "STOPP-B7",
  "part": "STOPP",
  "section": "B",
  "text": "Loop diuretic as first-line treatment for hypertension unless there is concurrent heart failure requiring diuretic therapy (safer, more effective alternatives available)."
 },
 {
  "id": "STOPP-B8",
  "part": "STOPP",
  "section": "B",
  "text": "Loop diuretic for dependent ankle oedema without clinical, biochemical or radiological evidence of heart failure, liver failure, nephrotic syndrome or renal failure (leg elevation and /or compression hosiery usually more appropriate)."
 },
 {
  "id": "STOPP-B9",
  "part": "STOPP",
  "section": "B",
  "text": "Thiazide diuretic with current significant hypokalaemia (i.e., serum K+ < 3.0 mmol/l), hyponatraemia (i.e., serum Na+ < 130 mmol/l) hypercalcaemia (i.e., corrected serum calcium > 2.65 mmol/l) or with a history of gout (hypokalaemia, hyponatraemia, hypercalcaemia and gout can be precipitated by thiazide diuretic)"
 },
 {
  "id": "STOPP-B10",
  "part": "STOPP",
  "section": "B",
  "text": "Loop diuretic for treatment of hypertension with concurrent urinary incontinence (may exacerbate incontinence)."
 },
 {
  "id": "STOPP-B11",
  "part": "STOPP",
  "section": "B",
  "text": "Centrally-acting antihypertensives e.g., methyldopa, clonidine, moxonidine, rilmenidine, guanfacine (centrally-active antihypertensives are generally less well tolerated by older people than younger people)"
 },
 {
  "id": "STOPP-B12",
  "part": "STOPP",
  "section": "B",
  "text": "Angiotensin-Converting Enzyme inhibitors (ACEIs) or Angiotensin Receptor Blockers (ARBs) in patients with hyperkalaemia i.e., serum K > 5.5 mmol/l."
 },
 {
  "id": "STOPP-B13",
  "part": "STOPP",
  "section": "B",
  "text": "Aldosterone antagonists (e.g., spironolactone, eplerenone) with concurrent potassium-conserving drugs (e.g., ACEI’s, ARB’s, amiloride, triamterene) without monitoring of serum potassium (risk of dangerous hyperkalaemia i.e., > 6.0 mmol/l – serum K should be monitored regularly, i.e., at least every 6 months)."
 },
 {
  "id": "STOPP-B14",
  "part": "STOPP",
  "section": "B",
  "text": "Phosphodiesterase type-5 inhibitors (e.g., sildenafil, tadalafil, vardenafil) in severe heart failure characterised by hypotension i.e., systolic BP < 90 mmHg, or concurrent nitrate therapy for angina (risk of cardiovascular collapse)."
 },
 {
  "id": "STOPP-B15",
  "part": "STOPP",
  "section": "B",
  "text": "Drugs that predictably prolong the QTc interval (QTc = QT/RR) in patients with known with demonstrable QTc prolongation (to >450 msec in males and >470 msec in females), including quinolones, macrolides, ondansetron, citalopram (doses > 20 mg/day), escitalopram (doses > 10 mg/day), tricyclic antidepressants, lithium, haloperidol, digoxin, class 1A antiarrhythmics, class III antiarrhythmics, tizanidine, phenothiazines, astemizole, mirabegron (risk of life-threatening ventricular arrhythmias)."
 },
 {
  "id": "STOPP-B16",
  "part": "STOPP",
  "section": "B",
  "text": "Statins for primary cardiovascular prevention in persons aged ≥ 85 and established frailty with expected life expectancy likely less than 3 years (lack of evidence of efficacy)."
 },
 {
  "id": "STOPP-B17",
  "part": "STOPP",
  "section": "B",
  "text": "Long-term systemic i.e., non-topical NSAIDs with known history of coronary, cerebral or peripheral vascular disease (increased risk of thrombosis)."
 },
 {
  "id": "STOPP-B18",
  "part": "STOPP",
  "section": "B",
  "text": "Long-term antipsychotics with known history of coronary, cerebral or peripheral vascular disease (increased risk of thrombosis)."
 },
 {
  "id": "STOPP-B19",
  "part": "STOPP",
  "section": "B",
  "text": "NSAIDs or systemic corticosteroids with heart failure requiring loop diuretic therapy (risk of exacerbation of heart failure)."
 },
 {
  "id": "STOPP-B20",
  "part": "STOPP",
  "section": "B",
  "text": "Antihypertensive drugs in severe symptomatic aortic stenosis (risk of severe hypotension, syncope)."
 },
 {
  "id": "STOPP-B21",
  "part": "STOPP",
  "section": "B",
  "text": "Digoxin as first line treatment for long-term (> 3 months) ventricular rate control in atrial fibrillation (increased mortality from long-term digoxin use; cardio-selective beta-blockers are generally preferable)."
 },
 {
  "id": "STOPP-C1",
  "part": "STOPP",
  "section": "C",
  "text": "Long-term aspirin at doses greater than 100mg per day (increased risk of bleeding, no evidence for increased efficacy)."
 },
 {
  "id": "STOPP-C2",
  "part": "STOPP",
  "section": "C",
  "text": "Antiplatelet agents, vitamin K antagonists, direct thrombin inhibitors or factor Xa inhibitors with concurrent significant risk of major bleeding, i.e. uncontrolled severe hypertension, bleeding diathesis, recent non-trivial spontaneous bleeding (high risk of bleeding)."
 },
 {
  "id": "STOPP-C3",
  "part": "STOPP",
  "section": "C",
  "text": "Aspirin plus clopidogrel as long-term secondary stroke prevention i.e., > 4 weeks, unless the patient has a coronary stent(s) inserted in the previous 12 months or concurrent acute coronary syndrome or has a high grade symptomatic carotid arterial stenosis (no evidence of added long-term benefit over clopidogrel monotherapy)."
 },
 {
  "id": "STOPP-C4",
  "part": "STOPP",
  "section": "C",
  "text": "Antiplatelet agents in combination with vitamin K antagonist, direct thrombin inhibitor or factor Xa inhibitors in patients with chronic atrial fibrillation, unless there is concurrent coronary artery stent(s) inserted or angiographically proven high grade (> 50%) coronary artery stenosis (no added benefit from antiplatelet agents)."
 },
 {
  "id": "STOPP-C5",
  "part": "STOPP",
  "section": "C",
  "text": "Antiplatelet agents with vitamin K antagonist, direct thrombin inhibitor or factor Xa inhibitors in patients with stable coronary, cerebrovascular or peripheral arterial disease (no evidence of added benefit from dual therapy)."
 },
 {
  "id": "STOPP-C6",
  "part": "STOPP",
  "section": "C",
  "text": "Ticlopidine in any circumstances (clopidogrel and prasugrel have similar efficacy, stronger evidence and fewer side-effects)."
 },
 {
  "id": "STOPP-C7",
  "part": "STOPP",
  "section": "C",
  "text": "Antiplatelet agents as alternatives to vitamin K antagonists, direct thrombin inhibitors or factor Xa inhibitors for stroke prevention in patients with chronic atrial fibrillation (no evidence of efficacy)."
 },
 {
  "id": "STOPP-C8",
  "part": "STOPP",
  "section": "C",
  "text": "Vitamin K antagonist, direct thrombin inhibitor or factor Xa inhibitors for first deep venous thrombosis without continuing provoking risk factors (e.g., thrombophilia) for longer than 6 months, (no proven added benefit)."
 },
 {
  "id": "STOPP-C9",
  "part": "STOPP",
  "section": "C",
  "text": "Vitamin K antagonist, direct thrombin inhibitor or factor Xa inhibitors for first pulmonary embolus without continuing provoking risk factors (e.g., thrombophilia) for longer than 12 months (no proven added benefit)."
 },
 {
  "id": "STOPP-C10",
  "part": "STOPP",
  "section": "C",
  "text": "Nonsteroidal anti-inflammatory drugs (NSAIDs) and vitamin K antagonist, direct thrombin inhibitor or factor Xa inhibitors in combination (risk of major gastrointestinal bleeding)."
 },
 {
  "id": "STOPP-C11",
  "part": "STOPP",
  "section": "C",
  "text": "Vitamin K antagonist as first-line anticoagulant for atrial fibrillation, unless there is concurrent metallic heart valve in-situ, moderate-to-severe mitral stenosis, or eGFR < 15 mls/min./1.73m2 (direct thrombin inhibitors or factor Xa inhibitors are equally efficacious and safer than vitamin K antagonists)."
 },
 {
  "id": "STOPP-C12",
  "part": "STOPP",
  "section": "C",
  "text": "Selective serotonin reuptake inhibitors (SSRIs) in combination with Vitamin K antagonist, direct thrombin inhibitor or factor Xa inhibitor with a previous history of major haemorrhage (increased risk of bleeding due to antiplatelet effects of SSRIs)."
 },
 {
  "id": "STOPP-C13",
  "part": "STOPP",
  "section": "C",
  "text": "Direct thrombin inhibitor (e.g., dabigatran) and diltiazem or verapamil (increased risk of bleeding)."
 },
 {
  "id": "STOPP-C14",
  "part": "STOPP",
  "section": "C",
  "text": "Apixaban, dabigatran, edoxaban, rivaroxaban and P-glycoprotein (P-gp) drug efflux pump inhibitors e.g., amiodarone, azithromycin, carvedilol, cyclosporin, dronedarone, itraconazole, ketoconazole (systemic), macrolides, quinine, ranolazine, tamoxifen, ticagrelor, verapamil (increased risk of bleeding)."
 },
 {
  "id": "STOPP-C15",
  "part": "STOPP",
  "section": "C",
  "text": "Systemic oestrogens or androgens with pervious history of venous thromboembolism (increased risk of recurrent venous thromboembolism)."
 },
 {
  "id": "STOPP-C16",
  "part": "STOPP",
  "section": "C",
  "text": "Aspirin for primary prevention in cardiovascular disease (no evidence of benefit)."
 },
 {
  "id": "STOPP-D1",
  "part": "STOPP",
  "section": "D",
  "text": "TriCyclic Antidepressants (TCAs) in patients with dementia, narrow angle glaucoma, cardiac conduction abnormalities, prostatism, chronic constipation, recent falls, prior history of urinary retention or orthostatic hypotension (risk of worsening these conditions)."
 },
 {
  "id": "STOPP-D2",
  "part": "STOPP",
  "section": "D",
  "text": "Initiation of TriCyclic Antidepressants (TCAs) as first-line treatment for major depression (higher risk of adverse drug reactions with TCAs than with SSRIs or SNRIs)."
 },
 {
  "id": "STOPP-D3",
  "part": "STOPP",
  "section": "D",
  "text": "Serotonin/noradrenaline reuptake inhibitors (SNRI’s e.g., venlafaxine, duloxetine) and severe hypertension i.e., systolic blood pressure > 180 mmHg +/- diastolic blood pressure > 105 mmHg (likely to make hypertension worse)."
 },
 {
  "id": "STOPP-D4",
  "part": "STOPP",
  "section": "D",
  "text": "Antipsychotics with moderate-marked antimuscarinic/anticholinergic effects (acepromazine, chlorpromazine, clozapine, flupenthixol, fluphenzine, levomepromazine, olanzapine, pipothiazine, promazine, thioridazine) with a history of lower urinary tract symptoms associated with benign prostatic hyperplasia or previous urinary retention (high risk of urinary retention)."
 },
 {
  "id": "STOPP-D5",
  "part": "STOPP",
  "section": "D",
  "text": "Antipsychotics prescribed for behavioural and psychological symptoms of dementia (BPSD) an unchanged dose for > 3 months without medication review (increased risk of extrapyramidal side-effects and chronic worsening of cognition, increased risk of major cardiovascular morbidity and mortality)."
 },
 {
  "id": "STOPP-D6",
  "part": "STOPP",
  "section": "D",
  "text": "Selective serotonin re-uptake inhibitors (SSRI’s) with current or recent significant hyponatraemia i.e., serum Na+ < 130 mmol/l (risk of exacerbating or precipitating hyponatraemia)."
 },
 {
  "id": "STOPP-D7",
  "part": "STOPP",
  "section": "D",
  "text": "Selective serotonin re-uptake inhibitors (SSRI’s) with current or recent significant bleeding (risk of exacerbation or recurrence of bleeding due to antiplatelet effects of SSRI’s)."
 },
 {
  "id": "STOPP-D8",
  "part": "STOPP",
  "section": "D",
  "text": "Benzodiazepines for ≥ 4 weeks (no indication for longer treatment; risk of prolonged sedation, confusion, impaired balance, falls, road traffic accidents; all benzodiazepines should be withdrawn gradually if taken for more than 4 weeks as there is a risk of causing a benzodiazepine withdrawal syndrome if stopped abruptly)."
 },
 {
  "id": "STOPP-D9",
  "part": "STOPP",
  "section": "D",
  "text": "Benzodiazepines for agitated behaviour or psychotic symptoms of dementia (no evidence of efficacy)."
 },
 {
  "id": "STOPP-D10",
  "part": "STOPP",
  "section": "D",
  "text": "Benzodiazepines for insomnia for ≥ 2 weeks (high risk of dependency, increased risk of falls, fractures and road traffic accidents)."
 },
 {
  "id": "STOPP-D11",
  "part": "STOPP",
  "section": "D",
  "text": "Z-drugs (zolpidem, zopiclone, zaleplon) for insomnia for ≥ 2 weeks (increased risk of falls, fractures)."
 },
 {
  "id": "STOPP-D12",
  "part": "STOPP",
  "section": "D",
  "text": "Antipsychotics (i.e., other than clozapine or quetiapine) in those with parkinsonism or Dementia with Lewy Bodies (risk of severe extra-pyramidal symptoms)."
 },
 {
  "id": "STOPP-D13",
  "part": "STOPP",
  "section": "D",
  "text": "Anticholinergic/antimuscarinic drugs (biperiden, orphenadrine, procyclidine, trihexyphenidyl) to treat extra-pyramidal side-effects of antipsychotic medications (risk of anticholinergic toxicity)."
 },
 {
  "id": "STOPP-D14",
  "part": "STOPP",
  "section": "D",
  "text": "Drugs with potent anticholinergics/antimuscarinic effects** in patients with delirium or dementia (risk of exacerbation of cognitive impairment).",
  "footnote": "** Commonly prescribed drugs with potent anticholinergic/ antimuscarinic effects include tricyclic antidepressants (e.g., amitriptyline, doxepin, impramine, nortriptyline), antipsychotics (chlorpromazine, clozapine, thioridazine), first generation antihistamines (e.g., diphenhydramine, chlorpheniramine), bladder anti-spasmodics (e.g., tolterodine, oxybutynin), hyoscine, procyclidine, benzatropine, tizanidine."
 },
 {
  "id": "STOPP-D15",
  "part": "STOPP",
  "section": "D",
  "text": "Antipsychotics in patients with behavioural and psychological symptoms of dementia (BPSD) for longer than 12 weeks unless BPSD symptoms are severe and other non-pharmacological treatments have failed (increased risk of stroke, myocardial infarction)."
 },
 {
  "id": "STOPP-D16",
  "part": "STOPP",
  "section": "D",
  "text": "Antipsychotics as hypnotics, unless sleep disorder is due to psychosis or BPSD effects of dementia (not recommended in summary of product characteristics; increased risk of confusion, hypotension, extra-pyramidal side effects, falls)."
 },
 {
  "id": "STOPP-D17",
  "part": "STOPP",
  "section": "D",
  "text": "Acetylcholinesterase inhibitors with a known history of persistent bradycardia (< 60 beats/min.), heart block or recurrent unexplained syncope (risk of cardiac conduction failure, syncope and injury)."
 },
 {
  "id": "STOPP-D18",
  "part": "STOPP",
  "section": "D",
  "text": "Acetylcholinesterase inhibitors with concurrent treatment with drugs that induce persistent bradycardia (< 60 beats/min.) such as beta-blockers, digoxin, diltiazem, verapamil (risk of cardiac conduction failure, syncope and injury)."
 },
 {
  "id": "STOPP-D19",
  "part": "STOPP",
  "section": "D",
  "text": "Memantine with known current or previous seizure disorder (increased risk of seizures)."
 },
 {
  "id": "STOPP-D20",
  "part": "STOPP",
  "section": "D",
  "text": "Nootropics in dementia including Gingko Biloba, piracetam, pramiracetam, phenylpiracetam, aniracetam, phosphatidylserine, modafinil, L-theanine, omega-3 fatty acids, panax ginseng, rhodiola, creatine (no evidence of efficacy)."
 },
 {
  "id": "STOPP-D21",
  "part": "STOPP",
  "section": "D",
  "text": "Phenothiazines as first-line treatment for psychosis or non-cognitive symptoms of dementia, since safer and more efficacious alternatives exist (phenothiazines are sedative, have significant anti-muscarinic toxicity in older people, except for prochlorperazine for nausea/vomiting/vertigo, chlorpromazine for relief of persistent hiccoughs and levomepromazine as an anti-emetic in palliative care)."
 },
 {
  "id": "STOPP-D22",
  "part": "STOPP",
  "section": "D",
  "text": "Levodopa or dopamine agonists for benign essential tremor (no evidence of efficacy)"
 },
 {
  "id": "STOPP-D23",
  "part": "STOPP",
  "section": "D",
  "text": "Levodopa or dopamine agonists for treatment of extrapyramidal side-effects of antipsychotics or other forms of drug-induced Parkinsonism (inappropriate prescribing cascade to be avoided)."
 },
 {
  "id": "STOPP-D24",
  "part": "STOPP",
  "section": "D",
  "text": "First-generation antihistamines as first-line treatment for allergy or pruritus (safer antihistamines with fewer side-effects now widely available)."
 },
 {
  "id": "STOPP-D25",
  "part": "STOPP",
  "section": "D",
  "text": "First-generation antihistamines for insomnia (high risk of side-effects, Z-drugs safer and more appropriate for short-term use)."
 },
 {
  "id": "STOPP-E1",
  "part": "STOPP",
  "section": "E",
  "text": "Digoxin at a long-term (i.e. more than 90 days) maintenance dose ≥ 125µg/day if eGFR < 30 ml/min/1.73m2 (risk of digoxin toxicity if plasma levels not measured)."
 },
 {
  "id": "STOPP-E2",
  "part": "STOPP",
  "section": "E",
  "text": "Direct thrombin inhibitors (e.g., dabigatran) if eGFR < 30 ml/min/1.73m2 (risk of bleeding)"
 },
 {
  "id": "STOPP-E3",
  "part": "STOPP",
  "section": "E",
  "text": "Factor Xa inhibitors (e.g., rivaroxaban, apixaban, edoxaban) if eGFR < 15 ml/min/1.73m 2 (risk of bleeding)"
 },
 {
  "id": "STOPP-E4",
  "part": "STOPP",
  "section": "E",
  "text": "NSAID’s if eGFR < 50 ml/min/1.73m2 (risk of deterioration in renal function)."
 },
 {
  "id": "STOPP-E5",
  "part": "STOPP",
  "section": "E",
  "text": "Colchicine if eGFR < 10 ml/min/1.73m2 (risk of colchicine toxicity)"
 },
 {
  "id": "STOPP-E6",
  "part": "STOPP",
  "section": "E",
  "text": "Metformin if eGFR < 30 ml/min/1.73m2 (risk of lactic acidosis)."
 },
 {
  "id": "STOPP-E7",
  "part": "STOPP",
  "section": "E",
  "text": "Mineralocorticoid receptor antagonists (e.g. spironolactone, eplerenone) if eGFR < 30 ml/min/1.73m2 (risk of dangerous hyperkalaemia)."
 },
 {
  "id": "STOPP-E8",
  "part": "STOPP",
  "section": "E",
  "text": "Nitrofurantoin if eGFR < 45 ml/min/1.73m2 (increased risk of nitrofurantoin toxicity)."
 },
 {
  "id": "STOPP-E9",
  "part": "STOPP",
  "section": "E",
  "text": "Bisphosphonates if eGFR<30 ml/min/1.73m2 (increased risk of acute renal failure)."
 },
 {
  "id": "STOPP-E10",
  "part": "STOPP",
  "section": "E",
  "text": "Methotrexate if eGFR <30 ml/min/1.73m2 (increased risk of methotrexate toxicity)."
 },
 {
  "id": "STOPP-F1",
  "part": "STOPP",
  "section": "F",
  "text": "Prochlorperazine or metoclopramide with Parkinsonism (risk of exacerbating Parkinsonian symptoms)."
 },
 {
  "id": "STOPP-F2",
  "part": "STOPP",
  "section": "F",
  "text": "Proton pump inhibitor (PPI) for uncomplicated peptic ulcer disease at full therapeutic dosage for > 8 weeks (dose reduction or earlier discontinuation or H2 antagonist maintenance therapy usually indicated)."
 },
 {
  "id": "STOPP-F3",
  "part": "STOPP",
  "section": "F",
  "text": "Drugs likely to cause constipation (e.g. systemic antimuscarinics, oral iron, opioids, verapamil, aluminium antacids) with chronic constipation where non-constipating alternatives are available (risk of exacerbation of constipation)."
 },
 {
  "id": "STOPP-F4",
  "part": "STOPP",
  "section": "F",
  "text": "Oral elemental iron doses greater than 200 mg daily (e.g. ferrous fumarate> 600 mg/day, ferrous sulphate > 600 mg/day, ferrous gluconate> 1800 mg/day; no evidence of enhanced iron absorption above these doses)."
 },
 {
  "id": "STOPP-F5",
  "part": "STOPP",
  "section": "F",
  "text": "Corticosteroids with a history of peptic ulcer disease or erosive oesophagitis (risk of relapse unless proton pump inhibitor is co-prescribed)."
 },
 {
  "id": "STOPP-F6",
  "part": "STOPP",
  "section": "F",
  "text": "Antiplatelet or anticoagulant drugs with a history of Gastric Antral Vascular Ectasia (GAVE, “watermelon stomach”) (risk of major gastrointestinal bleeding)."
 },
 {
  "id": "STOPP-F7",
  "part": "STOPP",
  "section": "F",
  "text": "Antipsychotics with dysphagia (increased risk of aspiration pneumonia)."
 },
 {
  "id": "STOPP-F8",
  "part": "STOPP",
  "section": "F",
  "text": "Megestrol acetate to increase appetite (increased risk of thrombosis and death with unproven efficacy)"
 },
 {
  "id": "STOPP-G1",
  "part": "STOPP",
  "section": "G",
  "text": "Theophylline as monotherapy for COPD (safer, more effective alternative; risk of adverse effects due to narrow therapeutic index)."
 },
 {
  "id": "STOPP-G2",
  "part": "STOPP",
  "section": "G",
  "text": "Systemic corticosteroids instead of inhaled corticosteroids for maintenance therapy in moderate-severe COPD (unnecessary exposure to long-term side-effects of systemic corticosteroids and effective inhaled therapies are available)."
 },
 {
  "id": "STOPP-G3",
  "part": "STOPP",
  "section": "G",
  "text": "Long-acting muscarinic antagonists (e.g., tiotropium, aclidinium, umeclidinium, glycopyrronium) with a history of narrow angle glaucoma (may exacerbate glaucoma) or bladder outflow obstruction (may cause urinary retention)."
 },
 {
  "id": "STOPP-G4",
  "part": "STOPP",
  "section": "G",
  "text": "Benzodiazepines with acute or chronic respiratory failure i.e. pO2 < 8.0 kPa ± pCO2 > 6.5 kPa (risk of exacerbation of respiratory failure)."
 },
 {
  "id": "STOPP-H1",
  "part": "STOPP",
  "section": "H",
  "text": "Non-steroidal anti-inflammatory drugs (NSAIDs) other than COX-2 selective agents with history of peptic ulcer disease or gastrointestinal bleeding, unless with concurrent PPI or H2 antagonist (risk of peptic ulcer relapse)."
 },
 {
  "id": "STOPP-H2",
  "part": "STOPP",
  "section": "H",
  "text": "NSAID’s with severe hypertension i.e., systolic blood pressure consistently above 170 mmHg and/or diastolic blood pressure consistently above 100 mmHg (risk of exacerbation of hypertension)."
 },
 {
  "id": "STOPP-H3",
  "part": "STOPP",
  "section": "H",
  "text": "Long-term use of NSAID (>3 months) for symptom relief of osteoarthritis pain where paracetamol has not been tried (simple analgesics preferable and usually as effective for pain relief and safer)."
 },
 {
  "id": "STOPP-H4",
  "part": "STOPP",
  "section": "H",
  "text": "Long-term corticosteroids (>3 months) as monotherapy for rheumatoid arthritis (risk of systemic corticosteroid side-effects)."
 },
 {
  "id": "STOPP-H5",
  "part": "STOPP",
  "section": "H",
  "text": "Corticosteroids (other than periodic intra-articular injections for mono-articular pain) for osteoarthritis (risk of systemic corticosteroid side-effects)."
 },
 {
  "id": "STOPP-H6",
  "part": "STOPP",
  "section": "H",
  "text": "Long-term NSAID or colchicine (>3 months) for chronic treatment of gout where there is no contraindication to a xanthine-oxidase inhibitor (e.g., allopurinol, febuxostat) (xanthine-oxidase inhibitors are first choice prophylactic drugs in gout)."
 },
 {
  "id": "STOPP-H7",
  "part": "STOPP",
  "section": "H",
  "text": "NSAID with concurrent corticosteroids for treatment of arthritis/rheumatism of any kind (increased risk of peptic ulcer disease)."
 },
 {
  "id": "STOPP-H8",
  "part": "STOPP",
  "section": "H",
  "text": "Oral bisphosphonates in patients with a current or recent history of upper gastrointestinal disease i.e. dysphagia, oesophagitis, gastritis, duodenitis, or peptic ulcer disease, or upper gastrointestinal bleeding (risk of relapse/exacerbation of oesophagitis, oesophageal ulcer, oesophageal stricture)."
 },
 {
  "id": "STOPP-H9",
  "part": "STOPP",
  "section": "H",
  "text": "Long-term opioids for osteoarthritis (lack of evidence of efficacy, increased risk of serious side-effects)."
 },
 {
  "id": "STOPP-I1",
  "part": "STOPP",
  "section": "I",
  "text": "Systemic antimuscarinic drugs (e.g., oxybutynin, tolterodine, trospium) with dementia or chronic cognitive impairment (risk of increased confusion, agitation)."
 },
 {
  "id": "STOPP-I2",
  "part": "STOPP",
  "section": "I",
  "text": "Systemic antimuscarinic drugs (e.g., oxybutynin, tolterodine, trospium) with narrow-angle glaucoma (risk of acute exacerbation of glaucoma)."
 },
 {
  "id": "STOPP-I3",
  "part": "STOPP",
  "section": "I",
  "text": "Systemic antimuscarinic (e.g., oxybutynin, tolterodine, trospium) drugs for lower urinary tract symptoms with benign prostatic hyperplasia (BPH) and high post-void residual volume i.e. > 200 ml (uncertain efficacy and increased risk of urinary retention in older men)."
 },
 {
  "id": "STOPP-I4",
  "part": "STOPP",
  "section": "I",
  "text": "Systemic antimuscarinic drugs (e.g., oxybutynin, tolterodine, trospium) with constipation (risk of exacerbation of constipation)."
 },
 {
  "id": "STOPP-I5",
  "part": "STOPP",
  "section": "I",
  "text": "Alpha-1 receptor antagonists other than silodosin (e.g., alfuzosin, doxazosin, indoramin, tamsulosin, terazosin) with symptomatic orthostatic hypotension or history of syncope (risk of precipitating recurrent syncope)."
 },
 {
  "id": "STOPP-I6",
  "part": "STOPP",
  "section": "I",
  "text": "Mirabegron in labile or severe hypertension (risk of exacerbation of hypertension)."
 },
 {
  "id": "STOPP-I7",
  "part": "STOPP",
  "section": "I",
  "text": "Duloxetine with urinary urgency or urge incontinence (duloxetine is indicated in stress incontinence but not in urinary urgency or urge incontinence)."
 },
 {
  "id": "STOPP-I8",
  "part": "STOPP",
  "section": "I",
  "text": "Antibiotic use in asymptomatic bacteriuria (no indication for treatment)."
 },
 {
  "id": "STOPP-J1",
  "part": "STOPP",
  "section": "J",
  "text": "Sulphonylureas with a long half-life (e.g., glibenclamide, chlorpropamide, glimepiride) with type 2 diabetes mellitus (risk of prolonged hypoglycaemia)."
 },
 {
  "id": "STOPP-J2",
  "part": "STOPP",
  "section": "J",
  "text": "Thiazolidenediones (e.g., rosiglitazone, pioglitazone) with heart failure (risk of exacerbation of heart failure)."
 },
 {
  "id": "STOPP-J3",
  "part": "STOPP",
  "section": "J",
  "text": "Non-selective beta-blockers in diabetes mellitus with frequent hypoglycaemic episodes (risk of suppressing hypoglycaemic symptoms)."
 },
 {
  "id": "STOPP-J4",
  "part": "STOPP",
  "section": "J",
  "text": "Sodium glucose co-transporter (SGLT2) inhibitors (e.g., canagliflozin, dapagliflozin, empagliflozin, ertugliflozin) with symptomatic hypotension (risk of exacerbation of hypotension)."
 },
 {
  "id": "STOPP-J5",
  "part": "STOPP",
  "section": "J",
  "text": "Systemic oestrogens with a history of breast cancer (increased risk of recurrence)."
 },
 {
  "id": "STOPP-J6",
  "part": "STOPP",
  "section": "J",
  "text": "Systemic oestrogens with a history of venous thromboembolism (increased risk of recurrence)."
 },
 {
  "id": "STOPP-J7",
  "part": "STOPP",
  "section": "J",
  "text": "Menopausal hormone therapy (oestrogen plus progestin) with a history of stenotic coronary, cerebral or peripheral arterial disease (increased risk of acute arterial thrombosis)."
 },
 {
  "id": "STOPP-J8",
  "part": "STOPP",
  "section": "J",
  "text": "Systemic oestrogens without progestogens in patients with intact uterus (risk of endometrial cancer)."
 },
 {
  "id": "STOPP-J9",
  "part": "STOPP",
  "section": "J",
  "text": "Levothyroxine in subclinical hypothyroidism i.e., normal free T4, elevated TSH but < 10 mU/L (no evidence of benefit, risk of iatrogenic thyrotoxicosis)."
 },
 {
  "id": "STOPP-J10",
  "part": "STOPP",
  "section": "J",
  "text": "Vasopressin analogues (e.g., desmopressin, vasopressin) for urinary incontinence or urinary frequency (risk of symptomatic hyponatraemia)."
 },
 {
  "id": "STOPP-K1",
  "part": "STOPP",
  "section": "K",
  "text": "Benzodiazepines in patients with recurrent falls (may cause reduced sensorium, impair balance)."
 },
 {
  "id": "STOPP-K2",
  "part": "STOPP",
  "section": "K",
  "text": "Antipsychotic drugs in patients with recurrent falls (may cause Parkinsonism)."
 },
 {
  "id": "STOPP-K3",
  "part": "STOPP",
  "section": "K",
  "text": "Vasodilator drugs in patients with recurrent falls with persistent postural hypotension i.e., systolic BP drop ≥ 20 mmHg and/or diastolic BP drop ≥ 10 mmHg (risk of syncope, falls)."
 },
 {
  "id": "STOPP-K4",
  "part": "STOPP",
  "section": "K",
  "text": "Hypnotic Z-drugs i.e., zopiclone, zolpidem, zaleplon in patients with recurrent falls (may cause protracted daytime sedation, ataxia)."
 },
 {
  "id": "STOPP-K5",
  "part": "STOPP",
  "section": "K",
  "text": "Anti-epileptic drugs in patients with recurrent falls (may impair sensorium, may adversely affect cerebellar function)."
 },
 {
  "id": "STOPP-K6",
  "part": "STOPP",
  "section": "K",
  "text": "First generation antihistamines in patients with recurrent falls (may impair sensorium)."
 },
 {
  "id": "STOPP-K7",
  "part": "STOPP",
  "section": "K",
  "text": "Opioids in patients with recurrent falls (may impair sensorium)."
 },
 {
  "id": "STOPP-K8",
  "part": "STOPP",
  "section": "K",
  "text": "Antidepressants in patients with recurrent falls (may impair sensorium)."
 },
 {
  "id": "STOPP-K9",
  "part": "STOPP",
  "section": "K",
  "text": "Alpha blockers as antihypertensives in patients with recurrent falls (may cause orthostatic hypotension)."
 },
 {
  "id": "STOPP-K10",
  "part": "STOPP",
  "section": "K",
  "text": "Alpha blockers for prostatic bladder outflow symptoms, other than silodosin in patients with recurrent falls (may cause orthostatic hypotension)."
 },
 {
  "id": "STOPP-K11",
  "part": "STOPP",
  "section": "K",
  "text": "Centrally acting antihypertensives (may impair sensorium and may cause orthostatic hypotension)."
 },
 {
  "id": "STOPP-K12",
  "part": "STOPP",
  "section": "K",
  "text": "Antimuscarinics for treatment of overactive bladder or urge incontinence (may impair sensorium)."
 },
 {
  "id": "STOPP-L1",
  "part": "STOPP",
  "section": "L",
  "text": "Use of oral or transdermal strong opioids (morphine, oxycodone, fentanyl, buprenorphine, diamorphine, methadone, tramadol, pethidine, pentazocine) as first line therapy for mild pain (WHO analgesic ladder not observed; paracetamol or NSAID not prescribed as first-line therapy)."
 },
 {
  "id": "STOPP-L2",
  "part": "STOPP",
  "section": "L",
  "text": "Use of daily regular (as distinct from PRN) opioids without concomitant laxative (risk of severe constipation)."
 },
 {
  "id": "STOPP-L3",
  "part": "STOPP",
  "section": "L",
  "text": "Long-acting opioids without short-acting opioids for break-through moderate or severe pain (risk of persistence of severe pain)."
 },
 {
  "id": "STOPP-L4",
  "part": "STOPP",
  "section": "L",
  "text": "Topical lidocaine (lignocaine) patch for treatment of chronic osteoarthritis pain (lack of evidence of efficacy)."
 },
 {
  "id": "STOPP-L5",
  "part": "STOPP",
  "section": "L",
  "text": "Gabapentinoids (e.g., gabapentin, pregabalin) for non-neuropathic pain (lack of evidence of efficacy)."
 },
 {
  "id": "STOPP-L6",
  "part": "STOPP",
  "section": "L",
  "text": "Paracetamol at doses ≥ 3 g/24 hours in patients with poor nutritional status i.e., BMI < 18 or chronic liver disease (risk of hepatotoxicity)."
 },
 {
  "id": "STOPP-M1",
  "part": "STOPP",
  "section": "M",
  "text": "Concomitant use of two or more drugs with antimuscarinic/anticholinergic properties (e.g., bladder antispasmodics, intestinal antispasmodics, tricyclic antidepressants, first generation antihistamines, antipsychotics) (risk of increased antimuscarinic/anticholinergic toxicity)."
 },
 {
  "id": "START-A1",
  "part": "START",
  "section": "A",
  "text": "Where a drug is clearly indicated and considered appropriate in the particular clinical context and there is no clear contraindication, that drug should be initiated as per formulary guidelines for dose and duration."
 },
 {
  "id": "START-B1",
  "part": "START",
  "section": "B",
  "text": "Antihypertensive therapy where systolic blood pressure > 140 mmHg and /or diastolic blood pressure > 90 mmHg, unless established moderate or severe physical frailty in whom the threshold for therapy is 150 mmHg systolic pressure and/or 90 mmHg diastolic pressure."
 },
 {
  "id": "START-B2",
  "part": "START",
  "section": "B",
  "text": "Statin therapy with a documented history of coronary, cerebral or peripheral vascular disease, unless the patient’s status is end-of-life or established moderate or severe frailty."
 },
 {
  "id": "START-B3",
  "part": "START",
  "section": "B",
  "text": "Angiotensin Converting Enzyme (ACE) inhibitor with coronary artery disease."
 },
 {
  "id": "START-B4",
  "part": "START",
  "section": "B",
  "text": "Beta-blocker with symptomatic coronary artery disease."
 },
 {
  "id": "START-B5",
  "part": "START",
  "section": "B",
  "text": "Angiotensin Converting Enzyme (ACE) inhibitor for heart failure with reduced ejection fraction."
 },
 {
  "id": "START-B6",
  "part": "START",
  "section": "B",
  "text": "Cardio-selective beta-blocker (bisoprolol, nebivolol, metoprolol or carvedilol) for stable heart failure with reduced ejection fraction."
 },
 {
  "id": "START-B7",
  "part": "START",
  "section": "B",
  "text": "Mineralocorticoid receptor antagonist (spironolactone, eplerenone) in heart failure without severe renal function impairment i.e., eGFR > 30 ml/min/m2."
 },
 {
  "id": "START-B8",
  "part": "START",
  "section": "B",
  "text": "SGLT-2 inhibitors (canagliflozin, dapagliflozin, empagliflozin, ertugliflozin) in symptomatic heart failure with or without reduced ejection fraction regardless of diabetes being present or not."
 },
 {
  "id": "START-B9",
  "part": "START",
  "section": "B",
  "text": "Sacubitril/valsartan in heart failure with reduced ejection fraction causing persistent heart failure symptoms despite optimal dose of ACE inhibitor or Angiotensin Receptor Blocker (Sacubitril/valsartan to replace ACE inhibitor or Angiotensin Receptor Blocker)."
 },
 {
  "id": "START-B10",
  "part": "START",
  "section": "B",
  "text": "Beta-blocker for chronic atrial fibrillation with uncontrolled heart rate."
 },
 {
  "id": "START-B11",
  "part": "START",
  "section": "B",
  "text": "Intravenous iron for symptomatic heart failure with reduced ejection fraction and iron deficiency."
 },
 {
  "id": "START-C1",
  "part": "START",
  "section": "C",
  "text": "Vitamin K antagonists or direct thrombin inhibitors or factor Xa inhibitors in the presence of chronic or paroxysmal atrial fibrillation."
 },
 {
  "id": "START-C2",
  "part": "START",
  "section": "C",
  "text": "Antiplatelet therapy (aspirin or clopidogrel or prasugrel or ticagrelor) with a documented history of coronary, cerebral or peripheral vascular disease."
 },
 {
  "id": "START-D1",
  "part": "START",
  "section": "D",
  "text": "L-DOPA or a dopamine agonist in idiopathic Parkinson’s disease with functional impairment and resultant disability."
 },
 {
  "id": "START-D2",
  "part": "START",
  "section": "D",
  "text": "Non-TCA antidepressant for major depression."
 },
 {
  "id": "START-D3",
  "part": "START",
  "section": "D",
  "text": "Acetylcholinesterase inhibitor (donepezil, rivastigmine, galantamine) for mild-moderate Alzheimer’s dementia."
 },
 {
  "id": "START-D4",
  "part": "START",
  "section": "D",
  "text": "Rivastigmine for Dementia with Lewy Bodies or Parkinson’s disease dementia."
 },
 {
  "id": "START-D5",
  "part": "START",
  "section": "D",
  "text": "Selective serotonin reuptake inhibitor (or SNRI or pregabalin if SSRI contraindicated) for persistent severe anxiety that affects independent functioning and quality of life."
 },
 {
  "id": "START-D6",
  "part": "START",
  "section": "D",
  "text": "Dopamine agonist (ropinirole or pramipexole or rotigotine) for Restless Legs Syndrome, once iron deficiency and severe chronic kidney disease (i.e., eGFR < 30 ml/min/m2) have been excluded."
 },
 {
  "id": "START-D7",
  "part": "START",
  "section": "D",
  "text": "Propranolol for essential tremor with functional impairment and resultant disability."
 },
 {
  "id": "START-E1",
  "part": "START",
  "section": "E",
  "text": "One-alpha hydroxycholecalciferol or calcitriol supplementation in severe chronic kidney (i.e., eGFR < 30 ml/min/m2) disease with hypocalcaemia (corrected serum calcium < 2.10 mmol/l) and associated secondary hyperparathyroidism."
 },
 {
  "id": "START-E2",
  "part": "START",
  "section": "E",
  "text": "Phosphate binder in severe chronic kidney disease (i.e., eGFR < 30 ml/min/m2) if serum phosphate concentration persistently >1.76 mmol/l (5.5 mg/dl) despite adherence to renal diet."
 },
 {
  "id": "START-E3",
  "part": "START",
  "section": "E",
  "text": "Erythopoietin analogue in severe chronic kidney disease (i.e., eGFR < 30 ml/min/m2) with symptomatic anaemia not attributable to haematinic or iron deficiency to achieve a haemoglobin concentration of 10.0 to 12.0 g/dl."
 },
 {
  "id": "START-E4",
  "part": "START",
  "section": "E",
  "text": "Angiotensin receptor blocker (ARB) or Angiotensin Converting Enzyme Inhibitor (ACE-I) in chronic kidney disease with proteinuria i.e., urine albumin excretion >300 mg/24 hours."
 },
 {
  "id": "START-F1",
  "part": "START",
  "section": "F",
  "text": "Proton Pump Inhibitor with severe gastro-oesophageal reflux disease or peptic oesophageal stricture requiring dilatation."
 },
 {
  "id": "START-F2",
  "part": "START",
  "section": "F",
  "text": "Proton pump inhibitor with initiation of low-dose aspirin and previous history of peptic ulcer or reflux oesophagitis."
 },
 {
  "id": "START-F3",
  "part": "START",
  "section": "F",
  "text": "Proton pump inhibitor with short-term (< 2 weeks) or longer-term (> 2 weeks) NSAID."
 },
 {
  "id": "START-F4",
  "part": "START",
  "section": "F",
  "text": "Fibre supplements (e.g., bran, ispaghula, methylcellulose, sterculia) for diverticulosis with a history of constipation."
 },
 {
  "id": "START-F5",
  "part": "START",
  "section": "F",
  "text": "Osmotic laxative (e.g., lactulose, macrogol, sorbitol) for chronic persistent idiopathic or secondary benign constipation."
 },
 {
  "id": "START-F6",
  "part": "START",
  "section": "F",
  "text": "Probiotics used with antibiotics in patients who are not immunocompromised or severely debilitated for the prevention of Clostridioides difficile-associated diarrhoea."
 },
 {
  "id": "START-F7",
  "part": "START",
  "section": "F",
  "text": "Helicobacter pylori eradication therapy in HP-associated active peptic ulcer disease."
 },
 {
  "id": "START-G1",
  "part": "START",
  "section": "G",
  "text": "Long-acting muscarinic antagonist (LAMA e.g., tiotropium, aclidinium, umeclidinium, glycopyrronium) or long-acting beta 2 agonist (LABA e.g., bambuterol, formoterol, indacaterol, olodaterol, salmeterol) for symptomatic COPD of GOLD 1 or 2 severity and chronic asthma."
 },
 {
  "id": "START-G2",
  "part": "START",
  "section": "G",
  "text": "Regular i.e. daily inhaled corticosteroid (e.g., beclomethasone, budesonide, ciclesonide, fluticasone, mometasone) for moderate-severe asthma or COPD of GOLD 3 or 4 severity, where FEV1 <50% of predicted value and repeated exacerbations requiring treatment with oral corticosteroids."
 },
 {
  "id": "START-G3",
  "part": "START",
  "section": "G",
  "text": "Home continuous oxygen with documented chronic hypoxaemia (i.e., pO2 < 8.0 kPa or 60 mmHg or SaO2 < 89%)."
 },
 {
  "id": "START-H1",
  "part": "START",
  "section": "H",
  "text": "Disease-modifying anti-rheumatic drug (DMARD) with chronic, active and disabling rheumatoid arthritis."
 },
 {
  "id": "START-H2",
  "part": "START",
  "section": "H",
  "text": "Bisphosphonates and vitamin D and calcium in patients taking long-term systemic corticosteroid therapy for prevention of steroid-induced osteoporosis."
 },
 {
  "id": "START-H3",
  "part": "START",
  "section": "H",
  "text": "Vitamin D in patients with known osteoporosis and/or previous fragility fracture(s) and/or Bone Mineral Density T-scores below -2.5 in one or multiple sites."
 },
 {
  "id": "START-H4",
  "part": "START",
  "section": "H",
  "text": "Bone anti-resorptive or anabolic therapy (e.g., bisphosphonate, teriparatide, denosumab) in patients with documented osteoporosis (Bone Mineral Density T-scores below -2.5 in one or multiple sites) and/or previous history of fragility fracture(s) – where no pharmacological or clinical status contraindication exists such as poor one-year life expectancy."
 },
 {
  "id": "START-H5",
  "part": "START",
  "section": "H",
  "text": "Vitamin D supplement in older people with confirmed 25-hydroxycolecalciferol deficiency (< 20 micrograms/L, < 50 nmol/L) who are housebound or experiencing falls or with osteopenia (Bone Mineral Density T-score is less than -1.0 but above -2.5 in one or multiple sites)."
 },
 {
  "id": "START-H6",
  "part": "START",
  "section": "H",
  "text": "Anti-resorptive treatment after discontinuation of at least two doses of denosumab (rebound increased bone turnover markers, BMD loss, and increased risk of vertebral fracture following denosumab discontinuation)."
 },
 {
  "id": "START-H7",
  "part": "START",
  "section": "H",
  "text": "Anti-resorptive treatment after discontinuation of teriparatide/abaloparatide treatment for osteoporosis."
 },
 {
  "id": "START-H8",
  "part": "START",
  "section": "H",
  "text": "Xanthine-oxidase inhibitors (e.g. allopurinol, febuxostat) with a history of recurrent episodes of gout."
 },
 {
  "id": "START-H9",
  "part": "START",
  "section": "H",
  "text": "Folic acid supplement in patients taking methotrexate."
 },
 {
  "id": "START-I1",
  "part": "START",
  "section": "I",
  "text": "Selective alpha-1 receptor blocker (e.g., tamsulosin, silodosin) for lower urinary tract symptoms related to benign prostatic hyperplasia where prostatectomy is not considered necessary or appropriate or safe."
 },
 {
  "id": "START-I2",
  "part": "START",
  "section": "I",
  "text": "5-alpha reductase inhibitor (e.g., finasteride, dutasteride) for lower urinary tract symptoms related to benign prostatic hyperplasia where prostatectomy is not considered necessary or appropriate or safe."
 },
 {
  "id": "START-I3",
  "part": "START",
  "section": "I",
  "text": "Topical vaginal oestrogen or vaginal oestrogen pessary for symptomatic atrophic vaginitis."
 },
 {
  "id": "START-I4",
  "part": "START",
  "section": "I",
  "text": "Topical vaginal oestrogen or vaginal oestrogen pessary in women for recurrent urinary tract infections."
 },
 {
  "id": "START-I5",
  "part": "START",
  "section": "I",
  "text": "Phosphodiesterase type-5 inhibitors (e.g., avanafil, sildenafil, tadalafil, vardenafil) for persistent erectile dysfunction that causes distress."
 },
 {
  "id": "START-J1",
  "part": "START",
  "section": "J",
  "text": "ACE inhibitor or Angiotensin Receptor Blocker (if intolerant of ACE inhibitor) in diabetes with evidence of renal disease i.e., dipstick proteinuria or microalbuminuria (>30 mg/24 hours) unless evidence of severe CKD (eGFR < 30 ml/min/m2)."
 },
 {
  "id": "START-K1",
  "part": "START",
  "section": "K",
  "text": "High-potency opioids in moderate-severe non-arthritis pain, where paracetamol, NSAIDs or low-potency opioids are not appropriate to the pain severity or have been ineffective."
 },
 {
  "id": "START-K2",
  "part": "START",
  "section": "K",
  "text": "Laxatives in patients receiving opioids regularly i.e., other than PRN use."
 },
 {
  "id": "START-K3",
  "part": "START",
  "section": "K",
  "text": "Topical 5% lidocaine (lignocaine) patch for localized neuropathic pain, e.g. post-herpetic neuralgia."
 },
 {
  "id": "START-L1",
  "part": "START",
  "section": "L",
  "text": "Seasonal influenza vaccine annually."
 },
 {
  "id": "START-L2",
  "part": "START",
  "section": "L",
  "text": "Pneumococcal vaccine at least once according to national guidelines."
 },
 {
  "id": "START-L3",
  "part": "START",
  "section": "L",
  "text": "Varicella-zoster vaccine according to national guidelines."
 },
 {
  "id": "START-L4",
  "part": "START",
  "section": "L",
  "text": "SARS-CoV2 vaccine according to national guidelines."
 }
]);
