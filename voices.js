'use strict';

/* Character voices — browser AI speech (Web Speech API) + subtitles.
   Characters: ethan (طبيعي), monster (عميق مخيف), voice (غامض), father (أب). */

const Voices = (() => {
  const CHARS = {
    ethan:   { label: 'ETHAN',   pitch: 0.95, rate: 1.02, _key: 'ethan' },
    monster: { label: 'MALGRAV', pitch: 0.05, rate: 0.68, _key: 'monster' },
    voice:   { label: 'الصوت',   pitch: 0.25, rate: 0.72, _key: 'voice' },
    father:  { label: 'الأب',    pitch: 0.65, rate: 0.9,  _key: 'father' },
  };
  let arVoice = null;

  function pickVoice() {
    if (!('speechSynthesis' in window)) return null;
    const vs = speechSynthesis.getVoices();
    arVoice = vs.find(v => v.lang && v.lang.toLowerCase().startsWith('ar')) || null;
    return arVoice;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }

  function subtitle(label, text) {
    const el = document.getElementById('subtitle');
    if (!el) return;
    el.innerHTML = '<b>' + label + ':</b> ' + text;
    el.classList.remove('hidden');
    clearTimeout(Voices._t);
    Voices._t = setTimeout(() => el.classList.add('hidden'), Math.max(2800, text.length * 170));
  }

  function hashOf(text) {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = (((h << 5) + h) + text.charCodeAt(i)) >>> 0;
    return 'v' + h.toString(16);
  }

  const SPEED = { ethan: 1, monster: 0.82, voice: 0.92, father: 0.94 };

  function playBank(who, text) {
    if (typeof VOICE_BANK === 'undefined') return false;
    const entry = VOICE_BANK[hashOf(text)];
    if (!entry || entry[0] !== who) return false;
    try {
      speechSynthesis.cancel();
      const bin = atob(entry.slice(1).join(''));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      const a = new Audio(url);
      a.playbackRate = SPEED[who] || 1;
      a.onended = () => URL.revokeObjectURL(url);
      a.play().catch(() => {});
      return true;
    } catch (e) { return false; }
  }

  function speakNow(cfg, text) {
    subtitle(cfg.label, text);
    if (!('speechSynthesis' in window)) return;
    if (playBank(cfg._key, text)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ar-SA';
      if (!arVoice) pickVoice();
      if (arVoice) u.voice = arVoice;
      u.pitch = cfg.pitch;
      u.rate = cfg.rate;
      u.volume = 1;
      speechSynthesis.speak(u);
    } catch (e) {}
  }

  function say(who, text, delay) {
    const cfg = CHARS[who] || CHARS.ethan;
    if (delay) setTimeout(() => speakNow(cfg, text), delay);
    else speakNow(cfg, text);
  }

  return { say };
})();
