'use strict';
// Home window: this PC's one-time code, settings, and the "Remote control" box.
(() => {
  const $ = (id) => document.getElementById(id);
  let st = null;

  // pages
  function go(page) {
    for (const b of document.querySelectorAll('.nav')) b.classList.toggle('active', b.dataset.page === page);
    for (const p of document.querySelectorAll('.page')) p.hidden = p.id !== 'page-' + page;
  }
  for (const b of document.querySelectorAll('.nav')) b.onclick = () => go(b.dataset.page);

  function renderCode(code) {
    const el = $('myCode');
    if (el.dataset.code === code) return;
    el.dataset.code = code; el.textContent = '';
    code.split('-').forEach((part, i) => {
      if (i) { const d = document.createElement('span'); d.className = 'dash'; d.textContent = '-'; el.append(d); }
      const g = document.createElement('span'); g.className = 'grp'; g.textContent = part; el.append(g);
    });
    el.classList.remove('fresh'); void el.offsetWidth; el.classList.add('fresh');
  }

  function render(s) {
    st = s;
    renderCode(s.code);
    $('allowControl').checked = s.allowControl;
    renderPanic(s);
    $('autostart').checked = s.autostart;
    if (document.activeElement !== $('myName')) $('myName').value = s.name;
    relays(s.relays, s.relayTotal);
    $('ver').textContent = `Version ${s.version}` + (s.input === 'none' ? ' · mouse and keyboard control works on Windows' : '');
  }
  function relays(n, total) {
    if (total) relays.total = total;
    $('netDot').className = 'dot ' + (n ? 'ok' : 'bad');
    $('netText').textContent = n ? 'Ready to connect' : 'Offline · no internet?';
    $('net').title = n ? `Reaching ${n} of ${relays.total || 5} public relays (used only to find each other)` : 'Cannot reach the public relays';
  }
  async function save(ch) {
    const r = await rdpez.invoke('settings', ch);
    if (r.state) render(r.state);
    return r;
  }

  // ---- emergency end key ----
  const MODKEY = { ControlLeft: 'Control', ControlRight: 'Control', AltLeft: 'Alt', AltRight: 'Alt', ShiftLeft: 'Shift', ShiftRight: 'Shift', MetaLeft: 'Super', MetaRight: 'Super' };
  const NAMED = { Escape: 'Escape', End: 'End', Home: 'Home', Insert: 'Insert', Delete: 'Delete', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Space: 'Space', Tab: 'Tab', Backspace: 'Backspace',
    Enter: 'Return', Pause: 'Pause', PrintScreen: 'PrintScreen', ScrollLock: 'Scrolllock', Backquote: '`', Minus: '-', Equal: '=',
    BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/',
    NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec' };
  function accKey(code) {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
    if (/^Numpad\d$/.test(code)) return 'num' + code.slice(6);
    return NAMED[code] || null;
  }
  const LABEL = { Control: 'Ctrl', Super: 'Win', Return: 'Enter', Escape: 'Esc' };
  function showKeys(parts, extra) {
    const el = $('panicKeys'); el.textContent = '';
    parts.forEach((p, i) => {
      if (i) { const s = document.createElement('span'); s.className = 'plus'; s.textContent = '+'; el.append(s); }
      const k = document.createElement('kbd'); k.textContent = LABEL[p] || p; el.append(k);
    });
    if (extra) { const h = document.createElement('span'); h.className = 'hint'; h.textContent = extra; el.append(h); }
  }
  let recording = false;
  function renderPanic(s) {
    $('panicOn').checked = s.panicOn;
    $('panicCard').classList.toggle('off', !s.panicOn);
    $('panicCard').classList.toggle('locked', !!s.connected);
    if (!recording) showKeys(s.panicKey.split('+'));
    if (s.connected) { $('panicMsg').className = 'msg'; $('panicMsg').textContent = 'Locked while someone is connected, so they can\'t switch it off.'; }
    else if ($('panicMsg').textContent.startsWith('Locked')) $('panicMsg').textContent = '';
  }
  function stopRec() { recording = false; $('panicKeys').classList.remove('rec'); $('panicChange').textContent = 'Change'; if (st) renderPanic(st); }
  $('panicChange').onclick = () => {
    if (recording) return stopRec();
    recording = true; $('panicMsg').textContent = '';
    $('panicKeys').classList.add('rec'); $('panicChange').textContent = 'Cancel';
    showKeys([], 'Press Ctrl, Alt, Shift or Win plus one more key…');
  };
  $('panicOn').onchange = async (e) => { const r = await save({ panicOn: e.target.checked }); if (r.error) { $('panicMsg').className = 'msg'; $('panicMsg').textContent = r.error; } };
  window.addEventListener('keydown', async (e) => {
    if (!recording) return;
    e.preventDefault(); e.stopPropagation();
    const mods = [];
    if (e.ctrlKey) mods.push('Control');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Super');
    if (MODKEY[e.code]) { showKeys(mods, '+ …'); return; }
    if (e.code === 'Escape' && !mods.length) return stopRec();
    const key = accKey(e.code);
    if (!key) { showKeys(mods, 'That key can\'t be used. Try another.'); return; }
    if (!mods.length) { showKeys([key], 'Hold Ctrl, Alt, Shift or Win with it.'); return; }
    const acc = [...mods, key].join('+');
    recording = false;
    const r = await save({ panicKey: acc });
    $('panicKeys').classList.remove('rec'); $('panicChange').textContent = 'Change';
    $('panicMsg').className = 'msg' + (r.error ? '' : ' good');
    $('panicMsg').textContent = r.error || 'Saved. Press it during a session to end it right away.';
    if (r.state) renderPanic(r.state);
  }, true);

  // ---- voice: choose mic and speaker, live mic meter, test sound ----
  let meter = null;
  async function listDevices() {
    const devs = await navigator.mediaDevices.enumerateDevices();
    const fill = (sel, kind, chosen) => {
      sel.textContent = '';
      const d = document.createElement('option'); d.value = ''; d.textContent = 'Windows default'; sel.append(d);
      for (const x of devs.filter((x) => x.kind === kind && x.deviceId !== 'default' && x.deviceId !== 'communications')) {
        const o = document.createElement('option'); o.value = x.deviceId; o.textContent = x.label || (kind === 'audioinput' ? 'Microphone' : 'Speaker'); sel.append(o);
      }
      sel.value = [...sel.options].some((o) => o.value === chosen) ? chosen : '';
    };
    fill($('micSel'), 'audioinput', st ? st.micId : '');
    fill($('spkSel'), 'audiooutput', st ? st.speakerId : '');
  }
  async function startMeter() {
    stopMeter();
    if (st && st.connected) { $('voiceMsg').className = 'msg muted'; $('voiceMsg').textContent = 'The test meter is off while someone is connected.'; return; }
    try {
      const stream = await openMic($('micSel').value);
      const ctx = new AudioContext();
      const an = ctx.createAnalyser(); an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Float32Array(an.fftSize);
      meter = { stream, ctx, timer: setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v));
        $('micMeter').style.width = Math.min(100, peak * 160) + '%';
      }, 60) };
      $('voiceMsg').textContent = '';
      await listDevices();   // names appear once the mic is allowed
    } catch (e) {
      $('voiceMsg').className = 'msg';
      $('voiceMsg').textContent = 'No microphone. In Windows Settings → Privacy → Microphone, turn on "Let desktop apps access your microphone".';
    }
  }
  function stopMeter() {
    if (!meter) return;
    clearInterval(meter.timer); meter.stream.getTracks().forEach((t) => t.stop()); meter.ctx.close();
    meter = null; $('micMeter').style.width = '0';
  }
  $('micSel').onchange = async () => { await save({ micId: $('micSel').value }); startMeter(); };
  $('spkSel').onchange = () => save({ speakerId: $('spkSel').value });
  $('testSound').onclick = async () => {
    const ctx = new AudioContext();
    if ($('spkSel').value && ctx.setSinkId) await ctx.setSinkId($('spkSel').value).catch(() => {});
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 660; g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.7);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.75);
    o.onended = () => ctx.close();
  };
  navigator.mediaDevices.addEventListener('devicechange', listDevices);
  for (const b of document.querySelectorAll('.nav')) b.addEventListener('click', () => { if (b.dataset.page === 'security') startMeter(); else stopMeter(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stopMeter(); else if (!$('page-security').hidden) startMeter(); });

  rdpez.invoke('state').then(render);
  rdpez.on('state', render);
  rdpez.on('relays', (n) => relays(n));

  $('copyBtn').onclick = () => {
    rdpez.invoke('copy', st.code);
    const sp = $('copyBtn').querySelector('span'); sp.textContent = 'Copied!'; icon($('copyBtn').querySelector('i'), 'check');
    setTimeout(() => { sp.textContent = 'Copy code'; icon($('copyBtn').querySelector('i'), 'copy'); }, 1500);
  };
  $('newCodeBtn').onclick = () => { if (!st.connected || confirm('Make a new code?\n\nThe person connected now will be disconnected.')) save({ newCode: true }); };
  $('allowControl').onchange = (e) => save({ allowControl: e.target.checked });
  $('autostart').onchange = (e) => save({ autostart: e.target.checked });
  $('myName').onchange = (e) => save({ name: e.target.value });

  const codeIn = $('theirCode');
  codeIn.addEventListener('input', () => {
    const c = codeIn.value.toLowerCase().replace(/[^0-9a-z]/g, '').slice(0, 16);
    codeIn.value = c.replace(/(.{4})(?=.)/g, '$1-');
    $('connectMsg').textContent = '';
  });
  async function connect(code) {
    $('connectMsg').textContent = '';
    const r = await rdpez.invoke('connect', code);
    if (r.error) $('connectMsg').textContent = r.error; else codeIn.value = '';
  }
  $('connectForm').onsubmit = (e) => { e.preventDefault(); connect(codeIn.value); };

  rdpez.on('sessions', (list) => {
    $('activeWrap').hidden = !list.length;
    const ul = $('active'); ul.textContent = '';
    for (const s of list) {
      const li = document.createElement('li');
      const av = document.createElement('span'); av.className = 'avatar'; av.textContent = (s.name || '?')[0].toUpperCase();
      const n = document.createElement('span');
      n.textContent = `${s.name} · ${s.control ? 'controlling' : 'watching'}${s.ip ? ' · ' + s.ip : ''}`;
      const b = document.createElement('button'); b.className = 'danger'; b.textContent = 'Disconnect';
      b.onclick = () => rdpez.invoke('kick', s.sid);
      li.append(av, n, b); ul.append(li);
    }
    if (list.length) go('home');
  });
})();
