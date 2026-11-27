import sys, functools, http.server, socketserver, threading
from playwright.sync_api import sync_playwright
DIST, SLUG, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
figs = sys.argv[4].split(',') if len(sys.argv) > 4 else []
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv = socketserver.TCPServer(('127.0.0.1',0), functools.partial(Q, directory=DIST)); port=srv.server_address[1]
threading.Thread(target=srv.serve_forever, daemon=True).start()
with sync_playwright() as p:
    b=p.chromium.launch()
    for theme in ['dark','light']:
        ctx=b.new_context(viewport={'width':1440,'height':950}, device_scale_factor=1)
        ctx.add_init_script(f"try{{localStorage.setItem('book-theme','{theme}')}}catch(e){{}}")
        pg=ctx.new_page(); pg.goto(f'http://127.0.0.1:{port}/{SLUG}.html'); pg.wait_for_timeout(500)
        pg.screenshot(path=f'{OUT}/{SLUG}-{theme}-top.png')
        for fid in figs:
            f=pg.locator('#'+fid); f.scroll_into_view_if_needed()
            steps = int(f.locator('.player input[type=range]').get_attribute('max') or 0) if f.locator('.player').count() else 0
            nxt=f.locator('.player button[aria-label="Next step"]')
            for i in range(min(3, steps)): nxt.click(); pg.wait_for_timeout(250)
            pg.wait_for_timeout(500)
            f.screenshot(path=f'{OUT}/{SLUG}-{fid}-{theme}.png')
        ctx.close()
    b.close()
