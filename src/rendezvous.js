'use strict';
// How two RDPez apps find each other without any server of ours.
//
// Each app shows a one-time code (e.g. "9283-8hsh-bsbr-beyn"). From the code we derive (scrypt) two things:
//   topic - a tag both apps listen for on public Nostr relays
//   key   - an AES-256-GCM key; everything we post is encrypted with it
// Only the short WebRTC setup messages (network addresses) travel this way, as ephemeral
// Nostr events that relays pass on but do not store. Screen, voice, chat and control then go
// directly between the two computers over WebRTC (DTLS encrypted).

const crypto = require('crypto');
const { EventEmitter } = require('events');
const WebSocket = require('ws');
const { schnorr } = require('@noble/curves/secp256k1');

const RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.primal.net',
  'wss://relay.nostr.band',
  'wss://offchain.pub',
];
const KIND = 21250;   // ephemeral range (20000-29999): relays forward, never store

// ---------- codes ----------
// One-time codes: 16 characters (about 78 bits), shown as 9283-8hsh-bsbr-bein.
// Long and random, so nobody can guess one; a new one is made for every session.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';   // no 0/o, 1/l/i
const LEN = 16;
function newCode() {
  let s = '';
  for (let i = 0; i < LEN; i++) s += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return s;
}
function cleanCode(s) {
  const c = String(s || '').toLowerCase().replace(/[^0-9a-z]/g, '');
  return c.length === LEN && [...c].every((ch) => ALPHABET.includes(ch)) ? c : null;
}
const showCode = (c) => c ? c.match(/.{1,4}/g).join('-') : '';

const derived = new Map();
function derive(code) {
  if (derived.has(code)) return derived.get(code);
  const k = crypto.scryptSync(code, 'RDPez/rendezvous/v1', 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const d = {
    topic: crypto.createHash('sha256').update(Buffer.concat([k, Buffer.from('topic')])).digest('hex'),
    key: crypto.createHash('sha256').update(Buffer.concat([k, Buffer.from('key')])).digest(),
  };
  derived.set(code, d);
  return d;
}
function seal(key, obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, ct, c.getAuthTag()]).toString('base64');
}
function open(key, s) {
  try {
    const b = Buffer.from(String(s), 'base64');
    if (b.length < 29) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    d.setAuthTag(b.subarray(b.length - 16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(12, b.length - 16)), d.final()]).toString('utf8'));
  } catch { return null; }
}

// ---------- Nostr ----------
const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
function signEvent(sk, kind, tags, content) {
  const pubkey = Buffer.from(schnorr.getPublicKey(sk)).toString('hex');
  const created_at = Math.floor(Date.now() / 1000);
  const id = sha256hex(JSON.stringify([0, pubkey, created_at, kind, tags, content]));
  const sig = Buffer.from(schnorr.sign(id, sk)).toString('hex');
  return { id, pubkey, created_at, kind, tags, content, sig };
}

class Rendezvous extends EventEmitter {
  constructor(relays = RELAYS) {
    super();
    this.relays = relays.map((url) => ({ url, ws: null, wait: 1000, timer: null, ok: false }));
    this.sk = schnorr.utils.randomPrivateKey();   // throwaway identity for this run
    this.topics = new Map();                     // topic -> code
    this.seen = new Map();                       // event id -> time (same event arrives from several relays)
    this.stopped = false;
    setInterval(() => { const t = Date.now() - 300e3; for (const [k, v] of this.seen) if (v < t) this.seen.delete(k); }, 60e3).unref();
  }

  start() { this.stopped = false; for (const r of this.relays) this._open(r); }
  stop() { this.stopped = true; for (const r of this.relays) { clearTimeout(r.timer); try { r.ws && r.ws.terminate(); } catch {} } }
  online() { return this.relays.filter((r) => r.ok).length; }

  listen(code) {
    const { topic } = derive(code);
    if (this.topics.has(topic)) return;
    this.topics.set(topic, code);
    for (const r of this.relays) this._sub(r, topic);
  }
  unlisten(code) {
    const { topic } = derive(code);
    if (!this.topics.delete(topic)) return;
    for (const r of this.relays) if (r.ok) r.ws.send(JSON.stringify(['CLOSE', 'rz' + topic.slice(0, 16)]));
  }

  // send an encrypted message to whoever listens on this code
  send(code, msg) {
    const { topic, key } = derive(code);
    const ev = signEvent(this.sk, KIND, [['t', topic]], seal(key, { ...msg, ts: Date.now() }));
    this.seen.set(ev.id, Date.now());   // don't hand our own messages back to ourselves
    let sent = 0;
    for (const r of this.relays) if (r.ok) { r.ws.send(JSON.stringify(['EVENT', ev])); sent++; }
    return sent;
  }

  _open(r) {
    if (this.stopped) return;
    let ws;
    try { ws = new WebSocket(r.url, { handshakeTimeout: 8000, maxPayload: 256 * 1024 }); } catch { return this._retry(r); }
    r.ws = ws;
    ws.on('open', () => {
      r.ok = true; r.wait = 1000;
      for (const t of this.topics.keys()) this._sub(r, t);
      this.emit('status', this.online());
    });
    ws.on('message', (data) => this._onMessage(data));
    ws.on('close', () => { const was = r.ok; r.ok = false; if (was) this.emit('status', this.online()); this._retry(r); });
    ws.on('error', () => { /* close follows */ });
  }
  _retry(r) {
    if (this.stopped) return;
    clearTimeout(r.timer);
    r.timer = setTimeout(() => this._open(r), r.wait);
    r.wait = Math.min(60e3, r.wait * 2);
  }
  _sub(r, topic) {
    if (!r.ok) return;
    r.ws.send(JSON.stringify(['REQ', 'rz' + topic.slice(0, 16), { kinds: [KIND], '#t': [topic], since: Math.floor(Date.now() / 1000) - 30 }]));
  }
  _onMessage(data) {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!Array.isArray(m) || m[0] !== 'EVENT' || !m[2]) return;
    const ev = m[2];
    if (ev.kind !== KIND || typeof ev.content !== 'string' || this.seen.has(ev.id)) return;
    const tag = Array.isArray(ev.tags) && ev.tags.find((t) => t[0] === 't');
    const code = tag && this.topics.get(tag[1]);
    if (!code) return;
    this.seen.set(ev.id, Date.now());
    const msg = open(derive(code).key, ev.content);
    if (!msg || typeof msg.ts !== 'number' || Math.abs(Date.now() - msg.ts) > 120e3) return;   // stale or forged
    this.emit('message', code, msg);
  }
}

module.exports = { Rendezvous, newCode, cleanCode, showCode, derive, seal, open, RELAYS };
