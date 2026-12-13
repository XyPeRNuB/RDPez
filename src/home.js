'use strict';
// Home window: this PC's code and settings, and the "Remote control" box.
(() => {
  const $ = (id) => document.getElementById(id);
  let st = null;

  function render(s) {
    st = s;
    $('myCode').textContent = s.code;
    for (const r of document.querySelectorAll('input[name=access]')) r.checked = r.value === s.access;
    $('allowControl').checked = s.allowControl;
    $('autostart').checked = s.autostart;
    if (document.activeElement !== $('myName')) $('myName').value = s.name;
    $('pw').placeholder = s.hasPassword ? 'Change password' : 'Set a password (8+ characters)';
    $('pwClear').hidden = !s.hasPassword;
    relays(s.relays, s.relayTotal);
    $('foot').textContent = `RDPez ${s.version}` + (s.input === 'none' ? ' · control only works on Windows' : '');
    const ul = $('recent'); ul.textContent = '';
    $('recentWrap').hidden = !s.recent.length;
    for (const c of s.recent) {
      const li = document.createElement('li');
      const b = document.createElement('b'); b.className = 'grow'; b.textContent = c;
      const go = document.createElement('button'); go.textContent = 'Connect'; go.onclick = () => connect(c);
      const x = document.createElement('button'); x.className = 'ghost'; x.textContent = '✕'; x.title = 'Forget';
      x.onclick = () => save({ forget: c });
      li.append(b, go, x); ul.append(li);
    }
  }
  function relays(n, total) {
    if (total) relays.total = total;
    $('netDot').className = 'dot ' + (n ? 'ok' : 'bad');
    $('netText').textContent = n ? `Ready · ${n}/${relays.total || 5} relays` : 'Offline · cannot reach the relays';
  }
  async function save(ch) {
    const r = await rdpez.invoke('settings', ch);
    if (r.state) render(r.state);
    return r;
  }

  rdpez.invoke('state').then(render);
  rdpez.on('state', render);
  rdpez.on('relays', (n) => relays(n));

  $('copyBtn').onclick = () => { rdpez.invoke('copy', st.code); $('copyBtn').textContent = 'Copied!'; setTimeout(() => { $('copyBtn').textContent = 'Copy code'; }, 1500); };
  $('newCodeBtn').onclick = () => { if (confirm('Make a new code? The old one stops working and anyone connected is disconnected.')) save({ newCode: true }); };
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
      const n = document.createElement('span'); n.className = 'grow';
      n.textContent = `${s.name}${s.control ? ' · controlling' : ' · watching'}${s.ip ? ' · ' + s.ip : ''}`;
      const b = document.createElement('button'); b.className = 'danger'; b.textContent = 'Disconnect';
      b.onclick = () => rdpez.invoke('kick', s.sid);
      li.append(n, b); ul.append(li);
    }
  });
})();
