# Lokaler Server für die Karteikarten-App.
# Wie "python -m http.server", aber mit "no-cache", damit der Browser Änderungen sofort sieht.
import http.server
import os
import webbrowser

PORT = int(os.environ.get("KK_PORT", 8000))
os.chdir(os.path.dirname(os.path.abspath(__file__)))


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


http.server.ThreadingHTTPServer.allow_reuse_address = True
with http.server.ThreadingHTTPServer(("", PORT), NoCacheHandler) as httpd:
    print(f"Karteikarten-App laeuft unter http://localhost:{PORT}  (Fenster schliessen zum Beenden)")
    if not os.environ.get("KK_NOBROWSER"):
        webbrowser.open(f"http://localhost:{PORT}")
    httpd.serve_forever()
