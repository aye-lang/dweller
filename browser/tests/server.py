# A local HTTP server for the browser's tests (tests/browser.rs). It
# serves the directory given as its argument on an ephemeral port of
# 127.0.0.1, prints the port on the first line of stdout, and adds a few
# routes that a file server cannot produce:
#
#   /redirect        302 to /basic.html
#   /ranged?size=N&name=X  a WAV file of N bytes of 8-bit mono sound at
#                    8000 Hz (N/8000 s) that answers Range requests with
#                    206 (the whole file with 200 when ?norange is there),
#                    each recorded in /log as "ranged X RANGE"
#   /attach?name=N&disposition=D&type=T&times=K  the body "attached N"
#                    (K times, 1) with Content-Disposition: D
#                    (attachment), filename="N" when there is a name, and
#                    Content-Type T (application/octet-stream)
#   /ws/NAME         a WebSocket that echoes each message (the last
#                    subprotocol offered, or ?protocol=P; ?setcookie=V
#                    sets the cookie ws=V; ?badaccept answers a wrong
#                    Sec-WebSocket-Accept). Text commands: "close:CODE:REASON"
#                    (the server closes), "header:cookie", "header:origin"
#                    (the handshake's header), "fragments" ("Hello" in two
#                    frames around a ping), "reserved" (a frame with RSV1),
#                    "drop" (the connection ends without a Close frame),
#                    "big:N" (N bytes, binary). /ws/refuse answers 403
#   /redirect-style  302 to /style/link.html (relative URLs resolve
#                    against the final URL)
#   /redirect-loop   302 to itself
#   /hops/N          302 to /hops/N-1; /hops/0 a small HTML page ("Hops")
#   /oauth/approve?redirect_uri=U&state=S&seen=X
#                    302 to U?code=c0de&state=S&seen=X (the sign-in
#                    origin sending a popup back to its opener's
#                    origin, tests/browser.rs `window_login_popup`)
#   /agent           the request's User-Agent, as text/plain
#   /gzip            an HTML page, gzip-encoded when the client accepts it
#   /latin1          an HTML page in ISO-8859-1, declared by Content-Type
#   /echo            (GET and POST) an HTML page that shows the request:
#                    its method, path, Content-Type, the fields of the
#                    query or of the body (urlencoded, multipart or
#                    text/plain) as "name = value" items, and the raw
#                    body (CR written as \r)
#   /echo-redirect   (POST) 303 to /echo?redirected=1
#   /fetch-echo      (any method) the request as JSON: its method, path,
#                    headers (names in lower case), body (as UTF-8 and in
#                    hex) and form fields (as /echo); HEAD gets no body;
#                    answers Access-Control-Allow-Origin: * and a CORS
#                    preflight (OPTIONS with Access-Control-Request-Method)
#   /fetch-redirect/STATUS  (any method) STATUS to /fetch-echo?redirected
#   /fetch-redirect-to?URL  (any method) 307 to URL
#   /fetch-status/STATUS  (any method) STATUS with the body "status STATUS"
#                    (none for 204), Content-Type text/plain, X-Status:
#                    STATUS and ACAO *
#   /preflight/NAME  (any method) records the method, path and
#                    Access-Control-Request-Headers (in /log) and answers
#                    ACAO *; OPTIONS also allows PUT and x-test for 60 s
#                    unless NAME has "deny"; a PUT to a NAME with "hop"
#                    is a 307 to NAME with "after" for "hop", with "cred"
#                    a 307 to a URL with credentials
#   /net/start       302 to /net/page.html, setting the cookies of COOKIES
#   /headers         the request's Accept, Accept-Language, Referer and
#                    Cookie headers, as text/plain
#   /log/NAME        (GET and POST) records the request (method, path,
#                    Accept, Referer, Cookie, Content-Type) and answers
#                    with a small body of the type of NAME's extension
#                    (`Cache-Control: no-store` when NAME has "nostore")
#   /fail/NAME       records the request (as /log/NAME) and closes the
#                    connection without an answer: a load that fails
#   /log             the recorded requests, one per line, sorted (requests
#                    made concurrently arrive in any order), as text/plain
#   /big             33 MiB of text (with Content-Length; /big?stream
#                    without, the end of the body closing the connection)
#   /meta-charset    a Windows-1252 page declared only by <meta charset>
#   /sleep?ms=N      after N ms: a small HTML page ("Slept", "slept N ms")
#   /gbk             a GBK page declared only by Content-Type
#   /slow/NAME       after 0.3 s: the file NAME of the directory when
#                    there is one (the query ignored), else a small body
#                    of the type of NAME's extension (as /log/NAME)
#   /delay/MS/NAME   after MS ms: as /slow/NAME (not counted in
#                    /slow-peak); `Cache-Control: no-store` when NAME
#                    has "nostore"
#   /slow-peak       the most /slow/ requests that were in flight at
#                    once, as text/plain
#   /acao/NAME       the file NAME (as /slow/NAME, at once) with
#                    Access-Control-Allow-Origin: the request's Origin (or
#                    *) and Access-Control-Allow-Credentials: true
#   /tao/NAME        the file NAME with Timing-Allow-Origin listing
#                    http://example.com and http://127.0.0.1:PORT
#   /cached/MODE/NAME  a style sheet `.MODE { color: rgb(1, 2, 3) }` with
#                    the cache headers of MODE: fresh (max-age=3600),
#                    etag (max-age=0 and an ETag), nocache (no-cache and
#                    an ETag), plain (none). A matching If-None-Match
#                    gets 304. Each request is logged ("cached MODE
#                    200" or "... 304", see /log).
#   /cached-file/MODE/NAME  the file NAME (as /tao/NAME) with the cache
#                    headers of MODE (as /cached/); a matching
#                    If-None-Match gets 304 (logged as /cached/)
#   /ordered/NAME      an empty response after 50 ms, typed by NAME's
#                    extension; /order lists the NAMEs in the order the
#                    requests arrived, /order-at with the ms since the
#                    server started (NAME:MS); a NAME that starts with
#                    "slow" takes 400 ms
#   /logged-acao/NAME  as /acao/NAME, recording the request (method,
#                    path, Origin, Cookie) in /log
#   /meta/NAME       (GET and POST) records the request's method, path,
#                    Sec-Fetch-Site, -Mode, -Dest, -User, Origin and
#                    Referer in /meta-log and answers as /log/NAME
#   /meta-log        the requests /meta/ recorded, sorted
#   /policy/POLICY/NAME  the file NAME with Referrer-Policy: POLICY
#   /policy-redirect/POLICY/NAME  302 to /meta/NAME with Referrer-Policy: POLICY
#   /see/NAME        (POST) 303 to /meta/NAME
#   /with-other/NAME?other=URL  the HTML file NAME with each $OTHER
#                    replaced by URL (a page that names another origin)
#   /csp/NAME?other=URL  the file csp/NAME with one Content-Security-Policy
#                    header per line of csp/NAME.policy (when there is
#                    one), each $OTHER replaced by URL, and the lines
#                    "Name: value" of csp/NAME.headers as headers
#   /nosniff/NAME    the file NAME with X-Content-Type-Options: nosniff
#   /coop/POLICY/NAME  the file NAME with Cross-Origin-Opener-Policy: POLICY
#   /cookie-module?acao&acac  a JS module that records the request's
#                    Cookie header; `acao` echoes Origin in
#                    Access-Control-Allow-Origin, `acac` adds
#                    Access-Control-Allow-Credentials: true
#   /held/NAME       as /slow/NAME, but answered once a /held-now
#                    request counted it instead of after 0.3 s
#   /after-fail/NAME as /slow/NAME, but answered once a /fail/ request
#                    was closed without an answer (waits stop after
#                    HOLD_LIMIT s, which only a broken browser reaches)
#   /parts/NAME?KEY  the HTML file NAME in two parts, cut at its
#                    "<!--rest-->": the first at once (no Content-Length),
#                    the rest once /parts-go?KEY was asked for (waits stop
#                    after HOLD_LIMIT s)
#   /parts-go?KEY    answers at once, every time, and lets the /parts/
#                    request of KEY go on
#   /held-now        once a /held/ request is in flight, the number in
#                    flight, as text/plain; then it answers them
#                    (waits stop after HOLD_LIMIT s, which only a broken
#                    browser reaches)
#   /held-now?A,B    as /held-now, but once the /held/ requests whose
#                    queries are A and B are in flight (requests on
#                    separate connections arrive in any order)
#   /event-stream-open?KEY  a text/event-stream response that sends the
#                    event "held" and stays open until
#                    /event-stream-end?KEY, then sends "last" and ends
#                    ("timeout" after HOLD_LIMIT s)
#   /trickle?KEY     a text/plain response that sends "." every 10 ms
#                    until /event-stream-end?KEY or the client closes it
#                    (or HOLD_LIMIT s)
#   /hang/NAME?KEY   never answered: holds the request until the client
#                    closes the connection (or HOLD_LIMIT s) and records
#                    that it was closed; KEY (or NAME) names it
#   /hang-started?A,B  once the /hang/ requests A and B arrived, "started"
#   /hang-closed?A,B "A closed B open": whether the client closed each
#                    /hang/ request, waiting up to CLOSE_LIMIT s for all
#   /hang-took?KEY   the seconds from the last /hang/ request of KEY to the
#                    client's close ("%.1f"), waiting up to CLOSE_LIMIT s
#                    for the close ("open" without one)
#   /head-hang?KEY   the head of a 200 text/javascript response, then as
#                    /hang/: no byte of the body
#   /drip/MS/N?KEY   a script in N parts, one every MS ms, then the line
#                    `window.dripped = N;` (no Content-Length)
#   /samesite/...    (GET and POST) the SameSite fixture (P10.21), on the
#                    hosts 127.0.0.1 and localhost of one port (two
#                    sites): /set sets strict, lax, dflt (no SameSite)
#                    and none (SameSite=None without Secure: rejected);
#                    /show a page "METHOD cookies: ..." of the Cookie
#                    header; /echo the Cookie header as text/plain;
#                    /omit-set the same, setting `omitted`; /script.js a
#                    script showing the cookies it was sent; /go?to=U a
#                    302 to U; /embed?host=H a page with an iframe of
#                    H's /log/samesite-frame.html, H's /script.js and fetch() of H's /echo
#                    with each credentials mode (and XHR with and without
#                    withCredentials); /nav?method=M&to=U a page whose
#                    script submits a form to U by M
import base64
import gzip
import hashlib
import html
import http.server
import json
import mimetypes
import os
import re
import secrets
import select
import socket
import socketserver
import ssl
import sys
import threading
import time
import urllib.parse


