import os
import socket
import ssl
import struct
import sys
import threading

DIR = sys.argv[1]
PAGES = {
    "/": ("text/html", b"<!doctype html><link rel=stylesheet href=/h2.css><script src=/h2.js></script><p>h2 page</p>"),
    "/h2.css": ("text/css", b"p { color: green }"),
    "/h2.js": ("text/javascript", b"document.title = 'h2'"),
}
PREFACE = b"PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n"

STATIC = [
    (":authority", ""), (":method", "GET"), (":method", "POST"), (":path", "/"), (":path", "/index.html"),
    (":scheme", "http"), (":scheme", "https"), (":status", "200"), (":status", "204"), (":status", "206"),
    (":status", "304"), (":status", "400"), (":status", "404"), (":status", "500"), ("accept-charset", ""),
    ("accept-encoding", "gzip, deflate"), ("accept-language", ""), ("accept-ranges", ""), ("accept", ""),
    ("access-control-allow-origin", ""), ("age", ""), ("allow", ""), ("authorization", ""), ("cache-control", ""),
    ("content-disposition", ""), ("content-encoding", ""), ("content-language", ""), ("content-length", ""),
    ("content-location", ""), ("content-range", ""), ("content-type", ""), ("cookie", ""), ("date", ""),
    ("etag", ""), ("expect", ""), ("expires", ""), ("from", ""), ("host", ""), ("if-match", ""),
    ("if-modified-since", ""), ("if-none-match", ""), ("if-range", ""), ("if-unmodified-since", ""),
    ("last-modified", ""), ("link", ""), ("location", ""), ("max-forwards", ""), ("proxy-authenticate", ""),
    ("proxy-authorization", ""), ("range", ""), ("referer", ""), ("refresh", ""), ("retry-after", ""),
    ("server", ""), ("set-cookie", ""), ("strict-transport-security", ""), ("transfer-encoding", ""),
    ("user-agent", ""), ("vary", ""), ("via", ""), ("www-authenticate", ""),
]

# https://www.rfc-editor.org/rfc/rfc7541#appendix-B: the code is canonical,
# so the bit length of each symbol (5 + letter - 'a') gives it.
LENGTHS = ("isxxxxxxxtzxxzxxxxxxxxzxxxxxxxxxbffhibdgffdgdbbbaaabbbbbbbcdkbhfibccccccccccccccccccccccdcdioijbkabababbbacc"
           "bbbabcbaabccccckgjixprpprrrsrssssststtrstssssqrsrsstrqprrssqsrrtqrssqqrqsrssprrrsrrsvvporsruvvvwwvtuoqvwwvwt"
           "qqvvxwwwptpqrqqsrruuttvsvwvvwwwwwxwwwwwvz")


def huffman_codes():
    lengths = [ord(c) - ord("a") + 5 for c in LENGTHS]
    codes = {}
    code = 0
    previous = 0
    for i, sym in enumerate(sorted(range(257), key=lambda s: (lengths[s], s))):
        if i:
            code = (code + 1) << (lengths[sym] - previous)
        previous = lengths[sym]
        codes[(lengths[sym], code)] = sym
    return codes


CODES = huffman_codes()


def huffman(data):
    out = bytearray()
    code = 0
    bits = 0
    for byte in data:
        for i in range(7, -1, -1):
            code = (code << 1) | ((byte >> i) & 1)
            bits += 1
            if (bits, code) in CODES:
                out.append(CODES[(bits, code)])
                code = 0
                bits = 0
    return out.decode("latin-1")


