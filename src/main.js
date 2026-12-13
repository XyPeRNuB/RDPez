'use strict';
// RDPez main process. One app, two roles:
//   * this PC can be controlled: it has a code, asks "Allow?" (or checks a password),
//     shows the always-visible "connected" bar and the chat popup, and turns the other
//     person's input into real mouse/keyboard input;
//   * this PC can control another: type their code in "Remote control", a viewer window opens.
// The two apps find each other through public Nostr relays (rendezvous.js, encrypted);
// after that everything goes directly between the two computers over WebRTC.

const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, nativeTheme, screen, desktopCapturer, clipboard, globalShortcut } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { InputSession, backendName } = require('./input');
const { Rendezvous, newCode, cleanCode, showCode } = require('./rendezvous');

if (process.env.RDPEZ_CONFIG_DIR) app.setPath('userData', path.resolve(process.env.RDPEZ_CONFIG_DIR));
app.commandLine.appendSwitch('disable-renderer-backgrounding');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const ASSETS = path.join(__dirname, 'assets');
const ICON = path.join(ASSETS, 'icon.png');

// ---------------- settings ----------------
const CFG_FILE = () => path.join(app.getPath('userData'), 'config.json');
const DEFAULTS = { code: '', name: os.userInfo().username || os.hostname(), access: 'both', password: null,
  allowControl: true, autostart: false, recent: [], panicOn: true, panicKey: 'Control+F12' };
let cfg = { ...DEFAULTS };
function loadCfg() {
  try { cfg = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(CFG_FILE(), 'utf8')) }; } catch { /* first run */ }
  if (!['ask', 'both', 'password'].includes(cfg.access)) cfg.access = 'both';
  if (!cleanCode(cfg.code)) { cfg.code = newCode(); saveCfg(); }
}
function saveCfg() {
  fs.mkdirSync(path.dirname(CFG_FILE()), { recursive: true });
  const tmp = CFG_FILE() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, CFG_FILE());
}

// ---------------- password ----------------
const PBKDF2_ITER = 310000;
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return { salt: salt.toString('base64'), hash: crypto.pbkdf2Sync(pw, salt, PBKDF2_ITER, 32, 'sha256').toString('base64'), iter: PBKDF2_ITER };
}
function checkPassword(pw) {
  if (!cfg.password || typeof pw !== 'string' || !pw) return false;
  const p = cfg.password;
  const got = crypto.pbkdf2Sync(pw, Buffer.from(p.salt, 'base64'), p.iter || PBKDF2_ITER, 32, 'sha256');
  return crypto.timingSafeEqual(got, Buffer.from(p.hash, 'base64'));
}
// 5 wrong passwords in a row: locked for 1 minute, doubling each time (max 1 hour)
const lock = { fails: 0, until: 0, level: 0 };
const locked = () => Date.now() < lock.until;
function failedPassword() {
  if (++lock.fails >= 5) { lock.fails = 0; lock.until = Date.now() + Math.min(3600e3, 60e3 * 2 ** lock.level++); }
}
// someone keeps asking and is told no 3 times: no more prompts from that address for 10 minutes
const denies = new Map();
const recentlyDenied = (ip) => { const d = denies.get(ip); return d && d.n >= 3 && Date.now() - d.t < 600e3; };
function noteDeny(ip) {
  const d = denies.get(ip);
  if (!d || Date.now() - d.t > 600e3) denies.set(ip, { n: 1, t: Date.now() }); else { d.n++; d.t = Date.now(); }
}

// ---------------- windows ----------------
let mainWin = null, barWin = null, chatWin = null, tray = null, quitting = false;
const askWins = new Map();     // webContents.id -> pending question
const viewers = new Map();     // sid -> outgoing session (this PC controls another)
const sessions = new Map();    // sid -> incoming session (another PC controls this one)
let micOn = false;

const webPrefs = () => ({ preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true,
  nodeIntegration: false, backgroundThrottling: false, spellcheck: false });
