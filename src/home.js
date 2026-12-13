'use strict';
// Home window: this PC's code, security settings, and the "Remote control" box.
(() => {
  const $ = (id) => document.getElementById(id);
  let st = null;
  const ACCESS = { ask: 'Ask me every time', both: 'Password, or ask me', password: 'Password only' };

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
    $('accessText').textContent = ACCESS[s.access] + (s.access !== 'ask' && !s.hasPassword ? ' (no password set yet)' : '');
    $('allowControl').checked = s.allowControl;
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
  $('pwForm').onsubmit = async (e) => {
    e.preventDefault();
    const r = await save({ password: $('pw').value });
    $('pwMsg').className = 'msg' + (r.error ? '' : ' good');
    $('pwMsg').textContent = r.error || 'Password saved.';
    if (!r.error) $('pw').value = '';
  };
  $('pwClear').onclick = async () => { await save({ password: null }); $('pwMsg').className = 'msg good'; $('pwMsg').textContent = 'Password removed.'; };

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
