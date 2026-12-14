<p align="center">
<img src="docs/logo.png" width="128" height="128" alt="RDPez logo">
</p>

<h1 align="center">RDPez</h1>
<p align="center">Remote desktop for Windows that goes straight from one PC to the other.<br>
Share a one-time code, click Allow, and the other person sees your screen, takes control, chats and talks to you.<br>
No account and no server.</p>

<p align="center"><a href="../../releases/latest"><b>Download for Windows</b></a></p>

<p align="center"><img src="docs/screenshots/viewer.png" alt="Controlling another PC with RDPez" width="900"><br>
<sub>The helper's window: the other PC's screen, with toolbar and chat</sub></p>

---

## How it works for people

1. Both people install RDPez and open it.
2. The person who needs help copies **their one-time code** (like `9283-8hsh-bsbr-beyn`) and sends it.
3. The helper pastes it in **Remote control** and clicks **Connect**.
4. On the helped PC a prompt asks **"Bob wants to connect"**: *Deny*, *View only* or *Allow control*.
5. When the session ends the code is used up. RDPez shows a new one, so an old code never works again.
6. While connected, the helped PC always shows:
   - a **red bar at the top** saying who is connected, with *Mic*, *Control on/off* and *End*;
   - a **chat box at the bottom right**. Because it's on that screen, both people see it.
7. Either side can turn on the **microphone** to talk.

## Screenshots

<table>
<tr>
<td width="50%"><img src="docs/screenshots/home.png" alt="Home"><br><b>Home</b> · your one-time code, and a box to paste someone else's</td>
<td width="50%"><img src="docs/screenshots/ask.png" alt="Allow prompt"><br><b>Allow?</b> · nobody gets in until you click Allow or View only</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/desktop.png" alt="The helped PC during a session"><br><b>While connected</b> · the red LIVE bar and the chat box stay on screen</td>
<td width="50%"><img src="docs/screenshots/settings.png" alt="Settings"><br><b>Settings</b> · microphone and speaker, emergency end key, control</td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/connecting.png" alt="Connecting"><br><b>Connecting</b> · find, connect, then wait for Allow</td>
<td width="50%"><img src="docs/screenshots/bar.png" alt="LIVE bar"><br><b>LIVE bar</b> · who is connected, mic, control on/off, emergency key, End</td>
</tr>
</table>

## Features

- Screen streaming (choose a screen when there are several; *Sharp / Balanced / Fast* quality)
- Mouse, wheel and keyboard control. Keys are sent by position, so different keyboard layouts on the two PCs still work
- Text chat and two-way voice, with mic and speaker choice, a level meter and a test sound in *Settings*
- One-time codes: a new code every time RDPez starts and after every session, plus a *New code* button
- Nobody gets in without a click on *Allow* (or *View only*) at the helped PC
- Someone who is denied three times gets no more prompts for 10 minutes
- The helped PC can switch to view-only or end the session at any moment
- **Emergency end key**: choose two keys (e.g. Ctrl + F12) in *Settings*. Pressing them on the helped PC ends every session at once,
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

- **A code only lets someone ask.** Getting in always needs a click on *Allow* or *View only* at that PC.
- Codes are 16 random characters (about 78 bits), so they can't be guessed, and each one works for one session only.
  Once a session ends, or on *New code*, the old code stops working.
- There is no unattended access: someone has to be at the helped PC to say yes.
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
it checks one-time codes (an old code no longer works), Allow/View only/Deny, picture, input (logged on Linux, since input injection is Windows-only),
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
