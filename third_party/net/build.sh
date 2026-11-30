#!/bin/sh
# Builds Dweller's own libcurl (P1.S4a, docs/plans/cards/daily/P1.S3.md):
# curl on BoringSSL, with nghttp2 (HTTP/2), brotli and zstd, all static,
# into target/third_party/ of this checkout: lib/ (the .a files),
# include/ and lib/pkgconfig/libcurl.pc. The .pc file names each .a by
# its full path, so `@link("libcurl")` (browser/net/http.aye) links these
# and not a shared libcurl; browser/build.sh and tests/browser.rs put
# that directory first on PKG_CONFIG_PATH. The pinned versions are below
# and in third_party/net/README.md; sources come from curl.se,
# boringssl.googlesource.com and nghttp2's GitHub releases, checked by
# SHA-256 (BoringSSL by its git commit). brotli and zstd are the static
# libraries of the system's packages (Homebrew on macOS), found with
# pkg-config. curl and nghttp2 get our patches of third_party/net/patches
# (curl-*.patch, nghttp2-*.patch; P1.S4b, P1.S4c).
# A second run of the same script does nothing.
#
#     third_party/net/build.sh        prints the pkgconfig directory
set -eu
cd "$(dirname "$0")/../.."

curl_version=8.23.0
curl_sha256=e3de77cfa6367083c776a26647fc9f633b538c06c3baa73d931a252ac8f72b49
nghttp2_version=1.71.0
nghttp2_sha256=c0f55121d88650e4b9227aec28cebaf664d2417ca60fe70be0f8d38829f52116
# BoringSSL release 0.20260929.0 (2026-09-29): the newest that curl
# 8.23.0 builds with; 0.20261020.0 declares ASN1_STRING_get_length,
# which curl 8.23.0 defines itself.
boringssl_commit=427ec40cc8edc545253289232e885708c409e5ea

top="$PWD/target/third_party"
lib="$top/lib"

sha256() {
    if command -v sha256sum >/dev/null 2>&1; then
        sha256sum "$1" | cut -d' ' -f1
    else
        shasum -a 256 "$1" | cut -d' ' -f1
    fi
}

