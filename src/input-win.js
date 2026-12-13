'use strict';
// Windows mouse/keyboard injection through user32 SendInput (koffi FFI, no compiler needed).
// Keys are sent as scan codes, so they mean the same physical key as KeyboardEvent.code
// in the viewer, whatever keyboard layout either side uses.

const koffi = require('koffi');
const { KEYS } = require('./keymap');

const MOUSEINPUT = koffi.struct('MOUSEINPUT', {
  dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t',
});
const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
  wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr_t',
});
const HARDWAREINPUT = koffi.struct('HARDWAREINPUT', { uMsg: 'uint32', wParamL: 'uint16', wParamH: 'uint16' });
const INPUT = koffi.struct('INPUT', {
  type: 'uint32',
  u: koffi.union('INPUT_UNION', { mi: MOUSEINPUT, ki: KEYBDINPUT, hi: HARDWAREINPUT }),
});
const expected = process.arch === 'ia32' ? 28 : 40;
if (koffi.sizeof(INPUT) !== expected) throw new Error(`INPUT is ${koffi.sizeof(INPUT)} bytes, expected ${expected}`);

const user32 = process.platform === 'win32' ? koffi.load('user32.dll') : null;
const SendInput = user32 && user32.func('__stdcall', 'SendInput', 'uint32', ['uint32', koffi.pointer(INPUT), 'int']);
const GetSystemMetrics = user32 && user32.func('__stdcall', 'GetSystemMetrics', 'int', ['int']);

const INPUT_MOUSE = 0, INPUT_KEYBOARD = 1;
const MOUSEEVENTF = { MOVE: 0x1, LEFTDOWN: 0x2, LEFTUP: 0x4, RIGHTDOWN: 0x8, RIGHTUP: 0x10, MIDDLEDOWN: 0x20, MIDDLEUP: 0x40,
  XDOWN: 0x80, XUP: 0x100, WHEEL: 0x800, HWHEEL: 0x1000, VIRTUALDESK: 0x4000, ABSOLUTE: 0x8000 };
const KEYEVENTF = { EXTENDEDKEY: 0x1, KEYUP: 0x2, UNICODE: 0x4, SCANCODE: 0x8 };
const SIZE = koffi.sizeof(INPUT);

function sendMouse(dx, dy, mouseData, flags) {
  SendInput(1, [{ type: INPUT_MOUSE, u: { mi: { dx, dy, mouseData: mouseData >>> 0, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }], SIZE);
}
function sendKey(vk, scan, flags) {
  SendInput(1, [{ type: INPUT_KEYBOARD, u: { ki: { wVk: vk, wScan: scan, dwFlags: flags, time: 0, dwExtraInfo: 0 } } }], SIZE);
}

// Absolute position on the whole virtual desktop (all monitors), physical pixels.
function moveAbs(px, py) {
  const vx = GetSystemMetrics(76), vy = GetSystemMetrics(77);   // SM_XVIRTUALSCREEN, SM_YVIRTUALSCREEN
  const vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);   // SM_CXVIRTUALSCREEN, SM_CYVIRTUALSCREEN
  const nx = Math.round(((px - vx) * 65535) / Math.max(1, vw - 1));
  const ny = Math.round(((py - vy) * 65535) / Math.max(1, vh - 1));
  sendMouse(nx, ny, 0, MOUSEEVENTF.MOVE | MOUSEEVENTF.ABSOLUTE | MOUSEEVENTF.VIRTUALDESK);
}

const BUTTONS = {
  0: [MOUSEEVENTF.LEFTDOWN, MOUSEEVENTF.LEFTUP, 0],
  1: [MOUSEEVENTF.MIDDLEDOWN, MOUSEEVENTF.MIDDLEUP, 0],
  2: [MOUSEEVENTF.RIGHTDOWN, MOUSEEVENTF.RIGHTUP, 0],
  3: [MOUSEEVENTF.XDOWN, MOUSEEVENTF.XUP, 1],   // back
  4: [MOUSEEVENTF.XDOWN, MOUSEEVENTF.XUP, 2],   // forward
};
function button(b, down) {
  const e = BUTTONS[b]; if (!e) return;
  sendMouse(0, 0, e[2], down ? e[0] : e[1]);
}
function wheel(dy, dx) {   // in Windows wheel units (120 = one notch, positive = up / right)
  if (dy) sendMouse(0, 0, dy | 0, MOUSEEVENTF.WHEEL);
  if (dx) sendMouse(0, 0, dx | 0, MOUSEEVENTF.HWHEEL);
}
function key(code, down) {
  const k = KEYS[code]; if (!k) return false;
  if (k.vk) sendKey(k.vk, 0, (k.ext ? KEYEVENTF.EXTENDEDKEY : 0) | (down ? 0 : KEYEVENTF.KEYUP));
  else sendKey(0, k.sc, KEYEVENTF.SCANCODE | (k.ext ? KEYEVENTF.EXTENDEDKEY : 0) | (down ? 0 : KEYEVENTF.KEYUP));
  return true;
}
function text(s) {
  for (const ch of String(s)) {
    if (ch === '\n' || ch === '\r') { key('Enter', true); key('Enter', false); continue; }
    if (ch === '\t') { key('Tab', true); key('Tab', false); continue; }
    for (let i = 0; i < ch.length; i++) {        // UTF-16 units (emoji come as surrogate pairs)
      const u = ch.charCodeAt(i);
      sendKey(0, u, KEYEVENTF.UNICODE);
      sendKey(0, u, KEYEVENTF.UNICODE | KEYEVENTF.KEYUP);
    }
  }
}

module.exports = { name: 'windows', moveAbs, button, wheel, key, text, INPUT, MOUSEEVENTF, KEYEVENTF };
