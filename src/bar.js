'use strict';
// The always-visible "connected" bar on the controlled PC.
(() => {
  const $ = (id) => document.getElementById(id);
  let st = { sessions: [], mic: false, allowControl: true };
  rdpez.on('state', (s) => { st = s; render(); });
  function render() {
    const list = st.sessions;
    if (!list.length) return;
    const names = list.map((s) => s.name).join(', ');
    const anyCtl = list.some((s) => s.control);
    $('what').textContent = `${names} ${anyCtl ? (list.length > 1 ? 'are' : 'is') + ' controlling this PC' : (list.length > 1 ? 'are' : 'is') + ' watching your screen'}`;
    $('panicHint').hidden = !st.panic; $('panicHint').textContent = st.panic;
    $('av').textContent = (list[0].name || '?')[0].toUpperCase();
    $('ctlBtn').querySelector('span').textContent = anyCtl ? 'Control on' : 'View only';
    icon($('ctlBtn').querySelector('i'), anyCtl ? 'mouse-pointer-2' : 'eye');
    $('ctlBtn').classList.toggle('on', anyCtl);
    $('ctlBtn').classList.toggle('warn', !anyCtl);
    $('ctlBtn').disabled = !st.allowControl;
    $('micBtn').classList.toggle('on', st.mic);
    icon($('micBtn').querySelector('i'), st.mic ? 'mic' : 'mic-off');
    $('micBtn').querySelector('span').textContent = st.mic ? 'Mic on' : 'Mic';
    tick();
  }
  function tick() {
    const since = Math.min(...st.sessions.map((s) => s.since || Date.now()));
    const sec = Math.max(0, Math.floor((Date.now() - since) / 1000));
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    $('timeTxt').textContent = (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
  }
  setInterval(() => { if (st.sessions.length) tick(); }, 1000);
  $('endBtn').onclick = () => rdpez.send('bar-end');
  $('micBtn').onclick = () => rdpez.send('bar-mic', !st.mic);
  $('ctlBtn').onclick = () => { const on = !st.sessions.some((s) => s.control); for (const s of st.sessions) rdpez.send('bar-control', s.sid, on); };
  $('what').ondblclick = () => rdpez.send('bar-open');
  rdpez.on('levels', (lv) => {
    const talking = Object.values(lv.peers || {}).some((v) => v > 0.02);
    $('av').classList.toggle('talking', talking);
    $('micBtn').style.setProperty('--lvl', st.mic ? Math.min(1, (lv.mine || 0) * 4).toFixed(2) : 0);
  });
})();
