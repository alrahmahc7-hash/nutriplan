import { I18N, LANGS } from './i18n.js';

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

const DEFAULT_DRAFT = {
  sex: 'male', age: 30, heightCm: 170, weightKg: 70,
  activity: 'light', goal: 'maintain', diet: 'standard', wake: '07:00', snack: true,
};

const state = {
  lang: initialLang(),
  user: null,        // { email }
  view: 'auth',      // 'auth' | 'planner' | 'privacy'
  returnView: 'auth',
  authMode: 'login', // 'login' | 'register'
  draft: { ...DEFAULT_DRAFT },
  plan: null,
  message: '',       // error text
  busy: false,
  showDelete: false,
};

function initialLang() {
  try {
    const saved = localStorage.getItem('lang');
    if (saved && I18N[saved]) return saved;
  } catch { /* storage blocked */ }
  const nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
  if (nav === 'ckb') return 'ku';
  return I18N[nav] ? nav : 'en';
}

const t = (key) => I18N[state.lang]?.[key] ?? I18N.en[key] ?? key;

/* ------------------------------------------------------------------ */
/* Tiny DOM helper (always uses text nodes, never innerHTML)           */
/* ------------------------------------------------------------------ */

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/* ------------------------------------------------------------------ */
/* API                                                                 */
/* ------------------------------------------------------------------ */

async function api(method, path, body) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* no body */ }
  if (!res.ok) {
    const err = new Error(data?.error || 'generic');
    err.code = data?.error || 'generic';
    err.details = data?.details;
    throw err;
  }
  return data;
}

