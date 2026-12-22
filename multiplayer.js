'use strict';

/* v23 — online co-op (P2P, serverless): room by code, shared pickups/gate/chapter,
   remote players as named ghosts. Monster stays local per player (honest limitation). */

const MP = (() => {
  const state = {
    on: false, joining: false, room: null, code: '', name: '',
    sendState: null, sendEvent: null, peers: {}, pending: [],
  };

  const LISTS = () => ({
    page: pageMeshes, batt: batteryMeshes, bottle: bottleMeshes,
    herb: herbMeshes, ammo: ammoMeshes, gun: [gunMesh],
  });

  function hudBadge() {
    const el = document.getElementById('mp-badge');
    if (!el) return;
    const n = Object.keys(state.peers).length + 1;
    el.textContent = '👥 غرفة ' + state.code + ' — ' + n + ' لاعبين';
    el.classList.remove('hidden');
  }

  function toast(msg) { if (typeof flashMsg === 'function') flashMsg(msg); }

  function applyRemoteTake(list, i) {
    const mesh = (LISTS()[list] || [])[i];
    if (!mesh || mesh.userData.taken) return;
    mesh.userData.taken = true;
    mesh.visible = false;
    if (list === 'page') {
      S.pages = Math.min(5, S.pages + 1);
      updateHud();
    }
    if (list === 'gun') { S.hasGun = true; S.ammo += 6; updateHud(); }
    if (list === 'batt') S.battery = 100;
    if (list === 'herb') S.hp = Math.min(100, S.hp + 30);
    if (list === 'ammo') S.ammo += 6;
    AudioSys.pickup();
  }

  function wireEvents(room) {
    const [sendState, getState] = room.makeAction('st');
    const [sendEvent, getEvent] = room.makeAction('ev');
    state.sendState = sendState;
    state.sendEvent = sendEvent;

    getState((data, peerId) => {
      if (data.k === 'pose') {
        let g = state.peers[peerId];
        if (!g) g = state.peers[peerId] = makeGhost(data.n || 'لاعب');
        g.target.set(data.x, data.y, data.z);
        g.yaw = data.a;
        g.moving = data.m;
        g.run = data.r;
        g.last = performance.now();
        hudBadge();
      }
    });

    getEvent((data) => {
      if (data.k === 'take') applyRemoteTake(data.l, data.i);
      else if (data.k === 'gate' && !S.gateOpen) {
        S.gateOpen = true;
        gateSlab.visible = false;
        gateGlow.intensity = 6;
        AudioSys.door();
        toast('🔓 صاحبك فتح البوابة!');
      } else if (data.k === 'chapter1' && S.chapter === 0) {
        toast('👥 صاحبك عبر البوابة… أنت أيضاً!');
        startChapter1();
      } else if (data.k === 'msg') {
        toast('💬 ' + data.m);
      }
    });

    for (const q of state.pending) { try { q(); } catch (e) {} }
    state.pending = [];
  }

  /* anti-grief: sanitize peer-supplied names (control chars, emoji spam, overlength) */
  function safeName(n) {
    const s = String(n || '')
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
      .replace(/[^\u0600-\u06FF\u0750-\u077Fa-zA-Z0-9 _\-]/g, '')
      .trim().slice(0, 14);
    return s || 'لاعب';
  }

  function makeGhost(name) {
    const g = ethan.clone(true);
    g.traverse(o => { if (o.material) o.material = o.material; });
    const c = document.createElement('canvas');
    c.width = 256; c.height = 64;
    const x = c.getContext('2d');
    x.fillStyle = 'rgba(0,0,0,.55)';
    x.fillRect(0, 8, 256, 44);
    x.font = 'bold 30px Tahoma';
    x.fillStyle = '#59c9ff';
    x.textAlign = 'center';
    x.fillText(safeName(name), 128, 40);
    const tex = new THREE.CanvasTexture(c);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true }));
    sp.scale.set(1.4, 0.35, 1);
    sp.position.y = 2.5;
    g.add(sp);
    g.visible = S.third ? g.visible : true;
    scene.add(g);
    return { obj: g, target: new THREE.Vector3(), yaw: 0, moving: false, run: false, last: 0 };
  }

  async function connect(code, name) {
    if (state.on || state.joining) return;
    if (navigator.onLine === false) { toast('📴 الجماعي يحتاج إنترنت — أنت أوفلاين'); return; }
    state.joining = true;
    toast('🌐 جاري الاتصال بالغرفة ' + code + '…');
    try {
      const mod = await import('https://esm.run/trystero@0.21.8/nostr');
      const room = mod.joinRoom({ appId: 'youre-dead-coop-v1' }, code);
      state.room = room; state.code = code; state.name = name || 'إيثان';
      state.on = true; state.joining = false;
      room.onPeerJoin(id => { toast('👥 لاعب انضم!'); hudBadge(); });
      room.onPeerLeave(id => {
        const g = state.peers[id];
        if (g) { scene.remove(g.obj); delete state.peers[id]; }
        toast('👋 لاعب خرج'); hudBadge();
      });
      wireEvents(room);
      toast('🟢 أنت في الغرفة ' + code + ' — شارك الرمز مع صاحبك!');
      hudBadge();
    } catch (e) {
      state.joining = false;
      toast('❌ فشل الاتصال — تأكد من الإنترنت وحاول مجدداً');
    }
  }

  function take(list, i) {
    if (!state.on) return;
    const fn = () => state.sendEvent({ k: 'take', l: list, i });
    if (state.sendEvent) fn(); else state.pending.push(fn);
  }
  function event(k, extra) {
    if (!state.on) return;
    const fn = () => state.sendEvent(Object.assign({ k }, extra || {}));
    if (state.sendEvent) fn(); else state.pending.push(fn);
  }

  function update(dt) {
    if (!state.on) return;
    state._t = (state._t || 0) - dt;
    if (state._t <= 0) {
      state._t = 0.1;
      if (state.sendState && S.mode === 'play') {
        state.sendState({
          k: 'pose', n: state.name, x: +S.pos.x.toFixed(2), y: +S.pos.y.toFixed(2),
          z: +S.pos.z.toFixed(2), a: +S.yaw.toFixed(2), m: 1, r: 0,
        });
      }
    }
    const t = performance.now() / 1000;
    for (const id in state.peers) {
      const g = state.peers[id];
      if (performance.now() - g.last > 8000) { g.obj.visible = false; continue; }
      g.obj.visible = true;
      g.obj.position.lerp(g.target, Math.min(1, dt * 8));
      g.obj.rotation.y = g.yaw + Math.PI;
      g.obj.position.y = g.target.y + Math.sin(t * (g.run ? 11 : 7)) * (g.moving ? 0.05 : 0.015);
    }
  }

  function leave() {
    try { if (state.room) state.room.leave(); } catch (e) {}
    for (const id in state.peers) scene.remove(state.peers[id].obj);
    state.peers = {};
    state.on = false; state.room = null; state.sendState = null; state.sendEvent = null;
    const el = document.getElementById('mp-badge');
    if (el) el.classList.add('hidden');
    toast('👋 خرجت من الغرفة');
  }

  return { connect, take, event, update, leave, get on() { return state.on; }, get code() { return state.code; } };
})();
