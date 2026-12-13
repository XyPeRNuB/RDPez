<p align="center"><img src="src/assets/icon.png" width="120" alt="RDPez"></p>

<h1 align="center">RDPez</h1>
<p align="center">Remote desktop for Windows that goes straight from one PC to the other.<br>
Share a code, the other person sees your screen, takes control, chats and talks to you. No account and no server.</p>

---

## How it works for people

1. Both people install RDPez and open it.
2. The person who needs help reads out **their code** (like `K7M-4QX-29P`).
3. The helper types it in **Remote control** and clicks **Connect**.
4. On the helped PC a prompt asks **"Bob wants to connect"**: *Deny*, *View only* or *Allow control*.
   (Or the helper types the PC's password, if one is set.)
5. While connected, the helped PC always shows:
   - a **red bar at the top** saying who is connected, with *Mic*, *Control on/off* and *End*;
   - a **chat box at the bottom right**. Because it's on that screen, both people see it.
6. Either side can turn on the **microphone** to talk.

## Features

- Screen streaming (choose a screen when there are several; *Sharp / Balanced / Fast* quality)
- Mouse, wheel and keyboard control. Keys are sent by position, so different keyboard layouts on the two PCs still work
- Text chat and two-way voice
- Access: *Ask me every time*, *Password or ask me*, or *Password only* (for your own unattended PC)
- Wrong passwords lock the PC for 1 minute after 5 tries, doubling each time
- Someone who is denied three times gets no more prompts for 10 minutes
- The helped PC can switch to view-only or end the session at any moment
- **Emergency end key**: choose two keys (e.g. Ctrl + F12) in *Security*. Pressing them on the helped PC ends every session at once,
  even while the other person holds the mouse. It is only active during a session, shown on the red bar, and locked while someone is connected
- Tray icon and optional start with Windows

## Privacy: what goes where

| What | Where it goes |
|---|---|
| Screen, voice, chat, mouse and keyboard | **Directly between the two PCs** over WebRTC, encrypted (DTLS-SRTP). |
| Setup messages (about 2 KB: network addresses so the PCs can find each other) | Public [Nostr](https://nostr.com) relays as *ephemeral* events, which relays pass on and don't store. They're encrypted with AES-256-GCM using a key derived from the code (scrypt), so a relay sees only scrambled bytes plus your IP address. |
| "What is my public address?" | Public STUN servers (Google, Cloudflare). They learn your IP address and nothing else. |

There is **no relay (TURN) server**. If one of the two networks blocks direct connections (some mobile
carriers and office networks do), RDPez says it can't connect instead of routing your screen through someone else's server.

## Security model

- **The code is an address, not a key.** Knowing a code lets someone *ask*. Getting in still needs a click on *Allow* at
  that PC, or its password.
- The password is stored as PBKDF2-SHA256 (310,000 rounds). It's checked on the helped PC itself, after the
  encrypted connection is up, and is never sent to any relay.
- Want a fresh code? *New code* invalidates the old one and disconnects everyone.
- The pages inside the app have no Node.js access (context isolation, sandbox, strict CSP). Every request from the
  other PC is checked by the main process before anything is typed or clicked.

## Limits (Windows rules, not bugs)

- **UAC prompts and the lock screen** run on a secure desktop that no app can see or click into.
- Windows run **as administrator** ignore input from a normal app. Start RDPez as administrator if you need to control those.
- **Ctrl+Alt+Del** and **Win+L** can't be sent by apps. The *Keys* menu has Alt+Tab, the Windows key, Task Manager and more.
- The installer isn't code-signed yet, so Windows SmartScreen will warn the first time: *More info → Run anyway*.

## Download

Get `RDPez-Setup-x.y.z.exe` (installer) or `RDPez-Portable-x.y.z.exe` (no install) from
[Releases](../../releases).

## Build it yourself

```sh
npm ci
npm start                          # run from source
npm test                           # unit tests (codes, encryption, Win32 input layout, keymap)
npx electron-builder --win --x64   # dist/RDPez-Setup-*.exe and RDPez-Portable-*.exe
```

`test/e2e.py` starts two real RDPez instances on a virtual screen. They find each other through the public relays and
it checks password, Allow/View only/Deny, picture, input (logged on Linux, since input injection is Windows-only),
chat, voice, view-only and End:

```sh
docker build -t rdpez-e2e test/
docker run --rm --shm-size=1g -v "$PWD":/app rdpez-e2e python3 test/e2e.py
```

## How the pieces fit

```
src/main.js         settings, access checks, windows (home, viewer, bar, chat, prompt), tray
src/rendezvous.js   codes, encryption, Nostr relays (how the two apps find each other)
src/engine.js       the helped PC's side of WebRTC: screen capture, voice, chat, input forwarding
src/viewer.js       the helper's window: picture, mouse/keyboard, chat panel, mic
src/input.js        checks and tracks input; input-win.js sends it with Win32 SendInput (koffi)
src/keymap.js       KeyboardEvent.code -> PC scan codes
```

## Credits

- Icons: [Lucide](https://lucide.dev) (ISC). Font: [Outfit](https://fonts.google.com/specimen/Outfit) (SIL OFL 1.1, `src/assets/fonts/OFL.txt`).

## License

MIT. See [LICENSE](LICENSE).