function lockDown(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.removeMenu();
}
const alive = (w) => w && !w.isDestroyed();
const sendTo = (w, ch, ...a) => { if (alive(w)) w.webContents.send(ch, ...a); };

function createMain(show) {
  mainWin = new BrowserWindow({ width: 980, height: 560, minWidth: 520, minHeight: 480, show: false, title: 'RDPez',
    icon: ICON, backgroundColor: '#0a0b14', autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0a0b14', symbolColor: '#9aa1bd', height: 40 },
    webPreferences: webPrefs() });
  lockDown(mainWin);
  mainWin.loadFile(path.join(__dirname, 'home.html'));
  mainWin.once('ready-to-show', () => { if (show) mainWin.show(); });
  mainWin.on('close', (e) => { if (!quitting) { e.preventDefault(); mainWin.hide(); } });
}
function showMain() { if (alive(mainWin)) { mainWin.show(); mainWin.focus(); } }

// camera never; screen + microphone only for our own pages
function permissions(ses) {
  ses.setPermissionRequestHandler((wc, perm, cb, details) => {
    const ours = BrowserWindow.fromWebContents(wc);
    const ok = perm === 'media' && ours && (!details.mediaTypes || !details.mediaTypes.includes('video') || wc === mainWin.webContents);
    cb(!!ok);
  });
  ses.setPermissionCheckHandler((wc, perm) => perm === 'media');
}

function createTray() {
  let img = nativeImage.createFromPath(path.join(ASSETS, 'tray.png'));
  if (img.isEmpty()) img = nativeImage.createFromPath(ICON).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.on('click', showMain);
  updateTray();
}
function updateTray() {
  if (!tray) return;
  const n = [...sessions.values()].filter((s) => s.state === 'ok').length;
  tray.setToolTip(`RDPez · your code ${showCode(cfg.code)}` + (n ? ` · ${n} connected` : ''));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open RDPez', click: showMain },
    { label: `Copy my code  ${showCode(cfg.code)}`, click: () => clipboard.writeText(showCode(cfg.code)) },
    { type: 'separator' },
    { label: 'Disconnect everyone', enabled: n > 0, click: () => kickAll() },
    { type: 'separator' },
    { label: 'Quit RDPez', click: () => { quitting = true; app.quit(); } },
  ]));
}

// The bar: top centre, always on top, cannot be closed while anyone is connected.
function showBar() {
  if (alive(barWin)) return;
  const wa = screen.getPrimaryDisplay().workArea, W = 780, H = 50;
  barWin = new BrowserWindow({ width: W, height: H, x: Math.round(wa.x + (wa.width - W) / 2), y: wa.y + 8,
    frame: false, resizable: false, minimizable: false, maximizable: false, closable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, transparent: true, hasShadow: false,
    title: 'RDPez – connected', webPreferences: webPrefs() });
  lockDown(barWin);
  barWin.setAlwaysOnTop(true, 'screen-saver');
  barWin.setVisibleOnAllWorkspaces(true);
  barWin.loadFile(path.join(__dirname, 'bar.html'));
  barWin.once('ready-to-show', () => { barWin.showInactive(); pushState(); });
  barWin.keepTop = setInterval(() => { if (alive(barWin)) barWin.setAlwaysOnTop(true, 'screen-saver'); }, 3000);
}
// The chat popup: bottom right of this PC's screen, so the other person sees it in the picture too.
function showChat() {
  if (alive(chatWin)) return;
  const wa = screen.getPrimaryDisplay().workArea, W = 340, H = 420;
  chatWin = new BrowserWindow({ width: W, height: H, x: wa.x + wa.width - W - 16, y: wa.y + wa.height - H - 16,
    frame: false, resizable: false, minimizable: false, maximizable: false, closable: false, fullscreenable: false,
    skipTaskbar: true, alwaysOnTop: true, show: false, transparent: true, hasShadow: false,
    title: 'RDPez – chat', webPreferences: webPrefs() });
  lockDown(chatWin);
  chatWin.setAlwaysOnTop(true, 'floating');
  chatWin.loadFile(path.join(__dirname, 'chat.html'));
  chatWin.once('ready-to-show', () => { chatWin.showInactive(); pushState(); for (const m of chatLog) sendTo(chatWin, 'chat', m); });
}
function closeOverlays() {
  for (const w of [barWin, chatWin]) if (alive(w)) { clearInterval(w.keepTop); w.setClosable(true); w.destroy(); }
  barWin = chatWin = null;
  chatLog.length = 0;
}
const chatLog = [];