class QuickServer(http.server.ThreadingHTTPServer):
    """A ThreadingHTTPServer that binds without `socket.getfqdn`: that
    reverse lookup of the address takes about 35 s on the macOS CI runners
    (DV2b), and a test waits for the port line printed after the bind."""

    def server_bind(self):
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]


ROOT = sys.argv[1]

COOKIES = [
    "a=1; Path=/",
    "b=2",
    "c=3; Domain=example.com; Path=/",
    "s=4; Secure; Path=/",
    "p=5; Max-Age=3600; Path=/",
    "gone=6; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT",
    "h=7; Path=/; HttpOnly",
    "__Host-x=8; Path=/",
    "d=9; Domain=127.0.0.1; Path=/; SameSite=Lax",
]

LOG = []
ORDER = []
ORDER_AT = []
START = time.time()
CACHED_TAG = '"v1"'
CACHED = {
    "fresh": [("Cache-Control", "max-age=3600")],
    "etag": [("Cache-Control", "max-age=0"), ("ETag", CACHED_TAG)],
    "nocache": [("Cache-Control", "no-cache"), ("ETag", CACHED_TAG)],
    "plain": [],
}
META = []

SLOW = {"now": 0, "peak": 0}
SLOW_LOCK = threading.Lock()

# The /held/ requests in flight (and the queries of those), and the
# number of /held-now requests answered: a /held/ request waits until
# that number changes.
HELD = {"now": 0, "counted": 0, "failed": 0, "queries": []}
HELD_CHANGED = threading.Condition()
HOLD_LIMIT = 30

# The keys /parts-go was asked for: a /parts/ request sends its rest once
# its key is here.
PARTS_GONE = set()
PARTS_CHANGED = threading.Condition()
# The keys of the /event-stream-open responses that may end.
STREAM_ENDED = set()
STREAM_CHANGED = threading.Condition()

# The /hang/ requests by key: "open" while held, "closed" once the client
# closed the connection, and the seconds until that close.
HANGS = {}
HANG_TOOK = {}
HANG_CHANGED = threading.Condition()
CLOSE_LIMIT = 5

# The login fixture: the accounts, the CSRF tokens handed out and the
# signed-in sessions (sid -> user name).
USERS = {"alice": ("wonderland", "Alice Liddell")}
CSRF = set()
SESSIONS = {}
LOGIN_LOCK = threading.Lock()
SESSION_AGE = 30 * 24 * 3600
BASIC = "Basic " + __import__("base64").b64encode(b"alice:wonderland").decode()

