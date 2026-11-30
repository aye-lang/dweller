# Dweller's own libcurl (P1.S4a)

`third_party/net/build.sh` builds libcurl on BoringSSL with nghttp2,
brotli and zstd, all static, into `target/third_party/` (not committed)
and prints `target/third_party/lib/pkgconfig`, where its `libcurl.pc`
names each `.a` by its full path. `browser/build.sh` runs it and puts
that directory first on `PKG_CONFIG_PATH`, so `@link("libcurl")` in
`browser/net/http.aye` links these libraries and not the system's
libcurl (`/usr/lib/libcurl.4.dylib`, LibreSSL). `tests/browser.rs` does
the same when the file exists. For `aye test browser`, set
`PKG_CONFIG_PATH=target/third_party/lib/pkgconfig` yourself
(`browser/net/curl-version_test.aye` fails on another libcurl).

Needs cmake, ninja, go, perl, git and pkg-config, and the brotli and
zstd packages (with their static libraries). The build is redone when
`build.sh` changes; else a run does nothing.

| | version | source | check |
|---|---|---|---|
| curl | 8.23.0 (2026-10-14) | https://curl.se/download/curl-8.23.0.tar.gz | SHA-256 `e3de77cfa6367083c776a26647fc9f633b538c06c3baa73d931a252ac8f72b49` |
| BoringSSL | 0.20260929.0 (2026-09-29), commit `427ec40cc8edc545253289232e885708c409e5ea` | https://boringssl.googlesource.com/boringssl | git commit |
| nghttp2 | 1.71.0 (2026-11-02) | https://github.com/nghttp2/nghttp2/releases/download/v1.71.0/nghttp2-1.71.0.tar.xz | SHA-256 `c0f55121d88650e4b9227aec28cebaf664d2417ca60fe70be0f8d38829f52116` |
| brotli | the system's (Homebrew 1.2.1 when written) | `pkg-config libbrotlidec` | none |
| zstd | the system's (Homebrew 1.5.7 when written) | `pkg-config libzstd` | none |

BoringSSL is not the newest: from 0.20261020.0 it declares
`ASN1_STRING_get_length`, which curl 8.23.0 defines for itself, and curl
does not build. Move to a newer BoringSSL with the next curl release.

A patch of our own (P1.S4b), `patches/curl-chrome-hello.patch`, applied
by `build.sh`: on BoringSSL, libcurl's `lib/vtls/openssl.c` sets on each
SSL what Chrome sets there and libcurl has no option for, ALPS for h2
(empty settings, the new codepoint 17613) when h2 is in the ALPN list,
and ECH GREASE. The rest of the ClientHello (ciphers, groups,
signature algorithms, GREASE, permuted extensions, OCSP, SCT, session
tickets, brotli certificate compression, trust_anchors) is set by
`browser/net/client-hello.aye` through libcurl's options and its
SSL_CTX callback. A patch change rebuilds, as a `build.sh` change does.
`build.sh` applies `patches/curl-*.patch` to curl and
`patches/nghttp2-*.patch` to nghttp2.

Three more (P1.S4c) give HTTP/2 Chrome's shape, the akamai fingerprint
`1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p`:

- `curl-chrome-h2-settings.patch` (`lib/http2.c`): SETTINGS
  HEADER_TABLE_SIZE 65536, ENABLE_PUSH 0, INITIAL_WINDOW_SIZE 6291456,
  MAX_HEADER_LIST_SIZE 262144, in that order; a stream window of 6 MB
  from the start (no stream WINDOW_UPDATE to grow it), a connection
  window of 15 MB (WINDOW_UPDATE 15663105); HEADERS priority with the
  weight of CURLOPT_STREAM_WEIGHT, exclusive on the newest open stream
  of the same or a higher weight, else on stream 0, as Chrome.
- `curl-chrome-h2-headers.patch` (`lib/http.c`): pseudo-headers in the
  order :method, :authority, :scheme, :path; a `Priority` header of
  CURLOPT_HTTPHEADER only on HTTP/2 and later, as Chrome.
- `nghttp2-request-priority.patch` (`lib/nghttp2_submit.c`): nghttp2
  1.71 ignores the priority of `nghttp2_submit_request` (RFC 9113
  deprecates it); the patch puts it back in the HEADERS frame (the
  PRIORITY flag) when it is not the default.

Dweller gives every request header, User-Agent and Accept-Encoding
included, through CURLOPT_HTTPHEADER in Chrome's order; libcurl then
adds none of its own, and still decodes the four encodings because
CURLOPT_ACCEPT_ENCODING is set (to "").

curl is built with its defaults but for: no curl tool, no
libpsl, libidn2, libssh2 or LDAP, the CA bundle `/etc/ssl/cert.pem`
(`/etc/ssl/certs/ca-certificates.crt` on Linux).
Against the system libcurl 8.7.1 this drops ldap, smb, NTLM and
GSS-API/Kerberos, which Dweller does not use.
