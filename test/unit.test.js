'use strict';
const test = require('node:test');
const assert = require('node:assert');
const koffi = require('koffi');
const rz = require('../src/rendezvous');
const { KEYS } = require('../src/keymap');
const win = require('../src/input-win');

test('codes: 16 characters, easy to read, pasted loosely', () => {
  const c = rz.newCode();
  assert.match(c, /^[a-hjkmnp-z2-9]{16}$/);
  assert.notStrictEqual(rz.newCode(), c);
  assert.strictEqual(rz.showCode('92838hshbsbrbeyn'), '9283-8hsh-bsbr-beyn');
  assert.strictEqual(rz.cleanCode(' 9283-8HSH bsbr-beyn\n'), '92838hshbsbrbeyn');
  assert.strictEqual(rz.cleanCode('9283-8hsh-bsbr-bey'), null, 'too short');
  assert.strictEqual(rz.cleanCode('0283-8hsh-bsbr-beyn'), null, 'look-alike characters are not in codes');
});

test('setup messages: only the right code opens them, tampering is caught', () => {
  const a = rz.derive('92838hshbsbrbeyn'), b = rz.derive('92838hshbsbrbeym');
  assert.notStrictEqual(a.topic, b.topic);
  const box = rz.seal(a.key, { t: 'offer', sdp: 'x' });
  assert.deepStrictEqual(rz.open(a.key, box), { t: 'offer', sdp: 'x' });
  assert.strictEqual(rz.open(b.key, box), null);
  const raw = Buffer.from(box, 'base64'); raw[20] ^= 1;
  assert.strictEqual(rz.open(a.key, raw.toString('base64')), null);
});

test('Win32 INPUT layout matches windows.h (x64)', () => {
  assert.strictEqual(koffi.sizeof(win.INPUT), 40);
  const kb = Buffer.alloc(40);
  koffi.encode(kb, win.INPUT, { type: 1, u: { ki: { wVk: 0, wScan: 0x1e, dwFlags: win.KEYEVENTF.SCANCODE | win.KEYEVENTF.KEYUP, time: 0, dwExtraInfo: 0 } } });
  assert.strictEqual(kb.readUInt32LE(0), 1);          // type
  assert.strictEqual(kb.readUInt16LE(8), 0);          // wVk
  assert.strictEqual(kb.readUInt16LE(10), 0x1e);      // wScan
  assert.strictEqual(kb.readUInt32LE(12), 0x0a);      // dwFlags
  const ms = Buffer.alloc(40);
  koffi.encode(ms, win.INPUT, { type: 0, u: { mi: { dx: 65535, dy: -5, mouseData: (-120) >>> 0, dwFlags: 0x8001, time: 0, dwExtraInfo: 0 } } });
  assert.strictEqual(ms.readInt32LE(8), 65535);       // dx
  assert.strictEqual(ms.readInt32LE(12), -5);         // dy
  assert.strictEqual(ms.readInt32LE(16), -120);       // mouseData (wheel down)
  assert.strictEqual(ms.readUInt32LE(20), 0x8001);    // dwFlags
});

test('a JS array goes to a pointer argument as a C array (how SendInput is called)', () => {
  const libc = koffi.load('libc.so.6');
  const memcpy = libc.func('memcpy', 'void *', [koffi.pointer('uint8_t'), koffi.pointer(win.INPUT), 'size_t']);
  const dst = Buffer.alloc(40);
  memcpy(dst, [{ type: 1, u: { ki: { wVk: 0x90, wScan: 0, dwFlags: 1, time: 0, dwExtraInfo: 0 } } }], 40);
  assert.strictEqual(dst.readUInt32LE(0), 1);
  assert.strictEqual(dst.readUInt16LE(8), 0x90);
  assert.strictEqual(dst.readUInt32LE(12), 1);
});

test('keymap covers the keys a keyboard sends', () => {
  for (const c of ['KeyA', 'KeyZ', 'Digit0', 'Digit9', 'Enter', 'Space', 'ShiftLeft', 'ControlRight', 'AltRight', 'MetaLeft',
    'ArrowUp', 'Delete', 'F1', 'F12', 'Numpad0', 'NumpadEnter', 'Backquote', 'IntlBackslash', 'Pause', 'NumLock']) assert.ok(KEYS[c], c);
  assert.deepStrictEqual(KEYS.KeyA, { sc: 0x1e, ext: false });
  assert.deepStrictEqual(KEYS.ArrowLeft, { sc: 0x4b, ext: true });
  assert.deepStrictEqual(KEYS.Digit0, { sc: 0x0b, ext: false });
  assert.deepStrictEqual(KEYS.F12, { sc: 0x58, ext: false });
});