BODIES = {
    ".css": ("text/css", b"p { color: green }"),
    ".js": ("text/javascript", b"window.fromScript = 1;"),
    ".png": ("image/png", b"not really a png"),
}


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def log_message(self, *args):
        pass

    def reply(self, status, headers, body=b""):
        self.send_response(status)
        for name, value in headers:
            self.send_header(name, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def hold(self, query):
        """Waits until a /held-now request counted this request, whose
        query is `query`."""
        with HELD_CHANGED:
            counted = HELD["counted"]
            HELD["now"] += 1
            HELD["queries"].append(query)
            HELD_CHANGED.notify_all()
            HELD_CHANGED.wait_for(lambda: HELD["counted"] > counted, HOLD_LIMIT)
            HELD["now"] -= 1
            HELD["queries"].remove(query)

    def parts(self, path):
        """/parts/NAME?KEY: the file's first part, then (once
        /parts-go?KEY was asked for) the rest; the end closes the
        connection."""
        split = urllib.parse.urlsplit(path)
        with open(os.path.join(ROOT, split.path[len("/parts/"):]), "rb") as f:
            first, _, rest = f.read().partition(b"<!--rest-->")
        with PARTS_CHANGED:
            PARTS_GONE.discard(split.query)
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(first)
        self.wfile.flush()
        with PARTS_CHANGED:
            PARTS_CHANGED.wait_for(lambda: split.query in PARTS_GONE, HOLD_LIMIT)
        self.wfile.write(rest)
        self.close_connection = True

    def reply_file(self, path, extra=()):
        """The file `path` (the query ignored) of the directory when there
        is one, else a small body of the type of its extension, with the
        `extra` headers."""
        name = urllib.parse.unquote(path.split("?", 1)[0])
        file = os.path.realpath(os.path.join(ROOT, name))
        if file.startswith(os.path.realpath(ROOT) + os.sep) and os.path.isfile(file):
            with open(file, "rb") as f:
                data = f.read()
            ctype = mimetypes.guess_type(file)[0] or "application/octet-stream"
        else:
            ctype, data = BODIES.get(name[name.rfind("."):], ("text/plain", b"slow"))
        headers = [("Content-Type", ctype)] + list(extra)
        if "nostore" in name:
            headers.append(("Cache-Control", "no-store"))
        self.reply(200, headers, data)

    def do_GET(self):
        path = self.path
        if path.startswith("/ws/"):
            self.web_socket(path)
        elif path.startswith("/fetch-"):
            self.fetch_route()
        elif path == "/redirect":
            self.reply(302, [("Location", "/basic.html")])
        elif path == "/redirect-style":
            self.reply(302, [("Location", "/style/link.html")])
        elif path == "/canvas-image-redirect":
            port = self.server.server_address[1]
            self.reply(302, [("Location", f"http://localhost:{port}/paint/img/photo.png")])
        elif path == "/redirect-loop":
            self.reply(302, [("Location", "/redirect-loop")])
        elif path.startswith("/hops/"):
            n = int(path[len("/hops/"):])
            if n > 0:
                self.reply(302, [("Location", "/hops/%d" % (n - 1))])
            else:
                self.reply(200, [("Content-Type", "text/html")], b"<title>Hops</title><p>hops</p>")
        elif path.startswith("/oauth/approve?"):
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(path).query)
            back = query.get("redirect_uri", ["/"])[0]
            extra = urllib.parse.urlencode({"code": "c0de", "state": query.get("state", [""])[0], "seen": query.get("seen", [""])[0]})
            self.reply(302, [("Location", back + "?" + extra)])
        elif path.startswith("/ranged"):
            self.ranged(path)
        elif path.startswith("/attach"):
            query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(path).query))
            disposition = query.get("disposition", "attachment")
            if "name" in query:
                disposition += '; filename="' + query["name"] + '"'
            body = ("attached " + query.get("name", "")).encode()
            self.reply(200, [("Content-Type", query.get("type", "application/octet-stream")), ("Content-Disposition", disposition)], body * int(query.get("times", "1")))
        elif path == "/event-stream":
            last = self.headers.get("Last-Event-ID")
            body = b"id: 7\r\nretry: 50\r\n: comment\r\nevent: first\r\ndata: one\r\n\r\n" if last is None else b"data: back " + last.encode() + b"\n\n"
            self.reply(200, [("Content-Type", "text/event-stream"), ("Cache-Control", "no-store")], body)
        elif path.startswith("/event-stream-open?"):
            query = path.split("?", 1)[1]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.end_headers()
            self.wfile.write(b"data: held\n\n")
            self.wfile.flush()
            with STREAM_CHANGED:
                ended = STREAM_CHANGED.wait_for(lambda: query in STREAM_ENDED, HOLD_LIMIT)
            self.wfile.write(b"data: last\n\n" if ended else b"data: timeout\n\n")
        elif path.startswith("/trickle?"):
            query = path.split("?", 1)[1]
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            end = time.monotonic() + HOLD_LIMIT
            try:
                while query not in STREAM_ENDED and time.monotonic() < end:
                    self.wfile.write(b".")
                    self.wfile.flush()
                    time.sleep(0.01)
            except OSError:
                pass
        elif path.startswith("/event-stream-end?"):
            with STREAM_CHANGED:
                STREAM_ENDED.add(path.split("?", 1)[1])
                STREAM_CHANGED.notify_all()
            self.reply(200, [("Content-Type", "text/plain")], b"ended")
        elif path == "/event-stream-html":
            self.reply(200, [("Content-Type", "text/html")], b"data: x\n\n")
        elif path == "/agent":
            agent = self.headers.get("User-Agent", "")
            self.reply(200, [("Content-Type", "text/plain")], agent.encode() + b"\n")
        elif path == "/gzip":
            body = b"<p>" + b"compressed " * 50 + b"</p>"
            headers = [("Content-Type", "text/html; charset=utf-8")]
            if "gzip" in self.headers.get("Accept-Encoding", ""):
                body = gzip.compress(body)
                headers.append(("Content-Encoding", "gzip"))
            self.reply(200, headers, body)
        elif path == "/latin1":
            body = "<p>Café à la crème</p>".encode("latin-1")
            self.reply(200, [("Content-Type", "text/html; charset=ISO-8859-1")], body)
        elif path == "/echo" or path.startswith("/echo?"):
            self.echo("GET", b"")
        elif path == "/net/start":
            self.reply(302, [("Location", "/net/page.html")] + [("Set-Cookie", c) for c in COOKIES])
        elif path == "/headers":
            lines = "".join(
                "%s: %s\n" % (name, self.headers.get(name, ""))
                for name in ["Accept", "Accept-Language", "Referer", "Cookie"]
            )
            self.reply(200, [("Content-Type", "text/plain")], lines.encode())
        elif path == "/log":
            self.reply(200, [("Content-Type", "text/plain")], "".join(sorted(LOG)).encode())
        elif path == "/meta-log":
            self.reply(200, [("Content-Type", "text/plain")], "".join(sorted(META)).encode())
        elif path.startswith("/meta/"):
            self.log_metadata("GET")
        elif path.startswith("/policy-redirect/"):
            policy, _, name = path[len("/policy-redirect/"):].partition("/")
            self.reply(302, [("Location", "/meta/" + name), ("Referrer-Policy", policy)])
        elif path.startswith("/policy/"):
            policy, _, name = path[len("/policy/"):].partition("/")
            self.reply_file(name, [("Referrer-Policy", policy)])
        elif path.startswith("/cached/"):
            mode = path[len("/cached/"):].partition("/")[0]
            headers = CACHED[mode] + [("Content-Type", "text/css")]
            if self.headers.get("If-None-Match") == CACHED_TAG:
                LOG.append("cached %s 304\n" % mode)
                self.reply(304, headers)
            else:
                LOG.append("cached %s 200\n" % mode)
                self.reply(200, headers, (".%s { color: rgb(1, 2, 3) }" % mode).encode())
        elif path.startswith("/cached-file/"):
            mode, _, name = path[len("/cached-file/"):].partition("/")
            if self.headers.get("If-None-Match") == CACHED_TAG:
                LOG.append("cached-file %s %s 304\n" % (mode, name))
                self.reply(304, CACHED[mode])
            else:
                LOG.append("cached-file %s %s 200\n" % (mode, name))
                self.reply_file(name, CACHED[mode])
        elif path.startswith("/ordered/"):
            name = path[len("/ordered/"):]
            ORDER.append(name)
            ORDER_AT.append("%s:%d" % (name, (time.time() - START) * 1000))
            time.sleep(0.4 if name.startswith("slow") else 0.05)
            kind = {"css": "text/css", "js": "text/javascript", "html": "text/html"}.get(name.rpartition(".")[2], "image/png")
            self.reply(200, [("Content-Type", kind), ("Cache-Control", "no-store")], b"")
        elif path == "/order-at":
            self.reply(200, [("Content-Type", "text/plain"), ("Cache-Control", "no-store")], " ".join(ORDER_AT).encode())
        elif path == "/order":
            self.reply(200, [("Content-Type", "text/plain"), ("Cache-Control", "no-store")], " ".join(ORDER).encode())
        elif path.startswith("/log/"):
            self.log_request_line("GET")
        elif path.startswith("/fail/"):
            LOG.append("GET " + path + "\n")
            self.close_connection = True
            try:
                self.connection.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            with HELD_CHANGED:
                HELD["failed"] += 1
                HELD_CHANGED.notify_all()
        elif path.startswith("/after-fail/"):
            with HELD_CHANGED:
                HELD_CHANGED.wait_for(lambda: HELD["failed"] > 0, HOLD_LIMIT)
            self.reply_file(path[len("/after-fail/"):])
        elif path.startswith("/acao/"):
            origin = self.headers.get("Origin", "*")
            self.reply_file(path[len("/acao/"):], [("Access-Control-Allow-Origin", origin), ("Access-Control-Allow-Credentials", "true")])
        elif path.startswith("/tao/"):
            port = self.server.server_address[1]
            self.reply_file(path[len("/tao/"):], [("Timing-Allow-Origin", f"http://example.com, http://127.0.0.1:{port}")])
        elif path.startswith("/logged-acao/"):
            LOG.append("GET %s origin=%s cookie=%s\n" % (path, self.headers.get("Origin", ""), self.headers.get("Cookie", "")))
            origin = self.headers.get("Origin", "*")
            self.reply_file(path[len("/logged-acao/"):], [("Access-Control-Allow-Origin", origin), ("Access-Control-Allow-Credentials", "true")])
        elif path.startswith("/with-other/"):
            parts = urllib.parse.urlsplit(path)
            other = dict(urllib.parse.parse_qsl(parts.query)).get("other", "")
            with open(os.path.join(ROOT, parts.path[len("/with-other/"):]), "rb") as f:
                page = f.read().replace(b"$OTHER", other.encode())
            self.reply(200, [("Content-Type", "text/html")], page)
        elif path.startswith("/csp/"):
            self.csp_page(path)
        elif path.startswith("/cookie-module?"):
            self.cookie_module()
        elif path.startswith("/coop/"):
            policy, _, name = path[len("/coop/"):].partition("/")
            self.reply_file(name, [("Cross-Origin-Opener-Policy", policy)])
        elif path.startswith("/nosniff/"):
            self.reply_file(path[len("/nosniff/"):], [("X-Content-Type-Options", "nosniff")])
        elif path.startswith("/hang/"):
            self.hang(path)
        elif path.startswith("/hang-took?"):
            key = urllib.parse.urlsplit(path).query
            with HANG_CHANGED:
                HANG_CHANGED.wait_for(lambda: HANGS.get(key) == "closed", CLOSE_LIMIT)
                took = b"%.1f\n" % HANG_TOOK[key] if HANGS.get(key) == "closed" else b"open\n"
            self.reply(200, [("Content-Type", "text/plain"), ("Cache-Control", "no-store")], took)
        elif path.startswith("/head-hang?"):
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript")
            self.end_headers()
            self.wfile.flush()
            self.hang(path)
        elif path.startswith("/drip/"):
            self.drip(path)
        elif path.startswith("/hang-started?"):
            names = urllib.parse.urlsplit(path).query.split(",")
            with HANG_CHANGED:
                HANG_CHANGED.wait_for(lambda: all(n in HANGS for n in names), HOLD_LIMIT)
            self.reply(200, [("Content-Type", "text/plain"), ("Cache-Control", "no-store")], b"started\n")
        elif path.startswith("/hang-closed?"):
            names = urllib.parse.urlsplit(path).query.split(",")
            with HANG_CHANGED:
                HANG_CHANGED.wait_for(lambda: all(HANGS.get(n) == "closed" for n in names), CLOSE_LIMIT)
                said = " ".join("%s %s" % (n, HANGS.get(n, "never")) for n in names)
            self.reply(200, [("Content-Type", "text/plain"), ("Cache-Control", "no-store")], said.encode() + b"\n")
        elif path.startswith("/held/"):
            self.hold(urllib.parse.urlsplit(path).query)
            self.reply_file(path[len("/held/"):])
        elif path.startswith("/parts/"):
            self.parts(path)
        elif path.startswith("/parts-go?"):
            with PARTS_CHANGED:
                PARTS_GONE.add(urllib.parse.urlsplit(path).query)
                PARTS_CHANGED.notify_all()
            self.reply(200, [("Content-Type", "text/plain"), ("Cache-Control", "no-store")], b"go\n")
        elif path == "/held-now" or path.startswith("/held-now?"):
            names = [q for q in urllib.parse.urlsplit(path).query.split(",") if q]
            with HELD_CHANGED:
                HELD_CHANGED.wait_for(
                    lambda: HELD["now"] > 0 and all(q in HELD["queries"] for q in names),
                    HOLD_LIMIT,
                )
                now = HELD["now"]
                HELD["counted"] += 1
                HELD_CHANGED.notify_all()
            self.reply(200, [("Content-Type", "text/plain")], b"%d\n" % now)
        elif path.startswith("/slow/"):
            with SLOW_LOCK:
                SLOW["now"] += 1
                SLOW["peak"] = max(SLOW["peak"], SLOW["now"])
            time.sleep(0.3)
            with SLOW_LOCK:
                SLOW["now"] -= 1
            self.reply_file(path[len("/slow/"):])
        elif path.startswith("/delay/"):
            ms, _, name = path[len("/delay/"):].partition("/")
            time.sleep(int(ms) / 1000)
            self.reply_file(name)
        elif path.startswith("/sleep?ms="):
            ms = int(path[len("/sleep?ms="):])
            time.sleep(ms / 1000)
            body = b"<title>Slept</title><p>slept %d ms</p>" % ms
            self.reply(200, [("Content-Type", "text/html")], body)
        elif path == "/slow-peak":
            self.reply(200, [("Content-Type", "text/plain")], b"%d\n" % SLOW["peak"])
        elif path == "/big":
            self.reply(200, [("Content-Type", "text/plain")], b"x" * (33 << 20))
        elif path == "/big?16":
            self.reply(200, [("Content-Type", "application/octet-stream")], b"x" * (16 << 20))
        elif path == "/big?stream":
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            for _ in range(33):
                self.wfile.write(b"x" * (1 << 20))
        elif path == "/gbk":
            body = "<title>\u4e2d\u6587</title><p>\u4e2d\u6587\u7f51\u9875</p>".encode("gbk")
            self.reply(200, [("Content-Type", "text/html; charset=GBK")], body)
        elif path == "/login" or path.startswith("/login?"):
            self.login_form()
        elif path == "/account":
            self.account()
        elif path == "/logout":
            self.logout()
        elif path == "/basic":
            self.basic()
        elif path.startswith("/sso/"):
            self.sso()
        elif path.startswith("/samesite/"):
            self.samesite("GET")
        elif path == "/meta-charset":
            body = "<meta charset=windows-1252><p>\u201cquoted\u201d caf\u00e9</p>".encode("cp1252")
            self.reply(200, [("Content-Type", "text/html")], body)
        else:
            super().do_GET()

    def web_socket(self, path):
        key = self.headers.get("Sec-WebSocket-Key")
        if path.startswith("/ws/refuse") or self.headers.get("Upgrade", "").lower() != "websocket" or not key:
            self.reply(403, [("Content-Type", "text/plain")], b"refused")
            return
        query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(path).query, keep_blank_values=True))
        accept = base64.b64encode(hashlib.sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()).decode()
        offered = [p.strip() for p in self.headers.get("Sec-WebSocket-Protocol", "").split(",") if p.strip()]
        self.protocol_version = "HTTP/1.1"
        self.send_response(101)
        self.send_header("Upgrade", "websocket")
        self.send_header("Connection", "Upgrade")
        self.send_header("Sec-WebSocket-Accept", "wrong" if "badaccept" in query else accept)
        if "protocol" in query or offered:
            self.send_header("Sec-WebSocket-Protocol", query.get("protocol") or offered[-1])
        if "setcookie" in query:
            self.send_header("Set-Cookie", "ws=" + query["setcookie"] + "; Path=/")
        self.end_headers()
        self.close_connection = True
        self.connection.settimeout(HOLD_LIMIT)
        try:
            self.web_socket_echo()
        except (OSError, EOFError):
            pass

    def ws_send(self, opcode, payload, fin=True, first=None):
        head = bytes([(0x80 if fin else 0) | opcode]) if first is None else bytes([first])
        n = len(payload)
        if n < 126:
            head += bytes([n])
        elif n < 65536:
            head += bytes([126]) + n.to_bytes(2, "big")
        else:
            head += bytes([127]) + n.to_bytes(8, "big")
        self.wfile.write(head + payload)
        self.wfile.flush()

    def ws_read(self, n):
        data = self.rfile.read(n)
        if len(data) < n:
            raise EOFError
        return data

    def ws_frame(self):
        b0, b1 = self.ws_read(2)
        n = b1 & 0x7F
        if n == 126:
            n = int.from_bytes(self.ws_read(2), "big")
        elif n == 127:
            n = int.from_bytes(self.ws_read(8), "big")
        mask = self.ws_read(4) if b1 & 0x80 else b"\0\0\0\0"
        data = bytes(c ^ mask[i & 3] for i, c in enumerate(self.ws_read(n)))
        return b0 & 0x80 != 0, b0 & 0x0F, bool(b1 & 0x80), data

    def web_socket_echo(self):
        """Echoes each message; the text messages below are commands."""
        parts = b""
        kind = 0
        while True:
            fin, opcode, masked, data = self.ws_frame()
            if not masked:
                self.ws_send(8, (1002).to_bytes(2, "big"))
                return
            if opcode == 8:
                self.ws_send(8, data[:2])
                return
            if opcode == 9:
                self.ws_send(10, data)
                continue
            if opcode == 10:
                continue
            if opcode != 0:
                kind = opcode
                parts = b""
            parts += data
            if not fin:
                continue
            text = parts.decode("utf-8", "replace") if kind == 1 else ""
            if text.startswith("close:"):
                _, code, reason = text.split(":", 2)
                self.ws_send(8, int(code).to_bytes(2, "big") + reason.encode())
                self.ws_frame()
                return
            if text == "header:cookie":
                self.ws_send(1, self.headers.get("Cookie", "-").encode())
            elif text == "header:origin":
                self.ws_send(1, self.headers.get("Origin", "-").encode())
            elif text == "fragments":
                self.ws_send(1, b"Hel", fin=False)
                self.ws_send(9, b"ping")
                self.ws_send(0, b"lo")
            elif text == "reserved":
                self.ws_send(1, b"x", first=0xC1)
            elif text == "drop":
                return
            elif text.startswith("big:"):
                self.ws_send(2, bytes(i & 0xFF for i in range(int(text[4:]))))
            else:
                self.ws_send(kind, parts)

    def ranged(self, path):
        query = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(path).query, keep_blank_values=True))
        size = int(query.get("size", "200000"))
        data = bytes(128 + (i % 64) for i in range(size))
        wav = b"RIFF" + (36 + size).to_bytes(4, "little") + b"WAVEfmt " + (16).to_bytes(4, "little") + (1).to_bytes(2, "little") + (1).to_bytes(2, "little") + (8000).to_bytes(4, "little") * 2 + (1).to_bytes(2, "little") + (8).to_bytes(2, "little") + b"data" + size.to_bytes(4, "little") + data
        asked = self.headers.get("Range", "")
        LOG.append("ranged %s %s\n" % (query.get("name", ""), asked or "whole"))
        if "norange" in query or not asked.startswith("bytes="):
            self.reply(200, [("Content-Type", "audio/wav")], wav)
            return
        first, _, last = asked[6:].partition("-")
        start = int(first)
        end = min(int(last) if last else len(wav) - 1, len(wav) - 1)
        if start >= len(wav):
            self.reply(416, [("Content-Range", "bytes */%d" % len(wav))])
            return
        self.reply(206, [("Content-Type", "audio/wav"), ("Accept-Ranges", "bytes"), ("Content-Range", "bytes %d-%d/%d" % (start, end, len(wav)))], wav[start:end + 1])

    def drip(self, path):
        ms, _, n = urllib.parse.urlsplit(path).path[len("/drip/"):].partition("/")
        self.send_response(200)
        self.send_header("Content-Type", "text/javascript")
        self.end_headers()
        try:
            for i in range(int(n)):
                self.wfile.write(b"// part %d\n" % i)
                self.wfile.flush()
                time.sleep(int(ms) / 1000)
            self.wfile.write(b"window.dripped = %d;\n" % int(n))
        except OSError:
            pass
        self.close_connection = True

    def hang(self, path):
        parts = urllib.parse.urlsplit(path)
        key = parts.query or parts.path[len("/hang/"):]
        with HANG_CHANGED:
            HANGS[key] = "open"
            HANG_CHANGED.notify_all()
        start = time.time()
        end = start + HOLD_LIMIT
        while time.time() < end:
            ready, _, _ = select.select([self.connection], [], [], 0.05)
            if ready and not self.connection.recv(1, socket.MSG_PEEK):
                with HANG_CHANGED:
                    HANGS[key] = "closed"
                    HANG_TOOK[key] = time.time() - start
                    HANG_CHANGED.notify_all()
                break
        self.close_connection = True

    def csp_page(self, path):
        parts = urllib.parse.urlsplit(path)
        other = dict(urllib.parse.parse_qsl(parts.query)).get("other", "")
        file = os.path.join(ROOT, parts.path[1:])
        with open(file, "rb") as f:
            data = f.read()
        headers = [("Content-Type", mimetypes.guess_type(file)[0] or "text/plain")]
        if os.path.isfile(file + ".policy"):
            with open(file + ".policy") as f:
                headers += [("Content-Security-Policy", line.replace("$OTHER", other)) for line in f.read().splitlines()]
        if os.path.isfile(file + ".headers"):
            with open(file + ".headers") as f:
                headers += [tuple(line.split(": ", 1)) for line in f.read().splitlines()]
        self.reply(200, headers, data)

    def log_request_line(self, method, body=b""):
        parts = [method + " " + self.path]
        for name in ["Accept", "Referer", "Cookie", "Content-Type"]:
            if name in self.headers:
                parts.append("%s: %s" % (name.lower(), self.headers[name]))
        if body:
            parts.append("body: " + body.decode("utf-8", "replace"))
        LOG.append(" | ".join(parts) + "\n")
        name = urllib.parse.urlsplit(self.path).path
        ctype, data = "text/html", b"<title>Logged</title><p>logged " + name.encode() + b"</p>"
        for ext, answer in BODIES.items():
            if name.endswith(ext):
                ctype, data = answer
        headers = [("Content-Type", ctype)]
        if "nostore" in name:
            headers.append(("Cache-Control", "private, no-store"))
        self.reply(200, headers, data)

    def log_metadata(self, method):
        names = ["Sec-Fetch-Site", "Sec-Fetch-Mode", "Sec-Fetch-Dest", "Sec-Fetch-User", "Origin", "Referer"]
        META.append(" | ".join([method + " " + self.path] + ["%s=%s" % (n.lower(), self.headers.get(n, "")) for n in names]) + "\n")
        self.reply(200, [("Content-Type", "text/html")], b"<title>Meta</title><p>meta " + self.path.encode())

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0") or "0")
        body = self.rfile.read(length)
        if self.path.startswith("/fetch-"):
            self.fetch_route(body)
        elif self.path == "/login" or self.path.startswith("/login?"):
            self.login_post(body)
        elif self.path == "/logout":
            self.logout()
        elif self.path == "/api/login":
            self.api_login(body)
        elif self.path == "/echo-redirect":
            self.reply(303, [("Location", "/echo?redirected=1")])
        elif self.path.startswith("/samesite/"):
            self.samesite("POST")
        elif self.path.startswith("/log/"):
            self.log_request_line("POST", body)
        elif self.path.startswith("/meta/"):
            self.log_metadata("POST")
        elif self.path.startswith("/see/"):
            self.reply(303, [("Location", "/meta/" + self.path[len("/see/"):])])
        elif self.path == "/echo" or self.path.startswith("/echo?"):
            self.echo("POST", body)
        elif self.path == "/upload":
            self.upload(body)
        else:
            self.reply(404, [("Content-Type", "text/plain")], b"not found\n")

    def do_OPTIONS(self):
        if not self.path.startswith("/fetch-") or "Access-Control-Request-Method" not in self.headers:
            self.fetch_route()
            return
        headers = [
            ("Access-Control-Allow-Origin", "*"),
            ("Access-Control-Allow-Methods", self.headers["Access-Control-Request-Method"]),
        ]
        if self.headers.get("Access-Control-Request-Headers"):
            headers.append(("Access-Control-Allow-Headers", self.headers["Access-Control-Request-Headers"]))
        self.reply(204, headers)

    def do_HEAD(self):
        if self.path.startswith("/fetch-"):
            self.fetch_route()
        else:
            super().do_HEAD()

    # Every other method (PUT, DELETE, custom ones) goes to fetch_route.
    def __getattr__(self, name):
        if name.startswith("do_"):
            return self.fetch_route
        raise AttributeError(name)

    def fetch_route(self, body=None):
        if body is None:
            length = int(self.headers.get("Content-Length", "0") or "0")
            body = self.rfile.read(length)
        path = urllib.parse.urlsplit(self.path).path
        if path.startswith("/preflight/"):
            self.preflight_route(path)
            return
        if path.startswith("/fetch-redirect/"):
            self.reply(int(path[len("/fetch-redirect/"):]), [("Location", "/fetch-echo?redirected"), ("Access-Control-Allow-Origin", "*")])
            return
        if path.startswith("/fetch-status/"):
            status = int(path[len("/fetch-status/"):])
            headers = [("Content-Type", "text/plain"), ("X-Status", str(status)), ("Access-Control-Allow-Origin", "*")]
            self.reply(status, headers, b"" if status == 204 else b"status %d" % status)
            return
        if path == "/fetch-redirect-to":
            self.reply(307, [("Location", urllib.parse.urlsplit(self.path).query), ("Access-Control-Allow-Origin", "*")])
            return
        if path != "/fetch-echo":
            self.reply(404, [("Content-Type", "text/plain")], b"not found\n")
            return
        echo = {
            "method": self.command,
            "path": self.path,
            "headers": {k.lower(): v for k, v in self.headers.items()},
            "body": body.decode("utf-8", "replace"),
            "hex": body.hex(),
            "fields": form_fields(self.headers.get("Content-Type", ""), body),
        }
        data = json.dumps(echo).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    def preflight_route(self, path):
        asked = self.headers.get("Access-Control-Request-Headers")
        LOG.append(" ".join([self.command, path] + ([asked] if asked else [])) + "\n")
        status, headers = 200, [("Access-Control-Allow-Origin", "*"), ("Content-Type", "text/plain")]
        if "nosniff" in path:
            # As cdn.privacy-mgmt.com (Express) answers bbc's preflights (Q0.3d).
            headers = [headers[0], ("Content-Type", "text/html; charset=utf-8"), ("X-Content-Type-Options", "nosniff")]
        if self.command == "OPTIONS" and "deny" not in path:
            headers += [("Access-Control-Allow-Methods", "PUT"), ("Access-Control-Allow-Headers", "x-test"), ("Access-Control-Max-Age", "60")]
        if self.command == "PUT" and "hop" in path:
            status = 307
            headers.append(("Location", path.replace("hop", "after")))
        if self.command == "PUT" and "cred" in path:
            status = 307
            headers.append(("Location", "http://u:p@%s/preflight/landed" % self.headers["Host"]))
        self.reply(status, headers, (self.command + " " + path).encode())

    # ---- the login fixture

    def cookies(self):
        """The request's cookies, as a dict."""
        jar = {}
        for part in self.headers.get("Cookie", "").split(";"):
            name, eq, value = part.strip().partition("=")
            if eq:
                jar[name] = value
        return jar

    def page(self, status, title, body):
        doc = "<!doctype html><title>%s</title>%s" % (title, body)
        headers = [("Content-Type", "text/html; charset=utf-8"), ("Cache-Control", "no-store")]
        self.reply(status, headers, doc.encode())

    def login_page(self, status, next_path, message):
        token = secrets.token_hex(8)
        with LOGIN_LOCK:
            CSRF.add(token)
        body = (
            "<h1>Sign in</h1><p>%s</p>"
            '<form method="post" action="/login">'
            '<input type="hidden" name="csrf" value="%s">'
            '<input type="hidden" name="next" value="%s">'
            '<p><input name="username" autocomplete="username"></p>'
            '<p><input type="password" name="password" autocomplete="current-password"></p>'
            '<p><button type="submit">Sign in</button></p></form>'
            % (html.escape(message), token, html.escape(next_path, quote=True))
        )
        self.page(status, "Sign in", body)

    def login_form(self):
        query = urllib.parse.parse_qs(urllib.parse.urlsplit(self.path).query)
        self.login_page(200, query.get("next", ["/account"])[0], "Not signed in")

    def login_post(self, body):
        fields = dict(form_fields(self.headers.get("Content-Type", ""), body))
        with LOGIN_LOCK:
            known = fields.get("csrf", "") in CSRF
            CSRF.discard(fields.get("csrf", ""))
        if not known:
            self.page(403, "Forbidden", "<h1>Forbidden</h1><p>bad CSRF token</p>")
            return
        user = USERS.get(fields.get("username", ""))
        next_path = fields.get("next", "/account")
        if not next_path.startswith("/") or next_path.startswith("//"):
            next_path = "/account"
        if user is None or user[0] != fields.get("password", ""):
            self.login_page(401, next_path, "Wrong password")
            return
        sid = secrets.token_hex(16)
        with LOGIN_LOCK:
            SESSIONS[sid] = fields["username"]
        # Secure only over https, which this server never speaks: a
        # Secure cookie would not come back over http.
        secure = "; Secure" if getattr(self.server, "tls", False) else ""
        self.reply(
            303,
            [
                ("Location", next_path),
                ("Set-Cookie", "sid=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d%s" % (sid, SESSION_AGE, secure)),
                ("Set-Cookie", "tab=1; Path=/; SameSite=Lax"),
            ],
        )

    def api_login(self, body):
        if "json" in self.headers.get("Content-Type", ""):
            fields = json.loads(body or b"{}")
        else:
            fields = dict(form_fields(self.headers.get("Content-Type", ""), body))
        user = USERS.get(fields.get("username", ""))
        if user is None or user[0] != fields.get("password", ""):
            self.reply(401, [("Content-Type", "application/json")], b'{"ok":false}')
            return
        sid = secrets.token_hex(16)
        with LOGIN_LOCK:
            SESSIONS[sid] = fields["username"]
        self.reply(
            200,
            [
                ("Content-Type", "application/json"),
                ("Set-Cookie", "sid=%s; Path=/; HttpOnly; SameSite=Lax; Max-Age=%d" % (sid, SESSION_AGE)),
                ("Set-Cookie", "tab=1; Path=/; SameSite=Lax"),
            ],
            b'{"ok":true}',
        )

    def account(self):
        jar = self.cookies()
        with LOGIN_LOCK:
            name = SESSIONS.get(jar.get("sid", ""))
        if name is None:
            self.reply(302, [("Location", "/login?next=/account")])
            return
        body = "<h1>Account</h1><p>Signed in as %s</p><p>tab cookie: %s</p>" % (
            html.escape(USERS[name][1]),
            "yes" if jar.get("tab") == "1" else "no",
        )
        body += '<form method="post" action="/logout"><button>Sign out</button></form>'
        self.page(200, "Account", body)

    def logout(self):
        if self.command == "POST":
            length = int(self.headers.get("Content-Length", "0") or "0")
            self.rfile.read(length)
        with LOGIN_LOCK:
            SESSIONS.pop(self.cookies().get("sid", ""), None)
        self.reply(
            303,
            [
                ("Location", "/login"),
                ("Set-Cookie", "sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"),
                ("Set-Cookie", "tab=; Path=/; SameSite=Lax; Max-Age=0"),
            ],
        )

    def basic(self):
        if self.headers.get("Authorization", "") != BASIC:
            self.reply(
                401,
                [("WWW-Authenticate", 'Basic realm="r"'), ("Content-Type", "text/html")],
                b"<title>Unauthorized</title><p>401: sign in to realm r</p>",
            )
            return
        self.page(200, "Basic", "<p>Basic: signed in as alice</p>")

    def sso(self):
        port = self.server.server_address[1]
        host = self.headers.get("Host", "").split(":")[0]
        other = "localhost" if host == "127.0.0.1" else "127.0.0.1"
        path = urllib.parse.urlsplit(self.path).path
        if path == "/sso/start":
            self.reply(302, [
                ("Location", "http://%s:%d/sso/cb" % (other, port)),
                ("Set-Cookie", "sso1=%s; Path=/" % host),
            ])
        elif path == "/sso/cb":
            self.reply(302, [
                ("Location", "http://127.0.0.1:%d/sso/done" % port),
                ("Set-Cookie", "sso2=%s; Path=/" % host),
            ])
        elif path == "/sso/done":
            cookie = html.escape(self.headers.get("Cookie", ""))
            self.page(200, "SSO", "<p>SSO done on %s, cookies: %s</p>" % (host, cookie))
        else:
            self.reply(404, [("Content-Type", "text/plain")], b"not found\n")

    def cookie_module(self):
        query = urllib.parse.urlsplit(self.path).query.split("&")
        cookie = json.dumps(self.headers.get("Cookie", ""))
        headers = [("Content-Type", "text/javascript"), ("Cache-Control", "no-store")]
        if "acao" in query:
            headers.append(("Access-Control-Allow-Origin", self.headers.get("Origin", "*")))
        if "acac" in query:
            headers.append(("Access-Control-Allow-Credentials", "true"))
        body = "hits.push('cookie');\nself.lastCookie = %s;\n" % cookie
        self.reply(200, headers, body.encode())

    def samesite(self, method):
        port = self.server.server_address[1]
        parts = urllib.parse.urlsplit(self.path)
        query = dict(urllib.parse.parse_qsl(parts.query))
        cookie = self.headers.get("Cookie", "")
        text_plain = [("Content-Type", "text/plain"), ("Cache-Control", "no-store")]
        if "Origin" in self.headers:
            text_plain += [("Access-Control-Allow-Origin", self.headers["Origin"]), ("Access-Control-Allow-Credentials", "true")]
        if parts.path == "/samesite/set":
            self.reply(200, [
                ("Content-Type", "text/html"),
                ("Set-Cookie", "strict=1; Path=/; SameSite=Strict"),
                ("Set-Cookie", "lax=1; Path=/; SameSite=Lax"),
                ("Set-Cookie", "dflt=1; Path=/"),
                ("Set-Cookie", "none=1; Path=/; SameSite=None"),
            ], b"<p>set</p>")
        elif parts.path == "/samesite/show":
            self.page(200, "Show", "<p>%s cookies: %s</p>" % (method, html.escape(cookie)))
        elif parts.path == "/samesite/echo":
            self.reply(200, text_plain, cookie.encode())
        elif parts.path == "/samesite/omit-set":
            self.reply(200, text_plain + [("Set-Cookie", "omitted=1; Path=/")], cookie.encode())
        elif parts.path == "/samesite/script.js":
            body = "document.getElementById('script').textContent = 'script cookies: ' + %s;" % json.dumps(cookie)
            self.reply(200, [("Content-Type", "text/javascript"), ("Cache-Control", "no-store")], body.encode())
        elif parts.path == "/samesite/go":
            self.reply(302, [("Location", query.get("to", "/"))])
        elif parts.path == "/samesite/embed":
            other = "http://%s:%d" % (query.get("host", "localhost"), port)
            doc = (
                "<iframe src='%s/log/samesite-frame.html'></iframe>"
                "<p id=script>script: not run</p>"
                "<p id=omit></p><p id=same></p><p id=include></p><p id=xhr></p><p id=xhrcred></p><p id=after></p>"
                "<script src='%s/samesite/script.js'></script>"
                "<script>"
                "const at = '%s/samesite/';"
                "const show = (id, t) => { document.getElementById(id).textContent = id + ': ' + t; };"
                "(async () => {"
                "  for (const mode of ['omit', 'same-origin', 'include']) {"
                "    const r = await fetch(at + (mode === 'omit' ? 'omit-set' : 'echo'), { credentials: mode });"
                "    show(mode === 'same-origin' ? 'same' : mode, await r.text());"
                "  }"
                "  for (const cred of [false, true]) {"
                "    const x = new XMLHttpRequest();"
                "    x.open('GET', at + 'echo', false);"
                "    x.withCredentials = cred;"
                "    x.send();"
                "    show(cred ? 'xhrcred' : 'xhr', x.responseText);"
                "  }"
                "  show('after', await (await fetch(at + 'echo')).text());"
                "})();"
                "</script>"
            ) % (other, other, other)
            self.page(200, "Embed", doc)
        elif parts.path == "/samesite/nav":
            doc = (
                "<form method=%s action='%s'><input name=x value=1></form>"
                "<script>document.forms[0].submit()</script>"
            ) % (html.escape(query.get("method", "get")), html.escape(query.get("to", "/")))
            self.page(200, "Nav", doc)
        else:
            self.reply(404, [("Content-Type", "text/plain")], b"not found\n")

    def upload(self, body):
        ctype = self.headers.get("Content-Type", "")
        lines = ["upload " + ctype.split(";")[0]] + upload_parts(ctype, body)
        page = "<!doctype html><title>done9</title><pre>%s</pre>" % html.escape("\n".join(lines))
        self.reply(200, [("Content-Type", "text/html; charset=utf-8")], page.encode())

    def echo(self, method, body):
        query = urllib.parse.urlsplit(self.path).query
        ctype = self.headers.get("Content-Type", "")
        fields = urllib.parse.parse_qsl(query, keep_blank_values=True)
        if method == "POST":
            fields = form_fields(ctype, body)
        items = "".join(
            "<li>%s = %s</li>" % (html.escape(k), html.escape(v)) for k, v in fields
        )
        raw = body.decode("utf-8", "replace").replace("\r", "\\r")
        page = (
            "<!doctype html><title>Echo</title><h1>%s %s</h1>"
            "<p>Content-Type: %s</p><ul>%s</ul><pre>%s</pre>"
            % (method, html.escape(self.path), html.escape(ctype), items, html.escape(raw))
        )
        self.reply(200, [("Content-Type", "text/html; charset=utf-8")], page.encode())


