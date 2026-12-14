'use strict';
// Host engine: runs in the (often hidden) home window. For each person reaching this PC it
// makes a WebRTC connection, checks access through the main process, then streams the screen,
// carries voice and chat, and passes their mouse/keyboard events to the main process.
(() => {
  const peers = new Map();   // sid -> peer
  let mic = null;            // this PC's microphone track (when the mic is on)
  let voice = { micId: '', speakerId: '' };
  const keepVoice = (st) => { if (st) { voice = { micId: st.micId, speakerId: st.speakerId }; for (const p of peers.values()) if (p.audioEl) useSpeaker(p.audioEl, voice.speakerId); } };
  rdpez.invoke('state').then(keepVoice);
  rdpez.on('state', keepVoice);

  window.rdpezTest = { audio: async () => { const r = []; for (const p of peers.values()) r.push(await audioFlow(p.pc)); return r; } };
  const sendDc = (p, m) => { if (p.dc && p.dc.readyState === 'open') p.dc.send(JSON.stringify(m)); };

  rdpez.on('incoming', async (sid) => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const p = { sid, pc, dc: null, ok: false, stream: null, screenId: null, quality: 'balanced', audioEl: null };
    peers.set(sid, p);
    p.dc = pc.createDataChannel('rdpez', { ordered: true });
    p.video = pc.addTransceiver('video', { direction: 'sendonly' });
    p.audio = pc.addTransceiver('audio', { direction: 'sendrecv' });
    if (mic) p.audio.sender.replaceTrack(mic);

    pc.ontrack = (e) => {
      if (e.track.kind !== 'audio') return;
      const a = document.createElement('audio');
      a.autoplay = true; a.srcObject = new MediaStream([e.track]);
      useSpeaker(a, voice.speakerId);
      document.getElementById('audioSink').append(a);
      a.play().catch(() => {});
      p.audioEl = a;
    };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) close(sid); };
    p.dc.onmessage = (ev) => { let m; try { m = JSON.parse(ev.data); } catch { return; } onMsg(p, m); };
    p.dc.onclose = () => close(sid);
    p.giveUp = setTimeout(() => { if (!p.ok) close(sid); }, 120000);   // never got in

    await pc.setLocalDescription(await pc.createOffer());
    await gatherDone(pc);
    rdpez.send('signal-out', sid, { sdp: pc.localDescription.toJSON() });
  });

  rdpez.on('signal-in', async (sid, d) => {
    const p = peers.get(sid);
    if (p && d.sdp && p.pc.signalingState === 'have-local-offer') {
      try { await p.pc.setRemoteDescription(d.sdp); } catch (e) { console.error(e); close(sid); }
    }
  });

  async function onMsg(p, m) {
    switch (m.t) {
      case 'hello': {
        if (p.ok) return;
        const ip = await remoteAddress(p.pc);
        const r = await rdpez.invoke('hello', p.sid, { name: m.name, ip });
        if (!r.ok) {
          sendDc(p, { t: 'auth', reason: r.reason });
          setTimeout(() => close(p.sid), 1500);
          return;
        }
        p.ok = true; clearTimeout(p.giveUp);
        const screens = await rdpez.invoke('screens');
        await useScreen(p, screens[0] && screens[0].id);
        sendDc(p, { t: 'ready', control: r.control, hostName: r.hostName, screens, screen: p.screenId, mic: !!mic });
        return;
      }
      case 'm': case 'b': case 'w': case 'k': case 'txt':
        if (p.ok) rdpez.send('input', p.sid, m);
        return;
      case 'screen':
        if (p.ok && typeof m.id === 'string') { await useScreen(p, m.id); sendDc(p, { t: 'screens', screens: await rdpez.invoke('screens'), screen: p.screenId }); }
        return;
      case 'q':
        if (p.ok && QUALITY[m.q]) { p.quality = m.q; applyQuality(p); }
        return;
      case 'chat':
        if (p.ok && typeof m.s === 'string') rdpez.send('chat-in', p.sid, m.s.slice(0, 2000));
        return;
      case 'mic':
        if (p.ok) rdpez.send('peer-mic', p.sid, !!m.on);
        return;
    }
  }

  async function useScreen(p, id) {
    if (!id || id === p.screenId) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { mandatory: { chromeMediaSource: 'desktop', chromeMediaSourceId: id, maxWidth: 3840, maxHeight: 2160, maxFrameRate: 30 } },
    });
    const track = stream.getVideoTracks()[0];
    await p.video.sender.replaceTrack(track);
    if (p.stream) p.stream.getTracks().forEach((t) => t.stop());
    p.stream = stream; p.screenId = id;
    await rdpez.invoke('use-screen', p.sid, id);
    applyQuality(p);
  }
  async function applyQuality(p) {
    const q = QUALITY[p.quality];
    const track = p.video.sender.track;
    if (track) track.contentHint = q.hint;
    const params = p.video.sender.getParameters();
    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
    Object.assign(params.encodings[0], { maxBitrate: q.maxBitrate, maxFramerate: q.maxFramerate, scaleResolutionDownBy: q.scale });
    params.degradationPreference = q.hint === 'detail' ? 'maintain-resolution' : 'balanced';
    try { await p.video.sender.setParameters(params); } catch (e) { console.warn('quality', e.message); }
  }

  function close(sid) {
    const p = peers.get(sid);
    if (!p) return;
    peers.delete(sid);
    clearTimeout(p.giveUp);
    if (p.stream) p.stream.getTracks().forEach((t) => t.stop());
    if (p.audioEl) p.audioEl.remove();
    try { p.dc && p.dc.close(); } catch {}
    try { p.pc.close(); } catch {}
    rdpez.invoke('ended', sid);
  }

  rdpez.on('kick', (sid) => { const p = peers.get(sid); if (p) { sendDc(p, { t: 'end', reason: 'host' }); setTimeout(() => close(sid), 300); } });
  rdpez.on('control', (sid, on) => { const p = peers.get(sid); if (p) sendDc(p, { t: 'control', on }); });
  rdpez.on('chat-out', (text) => { for (const p of peers.values()) if (p.ok) sendDc(p, { t: 'chat', s: text }); });
  rdpez.on('mic', async (on) => {
    if (on && !mic) {
      try {
        const s = await openMic(voice.micId);
        mic = s.getAudioTracks()[0];
      } catch (e) { console.warn('no microphone', e.message); rdpez.send('mic-state', false); return; }
    } else if (!on && mic) { mic.stop(); mic = null; }
    for (const p of peers.values()) { p.audio.sender.replaceTrack(mic); if (p.ok) sendDc(p, { t: 'mic', on: !!mic }); }
    rdpez.send('mic-state', !!mic);
  });

  // voice levels for the bar (the other person talking / this PC's mic)
  setInterval(async () => {
    const lv = { mine: 0, peers: {} };
    for (const p of peers.values()) {
      if (!p.ok) continue;
      const f = await audioFlow(p.pc);
      lv.peers[p.sid] = f.inLevel; lv.mine = Math.max(lv.mine, mic ? f.outLevel : 0);
    }
    if (Object.keys(lv.peers).length) rdpez.send('levels', lv);
  }, 300);
})();
