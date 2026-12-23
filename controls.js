'use strict';

/* Universal controls layer — auto-detects:
   - touch devices (virtual joystick + buttons appear automatically)
   - gamepads (PlayStation DualSense/DualShock, Xbox, Switch Pro, generic)
     including Bluetooth pads paired to phones
   Keyboard & mouse remain unchanged on desktop. */

const Controls = (() => {
  const touch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || 'ontouchstart' in window;
  const move = { x: 0, z: 0 };
  const look = { x: 0, y: 0 };
  let sprint = false;
  const edges = {};
  const padDown = {};
  let padName = '';
  let padConnected = false;
  let joyId = null, lookId = null, lx = 0, ly = 0, cx = 0, cy = 0;
  let touchMoveActive = false;

  /* ---------- touch UI ---------- */
  function initTouch() {
    if (!touch) return;
    const ui = document.getElementById('touch-ui');
    if (!ui) return;
    ui.classList.remove('hidden');

    const joy = document.getElementById('joy');
    const knob = document.getElementById('joy-knob');

    joy.addEventListener('touchstart', e => {
      e.preventDefault();
      const t = e.changedTouches[0];
      joyId = t.identifier;
      touchMoveActive = true;
      const r = joy.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
    }, { passive: false });

    window.addEventListener('touchmove', e => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) {
          let dx = t.clientX - cx, dy = t.clientY - cy;
          const R = 58, d = Math.hypot(dx, dy);
          if (d > R) { dx = dx / d * R; dy = dy / d * R; }
          knob.style.transform = `translate(${dx}px,${dy}px)`;
          move.x = dx / R;
          move.z = dy / R;
          sprint = Math.hypot(move.x, move.z) > 0.92;
        } else if (t.identifier === lookId) {
          look.x += (t.clientX - lx) * 0.0042;
          look.y += (t.clientY - ly) * 0.0032;
          lx = t.clientX;
          ly = t.clientY;
        }
      }
    }, { passive: false });

    window.addEventListener('touchend', e => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) {
          joyId = null;
          touchMoveActive = false;
          move.x = 0; move.z = 0;
          sprint = false;
          knob.style.transform = 'translate(0,0)';
        }
        if (t.identifier === lookId) lookId = null;
      }
    });

    /* drag on the right side of the screen = look around */
    document.getElementById('c').addEventListener('touchstart', e => {
      for (const t of e.changedTouches) {
        if (t.clientX > innerWidth * 0.42 && lookId === null) {
          lookId = t.identifier;
          lx = t.clientX;
          ly = t.clientY;
        }
      }
    }, { passive: true });

    document.querySelectorAll('.tbtn').forEach(b => {
      const act = b.dataset.act;
      b.addEventListener('touchstart', e => {
        e.preventDefault();
        b.classList.add('active');
        if (act === 'run') sprint = true;
        else edges[act] = true;
      }, { passive: false });
      b.addEventListener('touchend', e => {
        e.preventDefault();
        b.classList.remove('active');
        if (act === 'run') sprint = false;
      }, { passive: false });
    });
  }

  /* ---------- gamepad (all brands, standard mapping) ---------- */
  function padLabel(id) {
    const s = (id || '').toLowerCase();
    if (s.includes('054c') || s.includes('dualsense') || s.includes('dualshock')) return '🎮 DualSense / PlayStation';
    if (s.includes('xinput') || s.includes('xbox') || s.includes('045e') || s.includes('microsoft')) return '🎮 Xbox Controller';
    if (s.includes('nintendo') || s.includes('pro controller') || s.includes('057e')) return '🎮 Switch Pro';
    if (s.includes('081f') || s.includes('wii')) return '🎮 Wii / Generic';
    return '🎮 ' + (id || 'Gamepad').slice(0, 24);
  }

  const DZ = 0.18;
  const dz = v => (Math.abs(v) < DZ ? 0 : v);

  function poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad = null;
    for (const p of pads) if (p && p.connected) { pad = p; break; }

    if (pad) {
      if (!padConnected) { padConnected = true; padName = padLabel(pad.id); }
      const mx = dz(pad.axes[0] || 0), mz = dz(pad.axes[1] || 0);
      if (mx || mz) { move.x = mx; move.z = mz; touchMoveActive = false; }
      else if (!touchMoveActive) { move.x = 0; move.z = 0; }

      const rx = dz(pad.axes[2] || 0), ry = dz(pad.axes[3] || 0);
      look.x += rx * 0.02;
      look.y += ry * 0.014;

      const b = i => !!(pad.buttons[i] && pad.buttons[i].pressed);
      const edge = i => { const now = b(i), was = padDown[i]; padDown[i] = now; return now && !was; };
      if (edge(0)) edges.E = true;       /* A / Cross  */
      if (edge(2)) edges.Q = true;       /* X / Square */
      if (edge(5)) edges.F = true;       /* RB         */
      if (edge(1)) edges.C = true;       /* B / Circle */
      if (edge(3)) edges.V = true;       /* Y / Triang */
      if (edge(7)) edges.shoot = true;   /* RT / R2    */
      if (edge(4)) edges.rpg = true;     /* LB / L1    */
      if (edge(8)) edges.map = true;     /* Select/Back/Share */
      if (edge(9)) edges.pause = true;   /* Start      */
      sprint = b(10);                    /* L3         */
    } else {
      if (padConnected) {
        padConnected = false; padName = '';
        if (!touchMoveActive) { move.x = 0; move.z = 0; }
      }
      if (!touch) { look.x = 0; look.y = 0; }
    }
  }

  function consume(a) {
    if (edges[a]) { edges[a] = false; return true; }
    return false;
  }

  function clearLook() { look.x = 0; look.y = 0; }

  /* announce pad connect/disconnect */
  function listenEvents(onChange) {
    window.addEventListener('gamepadconnected', e => {
      padConnected = true;
      padName = padLabel(e.gamepad.id);
      onChange(padName + ' متصلة ✓');
    });
    window.addEventListener('gamepaddisconnected', () => {
      padConnected = false;
      padName = '';
      onChange('تم فصل يد التحكم');
    });
  }

  return {
    touch, move, look, poll, consume, clearLook, initTouch, listenEvents,
    get sprint() { return sprint; },
    get padName() { return padName; },
    get padConnected() { return padConnected; },
  };
})();

Controls.initTouch();
