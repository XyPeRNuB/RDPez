'use strict';
// Chat popup at the bottom right of the controlled PC. It shows in the shared picture too.
(() => {
  const $ = (id) => document.getElementById(id);
  let small = false;
  rdpez.on('state', (s) => {
    $('with').textContent = 'with ' + s.sessions.map((x) => x.name).join(', ');
    if (s.sessions[0]) $('av').textContent = (s.sessions[0].name || '?')[0].toUpperCase();
  });
  rdpez.on('chat', (m) => {
    const li = document.createElement('li'); if (m.me) li.className = 'me';
    const t = document.createElement('small');
    t.textContent = (m.me ? 'You' : m.from) + ' · ' + new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    li.append(t, document.createTextNode(m.text));
    $('msgs').append(li); $('msgs').scrollTop = 1e9;
    if (!m.me && small) $('unread').hidden = false;
  });
  const sys = document.createElement('li'); sys.className = 'sys';
  sys.textContent = 'Chat with the person connected. They see this box on your screen too.';
  $('msgs').append(sys);
  $('form').onsubmit = (e) => { e.preventDefault(); const v = $('in').value.trim(); if (v) { rdpez.send('chat-send', v); $('in').value = ''; } };
  function size(s) { small = s; $('box').hidden = s; $('openBtn').hidden = !s; if (!s) $('unread').hidden = true; rdpez.send('chat-size', s); }
  $('minBtn').onclick = () => size(true);
  $('openBtn').onclick = () => size(false);
})();
