use super::*;

/// P0.S3: what a page saw go wrong reaches the window's stderr (from its
/// renderer, in the default process mode) as `evidence:` lines with the
/// console echo (`DWELLER_CONSOLE`), for `daily.py`'s evidence.log
/// (`browser/tests/ui/evidence.html`): a fetch answered 403 and an XHR
/// answered 500 (origin and path pattern, never the query), a refused
/// WebSocket handshake, unhandled rejections (P0.S7: each at the line
/// of page script that made its Error, with the API the page called
/// when the error was made in the engine's built-in JS; P0.S7b: also
/// when IndexedDB made it in a later task; P0.S8: lines counted from
/// the start of the document, also in a second inline script), an error
/// thrown in a worker (with the place it was thrown) and uncaught
/// exceptions (P0.S9: an external script's top-level throw and a click
/// listener's TypeError, each at its line, which `window.onerror` and the
/// ErrorEvent also see).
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
        // Lines of an inline script count from the start of the document,
        // as browsers do (P0.S8), also in a second inline script.
        format!("evidence: rejection TypeError: s is not a function at {base}/ui/evidence.html:18"),
        format!("evidence: rejection TypeError: boom2 at {base}/ui/evidence.html:19"),
        format!("evidence: rejection NotSupportedError: Algorithm: Unrecognized name at {base}/ui/evidence.html:20 (from crypto.subtle.digest)"),
        format!("evidence: rejection VersionError: The database could not be opened: VersionError. at {base}/ui/evidence.html:25 (from indexedDB.open)"),
        format!("evidence: rejection RangeError: second script at {base}/ui/evidence.html:30"),
        format!("evidence: worker error Error: worker boom at {base}/ui/evidence-worker.js:2"),
        format!("evidence: uncaught Error: top at {base}/ui/evidence-throw.js:3"),
    ] {
        assert!(lines.contains(&want.as_str()), "no {want:?} in\n{err}");
    }
    // A property read of undefined in a click listener: at the line of
    // the listener's statement, in the document.
    let at = format!(" at {base}/ui/evidence.html:41");
    assert!(lines.iter().any(|l| l.starts_with("evidence: uncaught TypeError: ") && l.ends_with(&at)), "no uncaught TypeError{at} in\n{err}");
    // window.onerror and the ErrorEvent get the same place (the URL with
    // its query, as browsers give it; no column).
    for want in [
        format!("[log] onerror Uncaught Error: top {base}/ui/evidence-throw.js?k=secret:3:0"),
        format!("[log] errorevent {base}/ui/evidence-throw.js?k=secret:3:0"),
        format!("[log] errorevent {base}/ui/evidence.html:41:0"),
    ] {
        assert!(err.lines().any(|l| l == want), "no {want:?} in\n{err}");
    }
    assert!(err.lines().any(|l| l.starts_with("[log] onerror Uncaught TypeError: ") && l.ends_with(&format!(" {base}/ui/evidence.html:41:0"))), "onerror missed the listener's place in\n{err}");
    assert!(!err.lines().any(|l| l.starts_with("evidence:") && l.contains("secret")), "a query was logged:\n{err}");
}

