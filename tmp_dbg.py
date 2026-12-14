import http.server, pathlib, socketserver, threading
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent
WWW = ROOT / "app/src/main/assets/www"


class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


h = lambda *a, **k: Q(*a, directory=str(WWW), **k)
httpd = socketserver.TCPServer(("127.0.0.1", 0), h)
threading.Thread(target=httpd.serve_forever, daemon=True).start()
url = "http://127.0.0.1:%d/index.html" % httpd.server_address[1]

with sync_playwright() as pw:
    b = pw.chromium.launch()
    p = b.new_context(viewport={"width": 378, "height": 800}, locale="ko-KR").new_page()
    p.on("pageerror", lambda e: print("PAGEERR", e))
    p.on("console", lambda m: print("CONSOLE", m.type, m.text))
    p.goto(url)
    p.wait_for_timeout(1600)
    p.click('[data-act="auth:guest"]')
    p.wait_for_timeout(400)
    print("begin...")
    print(p.evaluate("""() => { try { Pvp.ghostWaitMs = 100; Pvp.begin(); return 'ok ' + (Pvp.state && Pvp.state.phase); }
      catch (e) { return 'ERR ' + e.message + ' | ' + (e.stack||'').split('\\n').slice(0,4).join(' // '); } }"""))
    p.wait_for_timeout(600)
    print("phase", p.evaluate("() => Pvp.state && Pvp.state.phase"), "screen", p.evaluate("() => App.screen"))
    print("pvpSet", p.evaluate("""() => { try { return Store.pvpSet(5).map(q=>q.id); } catch(e){ return 'ERR '+e.message; } }"""))
    b.close()
httpd.shutdown()
