use super::*;

/// P0.S3: what a page saw go wrong reaches the window's stderr (from its
/// renderer, in the default process mode) as `evidence:` lines with the
/// console echo (`DWELLER_CONSOLE`), for `daily.py`'s evidence.log
/// (`browser/tests/ui/evidence.html`): a fetch answered 403 and an XHR
/// answered 500 (origin and path pattern, never the query), a refused
/// WebSocket handshake, an unhandled rejection and an error thrown in a
/// worker (with the place it was thrown).
#[test]
fn window_evidence_lines() {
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
        .arg(format!("{}/ui/evidence.html", srv.base))
        .args(["--font", "fixed", "--width", "400", "--height", "300"])
        .args(["--frames", "1000", "--until-idle", "--events", "renderer:loaded"])
        .output()
        .unwrap();
    let err = text(&out.stderr);
    assert!(out.status.success(), "{}\n{err}", out.status);
    let lines: Vec<&str> = err.lines().filter(|l| l.starts_with("evidence: ")).collect();
    let base = &srv.base;
    for want in [
        format!("evidence: http 403 fetch {base} /fetch-status/*"),
        format!("evidence: http 500 xhr {base} /fetch-status/*"),
        format!("evidence: http refused ws {} /ws/refuse", base.replace("http:", "ws:")),
        // The place of a rejection is known only when the last statement
        // before the checkpoint's end was the page's (here it was the
        // prelude's), so none is given.
        "evidence: rejection TypeError: s is not a function".to_string(),
        format!("evidence: worker error Error: worker boom at {base}/ui/evidence-worker.js:2"),
    ] {
        assert!(lines.contains(&want.as_str()), "no {want:?} in\n{err}");
    }
    assert!(!err.lines().any(|l| l.starts_with("evidence:") && l.contains("secret")), "a query was logged:\n{err}");
}