function errorText(err) {
  if (err.code === 'validation' && Array.isArray(err.details)) {
    return [...new Set(err.details.map((d) => t(`err.${d.code}`)))].join(' ');
  }
  const k = `err.${err.code}`;
  return I18N.en[k] ? t(k) : t('err.generic');
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */

function setLang(code) {
  state.lang = code;
  try { localStorage.setItem('lang', code); } catch { /* ignore */ }
  if (state.user) api('PUT', '/lang', { lang: code }).catch(() => {});
  render();
}

async function boot() {
  try {
    const me = await api('GET', '/me');
    state.user = { email: me.email };
    if (me.lang && I18N[me.lang]) state.lang = me.lang;
    if (me.profile) state.draft = { ...DEFAULT_DRAFT, ...me.profile };
    state.plan = me.plan;
    state.view = 'planner';
  } catch {
    state.view = 'auth';
  }
  render();
}

async function submitAuth(e) {
  e.preventDefault();
  if (state.busy) return;
  const f = e.target;
  const body = { email: f.email.value, password: f.password.value, lang: state.lang };
  if (state.authMode === 'register') body.consent = f.consent.checked;
  state.busy = true; state.message = ''; render();
  try {
    await api('POST', state.authMode === 'register' ? '/register' : '/login', body);
    state.busy = false;
    await boot();
  } catch (err) {
    state.busy = false;
    state.message = errorText(err);
    render();
    document.getElementById('email')?.focus();
  }
}

async function logout() {
  try { await api('POST', '/logout'); } catch { /* ignore */ }
  state.user = null; state.plan = null; state.view = 'auth'; state.authMode = 'login';
  state.draft = { ...DEFAULT_DRAFT }; state.message = ''; state.showDelete = false;
  render();
}

async function submitProfile(e) {
  e.preventDefault();
  if (state.busy) return;
  const d = state.draft;
  const body = {
    sex: d.sex, age: Number(d.age), heightCm: Number(d.heightCm), weightKg: Number(d.weightKg),
    activity: d.activity, goal: d.goal, diet: d.diet, wake: d.wake, snack: !!d.snack,
  };
  state.busy = true; state.message = ''; render();
  try {
    const r = await api('PUT', '/profile', body);
    state.plan = r.plan;
    state.draft = { ...DEFAULT_DRAFT, ...r.profile };
    state.busy = false;
    render();
    document.getElementById('plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    state.busy = false;
    if (err.code === 'not_logged_in') return logout();
    state.message = errorText(err);
    render();
  }
}

async function exportData() {
  try {
    const res = await fetch('/api/export', { credentials: 'same-origin' });
    if (!res.ok) throw new Error('export');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: 'nutriplan-my-data.json' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch {
    state.message = t('err.generic'); render();
  }
}

async function deleteAccount(e) {
  e.preventDefault();
  const password = e.target.password.value;
  state.busy = true; state.message = ''; render();
  try {
    await api('DELETE', '/account', { password });
    state.busy = false;
    state.user = null; state.plan = null; state.view = 'auth'; state.showDelete = false;
    state.draft = { ...DEFAULT_DRAFT };
    render();
  } catch (err) {
    state.busy = false;
    state.message = errorText(err);
    render();
  }
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */

function header() {
  const langSelect = h(
    'select',
    { 'aria-label': 'Language', onchange: (e) => setLang(e.target.value), class: 'lang-select' },
    LANGS.map((l) => h('option', { value: l.code, selected: l.code === state.lang }, l.name)),
  );
  langSelect.style.width = 'auto';

  return h('header', { class: 'top' },
    h('div', { class: 'brand' }, h('img', { src: '/favicon.svg', alt: '' }), t('appName')),
    h('div', { class: 'top-actions' },
      langSelect,
      h('button', { class: 'btn secondary small', type: 'button', onclick: () => openPrivacy() }, t('nav.privacy')),
      state.user && h('button', { class: 'btn secondary small', type: 'button', onclick: logout }, t('nav.logout')),
    ),
  );
}

function openPrivacy() {
  if (state.view !== 'privacy') state.returnView = state.view;
  state.view = 'privacy'; state.message = '';
  render();
}

function viewAuth() {
  const reg = state.authMode === 'register';
  const form = h('form', { class: 'card auth-card', onsubmit: submitAuth, novalidate: true },
    h('h2', null, reg ? t('auth.registerTitle') : t('auth.loginTitle')),
    h('div', { class: 'field' },
      h('label', { for: 'email' }, t('auth.email')),
      h('input', { id: 'email', name: 'email', type: 'email', autocomplete: 'email', required: true, inputmode: 'email', dir: 'ltr' }),
    ),
    h('div', { class: 'field' },
      h('label', { for: 'password' }, t('auth.password')),
      h('input', { id: 'password', name: 'password', type: 'password', required: true, minlength: 8, maxlength: 128,
        autocomplete: reg ? 'new-password' : 'current-password', dir: 'ltr' }),
      reg && h('div', { class: 'muted small' }, t('auth.passwordHint')),
    ),
    reg && h('div', { class: 'field' },
      h('label', { class: 'checkbox' },
        h('input', { type: 'checkbox', name: 'consent' }),
        h('span', null, t('auth.consent'), ' ',
          h('button', { type: 'button', class: 'link', onclick: openPrivacy }, t('auth.privacyLink'))),
      ),
    ),
    h('div', { class: 'error', role: 'alert' }, state.message),
    h('button', { class: 'btn block', type: 'submit', disabled: state.busy },
      reg ? t('auth.registerBtn') : t('auth.loginBtn')),
    h('div', { class: 'auth-switch' },
      h('button', { type: 'button', class: 'link', onclick: () => {
        state.authMode = reg ? 'login' : 'register'; state.message = ''; render();
      } }, reg ? t('auth.toLogin') : t('auth.toRegister'))),
    h('p', { class: 'muted small auth-switch' }, t('auth.privateNote')),
  );

  return h('main', null,
    h('section', { class: 'hero' }, h('h1', null, t('appName')), h('p', null, t('tagline'))),
    form,
  );
}

function selectField(id, label, options, value, onChange) {
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('select', { id, name: id, onchange: (e) => onChange(e.target.value) },
      options.map(([val, text]) => h('option', { value: val, selected: val === value }, text))),
  );
}

function numberField(id, label, value, min, max, step, onChange) {
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('input', { id, name: id, type: 'number', inputmode: 'decimal', min, max, step, value, required: true, dir: 'ltr',
      oninput: (e) => onChange(e.target.value) }),
  );
}

function viewPlanner() {
  const d = state.draft;
  const set = (k) => (v) => { d[k] = v; };

  const form = h('form', { class: 'card', id: 'form-card', onsubmit: submitProfile, novalidate: true },
    h('h2', null, t('form.title')),
    h('div', { class: 'grid' },
      selectField('sex', t('form.sex'), [['male', t('form.male')], ['female', t('form.female')]], d.sex, set('sex')),
      numberField('age', t('form.age'), d.age, 18, 80, 1, set('age')),
      numberField('heightCm', t('form.height'), d.heightCm, 120, 230, 0.5, set('heightCm')),
      numberField('weightKg', t('form.weight'), d.weightKg, 30, 300, 0.1, set('weightKg')),
      selectField('activity', t('form.activity'),
        ['sedentary', 'light', 'moderate', 'active', 'very'].map((k) => [k, t(`form.act.${k}`)]), d.activity, set('activity')),
      selectField('goal', t('form.goal'),
        ['lose', 'maintain', 'gain'].map((k) => [k, t(`form.goal.${k}`)]), d.goal, set('goal')),
      selectField('diet', t('form.diet'),
        ['standard', 'vegetarian', 'vegan'].map((k) => [k, t(`form.diet.${k}`)]), d.diet, set('diet')),
      h('div', { class: 'field' },
        h('label', { for: 'wake' }, t('form.wake')),
        h('input', { id: 'wake', name: 'wake', type: 'time', value: d.wake, required: true, dir: 'ltr',
          oninput: (e) => set('wake')(e.target.value) }),
      ),
    ),
    h('div', { class: 'field' },
      h('label', { class: 'checkbox' },
        h('input', { type: 'checkbox', checked: d.snack ? true : null, onchange: (e) => set('snack')(e.target.checked) }),
        h('span', null, t('form.snack'))),
    ),
    h('div', { class: 'error', role: 'alert' }, state.message),
    h('button', { class: 'btn', type: 'submit', disabled: state.busy }, t('form.submit')),
  );

  const account = h('section', { class: 'card no-print' },
    h('div', { class: 'muted small' }, state.user.email),
    h('div', { class: 'account-row' },
      h('button', { class: 'btn secondary small', type: 'button', onclick: exportData }, t('acct.export')),
      h('button', { class: 'btn secondary small', type: 'button', onclick: () => { state.showDelete = !state.showDelete; state.message = ''; render(); } },
        t('acct.delete')),
    ),
    state.showDelete && h('form', { onsubmit: deleteAccount },
      h('p', { class: 'muted small' }, t('acct.deleteAsk')),
      h('input', { type: 'password', name: 'password', required: true, autocomplete: 'current-password', dir: 'ltr', 'aria-label': t('auth.password') }),
      h('div', { class: 'error', role: 'alert' }, state.message),
      h('div', { class: 'account-row' },
        h('button', { class: 'btn danger small', type: 'submit', disabled: state.busy }, t('acct.deleteBtn')),
        h('button', { class: 'btn secondary small', type: 'button', onclick: () => { state.showDelete = false; render(); } }, t('acct.cancel')),
      ),
    ),
  );

  return h('main', null,
    h('section', { class: 'hero no-print' }, h('h1', null, t('appName')), h('p', null, t('tagline'))),
    form,
    state.plan && planView(state.plan),
    account,
  );
}

function planView(plan) {
  const m = plan.metrics;
  const stat = (label, value, unit) => h('div', { class: 'stat' },
    h('div', { class: 'v' }, value, unit ? ` ${unit}` : ''), h('div', { class: 'l' }, label));

  const pKcal = m.proteinG * 4, cKcal = m.carbsG * 4, fKcal = m.fatG * 9;
  const total = pKcal + cKcal + fKcal || 1;
  const seg = (cls, kcal) => { const s = h('span', { class: cls }); s.style.width = `${(kcal / total) * 100}%`; return s; };

  const change = m.weeklyChangeKg > 0 ? `+${m.weeklyChangeKg}` : `${m.weeklyChangeKg}`;

  const numbers = h('section', { class: 'card' },
    h('h2', null, t('res.title')),
    plan.warnings.map((w) => h('div', { class: 'warning', role: 'note' }, t(`res.warn.${w}`))),
    h('h3', null, t('res.numbers')),
    h('div', { class: 'stats' },
      stat(t('res.target'), m.targetKcal, t('res.kcal')),
      stat(t('res.bmi'), m.bmi, `(${t(`res.bmi.${m.bmiCategory}`)})`),
      stat(t('res.bmr'), m.bmr, t('res.kcal')),
      stat(t('res.tdee'), m.tdee, t('res.kcal')),
      stat(t('res.water'), m.waterL, t('res.L')),
      stat(t('res.change'), change, t('res.perWeek')),
    ),
    h('div', { class: 'macro-bar', role: 'img',
      'aria-label': `${t('res.protein')} ${m.proteinG}${t('res.g')}, ${t('res.carbs')} ${m.carbsG}${t('res.g')}, ${t('res.fat')} ${m.fatG}${t('res.g')}` },
      seg('m-protein', pKcal), seg('m-carbs', cKcal), seg('m-fat', fKcal)),
    h('div', { class: 'legend' },
      h('span', null, h('i', { class: 'dot m-protein' }), `${t('res.protein')} ${m.proteinG} ${t('res.g')}`),
      h('span', null, h('i', { class: 'dot m-carbs' }), `${t('res.carbs')} ${m.carbsG} ${t('res.g')}`),
      h('span', null, h('i', { class: 'dot m-fat' }), `${t('res.fat')} ${m.fatG} ${t('res.g')}`),
    ),
    h('p', { class: 'muted small' }, t('res.hydration')),
  );

  const meals = h('section', { class: 'card' },
    h('h2', null, t('res.meals')),
    plan.meals.map((meal) => h('article', { class: 'meal' },
      h('div', { class: 'meal-head' },
        h('h3', null, t(`res.meal.${meal.id}`)),
        h('span', { class: 'time' }, meal.time),
      ),
      h('div', { class: 'meal-macros' },
        `${meal.kcal} ${t('res.kcal')} · ${t('res.protein')} ${meal.proteinG}${t('res.g')} · ${t('res.carbs')} ${meal.carbsG}${t('res.g')} · ${t('res.fat')} ${meal.fatG}${t('res.g')}`),
      h('div', { class: 'group-label' }, t('res.goodChoices')),
      Object.entries(meal.foods).map(([group, items]) => h('div', null,
        h('div', { class: 'group-label' }, t(`res.group.${group}`)),
        h('div', { class: 'chips' }, items.map((f) => h('span', { class: 'chip' }, t(`food.${f}`)))),
      )),
      h('div', { class: 'group-label' }, t('res.tips')),
      h('ul', { class: 'tips' }, meal.tips.map((k) => h('li', null, t(k)))),
    )),
  );

  const vitamins = h('section', { class: 'card' },
    h('h2', null, t('res.vitamins')),
    h('p', { class: 'muted' }, t('res.vitIntro')),
    h('table', { class: 'vit' },
      h('thead', null, h('tr', null, h('th', null, t('res.when')), h('th', null, ''))),
      h('tbody', null, plan.vitamins.map((v) => h('tr', null,
        h('td', null, h('div', { class: 'time' }, v.time), h('div', { class: 'muted small' }, t(`slot.${v.slot}`))),
        h('td', null,
          h('strong', null, t(`vit.${v.id}.name`)), ' ',
          h('span', { class: `pri ${v.priority}` }, t(`res.pri.${v.priority}`)),
          h('div', { class: 'small' }, t(`vit.${v.id}.tip`)),
        ),
      ))),
    ),
  );

  return h('div', { id: 'plan' },
    numbers, meals, vitamins,
    h('div', { class: 'card' },
      h('button', { class: 'btn secondary no-print', type: 'button', onclick: () => window.print() }, t('res.print')),
      h('p', { class: 'disclaimer' }, t('res.disclaimer')),
    ),
  );
}

function viewPrivacy() {
  return h('main', null,
    h('section', { class: 'card' },
      h('h2', null, t('privacy.title')),
      h('ul', { class: 'privacy-list' }, [1, 2, 3, 4, 5, 6].map((n) => h('li', null, t(`privacy.p${n}`)))),
      h('button', { class: 'btn secondary', type: 'button', onclick: () => { state.view = state.returnView; render(); } }, t('nav.back')),
    ),
  );
}

/* ------------------------------------------------------------------ */
/* Render                                                              */
/* ------------------------------------------------------------------ */

function render() {
  const meta = LANGS.find((l) => l.code === state.lang) || LANGS[0];
  document.documentElement.lang = state.lang;
  document.documentElement.dir = meta.dir;
  document.title = t('appName');

  const body = state.view === 'privacy' ? viewPrivacy() : state.user ? viewPlanner() : viewAuth();
  const root = document.getElementById('app');
  root.replaceChildren(h('div', { class: 'container' }, header(), body));
}

boot();
