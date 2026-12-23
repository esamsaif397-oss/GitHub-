import { readFileSync } from 'fs';

const src = readFileSync('/workspace/flatbuild/main3d.js', 'utf8');
const m = src.match(/\/\* ---------- v21[\s\S]*$/);
if (!m) throw new Error('v21 block not found');
const code = m[0].split('/* ---------- ad gate')[0]
  .split("/* ---------- loop ---------- */")[0];

const store = {};
const els = {};
const mk = id => els[id] = {
  id, textContent: '', innerHTML: '', className: '',
  classList: {
    _s: new Set(),
    add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
    toggle(c, f) { if (f === undefined) { this._s.has(c) ? this._s.delete(c) : this._s.add(c); } else { f ? this._s.add(c) : this._s.delete(c); } },
    contains(c) { return this._s.has(c); },
  },
  onclick: null, dataset: {},
};
['diff-row', 'dev-name', 'ach-panel', 'btn-ach', 'ach-stats', 'ach-list', 'ach-close',
  'death-summary', 'win-summary', 'win-ach'].forEach(mk);
mk('diff-row').querySelectorAll = () => {
  const b1 = mk('d-easy'), b2 = mk('d-nm');
  b1.dataset.diff = 'easy'; b2.dataset.diff = 'nightmare';
  return [b1, b2];
};

const S = { _run: { t: 0, shots: 0, bottles: 0, deaths: 0 } };
let msgs = [], voiceLines = 0;
const sandbox = {
  localStorage: { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } },
  document: { getElementById: id => els[id] },
  flashMsg: m => msgs.push(m),
  AudioSys: { toggle() {}, pickup() {} },
  Voices: { say() { voiceLines++; } },
  $: id => els[id],
};

new Function('localStorage', 'document', 'flashMsg', 'AudioSys', 'Voices', '$', 'S', code + `
__api = { DIFF, DIFFc, deviceName, unlockAch, ACH, achGet, STATS, statsMergeRun, fmtTime, autoSave: typeof autoSave === 'function' ? autoSave : null, snapshot: typeof snapshot === 'function' ? snapshot : null };
`)(sandbox.localStorage, sandbox.document, sandbox.flashMsg, sandbox.AudioSys, sandbox.Voices, sandbox.$, S);
const api = global.__api;

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); console.log('  ✅', name); pass++; }
  catch (e) { console.log('  ❌', name, '—', e.message); fail++; }
};
const assert = (c, m2) => { if (!c) throw new Error(m2 || 'assert'); };

t('الصعوبة الافتراضية = عادي', () => assert(api.DIFF === 'normal'));
t('مضاعفات عادي كلها 1', () => {
  const c = api.DIFFc();
  assert(c.mon === 1 && c.batt === 1 && c.dmg === 1 && c.anger === 1);
});
t('اختيار كابوس يحفظ ويطبق مضاعفات', () => {
  els['d-nm'].onclick();
  assert(api.DIFFc().mon === 1.3, 'mon=' + api.DIFFc().mon);
  assert(api.DIFFc().dmg === 1.7);
  assert(store['yd_diff'] === 'nightmare');
  assert(msgs.some(x => x.includes('كابوس')));
});
t('اسم الجهاز يتولد ويُحفظ ثابتاً', () => {
  const n1 = api.deviceName();
  const n2 = api.deviceName();
  assert(n1 === n2, n1 + ' vs ' + n2);
  assert(store['yd_dev'] === n1);
});
t('إنجاز جديد يُفتح ويُحفظ + إشعار', () => {
  api.unlockAch('win');
  assert(api.achGet().win === true);
  assert(store['yd_ach'].includes('win'));
  assert(msgs.some(x => x.includes('إنجاز جديد')));
  assert(voiceLines >= 1);
});
t('الإنجاز لا يتكرر', () => {
  const before = voiceLines;
  api.unlockAch('win');
  assert(voiceLines === before);
});
t('12 إنجازات معرفة', () => assert(api.ACH.length === 12));
t('دمج إحصاءات الجولة', () => {
  S._run = { t: 90, shots: 5, bottles: 2, deaths: 1 };
  api.STATS.deaths = 0; api.STATS.time = 0; api.STATS.shots = 0; api.STATS.bottles = 0;
  api.statsMergeRun();
  assert(api.STATS.time === 90 && api.STATS.shots === 5 && api.STATS.bottles === 2);
  assert(store['yd_stats'].includes('"time":90'));
});
t('تنسيق الوقت', () => assert(api.fmtTime(3725).includes('1س') || api.fmtTime(3725).includes('62د')));

console.log(`\nالنتيجة: ${pass} ناجح / ${fail} فاشل من ${pass + fail}`);
process.exit(fail ? 1 : 0);
