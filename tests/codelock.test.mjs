import { readFileSync } from 'fs';

const src = readFileSync('/workspace/flatbuild/main3d.js', 'utf8');

function grab(re) {
  const m = src.match(re);
  if (!m) throw new Error('block not found: ' + re);
  return m[0];
}

const fnMaybe = grab(/function maybeAutoCheck[\s\S]*?\n\}/);
const fnCheck = grab(/function checkCode\(\) \{[\s\S]*?\n\}/);
const fnOpen = grab(/function openCodeGate\(\) \{[\s\S]*?\n\}/);
const fnNorm = grab(/function normDigits[\s\S]*?\n\}/);
const fnDefaultCode = grab(/const DEFAULT_CODE = [^\n]*/);
const wiring = grab(/function maybeAutoCheck[\s\S]*?addEventListener\('input'[^\n]*\n/);

function el() {
  return {
    value: '', textContent: '', hidden: true, _ev: {}, onclick: null,
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    addEventListener(ev, fn) { this._ev[ev] = fn; },
  };
}

function freshEnv() {
  const E = {};
  const ids = ['codelock', 'cl-code', 'cl-msg', 'cl-status', 'cl-btn', 'cl-search',
    'start', 'death', 'win', 'pause', 'hud'];
  const els = {};
  for (const id of ids) els[id] = el();
  E.els = els;
  E.S = { mode: 'menu', prologue: true, mazeCode: '' };
  E.calls = { startGame: 0, say: [] };
  const code = `
    const { els, S, calls, SETTINGS, MAZE } = __env;
    const $ = id => els[id];
    const AudioSys = { init(){}, resume(){} };
    const Voices = { say(ch, t) { calls.say.push([ch, t]); } };
    const document = { pointerLockElement: null, exitPointerLock() {} };
    const startGame = () => { calls.startGame++; };
    const startPrologue = () => {};
    const updateCodeTablet = () => {};
    ${fnDefaultCode}\n${fnNorm}\n${fnMaybe}\n${fnCheck}\n${fnOpen}\n${wiring}
    __api = { maybeAutoCheck, checkCode, openCodeGate, els, getS: () => S };
  `;
  E.SETTINGS = { fixedCode: '0256' };
  E.MAZE = { code: '' };
  global.__env = E;
  global.__api = null;
  (0, eval)(code);
  E.api = global.__api;
  return E;
}

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); console.log('  ✅', name); pass++; }
  catch (e) { console.log('  ❌', name, '—', e.message); fail++; }
}
function assert(c, m) { if (!c) throw new Error(m || 'assert'); }

console.log('اختبارات القفل — YOU\'RE DEAD');

t('T1: openCodeGate يعرض القفل مع 🔒 مقفل ويعين الرمز 0256', () => {
  const E = freshEnv();
  E.api.openCodeGate();
  assert(E.S.mode === 'codelock', 'mode');
  assert(E.S.mazeCode === '0256', 'mazeCode=' + E.S.mazeCode);
  assert(!E.els.codelock.classList.contains('hidden'), 'codelock shown');
  assert(E.els['cl-status'].textContent.includes('مقفل'), 'status locked');
  assert(E.els['cl-code'].value === '', 'input empty');
});

t('T2: كود خاطئ يظهر رسالة ولا يفتح', () => {
  const E = freshEnv();
  E.api.openCodeGate();
  E.els['cl-code'].value = '9999';
  E.api.checkCode();
  assert(E.els['cl-msg'].textContent.includes('رمز خاطئ'), 'msg');
  assert(E.els['cl-code'].value === '', 'cleared');
  assert(E.calls.startGame === 0, 'not started');
  assert(E.S.mode === 'codelock', 'still locked');
});

t('T3: إدخال 0256 يفتح تلقائياً عبر حدث input', () => {
  const E = freshEnv();
  E.api.openCodeGate();
  const inp = E.els['cl-code']._ev['input'];
  assert(!!inp, 'input handler wired');
  E.els['cl-code'].value = '02';
  inp({ target: { value: '02' } });
  assert(E.calls.startGame === 0, 'no open at 2 digits');
  E.els['cl-code'].value = '0256';
  inp({ target: { value: '0256' } });
  assert(E.calls.startGame === 1, 'auto opened');
  assert(E.els.codelock.classList.contains('hidden'), 'codelock hidden');
  assert(E.els['cl-status'].textContent.includes('انفتح'), 'status open');
  assert(E.S.prologue === false, 'prologue off');
});

t('T4: رمز اللوح المخصص (7777) يُقبل', () => {
  const E = freshEnv();
  E.S.mode = 'codelock';
  E.S.mazeCode = '7777';
  E.els['cl-code'].value = '7777';
  E.api.maybeAutoCheck('7777');
  assert(E.calls.startGame === 1, 'opened with tablet code');
});

t('T5: أقل من 4 أرقام لا يفعل شيئاً', () => {
  const E = freshEnv();
  E.S.mode = 'codelock';
  E.S.mazeCode = '0256';
  E.api.maybeAutoCheck('025');
  assert(E.calls.startGame === 0, 'no open at 3 digits');
});

t('T6: محاكاة كاملة — قراءة اللوح ثم فتح تلقائي بعد التأخير', () => {
  const E = freshEnv();
  E.api.openCodeGate();
  E.els['cl-code'].value = '';
  E.S.mazeCode = '0256';
  E.els['cl-code'].value = '0256';
  E.api.maybeAutoCheck(E.els['cl-code'].value);
  assert(E.calls.startGame === 1, 'tablet flow auto-opened');
  assert(E.calls.say.some(s => s[1].includes('عرفتَ الرمز')), 'voice line');
});

t('T7: الحارس — بعد دخول اللعبة لا يعيد الفتح', () => {
  const E = freshEnv();
  E.S.mode = 'play';
  E.api.maybeAutoCheck('0256');
  assert(E.calls.startGame === 0, 'guard blocks');
});

t('T8: زر التحقق اليدوي ما زال يعمل', () => {
  const E = freshEnv();
  E.api.openCodeGate();
  E.els['cl-code'].value = '0256';
  E.els['cl-btn'].onclick();
  assert(E.calls.startGame === 1, 'manual button works');
});

t('T9: الأرقام العربية الهندية ٠٢٥٦ تُقبل مثل 0256', () => {
  const E = freshEnv();
  E.api.openCodeGate();
  E.els['cl-code'].value = '٠٢٥٦';
  E.els['cl-btn'].onclick();
  assert(E.calls.startGame === 1, 'arabic-indic digits accepted');
  E.els['cl-code'].value = '۰۲۵۶';
  E.S.mode = 'codelock';
  E.api.checkCode();
  assert(E.calls.startGame === 2, 'persian digits accepted');
});

console.log(`\nالنتيجة: ${pass} ناجح / ${fail} فاشل من ${pass + fail}`);
process.exit(fail ? 1 : 0);
