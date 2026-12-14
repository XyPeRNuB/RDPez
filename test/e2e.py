#!/usr/bin/env python3
"""End-to-end test: two real RDPez instances on one virtual X display find each other
through the public relays, connect directly, and exercise one-time codes, Allow prompt,
picture, mouse/keyboard (logged, since injection is Windows-only), chat, mic and End.

Needs: Xvfb, Python Playwright (only used to attach over CDP), internet access.
Run from host/:  python3 test/e2e.py   (screenshots land in $SHOTS or ./.test-shots)
"""
import json, re, os, secrets, shutil, subprocess, sys, tempfile, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
ELECTRON = os.path.join(APP, 'node_modules', 'electron', 'dist', 'electron')
SHOTS = os.environ.get('SHOTS', os.path.join(APP, '.test-shots'))
def until(pg, expr, timeout=10000):
    # poll with evaluate (the app's CSP blocks Playwright's wait_for_function)
    end = time.time() + timeout / 1000
    while True:
        try:
            if pg.evaluate('() => !!(' + expr + ')'): return
        except Exception as e:
            if 'Target' in str(e) or 'closed' in str(e): raise
        if time.time() > end: raise AssertionError('timed out waiting for: ' + expr)
        pg.wait_for_timeout(200)

def click_closes(pg, sel):
    # the button closes its own window; Playwright may report that as the target closing
    try:
        pg.click(sel, no_wait_after=True)
    except Exception as e:
        if 'closed' not in str(e): raise

def step(msg):
    print(f'[{time.strftime("%H:%M:%S")}] {msg}', flush=True)