# The build is redone when this script (its pins or flags) or a patch
# changes.
pins=$(for f in third_party/net/build.sh third_party/net/patches/*.patch; do sha256 "$f"; done)
if [ -f "$lib/pkgconfig/libcurl.pc" ] && [ "$(cat "$top/built" 2>/dev/null)" = "$pins" ]; then
    echo "$lib/pkgconfig"
    exit 0
fi

missing=
for tool in cmake ninja go perl git curl tar patch pkg-config; do
    command -v "$tool" >/dev/null 2>&1 || missing="$missing $tool"
done
if [ -n "$missing" ]; then
    echo "third_party/net/build.sh: missing tools:$missing" >&2
    exit 1
fi
for pkg in libbrotlidec libbrotlicommon libzstd; do
    if ! pkg-config --exists "$pkg"; then
        echo "third_party/net/build.sh: pkg-config does not know $pkg (install brotli and zstd)" >&2
        exit 1
    fi
done
# static FILE PKG: the path of the static library FILE, in PKG's libdir
# or else where the C compiler finds it (Ubuntu 24.04's libzstd.pc says
# /usr/lib; the library is in /usr/lib/<multiarch>).
static() {
    a="$(pkg-config --variable=libdir "$2")/$1"
    [ -f "$a" ] || a=$(cc -print-file-name="$1")
    if [ ! -f "$a" ]; then
        echo "third_party/net/build.sh: no static library $1 (pkg-config $2)" >&2
        exit 1
    fi
    echo "$a"
}
brotlidec_a=$(static libbrotlidec.a libbrotlidec)
brotlicommon_a=$(static libbrotlicommon.a libbrotlicommon)
zstd_a=$(static libzstd.a libzstd)

# fetch URL FILE SHA256: downloads into target/third_party/dl once.
fetch() {
    if [ -f "$top/dl/$2" ] && [ "$(sha256 "$top/dl/$2")" = "$3" ]; then
        return
    fi
    mkdir -p "$top/dl"
    curl -fsSL --retry 3 -o "$top/dl/$2.part" "$1"
    got=$(sha256 "$top/dl/$2.part")
    if [ "$got" != "$3" ]; then
        rm -f "$top/dl/$2.part"
        echo "third_party/net/build.sh: $2 has SHA-256 $got, expected $3" >&2
        exit 1
    fi
    mv "$top/dl/$2.part" "$top/dl/$2"
}

fetch "https://curl.se/download/curl-$curl_version.tar.gz" "curl-$curl_version.tar.gz" "$curl_sha256"
fetch "https://github.com/nghttp2/nghttp2/releases/download/v$nghttp2_version/nghttp2-$nghttp2_version.tar.xz" \
    "nghttp2-$nghttp2_version.tar.xz" "$nghttp2_sha256"

rm -rf "$top/src" "$top/build" "$lib" "$top/include" "$top/built"
mkdir -p "$top/src" "$top/build" "$lib/pkgconfig" "$top/include"
tar -xzf "$top/dl/curl-$curl_version.tar.gz" -C "$top/src"
for p in third_party/net/patches/curl-*.patch; do
    patch -s -p1 -d "$top/src/curl-$curl_version" < "$p" >&2
done
tar -xJf "$top/dl/nghttp2-$nghttp2_version.tar.xz" -C "$top/src"
for p in third_party/net/patches/nghttp2-*.patch; do
    patch -s -p1 -d "$top/src/nghttp2-$nghttp2_version" < "$p" >&2
done
git init -q "$top/src/boringssl"
git -C "$top/src/boringssl" fetch -q --depth 1 https://boringssl.googlesource.com/boringssl "$boringssl_commit"
git -C "$top/src/boringssl" checkout -q FETCH_HEAD
got=$(git -C "$top/src/boringssl" rev-parse HEAD)
if [ "$got" != "$boringssl_commit" ]; then
    echo "third_party/net/build.sh: BoringSSL is at $got, expected $boringssl_commit" >&2
    exit 1
fi

common="-G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DBUILD_SHARED_LIBS=OFF -DBUILD_TESTING=OFF"

# BoringSSL: libssl.a and libcrypto.a with their headers.
cmake -S "$top/src/boringssl" -B "$top/build/boringssl" $common >&2
cmake --build "$top/build/boringssl" --target ssl crypto >&2
cp "$top/build/boringssl/libssl.a" "$top/build/boringssl/libcrypto.a" "$lib/"
cp -R "$top/src/boringssl/include/openssl" "$top/include/"

# nghttp2: the library only.
cmake -S "$top/src/nghttp2-$nghttp2_version" -B "$top/build/nghttp2" $common \
    -DENABLE_LIB_ONLY=ON -DBUILD_STATIC_LIBS=ON -DENABLE_DOC=OFF \
    -DCMAKE_INSTALL_PREFIX="$top/build/nghttp2-install" >&2
cmake --build "$top/build/nghttp2" >&2
cmake --install "$top/build/nghttp2" >&2
cp "$top/build/nghttp2-install/lib/libnghttp2.a" "$lib/"
cp -R "$top/build/nghttp2-install/include/nghttp2" "$top/include/"

cp "$brotlidec_a" "$brotlicommon_a" "$zstd_a" "$lib/"

# BoringSSL's libcrypto has C++ parts.
case "$(uname -s)" in
    Darwin)
        cxx=-lc++
        system="-lz $cxx -framework CoreFoundation -framework CoreServices -framework SystemConfiguration"
        ca=/etc/ssl/cert.pem
        ;;
    *)
        cxx=-lstdc++
        system="-lz $cxx -lpthread"
        # Debian and Ubuntu (ca-certificates) have no /etc/ssl/cert.pem.
        ca=/etc/ssl/certs/ca-certificates.crt
        ;;
esac

# curl: libcurl only, on the libraries above. The CA bundle is the
# system's ($ca above), as with the system libcurl.
cmake -S "$top/src/curl-$curl_version" -B "$top/build/curl" $common \
    -DBUILD_STATIC_LIBS=ON -DBUILD_CURL_EXE=OFF -DBUILD_LIBCURL_DOCS=OFF -DBUILD_MISC_DOCS=OFF \
    -DENABLE_CURL_MANUAL=OFF -DCURL_USE_PKGCONFIG=OFF \
    -DCURL_USE_OPENSSL=ON -DOPENSSL_ROOT_DIR="$top" -DOPENSSL_INCLUDE_DIR="$top/include" \
    -DOPENSSL_SSL_LIBRARY="$lib/libssl.a" -DOPENSSL_CRYPTO_LIBRARY="$lib/libcrypto.a" \
    -DCMAKE_EXE_LINKER_FLAGS="$cxx" \
    -DUSE_NGHTTP2=ON -DNGHTTP2_INCLUDE_DIR="$top/include" -DNGHTTP2_LIBRARY="$lib/libnghttp2.a" \
    -DCURL_BROTLI=ON -DBROTLI_INCLUDE_DIR="$(pkg-config --variable=includedir libbrotlidec)" \
    -DBROTLICOMMON_LIBRARY="$lib/libbrotlicommon.a" -DBROTLIDEC_LIBRARY="$lib/libbrotlidec.a" \
    -DCURL_ZSTD=ON -DZSTD_INCLUDE_DIR="$(pkg-config --variable=includedir libzstd)" \
    -DZSTD_LIBRARY="$lib/libzstd.a" \
    -DCURL_USE_LIBPSL=OFF -DUSE_LIBIDN2=OFF -DCURL_USE_LIBSSH2=OFF -DCURL_DISABLE_LDAP=ON \
    -DCURL_CA_BUNDLE="$ca" -DCURL_CA_PATH=none \
    -DCMAKE_INSTALL_PREFIX="$top/build/curl-install" >&2
cmake --build "$top/build/curl" >&2
cmake --install "$top/build/curl" >&2
cp "$top/build/curl-install/lib/libcurl.a" "$lib/"
cp -R "$top/build/curl-install/include/curl" "$top/include/"

cat > "$lib/pkgconfig/libcurl.pc" <<EOF
Name: libcurl
Description: curl $curl_version on BoringSSL, nghttp2, brotli, zstd, static (third_party/net/build.sh)
Version: $curl_version
Cflags: -I$top/include
Libs: $lib/libcurl.a $lib/libnghttp2.a $lib/libssl.a $lib/libcrypto.a $lib/libbrotlidec.a $lib/libbrotlicommon.a $lib/libzstd.a $system
EOF
echo "$pins" > "$top/built"
echo "$lib/pkgconfig"
