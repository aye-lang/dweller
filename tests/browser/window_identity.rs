use super::*;

/// P1.S2: one identity, shown the same everywhere
/// (`browser/tests/ui/identity.html`): the User-Agent request header is
/// `navigator.userAgent`, a dedicated worker's userAgent and
/// `userAgentData.brands` are the page's, the `Sec-CH-UA`, `-Mobile`
/// and `-Platform` headers (the test server is on 127.0.0.1, a
/// trustworthy origin) agree with `userAgentData`, the Chromium full
/// version's major is the UA's `Chrome/NNN`, the vendor is Google's, and
/// `userAgentData` is a getter on `Navigator.prototype`.
#[test]
fn window_identity_agrees() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = dweller_command()
        .current_dir(root())
        .env("DWELLER_CONSOLE", "1")
        .arg(format!("{}/ui/identity.html", srv.base))
        .args(["--font", "fixed", "--width", "400", "--height", "300"])
        .args(["--frames", "1000", "--until-idle", "--events", "until:document.title%3D%3D%22done%22"])
        .output()
        .unwrap();
    let err = text(&out.stderr);
    assert!(out.status.success(), "{}\n{err}", out.status);
    assert!(err.lines().any(|l| l == "[log] identity ok"), "no identity ok in\n{err}");
}