def upload_parts(ctype, body):
    """One line per part of a multipart/form-data body: its name, file
    name, type, length and the start of its SHA-256."""
    boundary = ctype.split("boundary=", 1)[-1].strip().strip('"').encode()
    lines = []
    for part in body.split(b"--" + boundary)[1:-1]:
        head, _, data = part[2:].partition(b"\r\n\r\n")
        data = data[:-2]
        text = head.decode("utf-8", "replace")
        name = re.search(r'name="([^"]*)"', text)
        filename = re.search(r'filename="([^"]*)"', text)
        kind = re.search(r"Content-Type: (.*)", text)
        lines.append(
            "part %s | %s | %s | %d | %s"
            % (
                name.group(1) if name else "?",
                filename.group(1) if filename else "-",
                kind.group(1).strip() if kind else "-",
                len(data),
                hashlib.sha256(data).hexdigest()[:16],
            )
        )
    return lines


def form_fields(ctype, body):
    """The (name, value) pairs of a form body."""
    kind = ctype.split(";")[0].strip().lower()
    if kind == "application/x-www-form-urlencoded":
        return urllib.parse.parse_qsl(body.decode("utf-8", "replace"), keep_blank_values=True)
    if kind == "text/plain":
        pairs = []
        for line in body.decode("utf-8", "replace").split("\r\n"):
            if line:
                name, _, value = line.partition("=")
                pairs.append((name, value))
        return pairs
    if kind == "multipart/form-data":
        boundary = ctype.split("boundary=", 1)[1].strip().encode()
        pairs = []
        for part in body.split(b"--" + boundary)[1:]:
            if part.startswith(b"--"):
                break
            head, _, data = part.partition(b"\r\n\r\n")
            disposition = head.decode("utf-8", "replace")
            name = disposition.split('name="', 1)[1].split('"', 1)[0]
            if 'filename="' in disposition:
                name += ' (file "%s")' % disposition.split('filename="', 1)[1].split('"', 1)[0]
            pairs.append((name, data[:-2].decode("utf-8", "replace")))
        return pairs
    return []


class Server6(QuickServer):
    address_family = socket.AF_INET6


host = sys.argv[2] if len(sys.argv) > 2 else "127.0.0.1"
server = (Server6 if ":" in host else QuickServer)((host, 0), Handler)
if len(sys.argv) > 3:
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(sys.argv[3])
    server.socket = tls.wrap_socket(server.socket, server_side=True)
print(server.server_address[1], flush=True)
server.serve_forever()
