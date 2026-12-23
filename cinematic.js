'use strict';

/* AUTO PLAY — cinematic cutscene engine:
   letterbox bars, camera dolly shots, title cards, character voices, skip. */

const Cinematic = (() => {
  let active = false, shots = [], idx = 0, t = 0, onDone = null;
  let elTop = null, elBot = null, elTitle = null, elSkip = null;

  function ensureDom() {
    if (elTop) return;
    elTop = document.createElement('div');
    elTop.id = 'cine-bar';
    elTop.classList.add('top');
    elBot = document.createElement('div');
    elBot.id = 'cine-bar';
    elBot.classList.add('bot');
    elTitle = document.createElement('div');
    elTitle.id = 'cine-title';
    elTitle.classList.add('hidden');
    elSkip = document.createElement('div');
    elSkip.id = 'cine-skip';
    elSkip.textContent = '⏭ اضغط هنا للتخطي';
    elSkip.addEventListener('touchend', e => { e.preventDefault(); e.stopPropagation(); skip(); }, { passive: false });
    elSkip.addEventListener('click', e => { e.stopPropagation(); skip(); });
    for (const bar of [elTop, elBot]) {
      bar.addEventListener('touchend', e => { e.preventDefault(); e.stopPropagation(); skip(); }, { passive: false });
      bar.addEventListener('click', e => { e.stopPropagation(); skip(); });
    }
    document.body.appendChild(elTop);
    document.body.appendChild(elBot);
    document.body.appendChild(elTitle);
    document.body.appendChild(elSkip);
  }

  function showTitle(main, sub) {
    elTitle.innerHTML = '<h1>' + main + '</h1>' + (sub ? '<p>' + sub + '</p>' : '');
    elTitle.classList.remove('hidden');
    elTitle.style.animation = 'none';
    void elTitle.offsetWidth;
    elTitle.style.animation = 'cineTitle 4.4s ease forwards';
  }

  function play(list, done) {
    shots = list;
    idx = -1;
    t = 0;
    onDone = done;
    ensureDom();
    document.body.classList.add('cine');
    active = true;
    next();
  }

  function next() {
    idx++;
    t = 0;
    if (idx >= shots.length) { end(); return; }
    const s = shots[idx];
    s._fired = false;
    if (s.title) showTitle(s.title, s.sub);
    if (s.say && window.Voices) Voices.say(s.say[0], s.say[1], s.say[2] || 0);
    if (s.fire && !s.at) { try { s.fire(); } catch (e) {} }
  }

  function end() {
    if (!active) return;
    active = false;
    shots = [];
    document.body.classList.remove('cine');
    if (elTitle) elTitle.classList.add('hidden');
    const cb = onDone;
    onDone = null;
    if (cb) cb();
  }

  function skip() { if (active) end(); }

  const ease = k => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

  function update(dt, camera) {
    if (!active) return false;
    const s = shots[idx];
    if (!s) { end(); return true; }
    t += dt;
    if (s.fire && s.at && !s._fired && t >= s.at) { s._fired = true; try { s.fire(); } catch (e) {} }
    const k = Math.min(1, t / s.dur);
    if (s.actor) { try { s.actor(dt, k); } catch (e) {} }
    const e = ease(k);
    const a = s.from, b = s.to;
    camera.position.set(
      a.x + (b.x - a.x) * e,
      a.y + (b.y - a.y) * e,
      a.z + (b.z - a.z) * e);
    if (s.look) {
      camera.lookAt(s.look.x, s.look.y, s.look.z);
    } else if (s.lookFrom && s.lookTo) {
      const la = s.lookFrom, lb = s.lookTo;
      camera.lookAt(
        la.x + (lb.x - la.x) * e,
        la.y + (lb.y - la.y) * e,
        la.z + (lb.z - la.z) * e);
    }
    camera.rotation.z += (s.roll || 0) * Math.sin(k * Math.PI) * 0.02;
    if (k >= 1) next();
    return true;
  }

  return { play, skip, update, get active() { return active; } };
})();
