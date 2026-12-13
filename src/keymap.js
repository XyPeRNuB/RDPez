'use strict';
// KeyboardEvent.code -> PC scan code (set 1). ext = needs the E0 "extended" prefix.
// A few keys are more reliable as virtual-key codes (vk).

const KEYS = {};
const sc = (code, s, ext = false) => { KEYS[code] = { sc: s, ext }; };

sc('Escape', 0x01);
'1234567890'.split('').forEach((d, i) => sc('Digit' + d, 0x02 + i));
sc('Minus', 0x0c); sc('Equal', 0x0d); sc('Backspace', 0x0e); sc('Tab', 0x0f);
'QWERTYUIOP'.split('').forEach((c, i) => sc('Key' + c, 0x10 + i));
sc('BracketLeft', 0x1a); sc('BracketRight', 0x1b); sc('Enter', 0x1c); sc('ControlLeft', 0x1d);
'ASDFGHJKL'.split('').forEach((c, i) => sc('Key' + c, 0x1e + i));
sc('Semicolon', 0x27); sc('Quote', 0x28); sc('Backquote', 0x29); sc('ShiftLeft', 0x2a); sc('Backslash', 0x2b);
'ZXCVBNM'.split('').forEach((c, i) => sc('Key' + c, 0x2c + i));
sc('Comma', 0x33); sc('Period', 0x34); sc('Slash', 0x35); sc('ShiftRight', 0x36);
sc('NumpadMultiply', 0x37); sc('AltLeft', 0x38); sc('Space', 0x39); sc('CapsLock', 0x3a);
for (let i = 1; i <= 10; i++) sc('F' + i, 0x3a + i);
sc('ScrollLock', 0x46);
sc('Numpad7', 0x47); sc('Numpad8', 0x48); sc('Numpad9', 0x49); sc('NumpadSubtract', 0x4a);
sc('Numpad4', 0x4b); sc('Numpad5', 0x4c); sc('Numpad6', 0x4d); sc('NumpadAdd', 0x4e);
sc('Numpad1', 0x4f); sc('Numpad2', 0x50); sc('Numpad3', 0x51); sc('Numpad0', 0x52); sc('NumpadDecimal', 0x53);
sc('IntlBackslash', 0x56); sc('F11', 0x57); sc('F12', 0x58);
for (let i = 13; i <= 24; i++) sc('F' + i, 0x64 + (i - 13));   // F13-F24
sc('IntlRo', 0x73); sc('IntlYen', 0x7d); sc('Convert', 0x79); sc('NonConvert', 0x7b); sc('KanaMode', 0x70);

sc('NumpadEnter', 0x1c, true); sc('ControlRight', 0x1d, true); sc('NumpadDivide', 0x35, true);
sc('PrintScreen', 0x37, true); sc('AltRight', 0x38, true);
sc('Home', 0x47, true); sc('ArrowUp', 0x48, true); sc('PageUp', 0x49, true);
sc('ArrowLeft', 0x4b, true); sc('ArrowRight', 0x4d, true);
sc('End', 0x4f, true); sc('ArrowDown', 0x50, true); sc('PageDown', 0x51, true);
sc('Insert', 0x52, true); sc('Delete', 0x53, true);
sc('MetaLeft', 0x5b, true); sc('MetaRight', 0x5c, true); sc('ContextMenu', 0x5d, true);
// Some browsers still report the Windows keys as OS*
KEYS.OSLeft = KEYS.MetaLeft; KEYS.OSRight = KEYS.MetaRight;

const vk = (code, v, ext = false) => { KEYS[code] = { vk: v, ext }; };
vk('Pause', 0x13); vk('NumLock', 0x90, true);
vk('AudioVolumeMute', 0xad, true); vk('AudioVolumeDown', 0xae, true); vk('AudioVolumeUp', 0xaf, true);
vk('MediaTrackNext', 0xb0, true); vk('MediaTrackPrevious', 0xb1, true); vk('MediaStop', 0xb2, true); vk('MediaPlayPause', 0xb3, true);
vk('BrowserBack', 0xa6, true); vk('BrowserForward', 0xa7, true);

module.exports = { KEYS };