function activeList() {
  return [...sessions.values()].filter((s) => s.state === 'ok')
    .map((s) => ({ sid: s.sid, name: s.name || 'Someone', ip: s.ip, control: s.control, since: s.since, mic: s.mic }));
}
// ---------------- emergency end key ----------------
// Registered with Windows only while someone is connected. The person at this PC presses it on
// their own keyboard, which works even while the other person is moving the mouse and typing.
const MODS = ['Control', 'Alt', 'Shift', 'Super'];
const KEY_RE = /^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4])|Escape|End|Home|Insert|Delete|PageUp|PageDown|Up|Down|Left|Right|Space|Tab|Backspace|Return|Pause|PrintScreen|Scrolllock|num[0-9]|numadd|numsub|nummult|numdiv|numdec|[`\-=\[\]\\;',./])$/;
function validPanic(acc) {
  if (typeof acc !== 'string' || acc.length > 60) return false;
  const parts = acc.split('+');
  const key = parts.pop();
  return parts.length >= 1 && parts.every((m) => MODS.includes(m)) && new Set(parts).size === parts.length && KEY_RE.test(key);
}
const panicLabel = (acc) => acc.split('+').map((p) => ({ Control: 'Ctrl', Super: 'Win', Return: 'Enter', Escape: 'Esc' }[p] || p)).join(' + ');
let panicRegistered = '';
function syncPanic(active) {
  const want = active && cfg.panicOn && validPanic(cfg.panicKey) ? cfg.panicKey : '';
  if (want === panicRegistered) return;
  if (panicRegistered) { globalShortcut.unregister(panicRegistered); panicRegistered = ''; }
  if (want && globalShortcut.register(want, () => { console.log('emergency end key pressed'); kickAll(); })) panicRegistered = want;
  else if (want) console.warn('could not register the emergency end key', want);
}

function pushState() {
  const list = activeList();
  syncPanic(list.length > 0);
  const st = { sessions: list, mic: micOn, allowControl: cfg.allowControl, panic: cfg.panicOn ? panicLabel(cfg.panicKey) : '' };
  sendTo(barWin, 'state', st); sendTo(chatWin, 'state', st); sendTo(mainWin, 'sessions', list); sendTo(mainWin, 'state', publicState());
  updateTray();
  if (list.length) { showBar(); showChat(); } else {
    closeOverlays();
    if (micOn) { micOn = false; sendTo(mainWin, 'mic', false); }
  }
}

// ---------------- incoming sessions (someone controls this PC) ----------------
function ask(req) {
  return new Promise((resolve) => {
    const win = new BrowserWindow({ width: 500, height: 300, resizable: false, minimizable: false, maximizable: false,
      alwaysOnTop: true, show: false, title: 'RDPez – someone wants to connect', icon: ICON, backgroundColor: '#0a0b14',
      webPreferences: webPrefs() });
    lockDown(win);
    win.setAlwaysOnTop(true, 'screen-saver');
    let done = false;
    const timer = setTimeout(() => finish('timeout'), 30000);
    function finish(answer) {
      if (done) return; done = true;
      askWins.delete(win.webContents.id);
      clearTimeout(timer);
      if (alive(win)) win.destroy();
      resolve(answer);
    }
    req.finish = finish;
    askWins.set(win.webContents.id, req);
    win.on('closed', () => finish('deny'));
    win.loadFile(path.join(__dirname, 'ask.html'));
    win.once('ready-to-show', () => { win.show(); win.focus(); win.flashFrame(true); });
  });
}

async function hello(sid, info) {
  const s = sessions.get(sid);
  const pw = typeof info.password === 'string' ? info.password.slice(0, 200) : '';
  // they typed the password while the Allow prompt is still up: a right one answers it
  if (s && s.state === 'asking' && pw && cfg.password && cfg.access !== 'ask') {
    if (locked()) return { ok: false, reason: 'locked', canAsk: true, waiting: true };
    if (!checkPassword(pw)) { failedPassword(); return { ok: false, reason: locked() ? 'locked' : 'bad-password', canAsk: true, waiting: true }; }
    lock.fails = 0;
    for (const r of askWins.values()) if (r.sid === sid) r.finish('allow');
    return { pending: true };
  }
  if (!s || s.state !== 'new') return { ok: false, reason: 'denied' };
  s.name = String(info.name || s.name || '').slice(0, 40);
  s.ip = String(info.ip || '').slice(0, 64);
  const hasPw = !!cfg.password;
  const canAsk = cfg.access !== 'password' || !hasPw;

  if (pw && hasPw && cfg.access !== 'ask') {
    if (locked()) return { ok: false, reason: 'locked', canAsk };
    if (checkPassword(pw)) { lock.fails = 0; return grant(s, cfg.allowControl); }
    failedPassword();
    return { ok: false, reason: locked() ? 'locked' : 'bad-password', canAsk };
  }
  if (!canAsk) return { ok: false, reason: 'need-password' };
  if (s.ip && recentlyDenied(s.ip)) return { ok: false, reason: 'denied' };

  s.state = 'asking';
  const answer = await ask({ sid, name: s.name, ip: s.ip });
  if (!sessions.has(sid)) return { ok: false, reason: 'gone' };
  if (answer === 'allow' || answer === 'view') return grant(s, answer === 'allow' && cfg.allowControl);
  if (answer === 'deny' && s.ip) noteDeny(s.ip);
  s.state = 'new';
  return { ok: false, reason: answer === 'timeout' ? 'timeout' : 'denied' };
}
function grant(s, control) {
  s.state = 'ok'; s.control = !!control; s.since = Date.now();
  pushState();
  return { ok: true, control: s.control, hostName: cfg.name };
}
function endSession(sid) {
  const s = sessions.get(sid);
  if (!s) return;
  s.input.releaseAll();
  sessions.delete(sid);
  for (const r of askWins.values()) if (r.sid === sid) r.finish('deny');
  pushState();
}
function kick(sid) {
  sendTo(mainWin, 'kick', sid);
  rz.send(cfg.code, { dir: 'h2v', t: 'bye', sid });
  endSession(sid);
}
function kickAll() { for (const sid of [...sessions.keys()]) kick(sid); }
function setControl(sid, on) {
  const s = sessions.get(sid);
  if (!s || s.state !== 'ok') return;
  s.control = !!on && cfg.allowControl;
  if (!s.control) s.input.releaseAll();
  sendTo(mainWin, 'control', sid, s.control);
  pushState();
}

async function listScreens() {
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } });
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay().id;
  return sources.map((src, i) => {
    const d = displays.find((x) => String(x.id) === String(src.display_id)) || displays[i] || displays[0];
    const px = process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds)
      : { width: Math.round(d.bounds.width * d.scaleFactor), height: Math.round(d.bounds.height * d.scaleFactor) };
    return { id: src.id, displayId: String(d.id), w: px.width, h: px.height, primary: d.id === primary };
  }).sort((a, b) => b.primary - a.primary);
}
const displayFor = (s) => screen.getAllDisplays().find((d) => String(d.id) === s.displayId) || screen.getPrimaryDisplay();

// ---------------- outgoing sessions (this PC controls another) ----------------
function openViewer(code) {
  const sid = crypto.randomBytes(12).toString('base64url');
  const win = new BrowserWindow({ width: 1280, height: 800, minWidth: 640, minHeight: 420, show: false, icon: ICON,
    title: `RDPez – ${showCode(code)}`, backgroundColor: '#000000', autoHideMenuBar: true, webPreferences: webPrefs() });
  lockDown(win);
  const v = { sid, code, win, gotOffer: false, started: Date.now(), ring: null };
  viewers.set(sid, v);
  win.loadFile(path.join(__dirname, 'viewer.html'));
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    clearInterval(v.ring);
    viewers.delete(sid);
    rz.send(code, { dir: 'v2h', t: 'bye', sid });
    if (![...viewers.values()].some((o) => o.code === code)) rz.unlisten(code);
  });
  rz.listen(code);
  const ring = () => {
    if (v.gotOffer || !alive(win)) return clearInterval(v.ring);
    if (Date.now() - v.started > 25000) { clearInterval(v.ring); return sendTo(win, 'failed', rz.online() ? 'offline' : 'no-relays'); }
    rz.send(code, { dir: 'v2h', t: 'ring', sid, name: cfg.name });
  };
  setTimeout(ring, 300);                 // give the relays' subscriptions a moment
  v.ring = setInterval(ring, 2500);
  remember(code);
}
function remember(code) {
  cfg.recent = [code, ...(cfg.recent || []).filter((c) => c !== code)].slice(0, 8);
  saveCfg();
  sendTo(mainWin, 'state', publicState());
}

// ---------------- rendezvous ----------------
const rz = new Rendezvous();
rz.on('status', (n) => sendTo(mainWin, 'relays', n));
rz.on('message', (code, m) => {
  if (!m || typeof m.sid !== 'string' || m.sid.length > 40) return;
  if (code === cfg.code && m.dir === 'v2h') {           // someone is reaching for this PC
    if (m.t === 'ring') {
      if (sessions.has(m.sid)) return;
      if (sessions.size >= 4) return rz.send(cfg.code, { dir: 'h2v', t: 'busy', sid: m.sid });
      sessions.set(m.sid, { sid: m.sid, name: String(m.name || '').slice(0, 40), ip: '', state: 'new', control: false,
        input: new InputSession(), displayId: null, mic: false });
      sendTo(mainWin, 'incoming', m.sid);
    } else if (m.t === 'answer' && sessions.has(m.sid) && m.sdp) {
      sendTo(mainWin, 'signal-in', m.sid, { sdp: m.sdp });
    } else if (m.t === 'bye' && sessions.has(m.sid)) {
      sendTo(mainWin, 'kick', m.sid); endSession(m.sid);
    }
  } else if (m.dir === 'h2v') {                         // the PC we are reaching answered
    const v = viewers.get(m.sid);
    if (!v || v.code !== code) return;
    if (m.t === 'offer' && m.sdp && !v.gotOffer) { v.gotOffer = true; clearInterval(v.ring); sendTo(v.win, 'signal-in', { sdp: m.sdp }); }
    else if (m.t === 'busy') sendTo(v.win, 'failed', 'busy');
    else if (m.t === 'bye') sendTo(v.win, 'failed', 'ended');
  }
});

// ---------------- IPC ----------------
const from = (w, e) => alive(w) && e.sender === w.webContents;
const fromMain = (e) => from(mainWin, e);
const viewerOf = (e) => [...viewers.values()].find((v) => from(v.win, e));

function publicState() {
  return { code: showCode(cfg.code), name: cfg.name, access: cfg.access, hasPassword: !!cfg.password,
    allowControl: cfg.allowControl, autostart: cfg.autostart, recent: (cfg.recent || []).map(showCode),
    panicOn: cfg.panicOn, panicKey: cfg.panicKey, panicLabel: panicLabel(cfg.panicKey), connected: activeList().length > 0,
    version: app.getVersion(), input: backendName, relays: rz.online(), relayTotal: rz.relays.length };
}

// home window
ipcMain.handle('state', (e) => fromMain(e) ? publicState() : null);
ipcMain.handle('settings', (e, ch) => {
  if (!fromMain(e) || !ch || typeof ch !== 'object') return { error: 'bad' };
  if ('name' in ch) cfg.name = String(ch.name || '').trim().slice(0, 40) || os.hostname();
  if ('access' in ch && ['ask', 'both', 'password'].includes(ch.access)) cfg.access = ch.access;
  if ('password' in ch) {
    if (ch.password === null) cfg.password = null;
    else if (typeof ch.password === 'string') {
      if (ch.password.length < 8) return { error: 'Use at least 8 characters.' };
      cfg.password = hashPassword(ch.password);
    }
  }
  if ('allowControl' in ch) {
    cfg.allowControl = !!ch.allowControl;
    if (!cfg.allowControl) for (const sid of sessions.keys()) setControl(sid, false);
  }
  if ('panicKey' in ch || 'panicOn' in ch) {
    if (activeList().length) return { error: 'You can\'t change the emergency key while someone is connected.', state: publicState() };
    if ('panicOn' in ch) cfg.panicOn = !!ch.panicOn;
    if ('panicKey' in ch) {
      if (!validPanic(ch.panicKey)) return { error: 'Use Ctrl, Alt, Shift or Win together with one other key.', state: publicState() };
      if (!globalShortcut.register(ch.panicKey, () => {})) return { error: 'Another app already uses that combination. Pick another.', state: publicState() };
      globalShortcut.unregister(ch.panicKey);
      cfg.panicKey = ch.panicKey;
    }
  }
  if ('autostart' in ch) {
    cfg.autostart = !!ch.autostart;
    if (process.platform === 'win32' && app.isPackaged) app.setLoginItemSettings({ openAtLogin: cfg.autostart, args: ['--hidden'] });
  }
  if (ch.newCode) {
    kickAll();
    rz.unlisten(cfg.code);
    cfg.code = newCode();
    rz.listen(cfg.code);
  }
  if (ch.forget) cfg.recent = (cfg.recent || []).filter((c) => showCode(c) !== ch.forget);
  saveCfg(); updateTray();
  return { state: publicState() };
});
ipcMain.handle('connect', (e, raw) => {
  if (!fromMain(e)) return { error: 'bad' };
  const code = cleanCode(raw);
  if (!code) return { error: 'A code has 9 letters and numbers, like K7M-4QX-29P.' };
  if (code === cfg.code) return { error: 'That is this computer\'s own code. Type the other person\'s code.' };
  for (const [sid, v] of viewers) if (!alive(v.win)) viewers.delete(sid);   // window gone without a 'closed' event
  const open = [...viewers.values()].find((v) => v.code === code);
  if (open) { open.win.show(); open.win.focus(); return { ok: true }; }
  openViewer(code);
  return { ok: true };
});
ipcMain.handle('copy', (e, text) => { if (fromMain(e)) clipboard.writeText(String(text).slice(0, 200)); });

// host engine (runs in the home window's page)
ipcMain.handle('screens', (e) => fromMain(e) ? listScreens() : []);
ipcMain.on('signal-out', (e, sid, data) => {
  if (!fromMain(e) || !sessions.has(sid) || !data || !data.sdp) return;
  rz.send(cfg.code, { dir: 'h2v', t: 'offer', sid, sdp: data.sdp });
});
ipcMain.handle('hello', (e, sid, info) => fromMain(e) ? hello(sid, info || {}) : { ok: false });
ipcMain.handle('use-screen', async (e, sid, screenId) => {
  const s = sessions.get(sid);
  if (!fromMain(e) || !s || s.state !== 'ok') return false;
  const scr = (await listScreens()).find((x) => x.id === screenId);
  if (!scr) return false;
  s.input.releaseAll();
  s.displayId = scr.displayId;
  return true;
});
ipcMain.handle('ended', (e, sid) => { if (fromMain(e)) endSession(sid); });
ipcMain.handle('kick', (e, sid) => { if (fromMain(e)) sid ? kick(sid) : kickAll(); });
ipcMain.handle('set-control', (e, sid, on) => { if (fromMain(e)) setControl(sid, on); });
ipcMain.on('input', (e, sid, ev) => {
  if (!fromMain(e)) return;
  const s = sessions.get(sid);
  if (!s || s.state !== 'ok' || !s.control || !cfg.allowControl || !s.displayId) return;
  try { s.input.handle(ev, displayFor(s)); } catch (err) { console.error('input failed:', err.message); }
});
ipcMain.on('chat-in', (e, sid, text) => {             // message from the person controlling this PC
  const s = sessions.get(sid);
  if (!fromMain(e) || !s || s.state !== 'ok' || typeof text !== 'string') return;
  const m = { from: s.name || 'Them', text: text.slice(0, 2000), me: false, at: Date.now() };
  chatLog.push(m); sendTo(chatWin, 'chat', m);
  if (alive(chatWin)) chatWin.showInactive();
});
ipcMain.on('peer-mic', (e, sid, on) => {
  const s = sessions.get(sid);
  if (fromMain(e) && s) { s.mic = !!on; pushState(); }
});
ipcMain.on('mic-state', (e, on) => { if (fromMain(e)) { micOn = !!on; pushState(); } });

// bar + chat popup
const fromOverlay = (e) => from(barWin, e) || from(chatWin, e);
ipcMain.on('bar-end', (e, sid) => { if (fromOverlay(e)) sid ? kick(sid) : kickAll(); });
ipcMain.on('bar-control', (e, sid, on) => { if (fromOverlay(e)) setControl(sid, on); });
ipcMain.on('bar-mic', (e, on) => { if (fromOverlay(e)) sendTo(mainWin, 'mic', !!on); });
ipcMain.on('bar-open', (e) => { if (fromOverlay(e)) showMain(); });
ipcMain.on('chat-send', (e, text) => {
  if (!from(chatWin, e) || typeof text !== 'string' || !text.trim()) return;
  const m = { from: cfg.name, text: text.slice(0, 2000), me: true, at: Date.now() };
  chatLog.push(m); sendTo(chatWin, 'chat', m);
  sendTo(mainWin, 'chat-out', m.text);
});
ipcMain.on('chat-size', (e, small) => {
  if (!from(chatWin, e)) return;
  const wa = screen.getPrimaryDisplay().workArea, W = small ? 150 : 340, H = small ? 48 : 420;
  chatWin.setBounds({ x: wa.x + wa.width - W - 16, y: wa.y + wa.height - H - 16, width: W, height: H });
});

// ask prompt
ipcMain.handle('ask-info', (e) => {
  const r = askWins.get(e.sender.id);
  return r ? { name: r.name, ip: r.ip, allowControl: cfg.allowControl } : null;
});
ipcMain.on('ask-answer', (e, answer) => {
  const r = askWins.get(e.sender.id);
  if (r && ['allow', 'view', 'deny'].includes(answer)) r.finish(answer);
});

// viewer windows
ipcMain.handle('viewer-info', (e) => { const v = viewerOf(e); return v ? { code: showCode(v.code), name: cfg.name } : null; });
ipcMain.on('viewer-signal', (e, data) => {
  const v = viewerOf(e);
  if (v && data && data.sdp) rz.send(v.code, { dir: 'v2h', t: 'answer', sid: v.sid, sdp: data.sdp });
});
ipcMain.on('viewer-title', (e, t) => { const v = viewerOf(e); if (v) v.win.setTitle(`RDPez – ${String(t).slice(0, 60)}`); });
ipcMain.on('viewer-fullscreen', (e, on) => { const v = viewerOf(e); if (v) v.win.setFullScreen(!!on); });

// ---------------- start ----------------
app.on('second-instance', showMain);
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => { quitting = true; for (const s of sessions.values()) s.input.releaseAll(); rz.stop(); });
app.on('window-all-closed', (e) => { if (!quitting) e.preventDefault(); });

app.whenReady().then(() => {
  loadCfg();
  nativeTheme.themeSource = 'dark';   // dark window frames and menus
  if (process.platform === 'win32') app.setAppUserModelId('app.rdpez');
  permissions(require('electron').session.defaultSession);
  createMain(!process.argv.includes('--hidden'));
  createTray();
  rz.listen(cfg.code);
  rz.start();
});
