'use strict';
// "Someone wants to connect" prompt.
(() => {
  const $ = (id) => document.getElementById(id);
  rdpez.invoke('ask-info').then((i) => {
    if (!i) return;
    $('name').textContent = i.name || 'Someone';
    $('av').textContent = (i.name || '?')[0].toUpperCase();
    $('ip').textContent = i.ip ? 'From address ' + i.ip : '';
    if (!i.allowControl) { $('allow').hidden = true; $('detail').textContent = 'They will see your screen (control is turned off in settings).'; }
    else $('detail').textContent = 'With "Allow control" they can use your mouse and keyboard.';
  });
  for (const a of ['allow', 'view', 'deny']) $(a).onclick = () => rdpez.send('ask-answer', a);
  let left = 30;
  setInterval(() => { left = Math.max(0, left - 1); $('left').textContent = left; }, 1000);
  $('view').focus();   // Enter on a surprise prompt should not hand over control
})();
