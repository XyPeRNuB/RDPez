'use strict';
// Home window: this PC's code, security settings, and the "Remote control" box.
(() => {
  const $ = (id) => document.getElementById(id);
  let st = null;
  const ACCESS = { ask: 'Ask me every time', both: 'PIN, or ask me', password: 'PIN only' };

  // pages
  function go(page) {
    for (const b of document.querySelectorAll('.nav')) b.classList.toggle('active', b.dataset.page === page);
    for (const p of document.querySelectorAll('.page')) p.hidden = p.id !== 'page-' + page;
  }
  for (const b of document.querySelectorAll('.nav')) b.onclick = () => go(b.dataset.page);
  $('accessLine').onclick = () => go('security');

  function renderCode(code) {
    const el = $('myCode');
    if (el.dataset.code === code) return;
    el.dataset.code = code; el.textContent = '';
    code.split('-').forEach((part, i) => {
      if (i) { const s = document.createElement('span'); s.className = 'sep'; s.setAttribute('aria-hidden', 'true'); s.textContent = '-'; el.append(s); }
      const t = document.createElement('span'); t.className = 'tile'; t.textContent = part; el.append(t);
    });
  }

  function render(s) {
    st = s;
    renderCode(s.code);
    for (const r of document.querySelectorAll('input[name=access]')) r.checked = r.value === s.access;
    $('accessText').textContent = ACCESS[s.access] + (s.access !== 'ask' && !s.hasPassword ? ' (no PIN set yet)' : '');
    $('allowControl').checked = s.allowControl;
    renderPanic(s);
    $('autostart').checked = s.autostart;
    if (document.activeElement !== $('myName')) $('myName').value = s.name;
    $('pwState').textContent = s.hasPassword ? 'Set. Type a new one to change it.' : 'Not set';
    $('pwClear').hidden = !s.hasPassword;
    relays(s.relays, s.relayTotal);
    $('ver').textContent = `Version ${s.version}` + (s.input === 'none' ? ' · mouse and keyboard control works on Windows' : '');
    const ul = $('recent'); ul.textContent = '';
    $('recentWrap').hidden = !s.recent.length;
    for (const c of s.recent) {
      const li = document.createElement('li');
      const av = document.createElement('span'); av.className = 'avatar'; av.innerHTML = '<i data-icon="monitor"></i>';
      const b = document.createElement('b'); b.textContent = c;
      const go = document.createElement('button'); go.textContent = 'Connect'; go.onclick = () => connect(c);
      const x = document.createElement('button'); x.className = 'ghost x'; x.title = 'Forget'; x.setAttribute('aria-label', 'Forget ' + c);
      x.innerHTML = '<i data-icon="x"></i>'; x.onclick = () => save({ forget: c });
      li.append(av, b, go, x); ul.append(li);
    }
    paintIcons(ul);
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

  rdpez.invoke('state').then(render);
  rdpez.on('state', render);
  rdpez.on('relays', (n) => relays(n));

  $('copyBtn').onclick = () => {
    rdpez.invoke('copy', st.code);
    const sp = $('copyBtn').querySelector('span'); sp.textContent = 'Copied!'; icon($('copyBtn').querySelector('i'), 'check');
    setTimeout(() => { sp.textContent = 'Copy code'; icon($('copyBtn').querySelector('i'), 'copy'); }, 1500);
  };
  $('newCodeBtn').onclick = () => { if (confirm('Make a new code?\n\nThe old code stops working and anyone connected is disconnected.')) save({ newCode: true }); };
  for (const r of document.querySelectorAll('input[name=access]')) r.onchange = () => save({ access: r.value });
  $('allowControl').onchange = (e) => save({ allowControl: e.target.checked });
  $('autostart').onchange = (e) => save({ autostart: e.target.checked });
  $('myName').onchange = (e) => save({ name: e.target.value });
  $('pw').addEventListener('input', () => { $('pw').value = $('pw').value.replace(/\D/g, '').slice(0, 12); });
  $('pwForm').onsubmit = async (e) => {
    e.preventDefault();
    const r = await save({ password: $('pw').value });
    $('pwMsg').className = 'msg' + (r.error ? '' : ' good');
    $('pwMsg').textContent = r.error || 'PIN saved.';
    if (!r.error) $('pw').value = '';
  };
  $('pwClear').onclick = async () => { await save({ password: null }); $('pwMsg').className = 'msg good'; $('pwMsg').textContent = 'PIN removed.'; };

  const codeIn = $('theirCode');
  codeIn.addEventListener('input', () => {
    const c = codeIn.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 9);
    codeIn.value = c.replace(/(.{3})(?=.)/g, '$1-');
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