/// P0.S6: Cmd+Shift+E saves the shown page's evidence folder,
/// `<profile>/reports/<date>/<time>-<host>/`, with the files `daily.py
/// run` writes per journey, from lines kept without the console echo
/// (`browser/tests/ui/report.html`: a console line and a fetch answered
/// 403), in a renderer and in the window's process.
#[test]
fn window_report_key() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let base = &srv.base;
    for mode in ["site", "single"] {
        let profile = scratch().join(format!("report-{mode}"));
        let _ = std::fs::remove_dir_all(&profile);
        let out = dweller_command()
            .current_dir(root())
            .env("DWELLER_PROCESS", mode)
            .env("DWELLER_PROFILE", &profile)
            .env("DWELLER_RESTORE", "0")
            .arg(format!("{base}/ui/report.html"))
            .args(["--font", "fixed", "--width", "400", "--height", "300", "--state"])
            .args(["--frames", "1000", "--until-idle", "--events", "until:document.title%3D%3D%22fetched%20403%22 key:cmd+shift+e frame"])
            .output()
            .unwrap();
        let err = text(&out.stderr);
        assert!(out.status.success(), "{mode}: {}\n{err}", out.status);
        let days: Vec<_> = std::fs::read_dir(profile.join("reports")).unwrap_or_else(|e| panic!("{mode}: no reports ({e})\n{err}")).map(|e| e.unwrap().path()).collect();
        assert_eq!(days.len(), 1, "{mode}: {days:?}");
        let folders: Vec<_> = std::fs::read_dir(&days[0]).unwrap().map(|e| e.unwrap().path()).collect();
        assert_eq!(folders.len(), 1, "{mode}: {folders:?}");
        let folder = &folders[0];
        let host = base.trim_start_matches("http://").split(':').next().unwrap();
        assert!(folder.file_name().unwrap().to_str().unwrap().ends_with(&format!("-{host}")), "{mode}: {folder:?}");
        for name in ["report.json", "screen.png", "console.log", "evidence.log", "telemetry.jsonl"] {
            assert!(folder.join(name).is_file(), "{mode}: no {name} in {folder:?}");
        }
        let report = std::fs::read_to_string(folder.join("report.json")).unwrap();
        assert!(report.contains(&format!("\"url\":\"{base}/ui/report.html\"")), "{mode}: {report}");
        assert!(report.contains(&format!("\"process\":\"{mode}\"")), "{mode}: {report}");
        let console = std::fs::read_to_string(folder.join("console.log")).unwrap();
        assert!(console.lines().any(|l| l == "[log] report line one"), "{mode}: {console}");
        let evidence = std::fs::read_to_string(folder.join("evidence.log")).unwrap();
        let want = format!("evidence: http 403 fetch {base} /fetch-status/*");
        assert!(evidence.lines().any(|l| l == want), "{mode}: no {want:?} in\n{evidence}");
        assert!(!evidence.contains("secret") && !report.contains("secret"), "{mode}: a query was saved");
        let png = std::fs::read(folder.join("screen.png")).unwrap();
        assert!(png.starts_with(b"\x89PNG\r\n\x1a\n"), "{mode}: screen.png is not a PNG");
        let state = text(&out.stdout);
        assert!(state.contains(&format!("status Report saved: {}", folder.display())), "{mode}: {state}");
        assert!(!err.contains("[log] report line one"), "{mode}: the console was echoed\n{err}");
    }
}

/// P1.S1a: with DWELLER_READS, what page scripts read on platform
/// objects and which global names they look up reach stderr once per
/// (object kind, name), with the value's type and the script's URL
/// without its query (`browser/tests/ui/reads.html`, whose script reads
/// everything twice): property reads, `in`, getOwnPropertyDescriptor, a
/// missing global, and a worker's reads; a page object's are not.
#[test]
fn window_reads_lines() {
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
        .env("DWELLER_READS", "1")
        .arg(format!("{}/ui/reads.html", srv.base))
        .args(["--font", "fixed", "--width", "400", "--height", "300"])
        .args(["--frames", "1000", "--until-idle", "--events", "until:document.title%3D%3D%22worker%20string%22"])
        .output()
        .unwrap();
    let err = text(&out.stderr);
    assert!(out.status.success(), "{}\n{err}", out.status);
    let lines: Vec<&str> = err.lines().filter(|l| l.starts_with("reads: ") || l.starts_with("reads(worker): ")).collect();
    let js = format!("{}/ui/reads.js", srv.base);
    for want in [
        format!("reads: Navigator.webdriver -> boolean @ {js}"),
        format!("reads: Navigator.userAgent -> string @ {js}"),
        format!("reads: Window.chrome -> undefined @ {js}"),
        format!("reads: Navigator.webdriver ?in -> true @ {js}"),
        format!("reads: Screen.width -> number @ {js}"),
        format!("reads: global.foo -> undefined @ {js}"),
        format!("reads: global.navigator -> object @ {js}"),
        format!("reads: Navigator.webdriver ?desc -> object @ {js}"),
        format!("reads: Navigator.platform -> string @ {js}"),
        format!("reads(worker): WorkerNavigator.userAgent -> string @ {}/ui/reads-worker.js", srv.base),
    ] {
        assert_eq!(lines.iter().filter(|l| **l == want).count(), 1, "not once: {want:?} in\n{err}");
    }
    assert!(!lines.iter().any(|l| l.contains("secret")), "a page object's read or a query was logged:\n{err}");
    assert!(!lines.iter().any(|l| l.contains(".own") || l.contains("global.seen") || l.contains("global.own")), "the page's own names were logged:\n{err}");
}
