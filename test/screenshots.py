#!/usr/bin/env python3
"""Makes the README screenshots (docs/screenshots/). Two RDPez instances on two separate
virtual screens: A (the helped PC, with a wallpaper) and B (the helper).
Run:  docker run --rm --shm-size=1g -v "$PWD":/app rdpez-e2e python3 test/screenshots.py
"""
import json, os, shutil, subprocess, tempfile, time
from playwright.sync_api import sync_playwright

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ELECTRON = os.path.join(APP, 'node_modules', 'electron', 'dist', 'electron')
OUT = os.path.join(APP, 'docs', 'screenshots')

def until(pg, expr, timeout=15000):
    end = time.time() + timeout / 1000
    while not pg.evaluate('() => !!(' + expr + ')'):
        if time.time() > end: raise AssertionError('timed out: ' + expr)
        pg.wait_for_timeout(200)

def page(ctx, name, timeout=60):
    end = time.time() + timeout
    while time.time() < end:
        for pg in ctx.pages:
            if pg.url.endswith(name): return pg
        ctx.pages[0].wait_for_timeout(250)
    raise AssertionError('no ' + name)

def main():
    os.makedirs(OUT, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='rdpez-shots-')
    procs = []
    try:
        # A: 1440x900 at 2x, wallpaper.  B: 1500x940.
        procs.append(subprocess.Popen(['Xvfb', ':81', '-screen', '0', '2880x1800x24', '-nolisten', 'tcp'], stderr=subprocess.DEVNULL))
        procs.append(subprocess.Popen(['Xvfb', ':82', '-screen', '0', '1500x940x24', '-nolisten', 'tcp'], stderr=subprocess.DEVNULL))
        time.sleep(1)
        wall = os.path.join(tmp, 'wall.png')
        subprocess.run(['convert', '-size', '2880x1800', 'gradient:#1b4c86-#071225', '(', '-size', '1800x1800', 'radial-gradient:#1aa39b-#071225', ')',
                        '-geometry', '+1500+600', '-compose', 'screen', '-composite', '-alpha', 'off', wall], check=True)
        # a full-screen picture window as the wallpaper (this virtual screen ignores root backgrounds)
        procs.append(subprocess.Popen(['feh', '--fullscreen', '--hide-pointer', '--no-menus', wall], env=dict(os.environ, DISPLAY=':81')))
        time.sleep(1)

        for who, disp, port, extra in [('A', ':81', 9311, ['--force-device-scale-factor=2']), ('B', ':82', 9312, [])]:
            d = os.path.join(tmp, who); os.makedirs(d)
            json.dump({'name': 'Alice-PC' if who == 'A' else 'Bob', 'panicKey': 'Control+F12'}, open(os.path.join(d, 'config.json'), 'w'))
            env = dict(os.environ, DISPLAY=disp, RDPEZ_CONFIG_DIR=d, ELECTRON_DISABLE_SECURITY_WARNINGS='1')
            procs.append(subprocess.Popen([ELECTRON, APP, '--no-sandbox', f'--remote-debugging-port={port}',
                '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] + extra,
                env=env, stdout=open(os.path.join(tmp, who + '.out'), 'w'), stderr=subprocess.STDOUT))
        time.sleep(5)

        with sync_playwright() as p:
            A = p.chromium.connect_over_cdp('http://127.0.0.1:9311').contexts[0]
            B = p.chromium.connect_over_cdp('http://127.0.0.1:9312').contexts[0]
            homeA, homeB = page(A, 'home.html'), page(B, 'home.html')
            until(homeA, "document.getElementById('netText').textContent.startsWith('Ready')", 30000)
            until(homeB, "document.getElementById('netText').textContent.startsWith('Ready')", 30000)
            homeA.wait_for_timeout(600)
            homeA.screenshot(path=f'{OUT}/home.png')
            homeA.click('.nav[data-page=security]'); homeA.wait_for_timeout(1500)
            homeA.screenshot(path=f'{OUT}/settings.png')
            homeA.click('.nav[data-page=home]')
            code = homeA.text_content('#myCode')

            homeB.fill('#theirCode', code)
            homeB.click('#connectForm button')
            viewer = page(B, 'viewer.html')
            ask = page(A, 'ask.html')
            until(viewer, "document.getElementById('title').textContent === 'Waiting for them'")
            until(ask, "document.getElementById('name').textContent === 'Bob'")
            ask.evaluate("() => { document.getElementById('ip').textContent = ''; }")   # no addresses in public images
            viewer.wait_for_timeout(700)
            viewer.screenshot(path=f'{OUT}/connecting.png')
            ask.screenshot(path=f'{OUT}/ask.png')
            try: ask.click('#allow', no_wait_after=True)
            except Exception: pass

            viewer.wait_for_selector('#bar:not([hidden])', timeout=20000)
            until(viewer, "document.getElementById('video').videoWidth > 0", 20000)
            homeA.evaluate("() => {}")
            chat = page(A, 'chat.html'); bar = page(A, 'bar.html')
            viewer.click('#chatBtn')
            viewer.fill('#chatIn', 'Hi! I can see your screen. Which app is giving you trouble?')
            viewer.click('#chatForm button')
            until(chat, "document.getElementById('msgs').textContent.includes('Which app')")
            chat.fill('#in', 'The printer settings, thanks for helping!')
            chat.click('#form button')
            until(viewer, "document.getElementById('msgs').textContent.includes('printer')")
            viewer.click('#micBtn'); bar.click('#micBtn')
            viewer.mouse.move(700, 500)
            viewer.wait_for_timeout(2500)
            viewer.evaluate("() => document.getElementById('bar').classList.remove('away')")
            viewer.screenshot(path=f'{OUT}/viewer.png')
            bar.screenshot(path=f'{OUT}/bar.png')
            chat.screenshot(path=f'{OUT}/chat.png')
            # the helped PC's whole screen: red bar at the top, chat at the bottom right
            subprocess.run(['import', '-window', 'root', '-resize', '50%', f'{OUT}/desktop.png'], env=dict(os.environ, DISPLAY=':81'), check=True)
            bar.click('#endBtn')
            viewer.wait_for_timeout(1000)
        print('screenshots written to', OUT)
    finally:
        for pr in procs[::-1]: pr.terminate()
        time.sleep(1)
        for pr in procs:
            if pr.poll() is None: pr.kill()
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == '__main__':
    main()
