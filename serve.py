#!/usr/bin/env python3
"""Dev server for the game, with caching off so edits show up on reload.

    python3 serve.py
    python3 serve.py --manifest     # just write music/tracks.json, for static hosting (GitHub Pages)

Serves http on :8000 and, if .certs/cert.pem + key.pem exist, https on :8443 (WebXR needs https).
Listens on the LAN. Paths with a dot-segment (.certs, .git, ...) are never served; the only exception
is /rootCA.pem, the public mkcert CA certificate, which the headset installs to trust the https cert.

/music/tracks.json lists the audio files in music/level, music/boss, music/menu, music/gameover and music/victory at
the moment it's requested, so tracks dropped into those folders are picked up on the next page load. It also lists sfx/,
whose files replace the game's synthesized sound effects. Byte-range requests
are supported, which Safari's audio player uses.
"""
import functools
import http.server
import json
import mimetypes
import os
import re
import urllib.parse
import ssl
import subprocess
import threading

ROOT = os.path.dirname(os.path.abspath(__file__))
CERTS = os.path.join(ROOT, ".certs")
HTTP_PORT, HTTPS_PORT = 8000, 8443
MUSIC = os.path.join(ROOT, "music")
AUDIO_EXT = (".m4a", ".mp3", ".aac", ".wav", ".ogg", ".opus", ".flac", ".webm")
mimetypes.add_type("audio/mp4", ".m4a")
mimetypes.add_type("audio/ogg", ".opus")
try:  # this Mac's Bonjour name, for the https address it prints (scutil is macOS-only)
    LOCAL_NAME = subprocess.run(["scutil", "--get", "LocalHostName"], capture_output=True, text=True).stdout.strip() + ".local"
except OSError:
    LOCAL_NAME = "localhost"


def track_manifest():
    out = {}
    for cat in ("level", "boss", "menu", "gameover", "victory"):
        folder = os.path.join(MUSIC, cat)
        names = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
        out[cat] = [f"music/{cat}/{urllib.parse.quote(n)}" for n in names if n.lower().endswith(AUDIO_EXT) and not n.startswith(".")]
    folder = os.path.join(ROOT, "sfx")
    names = sorted(os.listdir(folder)) if os.path.isdir(folder) else []
    out["sfx"] = [f"sfx/{urllib.parse.quote(n)}" for n in names if n.lower().endswith(AUDIO_EXT) and not n.startswith(".")]
    return json.dumps(out).encode()


class Handler(http.server.SimpleHTTPRequestHandler):
    range_left = None  # bytes still to send for a 206 response

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Accept-Ranges", "bytes")
        super().end_headers()

    def send_bytes(self, body, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        path = self.path.split("?", 1)[0]
        if path == "/rootCA.pem":
            with open(os.path.join(CERTS, "rootCA.pem"), "rb") as f:
                return self.send_bytes(f.read(), "application/x-x509-ca-cert")
        if path == "/music/tracks.json":
            return self.send_bytes(track_manifest(), "application/json")
        super().do_GET()

    def send_head(self):  # used by both GET and HEAD
        # check the decoded file path the request resolves to, so %2E and ../ tricks can't reach .certs
        rel = os.path.relpath(self.translate_path(self.path), ROOT)
        if rel.startswith("..") or any(part.startswith(".") for part in rel.split(os.sep) if part != "."):
            self.send_error(404)
            return None
        path = self.translate_path(self.path)
        match = re.fullmatch(r"bytes=(\d*)-(\d*)", self.headers.get("Range", "").strip())
        if not match or not os.path.isfile(path):
            return super().send_head()
        size = os.path.getsize(path)
        first, last = match.groups()
        if first:
            start, end = int(first), min(int(last) if last else size - 1, size - 1)
        else:  # "bytes=-N": the last N bytes
            start, end = max(0, size - int(last or 0)), size - 1
        if start > end:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.end_headers()
            return None
        f = open(path, "rb")
        f.seek(start)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(path))
        self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        self.end_headers()
        self.range_left = end - start + 1
        return f

    def copyfile(self, source, outputfile):
        if self.range_left is None:
            return super().copyfile(source, outputfile)
        while self.range_left > 0:
            chunk = source.read(min(65536, self.range_left))
            if not chunk:
                break
            outputfile.write(chunk)
            self.range_left -= len(chunk)


def server(port):
    return http.server.ThreadingHTTPServer(("0.0.0.0", port), functools.partial(Handler, directory=ROOT))


import sys
if "--manifest" in sys.argv:  # static hosts can't list folders, so write the list out as a file
    with open(os.path.join(MUSIC, "tracks.json"), "wb") as f:
        f.write(track_manifest())
    print("wrote music/tracks.json:", {k: len(v) for k, v in json.loads(track_manifest()).items()})
    sys.exit()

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
