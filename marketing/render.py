import asyncio, sys, base64, json, os
from playwright.async_api import async_playwright
CODE = sys.argv[1]; OUT = sys.argv[2]; NFRAMES = int(sys.argv[3]); FPS = 30
TIMER = os.environ.get("TIMER") == "1"
PAGE = os.environ.get("PAGE", "file://" + os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dist-single/index.html"))
W, H = 540, 660
CSS = """
#rp-exit, .replay-tag, .rp-controls, #toast, .ad-slot, #leaves, #rp-title { display:none !important; }
#replay { padding: 0 !important; gap: 0 !important; height: 660px !important; min-height: 0 !important; display:block !important; position: relative; }
#replay .hud { position: absolute !important; left: 0; top: 0; width: 100px; padding: 12px 0 0 9px !important; margin: 0 !important; display:block !important; z-index: 2; }
#replay .hud-score { align-items: flex-start !important; text-align: left; }
#replay .hud-num { font-size: 40px !important; line-height: 1 !important; }
#replay .hud-num small { display: block; font-size: 14px !important; }
#replay .board-wrap { position: absolute !important; inset: 6px 0 6px 0; width: 540px !important; height: 648px !important; max-width: none !important; margin: 0 !important; padding: 0 !important; display: grid; place-items: center; }
#vtimer { position: absolute; right: 7px; top: 16px; font: 400 27px var(--display); color: var(--text); z-index: 2; }
#vtimer.low { color: var(--gold); }
#vlabel { position: absolute; right: 10px; top: 54px; font: 800 12px system-ui; color: var(--muted); letter-spacing: .08em; z-index:2; }
#vscore-label { position: absolute; left: 10px; top: 0px; }
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={"width": W, "height": H}, device_scale_factor=int(os.environ.get("SCALE", "2")))
        await pg.route("**/*googlesyndication*/**", lambda r: r.abort())
        await pg.add_init_script("""localStorage.setItem('ag.seenHow','1');
(() => { let T = 0; const q = []; performance.now = () => T;
  window.requestAnimationFrame = (cb) => { q.push(cb); return q.length; };
  window.cancelAnimationFrame = () => {};
  window.__step = (ms) => { T += ms; const cbs = q.splice(0); for (const cb of cbs) cb(T); };
})();""")
        await pg.goto(PAGE + "#replay=" + CODE)
        await pg.wait_for_timeout(1500)
        await pg.evaluate('window.__step(16)')
        await pg.wait_for_selector("#replay:not([hidden])", timeout=20000)
        await pg.add_style_tag(content=CSS + ("#replay .hud { display:none !important; }" if os.environ.get("NO_HUD") == "1" else ""))
        await pg.evaluate("""() => { const t=document.createElement('div'); t.id='vtimer'; document.querySelector('#replay').appendChild(t); }""")
        # restart from 0 for an exact start
        await pg.evaluate("document.querySelector('#rp-restart').click()")
        await pg.evaluate('window.__step(0)')
        os.makedirs(OUT, exist_ok=True)
        dt = 1000 / FPS
        for i in range(NFRAMES):
            t = i * dt
            left = max(0, 120000 - t); s = int((left + 999) // 1000)
            if TIMER: await pg.evaluate(f"(()=>{{const e=document.getElementById('vtimer'); e.textContent='{s//60}:{s%60:02d}'; e.classList.toggle('low', {s} <= 10);}})()")
            await pg.screenshot(path=f"{OUT}/f{i:05d}.jpg", type="jpeg", quality=88)
            await pg.evaluate(f'window.__step({(i+1)*dt - i*dt})')
        await b.close()
asyncio.run(main())
