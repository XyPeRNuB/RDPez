'use strict';
// Viewer window: this PC controls another one. Receives the setup message from the other
// RDPez (via main + relays), connects directly, then shows the screen and sends input.
(() => {
  const $ = (id) => document.getElementById(id);
  let pc = null, dc = null, info = null, control = false, ended = false, inSession = false, sentPassword = false;
  let micTrack = null, audioTx = null;

  // ---------------- setup ----------------
  rdpez.invoke('viewer-info').then((i) => {
    info = i;
    $('target').textContent = i.code;
    step('find');
    status('Connecting…', 'Looking for their computer…', true);
  });
  rdpez.on('failed', (why) => {
    if (inSession && why === 'ended') return finish('They ended the session.');
    const text = {
      offline: 'That code is not online. Check the code, and that RDPez is open on their computer.',
      'no-relays': 'Cannot reach the internet relays used to find the other computer. Check your internet connection.',
      busy: 'That computer already has the most people connected.',
      ended: 'They ended the session.',
    };
    finish(text[why] || 'Could not connect.');
  });

  rdpez.on('signal-in', async (d) => {
    if (pc || !d.sdp || d.sdp.type !== 'offer') return;
    step('link');
    status('Connecting…', 'Found them. Making a direct connection…', true);
    pc = new RTCPeerConnection(RTC_CONFIG);
    pc.ontrack = (e) => {
      if (e.track.kind === 'video') { $('video').srcObject = new MediaStream([e.track]); $('video').play().catch(() => {}); }
      else { $('peerAudio').srcObject = new MediaStream([e.track]); $('peerAudio').play().catch(() => {}); }
    };
    pc.ondatachannel = (e) => {
      dc = e.channel;
      dc.onopen = () => { step('ok'); status('Connected', 'Asking for access…', true); hello(''); };
      dc.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } onHost(m); };
      dc.onclose = () => { if (!ended) finish(inSession ? 'The session ended.' : 'The connection closed.'); };
    };
    let connectedOnce = false;
    pc.onconnectionstatechange = () => {
      const s = pc && pc.connectionState;
      if (s === 'connected') connectedOnce = true;
      if (s === 'failed') finish(connectedOnce ? 'The connection was lost.'
        : 'Could not make a direct connection. One of the two networks blocks it (some mobile and office networks do). Try another network.');
      if (s === 'disconnected') toast('Connection unstable…');
    };
    try {
      await pc.setRemoteDescription(d.sdp);
      audioTx = pc.getTransceivers().find((t) => t.receiver.track && t.receiver.track.kind === 'audio');
      if (audioTx) audioTx.direction = 'sendrecv';
      await pc.setLocalDescription(await pc.createAnswer());
      await gatherDone(pc);
      rdpez.send('viewer-signal', { sdp: pc.localDescription.toJSON() });
    } catch (e) { console.error(e); finish('Could not connect (' + e.message + ').'); }
    setTimeout(() => { if (!connectedOnce && !ended) finish('Could not make a direct connection. One of the two networks blocks it (some mobile and office networks do). Try another network.'); }, 30000);
  });

  const send = (m) => { if (dc && dc.readyState === 'open') dc.send(JSON.stringify(m)); };
  function hello(password) { sentPassword = !!password; send({ t: 'hello', name: info ? info.name : '', password }); }

  const STEPS = ['find', 'link', 'ok'];
  function step(name) {
    const at = STEPS.indexOf(name);
    for (const el of document.querySelectorAll('#steps .s')) {
      const i = STEPS.indexOf(el.dataset.s);
      el.classList.toggle('done', i < at); el.classList.toggle('now', i === at);
    }
  }
  function status(title, text, pulse) {
    $('overlay').hidden = false;
    $('title').textContent = title; $('text').textContent = text || '';
    $('pulse').classList.toggle('on', !!pulse);
  }
  function showPassword(msg, canAsk, keepWaiting) {
    $('pwForm').hidden = false; $('pwMsg').textContent = msg || '';
    $('askBtn').hidden = !canAsk || keepWaiting;
    $('pw').value = ''; $('pw').focus();
  }
  $('pw').addEventListener('input', () => { $('pw').value = $('pw').value.replace(/\D/g, '').slice(0, 12); });
  $('pwForm').onsubmit = (e) => { e.preventDefault(); const pw = $('pw').value; if (!pw) return; $('pwMsg').textContent = ''; hello(pw); };
  $('askBtn').onclick = () => { $('pwForm').hidden = true; $('askBtn').hidden = true; status('Waiting for them', 'They need to click Allow on their computer.', true); hello(''); };
  $('cancelBtn').onclick = () => window.close();

  function onHost(m) {
    switch (m.t) {
      case 'auth':
        if (m.reason === 'bad-password' || m.reason === 'locked') {
          if (!m.waiting) status('Wrong PIN', '', false);
          showPassword(m.reason === 'locked' ? 'Too many wrong PINs. Wait a minute.' : 'That PIN did not work.', m.canAsk, m.waiting);
        } else if (m.reason === 'need-password') {
          status('PIN needed', 'This computer only lets people in with its PIN.', false);
          showPassword('', false);
        } else {
          finish(m.reason === 'timeout' ? 'Nobody answered on their computer.' : 'They said no.');
        }
        break;
      case 'ready': enter(m); break;
      case 'control': setControl(m.on); toast(m.on ? 'You can control their computer.' : 'View only: they turned control off.'); break;
      case 'screens': setScreens(m.screens, m.screen); break;
      case 'chat': addMsg(m.s, false); break;
      case 'mic': toast(m.on ? 'Their microphone is on.' : 'Their microphone is off.'); break;
      case 'end': finish('They ended the session.'); break;
    }
  }
  // After the first hello without a password, show the password box while we wait for Allow.
  const origStatus = status;
  setTimeout(function watch() {
    if (ended || inSession) return;
    if (dc && dc.readyState === 'open' && !sentPassword && $('pwForm').hidden && $('title').textContent === 'Connected') {
      origStatus('Waiting for them', 'They need to click Allow on their computer, or you can type their PIN.', true);
      $('pwForm').hidden = false; $('askBtn').hidden = true;
    }
    setTimeout(watch, 500);
  }, 800);

  function finish(msg) {
    if (ended) return;
    ended = true;
    releaseAll();
    try { dc && dc.close(); } catch {}
    try { pc && pc.close(); } catch {}
    if (micTrack) micTrack.stop();
    $('bar').hidden = true; $('chat').hidden = true;
    $('pwForm').hidden = true; $('askBtn').hidden = true; $('pwMsg').textContent = '';
    status(inSession ? 'Session ended' : 'Could not connect', msg, false);
    $('cancelBtn').textContent = 'Close window';
    $('steps').hidden = true;
    rdpez.send('viewer-fullscreen', false);
  }

  // ---------------- session ----------------
  function enter(m) {
    inSession = true;
    $('overlay').hidden = true; $('bar').hidden = false;
    $('who').textContent = m.hostName || info.code;
    $('chatWith').textContent = (m.hostName ? m.hostName + ' · ' : '') + info.code;
    $('whoAv').textContent = $('chatAv').textContent = (m.hostName || info.code)[0].toUpperCase();
    rdpez.send('viewer-title', m.hostName ? `${m.hostName} (${info.code})` : info.code);
    setControl(m.control);
    setScreens(m.screens, m.screen);
    send({ t: 'q', q: $('qualSel').value });
    addSys('Connected. Messages here also pop up on their screen.');
    $('video').focus();
    autoHide();
  }
  function setControl(on) {
    control = !!on;
    $('ctlChip').textContent = control ? 'Control' : 'View only';
    $('ctlChip').classList.toggle('off', !control);
    if (!control) releaseAll();
  }
  function setScreens(list, cur) {
    const sel = $('screenSel'); sel.textContent = '';
    (list || []).forEach((s, i) => {
      const o = document.createElement('option');
      o.value = s.id; o.textContent = `Screen ${i + 1}${s.primary ? ' (main)' : ''} · ${s.w}×${s.h}`;
      sel.append(o);
    });
    sel.value = cur; $('screenWrap').hidden = !list || list.length < 2;
  }
  $('screenSel').onchange = (e) => { send({ t: 'screen', id: e.target.value }); $('video').focus(); };
  $('qualSel').onchange = (e) => { send({ t: 'q', q: e.target.value }); $('video').focus(); };
  $('endBtn').onclick = () => window.close();
  $('fsBtn').onclick = () => { fs = !fs; rdpez.send('viewer-fullscreen', fs); icon($('fsBtn').querySelector('i'), fs ? 'minimize' : 'maximize'); $('video').focus(); };
  let fs = false;
  $('keysBtn').onclick = () => { $('keys').hidden = !$('keys').hidden; };
  $('keys').onclick = (e) => {
    const b = e.target.closest('button[data-combo]'); if (!b) return;
    const ks = b.dataset.combo.split(' ');
    ks.forEach((k) => key(k, true)); ks.slice().reverse().forEach((k) => key(k, false));
    $('keys').hidden = true; $('video').focus();
  };

  // mic
  $('micBtn').onclick = async () => {
    if (!audioTx) return toast('Voice is not available on this connection.');
    if (micTrack) { micTrack.stop(); micTrack = null; await audioTx.sender.replaceTrack(null); }
    else {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
        micTrack = s.getAudioTracks()[0];
        await audioTx.sender.replaceTrack(micTrack);
      } catch (e) { return toast('No microphone found.'); }
    }
    $('micBtn').classList.toggle('on', !!micTrack);
    icon($('micBtn').querySelector('i'), micTrack ? 'mic' : 'mic-off');
    $('micBtn').querySelector('span').textContent = micTrack ? 'Mic on' : 'Mic';
    send({ t: 'mic', on: !!micTrack });
  };

  // chat
  $('chatBtn').onclick = () => { const h = !$('chat').hidden; $('chat').hidden = h; $('chatBtn').classList.toggle('on', !h); $('unread').hidden = true; if (!h) $('chatIn').focus(); };
  $('chatClose').onclick = () => { $('chat').hidden = true; $('chatBtn').classList.remove('on'); $('video').focus(); };
  $('chatForm').onsubmit = (e) => {
    e.preventDefault();
    const s = $('chatIn').value.trim(); if (!s) return;
    send({ t: 'chat', s }); addMsg(s, true); $('chatIn').value = '';
  };
  function addMsg(text, me) {
    const li = document.createElement('li'); if (me) li.className = 'me';
    const small = document.createElement('small'); small.textContent = (me ? 'You' : ($('who').textContent || 'Them')) + ' · ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.append(small, document.createTextNode(text));
    $('msgs').append(li); $('msgs').scrollTop = 1e9;
    if (!me && $('chat').hidden) { $('chat').hidden = false; $('chatBtn').classList.add('on'); }
  }
  function addSys(text) { const li = document.createElement('li'); li.className = 'sys'; li.textContent = text; $('msgs').append(li); }

  let toastT;
  function toast(t) { $('toast').textContent = t; $('toast').hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { $('toast').hidden = true; }, 2600); }

  // toolbar slides up when the mouse is not near it
  let hideT;
  function autoHide() { clearTimeout(hideT); $('bar').classList.remove('away'); hideT = setTimeout(() => { if (!$('bar').matches(':hover') && $('keys').hidden) $('bar').classList.add('away'); }, 2500); }
  window.addEventListener('mousemove', (e) => { if (inSession && e.clientY < 70) autoHide(); });

  // ---------------- input ----------------
  const video = $('video');
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const r4 = (v) => Math.round(v * 10000) / 10000;
  function norm(cx, cy) {
    const r = video.getBoundingClientRect();
    const vw = video.videoWidth || 16, vh = video.videoHeight || 9;
    const s = Math.min(r.width / vw, r.height / vh), w = vw * s, h = vh * s;
    const left = r.left + (r.width - w) / 2, top = r.top + (r.height - h) / 2;
    return { x: clamp((cx - left) / w), y: clamp((cy - top) / h), inside: cx >= left && cx <= left + w && cy >= top && cy <= top + h };
  }
  let pending = null;
  function moveTo(x, y) {
    if (!control) return;
    const first = !pending;
    pending = { t: 'm', x: r4(x), y: r4(y) };
    if (first) requestAnimationFrame(() => { if (pending) send(pending); pending = null; });
  }
  const heldB = new Set(), heldK = new Set();
  function button(b, d, x, y) {
    if (!control) return;
    if (pending) { send(pending); pending = null; }
    if (d) heldB.add(b); else if (!heldB.delete(b)) return;
    send({ t: 'b', b, d, x: r4(x), y: r4(y) });
  }
  function key(c, d) {
    if (!control || !c) return;
    if (d) heldK.add(c); else if (!heldK.delete(c)) return;
    send({ t: 'k', c, d });
  }
  function releaseAll() {
    for (const c of heldK) send({ t: 'k', c, d: false });
    for (const b of heldB) send({ t: 'b', b, d: false, x: -1, y: -1 });
    heldK.clear(); heldB.clear();
  }

  const vp = $('viewport');
  vp.addEventListener('mousedown', (e) => {
    if (!inSession) return;
    e.preventDefault(); video.focus(); $('keys').hidden = true;
    const p = norm(e.clientX, e.clientY);
    if (!p.inside) return;
    moveTo(p.x, p.y); button(e.button, true, p.x, p.y);
  });
  window.addEventListener('mousemove', (e) => {
    if (!inSession) return;
    const p = norm(e.clientX, e.clientY);
    if ((p.inside && e.target.closest('#viewport')) || heldB.size) moveTo(p.x, p.y);
  });
  window.addEventListener('mouseup', (e) => { if (!inSession) return; const p = norm(e.clientX, e.clientY); button(e.button, false, p.x, p.y); });
  vp.addEventListener('contextmenu', (e) => e.preventDefault());
  vp.addEventListener('auxclick', (e) => e.preventDefault());
  vp.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (!control) return;
    const k = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1;
    send({ t: 'w', dx: Math.round(e.deltaX * k), dy: Math.round(e.deltaY * k) });
  }, { passive: false });

  const typing = (e) => e.target.closest && e.target.closest('input, select, textarea');
  window.addEventListener('keydown', (e) => {
    if (!inSession || typing(e)) return;
    if (e.code === 'F11' && !e.ctrlKey && !e.altKey) { e.preventDefault(); $('fsBtn').click(); return; }
    e.preventDefault();
    key(e.code, true);
  });
  window.addEventListener('keyup', (e) => {
    if (!inSession || typing(e)) return;
    e.preventDefault();
    key(e.code, false);
  });
  window.addEventListener('blur', releaseAll);
  window.addEventListener('beforeunload', () => { releaseAll(); });
})();
