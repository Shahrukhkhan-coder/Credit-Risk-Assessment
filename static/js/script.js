/* Credence AI — vanilla ES module. Sections: config · api service · field schema · helpers · components · pages · app */

/* ---------- config ---------- */
const API_BASE = window.CREDIT_API_BASE ?? ''; // same-origin by default
const DATA_URL = new URL('../data/dataset-summary.json', import.meta.url);

/* ---------- api service (only place that talks to the backend) ---------- */
function errText(b, s) {
  if (b && Array.isArray(b.detail)) return b.detail.map(d => `${(d.loc || []).slice(1).join('.')}: ${d.msg}`).join('; ');
  if (typeof b === 'string') return b;
  if (b && b.error) return b.error;
  return `Request failed (HTTP ${s})`;
}
async function req(path, opts) {
  let r;
  try { r = await fetch(API_BASE + path, opts); }
  catch { throw { net: true, msg: 'Cannot reach the backend. Make sure the FastAPI server is running, then try again. Your answers are saved.' }; }
  let b = null; try { b = await r.json(); } catch {}
  if (!r.ok) throw { msg: errText(b, r.status) };
  return b;
}
const post = (p, d) => req(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
const api = { health: () => req('/health'), predict: d => post('/Predict', d), explain: d => post('/Explain', d) };

/* ---------- field schema (mirrors schema/user_input.py; names preserved exactly) ---------- */
const INTENT = [['PERSONAL', 'Personal'], ['EDUCATION', 'Education'], ['MEDICAL', 'Medical'], ['VENTURE', 'Venture'], ['HOMEIMPROVEMENT', 'Home improvement'], ['DEBTCONSOLIDATION', 'Debt consolidation']];
const STEPS = [
  { t: 'Personal', d: 'Basic borrower details.', icon: 'user', f: [
    { k: 'person_age', l: 'Age', u: 'years', max: 150, h: 'Whole years.' },
    { k: 'person_income', l: 'Annual income', u: 'per year', max: 1e12, h: 'Whole number, same currency as the training data.' },
    { k: 'person_home_ownership', l: 'Home ownership', o: ['RENT', 'OWN', 'MORTGAGE', 'OTHER'].map(x => [x, x[0] + x.slice(1).toLowerCase()]) }] },
  { t: 'Employment', d: 'Stability of income.', icon: 'briefcase', f: [
    { k: 'person_emp_length', l: 'Employment length', u: 'years', max: 30, h: 'The API accepts 1–30 whole years.' }] },
  { t: 'Loan', d: 'What is being requested.', icon: 'landmark', f: [
    { k: 'loan_amnt', l: 'Loan amount', u: 'amount', max: 100000, h: 'Up to 100,000.' },
    { k: 'loan_int_rate', l: 'Interest rate', u: '% p.a.', max: 500, h: 'Whole percent (e.g. 11 = 11%). Training data spans 5.4–23.2%.' },
    { k: 'loan_percent_income', l: 'Loan as % of income', u: '% of income', max: 100, h: 'Whole percent (e.g. 20 = 20%). Training data spans 0–83%.' },
    { k: 'loan_intent', l: 'Loan purpose', o: INTENT }] },
  { t: 'Credit history', d: 'Past credit behaviour.', icon: 'history', f: [
    { k: 'loan_grade', l: 'Loan grade', o: [...'ABCDEFG'].map(x => [x, 'Grade ' + x]) },
    { k: 'cb_person_default_on_file', l: 'Previous default on file', o: [['N', 'No'], ['Y', 'Yes']] },
    { k: 'cb_person_cred_hist_length', l: 'Credit history length', u: 'years', max: 30, h: 'Whole years, 1–30.' }] }
];
const FIELDS = STEPS.flatMap(s => s.f);
const FMAP = Object.fromEntries(FIELDS.map(f => [f.k, f]));
const FEAT = { // label + plain-language meaning, used by the explainability view
  person_age: ['Age', "The borrower's age."], person_income: ['Annual income', 'Yearly income before the loan.'],
  person_emp_length: ['Employment length', 'Years in current employment.'], loan_amnt: ['Loan amount', 'Size of the requested loan.'],
  loan_int_rate: ['Interest rate', 'Rate charged on the loan.'], loan_percent_income: ['Loan as % of income', 'Loan size relative to income.'],
  cb_person_cred_hist_length: ['Credit history length', 'Years of recorded credit history.'], person_home_ownership: ['Home ownership', 'Housing status category.'],
  loan_intent: ['Loan purpose', 'What the loan is for.'], loan_grade: ['Loan grade', 'Lender-assigned grade, A (best) to G.'],
  cb_person_default_on_file: ['Default on file', 'Whether a past default is recorded.']
};

/* ---------- state & helpers ---------- */
const S = { page: 'overview', step: 0, form: {}, err: {}, busy: false, msg: 0, error: '', res: null, health: null, ds: null, dsErr: false, nav: false };
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = (n, c = '') => `<i data-lucide="${n}" class="${c}" aria-hidden="true"></i>`;
const num = n => Number(n).toLocaleString('en-US');
const optLabel = (k, v) => (FMAP[k].o.find(o => o[0] === v) || [, v])[1];

function check(f, v) {
  if (v === undefined || v === '') return 'This field is required.';
  if (f.o) return f.o.some(o => o[0] === v) ? '' : 'Choose one of the options.';
  const n = Number(v);
  if (!Number.isInteger(n)) return 'Enter a whole number (no decimals).';
  if (n <= 0) return 'Must be greater than 0.';
  if (n > f.max) return `Must be ${num(f.max)} or less.`;
  return '';
}
function validate(fs) { let ok = true; fs.forEach(f => { const e = check(f, S.form[f.k]); S.err[f.k] = e; if (e) ok = false; }); return ok; }
const payload = () => Object.fromEntries(FIELDS.map(f => [f.k, f.o ? S.form[f.k] : Number(S.form[f.k])]));

/* ---------- components ---------- */
const statusInfo = () => {
  const h = S.health;
  if (!h) return ['wait', 'Checking backend…'];
  if (h === 'down') return ['bad', 'Backend offline'];
  return h.model_loaded ? ['ok', 'Model connected'] : ['bad', 'Model not loaded'];
};
const statusChip = () => { const [c, t] = statusInfo(); return `<span class="dot ${c}"></span>${t}`; };
const metric = (l, v, s, tag) => `<div class="card met"><div class="eyebrow">${l}</div><div class="v">${v}</div><div class="s">${s}${tag ? ` <span class="tag ${tag[0]}">${tag[1]}</span>` : ''}</div></div>`;
const kv = (l, v) => `<div class="kv"><span>${l}</span><b>${v}</b></div>`;
const empty = (icon, t, p, btn) => `<div class="card empty">${ic(icon)}<h2>${t}</h2><p>${p}</p>${btn}</div>`;
const alertBox = m => `<div class="alert" role="alert">${ic('triangle-alert')}<div>${esc(m)}</div></div>`;
const bars = (rows, f, bad) => `<div class="bars">${rows.map(r => `<div class="br" title="${esc(r.t)}"><span>${esc(r.l)}</span><div class="bt"><i class="${bad ? 'bad' : ''}" style="width:${Math.max(r.v / Math.max(...rows.map(x => x.v)) * 100, 1.5)}%"></i></div><b>${f(r.v)}</b></div>`).join('')}</div>`;
function gauge(p, hi) {
  const C = 2 * Math.PI * 54;
  return `<svg class="gauge" viewBox="0 0 130 130" role="img" aria-label="Model probability ${(p * 100).toFixed(1)} percent"><circle class="g-bg" cx="65" cy="65" r="54"/><circle class="g-fg ${hi ? 'hi' : 'lo'}" cx="65" cy="65" r="54" transform="rotate(-90 65 65)" style="stroke-dasharray:${C};stroke-dashoffset:${C}" data-off="${C * (1 - p)}"/><text class="g-n" x="65" y="65" text-anchor="middle">${(p * 100).toFixed(1)}%</text><text class="g-s" x="65" y="81" text-anchor="middle">model probability</text></svg>`;
}
function field(f) {
  const v = S.form[f.k] ?? '', e = S.err[f.k];
  const ctl = f.o
    ? `<select id="f_${f.k}" data-k="${f.k}" aria-describedby="e_${f.k}"><option value="" ${v ? '' : 'selected'} disabled>Select…</option>${f.o.map(o => `<option value="${o[0]}" ${v === o[0] ? 'selected' : ''}>${o[1]}</option>`).join('')}</select>`
    : `<input id="f_${f.k}" data-k="${f.k}" type="number" inputmode="numeric" step="1" min="1" value="${esc(v)}" aria-describedby="e_${f.k}" ${e ? 'aria-invalid="true"' : ''}>`;
  return `<div class="fld ${e ? 'err' : ''}" id="w_${f.k}"><label for="f_${f.k}">${f.l}</label><div class="inp">${ctl}${f.u ? `<em>${f.u}</em>` : ''}</div>${f.h ? `<div class="hint">${f.h}</div>` : ''}<div class="emsg" id="e_${f.k}" aria-live="polite">${e || ''}</div></div>`;
}
function parseReason(s) {
  const m = /^(\S+) (increased|decreased) the chance by (-?[\d.]+)%$/.exec(s);
  if (!m) return { raw: s };
  const [kind, ...r] = m[1].split('__'), name = r.join('__') || m[1];
  let key = Object.keys(FEAT).find(k => name === k || name.startsWith(k + '_')), val = '';
  if (key && name !== key) { val = name.slice(key.length + 1); if (key === 'cb_person_default_on_file') val = val === 'Y' ? 'Yes' : val === 'N' ? 'No' : val; if (key === 'loan_intent') val = (INTENT.find(o => o[0] === val) || [, val])[1]; }
  return { up: m[2] === 'increased', v: Math.abs(parseFloat(m[3])), label: key ? FEAT[key][0] : name, val, desc: key ? FEAT[key][1] : '' };
}
function reasons(ex) {
  const list = (ex.top_reasons || []).map(parseReason);
  if (!list.length) return `<p class="note" style="margin-top:12px">The model returned no individual contributing factors for this case.</p>`;
  const max = Math.max(...list.map(r => r.v || 0), 0.1);
  return `<div class="rs">${list.map(r => r.raw ? `<div class="card rsn">${esc(r.raw)}</div>` : `<div class="card rsn"><div class="top2"><b>${esc(r.label)}${r.val ? `: ${esc(r.val)}` : ''}</b><span class="tag ${r.up ? 'bad' : 'ok'}">${r.up ? 'Raised' : 'Lowered'} risk · ${r.v.toFixed(1)}%</span></div><div class="bt big"><i class="${r.up ? 'bad' : ''}" style="width:${Math.max(r.v / max * 100, 3)}%;${r.up ? '' : 'background:var(--ok)'}"></i></div><p>${r.desc} ${r.up ? 'This pushed the prediction above the model’s average case.' : 'This pulled the prediction below the model’s average case.'}</p></div>`).join('')}</div>`;
}
const EDU = `<div class="edu">${ic('info')}<div>AI explainability helps users understand which borrower characteristics influenced the model's prediction. These explanations describe model behavior and should not be interpreted as proof of causation. Percentages are the backend's estimate of how many probability points each factor moved the result relative to the model's average case.</div></div>`;
const goBtn = (p, t, cls = '', i = 'arrow-right') => `<a class="btn ${cls}" href="#/${p}">${t}${ic(i)}</a>`;

/* ---------- pages ---------- */
const PAGES = {
  overview: ['Overview', 'layout-dashboard', () => {
    const d = S.ds, st = statusInfo(), r = S.res;
    const dsHtml = d ? `
      <div class="sec"><h2>Dataset insights</h2><span class="note">Aggregated from the raw training CSV (${num(d.records)} rows). Not live predictions or customer data.</span></div>
      <div class="g2">
        <div class="card"><h3>Outcome distribution</h3><div class="split" title="${d.default_rate}% of records are labelled default (loan_status = 1)"><i style="width:${100 - d.default_rate}%;background:var(--ok)"></i><i style="width:${d.default_rate}%;background:var(--bad)"></i></div><div class="note">${(100 - d.default_rate).toFixed(1)}% no default · ${d.default_rate}% default</div>
          <h3 style="margin-top:22px">Loan amount distribution</h3>${bars(d.amount.map(a => ({ l: a.k, v: a.n, t: `${num(a.n)} loans · ${a.rate}% default` })), num)}</div>
        <div class="card"><h3>Default rate by loan grade</h3>${bars(d.grade.map(a => ({ l: 'Grade ' + a.k, v: a.rate, t: `${num(a.n)} loans · ${a.rate}% default` })), v => v + '%', 1)}
          <h3 style="margin-top:22px">Default rate by loan-to-income</h3>${bars(d.lti.map(a => ({ l: a.k, v: a.rate, t: `${num(a.n)} loans · ${a.rate}% default` })), v => v + '%', 1)}</div>
      </div>
      <div class="card" style="margin-top:16px"><h3>Loans by purpose</h3>${bars(d.intent.map(a => ({ l: optLabel('loan_intent', a.k), v: a.n, t: `${num(a.n)} loans · ${a.rate}% default` })), num)}<p class="note" style="margin-top:10px">Hover a bar for volume and default rate.</p></div>`
      : `<div class="card" style="margin-top:20px"><p class="note">${S.dsErr ? 'Dataset summary not found. Run scripts/build_dataset_summary.py to generate static/data/dataset-summary.json.' : 'Loading dataset insights…'}</p></div>`;
    return `<div class="card hero"><div><div class="eyebrow">Credence AI</div><h2>Credit Intelligence Overview</h2><p>Understand borrower risk through intelligent machine learning and transparent model explanations.</p></div>${goBtn('assess', 'Run New Assessment', 'p', 'plus')}</div>
    <div class="g4">${metric('Dataset records', d ? num(d.records) : '—', 'Training CSV rows')}
    ${metric('Model status', st[1], 'From GET /health', [st[0] === 'ok' ? 'ok' : st[0] === 'bad' ? 'bad' : 'wn', st[0] === 'ok' ? 'Live' : st[0] === 'bad' ? 'Issue' : '…'])}
    ${metric('Current assessment', r ? (r.pr.Credit_Risk ? 'Higher risk' : 'Lower risk') : 'None yet', r ? 'Latest model output' : 'Run an assessment to begin')}
    ${metric('Dataset default rate', d ? d.default_rate + '%' : '—', 'Share labelled default (dataset-level)')}</div>
    ${dsHtml}
    <div class="sec"><h2>Quick actions</h2></div>
    <div class="g3"><a class="card act" href="#/assess">${ic('clipboard-list')}<h3>Assess a borrower</h3><p>Guided four-step assessment with review.</p></a>
    <a class="card act" href="#/explain">${ic('scan-search')}<h3>Explore explainability</h3><p>See which factors drove a prediction.</p></a>
    <a class="card act" href="#/about">${ic('book-open')}<h3>Understand the methodology</h3><p>How the model is built and its limits.</p></a></div>`;
  }],

  assess: ['Credit Risk Assessment', 'clipboard-list', () => {
    if (S.busy) {
      const m = ['Preparing borrower profile…', 'Evaluating credit characteristics…', 'Running machine learning analysis…', 'Preparing risk assessment…'];
      return `<div class="card load" role="status" aria-live="polite"><div class="spin"></div><h2 id="lm">${m[S.msg % 4]}</h2><p class="note">Waiting for the model to respond.</p></div>`;
    }
    const n = STEPS.length, rev = S.step === n, s = STEPS[S.step];
    const prog = `<div class="steps" role="list" aria-label="Assessment progress">${[...STEPS, { t: 'Review' }].map((x, i) => `<div class="st ${i < S.step ? 'done' : i === S.step ? 'cur' : ''}" role="listitem" ${i === S.step ? 'aria-current="step"' : ''}><i></i><span>${i + 1}. ${x.t}</span></div>`).join('')}</div>`;
    const body = rev
      ? `<h2>Review before submission</h2><p class="note">Confirm the borrower details. Values are sent to the model exactly as shown.</p><div class="rv" style="margin-top:12px">${FIELDS.map(f => kv(f.l, f.o ? optLabel(f.k, S.form[f.k]) : num(S.form[f.k]) + (f.u && f.u.includes('%') ? '%' : f.u === 'years' ? ' yrs' : ''))).join('')}</div>`
      : `<div class="eyebrow">Step ${S.step + 1} of ${n}</div><h2 style="font-size:20px;margin-top:2px">${s.t}</h2><p class="note">${s.d}</p><div class="fg">${s.f.map(field).join('')}</div>`;
    return `<form class="form card" id="af" novalidate>${S.error ? alertBox(S.error) : ''}${prog}${body}
      <div class="fa"><button type="button" class="btn" data-a="back" ${S.step ? '' : 'disabled'}>${ic('arrow-left')}Back</button>
      ${rev ? `<button type="button" class="btn p" data-a="go">${ic('sparkles')}Analyze Credit Risk</button>` : `<button type="button" class="btn p" data-a="next">${S.step === n - 1 ? 'Review' : 'Next'}${ic('arrow-right')}</button>`}</div></form>`;
  }],

  results: ['Prediction Results', 'gauge', () => {
    const r = S.res;
    if (!r) return empty('file-search', 'No prediction yet', 'Complete a borrower assessment to see the model’s decision here.', goBtn('assess', 'Start assessment', 'p'));
    const hi = r.pr.Credit_Risk === 1, p = r.p, ex = r.ex;
    return `<div class="res"><div class="card dec ${hi ? 'hi' : ''}"><span class="tag ${hi ? 'bad' : 'ok'}">Model prediction</span><h2>${hi ? 'Higher credit risk' : 'Lower credit risk'}</h2>
      <p class="note">${hi ? 'The model classifies this borrower as likely to default (class 1).' : 'The model classifies this borrower as not likely to default (class 0).'} This is a statistical model output, not a lending decision.</p>
      <div style="margin-top:18px">${[['Age', p.person_age + ' yrs'], ['Annual income', num(p.person_income)], ['Employment length', p.person_emp_length + ' yrs'], ['Loan amount', num(p.loan_amnt)], ['Interest rate', p.loan_int_rate + '%'], ['Loan purpose', optLabel('loan_intent', p.loan_intent)], ['Loan grade', p.loan_grade], ['Credit history', p.cb_person_cred_hist_length + ' yrs']].map(a => kv(...a)).join('')}</div></div>
      <div class="card gw" style="align-content:center;text-align:center"><div class="eyebrow">Risk probability</div>${ex ? gauge(ex.probability, hi) : `<p class="note" style="margin:30px 0">${esc(r.exErr || 'Probability unavailable.')}</p>`}
      <p class="note">${ex ? 'Calibrated model probability of default (class 1). Not a guaranteed real-world default rate.' : ''}</p></div></div>
      <div class="fa" style="justify-content:flex-start">${goBtn('explain', 'View AI Explanation', 'p', 'scan-search')}${goBtn('profile', 'Review Borrower Details', '', 'user-round')}<button class="btn" data-a="again">${ic('rotate-ccw')}Run Another Assessment</button></div>`;
  }],

  explain: ['AI Explainability', 'scan-search', () => {
    const r = S.res;
    if (!r) return empty('scan-search', 'Nothing to explain yet', 'Run an assessment first. The explanation shows which borrower characteristics influenced the model’s prediction.', goBtn('assess', 'Start assessment', 'p'));
    if (!r.ex) return `${alertBox(r.exErr || 'The explanation could not be loaded.')}<button class="btn p" data-a="retryex">${ic('refresh-cw')}Retry explanation</button>`;
    const hi = r.ex.Credit_Risk === 1;
    return `<div class="res"><div class="card"><span class="tag ${hi ? 'bad' : 'ok'}">${hi ? 'Higher risk' : 'Lower risk'}</span><h2 style="font-size:20px;margin:10px 0 4px">${esc(r.ex.message)}</h2><p class="note">Top contributing factors reported by the model’s SHAP explainer.</p>${reasons(r.ex)}</div>
      <div class="card gw" style="align-content:start;text-align:center"><div class="eyebrow">Model probability</div>${gauge(r.ex.probability, hi)}</div></div>${EDU}`;
  }],

  profile: ['Customer Profile', 'user-round', () => {
    const r = S.res;
    if (!r) return empty('user-round', 'No borrower profile yet', 'The profile and assessment report appear after you submit an assessment.', goBtn('assess', 'Start assessment', 'p'));
    const p = r.p, g = (t, i, rows) => `<div class="card"><h3>${ic(i)}${t}</h3>${rows.map(a => kv(...a)).join('')}</div>`, ex = r.ex;
    return `<div class="pg">${g('Personal profile', 'user', [['Age', p.person_age + ' yrs'], ['Home ownership', optLabel('person_home_ownership', p.person_home_ownership)], ['Employment length', p.person_emp_length + ' yrs']])}
    ${g('Financial profile', 'wallet', [['Annual income', num(p.person_income)], ['Loan as % of income', p.loan_percent_income + '%']])}
    ${g('Loan details', 'landmark', [['Loan amount', num(p.loan_amnt)], ['Interest rate', p.loan_int_rate + '%'], ['Purpose', optLabel('loan_intent', p.loan_intent)]])}
    ${g('Credit history', 'history', [['Loan grade', p.loan_grade], ['Default on file', optLabel('cb_person_default_on_file', p.cb_person_default_on_file)], ['History length', p.cb_person_cred_hist_length + ' yrs']])}
    ${g('Model prediction', 'gauge', [['Outcome', r.pr.Credit_Risk ? 'Higher credit risk' : 'Lower credit risk'], ['Probability', ex ? (ex.probability * 100).toFixed(1) + '%' : 'Unavailable'], ['Assessed', r.at.toLocaleString()]])}
    <div class="card"><h3>${ic('scan-search')}AI explanation</h3>${ex ? `<p style="font-size:14px;margin-bottom:6px">${esc(ex.message)}</p>${(ex.top_reasons || []).map(x => `<div class="kv"><span>${esc(x)}</span></div>`).join('') || '<p class="note">No contributing factors returned.</p>'}` : '<p class="note">Explanation unavailable.</p>'}</div></div>
    <div class="fa" style="justify-content:flex-start"><button class="btn" data-a="edit">${ic('pencil')}Edit details</button>${goBtn('assess', 'New assessment', '', 'plus')}</div>`;
  }],

  about: ['Intelligence Engine', 'book-open', () => `
    <div class="card"><h2>How the engine works</h2><div class="g2" style="margin-top:6px">
    <div>${kv('Model', 'XGBoost classifier')}${kv('Preprocessing', 'Median imputation + one-hot encoding')}${kv('Class balance', 'SMOTE (training only)')}${kv('Tuning', 'Optuna, 100 trials')}${kv('Calibration', 'Isotonic, 5-fold')}${kv('Explainability', 'SHAP TreeExplainer')}</div>
    <div><p class="note" style="margin-bottom:6px">Hold-out evaluation in the training notebook (20% split, calibrated model)</p>${kv('Accuracy', '0.93')}${kv('Precision (default)', '0.96')}${kv('Recall (default)', '0.71')}${kv('F1 (default)', '0.82')}</div></div></div>
    <div class="g2"><div class="card"><h3>${ic('target')}What the output means</h3><p class="note" style="margin-top:8px">The target is <code>loan_status</code>: 1 means the loan defaulted. Credit_Risk = 1 is therefore higher risk and 0 is lower risk. The probability is the calibrated chance of class 1 from this model on this dataset.</p></div>
    <div class="card"><h3>${ic('shield-alert')}Limitations</h3><p class="note" style="margin-top:8px">Trained on a public dataset of ${S.ds ? num(S.ds.records) : '32,581'} records. Not validated for real lending, and no fairness audit is shown here. Explanations describe model behavior, not causation. The explainer reads one calibration fold’s underlying XGBoost model, so its percentages are approximate.</p></div></div>
    <div class="card" style="margin-top:16px"><h3>${ic('network')}Endpoints used</h3>${kv('GET /health', 'Backend and model availability')}${kv('POST /Predict', 'Credit_Risk (0 or 1)')}${kv('POST /Explain', 'probability, message, top_reasons')}</div>`]
};

/* ---------- app shell & routing ---------- */
function shell() {
  const cur = PAGES[S.page];
  return `<div class="scr" ${S.nav ? '' : 'hidden'} data-a="closenav"></div>
  <aside class="side ${S.nav ? 'open' : ''}" id="side" aria-label="Primary"><div class="brand"><div class="logo">${ic('shield-check')}</div><div>Credence AI<small>Credit Intelligence</small></div></div>
  <nav class="nav">${Object.entries(PAGES).map(([k, v]) => `<a href="#/${k}" ${k === S.page ? 'aria-current="page"' : ''}>${ic(v[1])}${v[0]}</a>`).join('')}</nav>
  <div class="sfoot"><div class="chip" data-st>${statusChip()}</div><div class="me"><div class="av">CI</div><div>Analyst workspace</div></div></div></aside>
  <div class="main"><header class="top"><button class="ib burger" data-a="nav" aria-label="Open menu" aria-expanded="${S.nav}">${ic('menu')}</button>
  <div><div class="crumb">Credence AI / ${cur[0]}</div><h1>${cur[0]}</h1></div><div class="sp"></div>
  <span class="pill hide-m" data-st>${statusChip()}</span><button class="ib" data-a="theme" aria-label="Toggle theme">${ic('sun-moon')}</button></header>
  <main class="page" id="pg" tabindex="-1">${cur[2]()}</main></div>`;
}
function render(focus) {
  $('#app').innerHTML = shell();
  window.lucide && lucide.createIcons();
  setTimeout(() => document.querySelectorAll('.g-fg').forEach(e => e.style.strokeDashoffset = e.dataset.off), 40);
  if (focus) $('#pg').focus({ preventScroll: true });
}
function route() {
  const k = (location.hash.replace('#/', '') || 'overview');
  S.page = PAGES[k] ? k : 'overview'; S.nav = false; render(true); scrollTo(0, 0);
}
let lastSig = '';
function paintStatus() {
  document.querySelectorAll('[data-st]').forEach(e => e.innerHTML = statusChip());
  const sig = statusInfo()[1] + (S.ds ? 'd' : '') + (S.dsErr ? 'e' : ''); // re-render overview only when its data changed
  if (sig !== lastSig && S.page === 'overview') { lastSig = sig; const y = scrollY; render(); scrollTo(0, y); } else lastSig = sig;
}
async function ping() { try { S.health = await api.health(); } catch { S.health = 'down'; } paintStatus(); }

/* ---------- actions ---------- */
async function analyze() {
  S.error = ''; S.busy = true; S.msg = 0; render();
  const tick = setInterval(() => { S.msg++; const e = $('#lm'); if (e) e.textContent = ['Preparing borrower profile…', 'Evaluating credit characteristics…', 'Running machine learning analysis…', 'Preparing risk assessment…'][S.msg % 4]; }, 1400);
  const p = payload();
  const [pr, ex] = await Promise.allSettled([api.predict(p), api.explain(p)]);
  clearInterval(tick); S.busy = false;
  if (pr.status === 'rejected') { S.error = pr.reason.msg || 'Prediction failed.'; return render(); }
  S.res = { p, pr: pr.value, ex: ex.status === 'fulfilled' ? ex.value : null, exErr: ex.status === 'rejected' ? ex.reason.msg : '', at: new Date() };
  location.hash = '#/results'; if (S.page === 'results') render(true);
}
async function retryEx() {
  try { S.res.ex = await api.explain(S.res.p); S.res.exErr = ''; } catch (e) { S.res.exErr = e.msg; }
  render();
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
  const a = b.dataset.a, n = STEPS.length;
  if (a === 'theme') { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch {} }
  else if (a === 'nav' || a === 'closenav') { S.nav = a === 'nav' ? !S.nav : false; $('#side').classList.toggle('open', S.nav); $('.scr').hidden = !S.nav; }
  else if (a === 'next') { if (validate(STEPS[S.step].f)) { S.step++; render(true); } else { render(); const x = document.querySelector('.fld.err input,.fld.err select'); x && x.focus(); } }
  else if (a === 'back') { S.step = Math.max(0, S.step - 1); S.error = ''; render(true); }
  else if (a === 'go') { if (validate(FIELDS)) analyze(); else { S.step = STEPS.findIndex(s => s.f.some(f => S.err[f.k])); render(true); } }
  else if (a === 'again') { S.form = {}; S.err = {}; S.step = 0; S.error = ''; location.hash = '#/assess'; }
  else if (a === 'edit') { S.step = n; S.error = ''; location.hash = '#/assess'; }
  else if (a === 'retryex') retryEx();
});
document.addEventListener('input', e => { const k = e.target.dataset.k; if (k) S.form[k] = e.target.value; });
document.addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; S.form[k] = e.target.value; S.err[k] = check(FMAP[k], e.target.value); const w = $('#w_' + k); if (w) { w.classList.toggle('err', !!S.err[k]); $('#e_' + k).textContent = S.err[k]; } });
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.closest('#af') && e.target.tagName === 'INPUT') { e.preventDefault(); const b = document.querySelector('[data-a=next],[data-a=go]'); b && b.click(); } if (e.key === 'Escape' && S.nav) document.querySelector('[data-a=closenav]').click(); });

/* ---------- boot ---------- */
try { const t = localStorage.getItem('theme'); document.documentElement.dataset.theme = t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); } catch {}
addEventListener('hashchange', route);
route(); ping(); setInterval(ping, 30000);
fetch(DATA_URL).then(r => r.ok ? r.json() : Promise.reject()).then(d => { S.ds = d; paintStatus(); }).catch(() => { S.dsErr = true; paintStatus(); });
