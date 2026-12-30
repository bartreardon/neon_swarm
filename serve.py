#!/usr/bin/env python3
"""Dev server for the game, with caching off so edits show up on reload.

    python3 serve.py

Serves http on :8000 and, if .certs/cert.pem + key.pem exist, https on :8443 (WebXR needs https).
Listens on the LAN. Paths with a dot-segment (.certs, .git, ...) are never served; the only exception
is /rootCA.pem, the public mkcert CA certificate, which the headset installs to trust the https cert.
"""
import functools
import http.server
import os
import ssl
import subprocess
import threading

ROOT = os.path.dirname(os.path.abspath(__file__))
CERTS = os.path.join(ROOT, ".certs")
HTTP_PORT, HTTPS_PORT = 8000, 8443
LOCAL_NAME = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True, text=True).stdout.strip() + ".local"


class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/rootCA.pem":
            with open(os.path.join(CERTS, "rootCA.pem"), "rb") as f:
                body = f.read()
            self.send_response(200)
            self.send_header("Content-Type", "application/x-x509-ca-cert")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def send_head(self):  # used by both GET and HEAD
        # check the decoded file path the request resolves to, so %2E and ../ tricks can't reach .certs
        rel = os.path.relpath(self.translate_path(self.path), ROOT)
        if rel.startswith("..") or any(part.startswith(".") for part in rel.split(os.sep) if part != "."):
            self.send_error(404)
            return None
        return super().send_head()


def server(port):
    return http.server.ThreadingHTTPServer(("0.0.0.0", port), functools.partial(Handler, directory=ROOT))


servers = [server(HTTP_PORT)]
print(f"http   http://localhost:{HTTP_PORT}/")
cert, key = os.path.join(CERTS, "cert.pem"), os.path.join(CERTS, "key.pem")
if os.path.exists(cert) and os.path.exists(key):
    https = server(HTTPS_PORT)
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(cert, key)
    https.socket = ctx.wrap_socket(https.socket, server_side=True)
    servers.append(https)
    print(f"https  https://{LOCAL_NAME}:{HTTPS_PORT}/   (CA cert for the headset: http://<this-mac>:{HTTP_PORT}/rootCA.pem)")
print("Ctrl+C to stop")

for s in servers[1:]:
    threading.Thread(target=s.serve_forever, daemon=True).start()
try:
    servers[0].serve_forever()
except KeyboardInterrupt:
    pass