class Decoder:
    def __init__(self):
        self.dynamic = []

    def entry(self, index):
        if index <= len(STATIC):
            return STATIC[index - 1]
        return self.dynamic[index - len(STATIC) - 1]

    def integer(self, block, at, prefix):
        limit = (1 << prefix) - 1
        value = block[at] & limit
        at += 1
        if value < limit:
            return value, at
        shift = 0
        while True:
            value += (block[at] & 0x7F) << shift
            shift += 7
            at += 1
            if not block[at - 1] & 0x80:
                return value, at

    def string(self, block, at):
        coded = block[at] & 0x80
        n, at = self.integer(block, at, 7)
        raw = bytes(block[at:at + n])
        return (huffman(raw) if coded else raw.decode("latin-1")), at + n

    def literal(self, block, at, prefix):
        index, at = self.integer(block, at, prefix)
        if index:
            name = self.entry(index)[0]
        else:
            name, at = self.string(block, at)
        value, at = self.string(block, at)
        return (name, value), at

    def decode(self, block):
        headers = []
        at = 0
        while at < len(block):
            first = block[at]
            if first & 0x80:
                index, at = self.integer(block, at, 7)
                headers.append(self.entry(index))
            elif first & 0x40:
                field, at = self.literal(block, at, 6)
                self.dynamic.insert(0, field)
                headers.append(field)
            elif first & 0x20:
                _, at = self.integer(block, at, 5)
            else:
                field, at = self.literal(block, at, 4)
                headers.append(field)
        return headers


def say(*parts):
    print("\t".join(str(p) for p in parts), flush=True)


def frame(kind, flags, stream, payload=b""):
    return struct.pack(">I", len(payload))[1:] + bytes([kind, flags]) + struct.pack(">I", stream) + payload


def read(conn, n):
    data = b""
    while len(data) < n:
        more = conn.recv(n - len(data))
        if not more:
            raise EOFError
        data += more
    return data


def literal(name, value):
    return bytes([0, len(name)]) + name + bytes([len(value)]) + value


def respond(conn, stream, path):
    kind, body = PAGES.get(path, ("text/plain", b"not found"))
    status = b"200" if path in PAGES else b"404"
    block = literal(b":status", status) + literal(b"content-type", kind.encode()) + literal(b"content-length", str(len(body)).encode())
    conn.sendall(frame(1, 4, stream, block) + frame(0, 1, stream, body))


def headers_frame(conn, decoder, flags, stream, payload):
    if flags & 0x08:
        payload = payload[1:len(payload) - payload[0]]
    priority = "-"
    if flags & 0x20:
        dep = struct.unpack(">I", payload[:4])[0]
        priority = f"{payload[4] + 1},{dep & 0x7FFFFFFF},{dep >> 31}"
        payload = payload[5:]
    fields = decoder.decode(payload)
    say("headers", stream, priority, *(f"{n}={v}" for n, v in fields))
    respond(conn, stream, dict(fields).get(":path", "/"))


def serve(conn):
    decoder = Decoder()
    if read(conn, len(PREFACE)) != PREFACE:
        say("no-preface")
        return
    conn.sendall(frame(4, 0, 0))
    while True:
        head = read(conn, 9)
        length = struct.unpack(">I", b"\0" + head[:3])[0]
        kind, flags, stream = head[3], head[4], struct.unpack(">I", head[5:])[0] & 0x7FFFFFFF
        payload = read(conn, length)
        if kind == 4 and not flags & 1:
            pairs = [struct.unpack(">HI", payload[i:i + 6]) for i in range(0, len(payload), 6)]
            say("settings", ";".join(f"{k}:{v}" for k, v in pairs))
            conn.sendall(frame(4, 1, 0))
        elif kind == 8:
            say("window", stream, struct.unpack(">I", payload)[0] & 0x7FFFFFFF)
        elif kind == 2:
            say("priority", stream)
        elif kind == 1:
            headers_frame(conn, decoder, flags, stream, payload)


def connection(conn):
    try:
        serve(conn)
    except (EOFError, OSError):
        pass
    finally:
        conn.close()


ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
ctx.load_cert_chain(os.path.join(DIR, "valid.pem"))
ctx.set_alpn_protocols(["h2"])
listener = socket.create_server(("127.0.0.1", 0))
say(listener.getsockname()[1])
while True:
    raw, _ = listener.accept()
    try:
        conn = ctx.wrap_socket(raw, server_side=True)
    except (OSError, ssl.SSLError):
        raw.close()
        continue
    threading.Thread(target=connection, args=(conn,), daemon=True).start()