def main():
    os.makedirs(SHOTS, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='rdpez-e2e-')
    disp = ':77'
    xvfb = subprocess.Popen(['Xvfb', disp, '-screen', '0', '1600x900x24', '-nolisten', 'tcp'], stderr=subprocess.DEVNULL)
    procs = [xvfb]
    try:
        time.sleep(1)
        cfg = {'A': {'name': 'Alice-PC'}, 'B': {'name': 'Bob'}}
        ports = {'A': 9301, 'B': 9302}
        logs = {}
        for who, c in cfg.items():
            d = os.path.join(tmp, who); os.makedirs(d)
            json.dump(c, open(os.path.join(d, 'config.json'), 'w'))
            logs[who] = os.path.join(tmp, who + '-input.log')
            env = dict(os.environ, DISPLAY=disp, RDPEZ_CONFIG_DIR=d, RDPEZ_INPUT_LOG=logs[who], ELECTRON_DISABLE_SECURITY_WARNINGS='1')
            procs.append(subprocess.Popen([ELECTRON, APP, '--no-sandbox', f'--remote-debugging-port={ports[who]}',
                '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
                env=env, stdout=open(os.path.join(tmp, who + '.out'), 'w'), stderr=subprocess.STDOUT))
        time.sleep(4)

        with sync_playwright() as p:
            A = p.chromium.connect_over_cdp(f'http://127.0.0.1:{ports["A"]}').contexts[0]
            B = p.chromium.connect_over_cdp(f'http://127.0.0.1:{ports["B"]}').contexts[0]

            def page(ctx, name, timeout=30):
                end = time.time() + timeout
                while time.time() < end:
                    for pg in ctx.pages:
                        if pg.url.endswith(name):
                            return pg
                    ctx.pages[0].wait_for_timeout(250)   # lets Playwright see new windows (time.sleep would not)
                raise AssertionError(f'no {name} window; have ' + repr([pg.url for pg in ctx.pages]))

            def gone(ctx, name, timeout=10):
                end = time.time() + timeout
                while time.time() < end:
                    if not any(pg.url.endswith(name) for pg in ctx.pages): return
                    ctx.pages[0].wait_for_timeout(250)
                raise AssertionError(f'{name} still open')

            homeA, homeB = page(A, 'home.html'), page(B, 'home.html')
            step('waiting for relays')
            until(homeA, "document.getElementById('netText').textContent.startsWith('Ready')", 30000)
            until(homeB, "document.getElementById('netText').textContent.startsWith('Ready')", 30000)
            shown = homeA.text_content('#myCode')
            assert re.fullmatch(r'[a-z2-9]{4}(-[a-z2-9]{4}){3}', shown), shown
            step(f'A shows its code {shown}: {homeA.text_content("#netText")}')
            homeA.screenshot(path=f'{SHOTS}/home.png')
            homeA.click('.nav[data-page=security]'); homeA.wait_for_timeout(400)
            homeA.click('#panicChange')
            homeA.keyboard.press('Control+F11')
            until(homeA, "document.getElementById('panicMsg').textContent.startsWith('Saved')")
            assert homeA.text_content('#panicKeys') == 'Ctrl+F11', homeA.text_content('#panicKeys')
            step('emergency key set to Ctrl + F11 by pressing it')
            until(homeA, "document.getElementById('micSel').options.length > 1", 10000)
            w = 0
            for _ in range(20):   # the fake test microphone beeps now and then
                w = max(w, homeA.evaluate("() => parseFloat(document.getElementById('micMeter').style.width) || 0"))
                homeA.wait_for_timeout(100)
            assert w > 0, 'mic meter does not move'
            n = homeA.evaluate("() => document.getElementById('micSel').options.length")
            step(f'Settings lists {n} mic choices, meter at {w:.0f}%')
            homeA.screenshot(path=f'{SHOTS}/security.png')
            homeA.click('.nav[data-page=home]')

            # --- B pastes A's code, A clicks Allow control ---
            homeB.fill('#theirCode', shown.upper().replace('-', ' '))   # pasted sloppily still works
            homeB.click('#connectForm button')
            viewer = page(B, 'viewer.html')
            step('viewer window open, waiting to reach A')
            ask = page(A, 'ask.html', timeout=60)
            until(viewer, "document.getElementById('title').textContent === 'Waiting for them'", 10000)
            viewer.screenshot(path=f'{SHOTS}/connecting.png')
            until(ask, "document.getElementById('name').textContent === 'Bob'")
            step(f'A is asking: "{ask.text_content("h1")}" {ask.text_content("#ip")}')
            ask.screenshot(path=f'{SHOTS}/ask.png')
            click_closes(ask, '#allow')
            viewer.wait_for_selector('#bar:not([hidden])', timeout=20000)
            gone(A, 'ask.html')
            until(viewer, "document.getElementById('video').videoWidth > 0", 20000)
            w, h = viewer.evaluate("[document.getElementById('video').videoWidth, document.getElementById('video').videoHeight]")
            step(f'in session, picture {w}x{h}, chip={viewer.text_content("#ctlChip")}')
            assert viewer.text_content('#ctlChip') == 'Control'

            bar, chat = page(A, 'bar.html'), page(A, 'chat.html')
            until(bar, "document.getElementById('what').textContent.includes('Bob')")
            step(f'A bar: "{bar.text_content("#what")}"')

            # --- input ---
            open(logs['A'], 'a').close()
            box = viewer.locator('#video').bounding_box()
            viewer.mouse.click(box['x'] + box['width'] * 0.25, box['y'] + box['height'] * 0.5)
            viewer.mouse.wheel(0, 300)
            viewer.locator('#video').focus()
            viewer.keyboard.press('KeyA')
            viewer.keyboard.press('Shift+Digit1')
            time.sleep(1.5)
            events = [json.loads(l) for l in open(logs['A'])]
            moves = [e['move'] for e in events if 'move' in e]
            assert any(e.get('button') == 0 and e['down'] for e in events), events
            assert any(e.get('button') == 0 and not e['down'] for e in events), events
            assert any(e.get('key') == 'KeyA' and e['down'] for e in events), events
            assert any(e.get('key') == 'ShiftLeft' for e in events), events
            assert any('wheel' in e and e['wheel'][0] < 0 for e in events), events   # scrolled down -> negative
            mx, my = moves[-1]
            assert abs(mx - 400) <= 8 and abs(my - 450) <= 8, moves[-1]               # 25% of 1600, 50% of 900
            step(f'A received {len(events)} input events; click landed at {mx},{my}')

            # --- chat both ways ---
            viewer.click('#chatBtn')
            viewer.fill('#chatIn', 'hello from Bob')
            viewer.click('#chatForm button')
            until(chat, "document.getElementById('msgs').textContent.includes('hello from Bob')", 5000)
            chat.fill('#in', 'hi Bob, I see you')
            chat.click('#form button')
            until(viewer, "document.getElementById('msgs').textContent.includes('hi Bob, I see you')", 5000)
            step('chat works both ways')

            # --- voice ---
            viewer.click('#micBtn')
            until(viewer, "document.getElementById('micBtn').classList.contains('on')")
            bar.click('#micBtn')
            until(bar, "document.getElementById('micBtn').classList.contains('on')", 5000)
            time.sleep(2)
            rx = viewer.evaluate("""async () => { const v = document.getElementById('peerAudio');
                return !!(v.srcObject && v.srcObject.getAudioTracks()[0] && v.srcObject.getAudioTracks()[0].readyState === 'live'); }""")
            assert rx, 'no audio from A'
            time.sleep(2)
            va = viewer.evaluate("() => rdpezTest.audio()")
            ha = homeA.evaluate("() => rdpezTest.audio()")
            assert va['inPackets'] > 50 and va['inEnergy'] > 0.01, f'no sound reaching B: {va}'
            assert ha and ha[0]['inPackets'] > 50 and ha[0]['inEnergy'] > 0.01, f'no sound reaching A: {ha}'
            step(f"sound flows both ways (B got {va['inPackets']} packets, A got {ha[0]['inPackets']})")
            step('both microphones on, audio flowing')
            time.sleep(1)
            viewer.screenshot(path=f'{SHOTS}/viewer.png')
            bar.screenshot(path=f'{SHOTS}/bar.png'); chat.screenshot(path=f'{SHOTS}/chat.png')

            # --- control off from A ---
            bar.click('#ctlBtn')
            until(viewer, "document.getElementById('ctlChip').textContent === 'View only'", 5000)
            n = len(open(logs['A']).readlines())
            viewer.mouse.click(box['x'] + 50, box['y'] + 50)
            time.sleep(1)
            assert len(open(logs['A']).readlines()) == n, 'input got through in view-only'
            step('view only: input blocked')

            # --- End from A ---
            bar.click('#endBtn')
            until(viewer, "document.getElementById('title').textContent === 'Session ended'", 10000)
            gone(A, 'bar.html'); gone(A, 'chat.html')
            step('A ended it; bar and chat closed')
            viewer.click('#cancelBtn')
            gone(B, 'viewer.html')

            # --- the used code is gone; A shows a new one ---
            until(homeA, f"document.getElementById('myCode').textContent !== '{shown}'", 10000)
            old, shown = shown, homeA.text_content('#myCode')
            step(f'after the session A shows a new code {shown}')
            homeB = page(B, 'home.html')
            homeB.fill('#theirCode', old)
            homeB.click('#connectForm button')
            viewer = page(B, 'viewer.html')
            until(viewer, "document.getElementById('title').textContent === 'Could not connect'", 40000)
            assert not any(pg.url.endswith('ask.html') for pg in A.pages)
            step('the old code no longer reaches A: ' + viewer.text_content('#text'))
            viewer.click('#cancelBtn')
            gone(B, 'viewer.html')

            # --- new code: Allow prompt -> View only ---
            homeB.fill('#theirCode', shown)
            homeB.click('#connectForm button')
            viewer = page(B, 'viewer.html')
            ask = page(A, 'ask.html', timeout=60)
            click_closes(ask, '#view')
            gone(A, 'ask.html')
            viewer.wait_for_selector('#bar:not([hidden])', timeout=20000)
            assert viewer.text_content('#ctlChip') == 'View only'
            step('Allow prompt -> View only works')
            bar = page(A, 'bar.html')
            until(bar, "document.getElementById('panicHint').textContent === 'Ctrl + F11'")
            until(homeA, "document.getElementById('panicCard').classList.contains('locked')")
            r = homeA.evaluate("() => rdpez.invoke('settings', { panicOn: false })")
            assert r.get('error'), r
            step('emergency key shown on the bar, and locked while connected')
            subprocess.run(['xdotool', 'key', 'ctrl+F11'], env=dict(os.environ, DISPLAY=disp), check=True)
            until(viewer, "document.getElementById('title').textContent === 'Session ended'", 10000)
            gone(A, 'bar.html')
            step('pressing Ctrl + F11 on A ended the session at once')
            viewer.click('#cancelBtn')
            gone(B, 'viewer.html')

            # --- Deny (with the next new code) ---
            until(homeA, f"document.getElementById('myCode').textContent !== '{shown}'", 10000)
            shown = homeA.text_content('#myCode')
            homeB.fill('#theirCode', shown)
            homeB.click('#connectForm button')
            viewer = page(B, 'viewer.html')
            click_closes(page(A, 'ask.html', timeout=60), '#deny')
            until(viewer, "document.getElementById('text').textContent.includes('said no')", 10000)
            step('Deny works')
            viewer.screenshot(path=f'{SHOTS}/denied.png')
        print('E2E PASS')
    finally:
        for pr in procs[::-1]:
            pr.terminate()
        time.sleep(1)
        for pr in procs:
            if pr.poll() is None: pr.kill()
        if os.environ.get('KEEP'):
            print('kept', tmp)
        else:
            shutil.rmtree(tmp, ignore_errors=True)

if __name__ == '__main__':
    main()
