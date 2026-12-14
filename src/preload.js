'use strict';
// The only bridge between RDPez's pages and the main process. Pages get no Node access.
// main.js checks which window each call comes from, so a page can only use its own calls.
const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = ['state', 'settings', 'connect', 'copy', 'screens', 'hello', 'use-screen', 'ended', 'kick', 'set-control',
  'ask-info', 'viewer-info'];
const SEND = ['signal-out', 'input', 'chat-in', 'peer-mic', 'mic-state', 'bar-end', 'bar-control', 'bar-mic', 'bar-open',
  'chat-send', 'chat-size', 'ask-answer', 'viewer-signal', 'viewer-title', 'viewer-fullscreen', 'levels'];
const ON = ['state', 'sessions', 'relays', 'incoming', 'signal-in', 'kick', 'control', 'mic', 'chat', 'chat-out', 'failed', 'levels'];

contextBridge.exposeInMainWorld('rdpez', {
  invoke: (ch, ...a) => INVOKE.includes(ch) ? ipcRenderer.invoke(ch, ...a) : Promise.reject(new Error('no ' + ch)),
  send: (ch, ...a) => { if (SEND.includes(ch)) ipcRenderer.send(ch, ...a); },
  on: (ch, fn) => { if (ON.includes(ch)) ipcRenderer.on(ch, (_e, ...a) => fn(...a)); },
});
