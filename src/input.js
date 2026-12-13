'use strict';
// Turns validated viewer events into real input. Keeps track of what each session is
// holding down so it can all be let go when the session ends or control is turned off.

const fs = require('fs');
const { screen } = require('electron');
const { KEYS } = require('./keymap');

function loadBackend() {
  if (process.platform === 'win32') return require('./input-win');
  // Other systems: no injection. RDPEZ_INPUT_LOG lets tests see what would have been sent.
  const log = process.env.RDPEZ_INPUT_LOG;
  const w = (o) => { if (log) fs.appendFileSync(log, JSON.stringify(o) + '\n'); };
  return {
    name: log ? 'log' : 'none',
    moveAbs: (x, y) => w({ move: [x, y] }),
    button: (b, d) => w({ button: b, down: d }),
    wheel: (dy, dx) => w({ wheel: [dy, dx] }),
    key: (c, d) => { w({ key: c, down: d }); return !!KEYS[c]; },
    text: (s) => w({ text: s }),
  };
}
const backend = loadBackend();

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const unit = (v) => finite(v) && v >= 0 && v <= 1;

class InputSession {
  constructor() { this.keys = new Set(); this.buttons = new Set(); this.wy = 0; this.wx = 0; }

  // display: an Electron Display the viewer is looking at
  handle(ev, display) {
    if (!ev || typeof ev !== 'object') return;
    switch (ev.t) {
      case 'm': if (unit(ev.x) && unit(ev.y)) this.move(ev.x, ev.y, display); break;
      case 'b': {
        const b = ev.b | 0;
        if (b < 0 || b > 4) return;
        if (unit(ev.x) && unit(ev.y)) this.move(ev.x, ev.y, display);
        if (ev.d === true && !this.buttons.has(b)) { this.buttons.add(b); backend.button(b, true); }
        else if (ev.d === false && this.buttons.delete(b)) backend.button(b, false);
        break;
      }
      case 'w': {
        // browser pixels -> Windows wheel units (about 100 px per notch -> 120)
        if (!finite(ev.dy) || !finite(ev.dx)) return;
        this.wy += -Math.max(-5000, Math.min(5000, ev.dy)) * 1.2;
        this.wx += Math.max(-5000, Math.min(5000, ev.dx)) * 1.2;
        const y = Math.trunc(this.wy), x = Math.trunc(this.wx);
        if (y || x) { this.wy -= y; this.wx -= x; backend.wheel(y, x); }
        break;
      }
      case 'k': {
        if (typeof ev.c !== 'string' || !KEYS[ev.c]) return;
        if (ev.d === true) { this.keys.add(ev.c); backend.key(ev.c, true); }
        else if (ev.d === false && this.keys.delete(ev.c)) backend.key(ev.c, false);
        break;
      }
      case 'txt':
        if (typeof ev.s === 'string' && ev.s.length <= 500) backend.text(ev.s);
        break;
    }
  }

  move(nx, ny, display) {
    let b = display.bounds;
    if (process.platform === 'win32') b = screen.dipToScreenRect(null, b);   // physical pixels
    const x = b.x + Math.min(b.width - 1, Math.round(nx * b.width));
    const y = b.y + Math.min(b.height - 1, Math.round(ny * b.height));
    backend.moveAbs(x, y);
  }

  releaseAll() {
    for (const k of this.keys) backend.key(k, false);
    for (const b of this.buttons) backend.button(b, false);
    this.keys.clear(); this.buttons.clear();
  }
}

module.exports = { InputSession, backendName: backend.name };
