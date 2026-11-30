use super::*;

/// Runs `browser/tests/ui/PAGE` on the test server with
/// `DWELLER_PROCESS=mode` and the page's console on stderr; gives the
/// `--state` text and stderr.
fn run_page(base: &str, page: &str, mode: &str, events: &str) -> (String, String) {
    let out = dweller_command()
        .current_dir(root())
        .env("DWELLER_PROCESS", mode)
        .env("DWELLER_CONSOLE", "1")
        .arg(format!("{base}/ui/{page}"))
        .args(["--font", "fixed", "--width", "400", "--height", "340"])
        .args(["--frames", "1000", "--until-idle", "--state", "--processes", "--events", events])
        .output()
        .unwrap();
    assert!(out.status.success(), "{page} {events}: {}\n{}", out.status, text(&out.stderr));
    (text(&out.stdout), text(&out.stderr))
}

fn kids(state: &str) -> Vec<&str> {
    state.lines().filter(|l| l.starts_with("renderer-child ")).collect()
}

fn parent_lives(state: &str, err: &str, what: &str) {
    assert!(!err.contains("bad message"), "{what}: {err}\n{state}");
    let line = state.lines().find(|l| l.starts_with("renderer ")).unwrap_or("");
    assert!(line.ends_with(" title Parent"), "{what}: the parent's renderer\n{state}");
}

/// A page that rewrites its history entry and then navigates in the same
/// task (`browser/tests/ui/history-then-navigate.html`, as a Cloudflare
/// challenge page does with `replaceState` then `location.href`) is not
/// killed: the renderer reports the history update before the navigation,
/// in the order they happened. The navigation commits as a new entry
/// (or replaces, for `location.replace`), and back goes to the rewritten
/// entry; `location.reload()` loads the rewritten URL.
#[test]
fn window_renderer_messages_history_then_navigate() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let page = format!("{}/ui/history-then-navigate.html", srv.base);
    let cases = [
        (62, "?to", "2 of 2", "?replaced", "1 of 2", "replaceState, location.href"),
        (102, "?to", "3 of 3", "?pushed", "2 of 3", "pushState, location.href"),
        (142, "?to", "3 of 3", "?a", "2 of 3", "pushState twice, replaceState, location.replace"),
        (182, "?to", "2 of 2", "?replaced", "1 of 2", "location.href, replaceState"),
        (262, "?q=sent", "2 of 2", "?replaced", "1 of 2", "replaceState, form.submit"),
        (302, "?linked", "2 of 2", "?replaced", "1 of 2", "replaceState, link click"),
    ];
    for (y, search, at, back_search, back_at, what) in cases {
        let to = format!("renderer:loaded click:50,{y} renderer:input renderer:loaded");
        let (state, err) = run_page(&srv.base, "history-then-navigate.html", "tab", &to);
        assert!(err.is_empty(), "{what}: {err}\n{state}");
        assert!(state.contains(&format!("\naddress {page}{search}\nhistory {at}\n")), "{what}:\n{state}");

        let (state, err) = run_page(&srv.base, "history-then-navigate.html", "tab", &format!("{to} key:cmd+[ renderer:loaded"));
        assert!(err.is_empty(), "{what}, back: {err}\n{state}");
        assert!(state.contains(&format!("\naddress {page}{back_search}\nhistory {back_at}\n")), "{what}, back:\n{state}");
    }

    let (state, err) = run_page(&srv.base, "history-then-navigate.html", "tab", "renderer:loaded click:50,222 renderer:input renderer:loaded");
    assert!(err.is_empty(), "replaceState, reload: {err}\n{state}");
    assert!(state.contains(&format!("\naddress {page}?replaced\nhistory 1 of 1\n")), "replaceState, reload:\n{state}");
}

/// A `document.title` set after load longer than the browser takes (4096
/// bytes) does not kill the page: the renderer sends its first 4096 bytes.
#[test]
fn window_renderer_messages_long_title() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let (state, err) = run_page(&srv.base, "long-title.html", "tab", "renderer:loaded frame frame frame");
    assert!(err.is_empty(), "{err}\n{state}");
    let line = state.lines().find(|l| l.starts_with("renderer ")).unwrap_or("");
    assert!(line.ends_with(&format!(" title T{}", "x".repeat(4095))), "{state}");
}

/// A cross-site frame whose `name` is longer than a few KiB (as Google's
/// ad frames carry their configuration) loads, and its `window.name` is
/// the whole name. A name past the renderer's limit loads the frame too,
/// with the name cut at the limit.
#[test]
fn window_renderer_messages_long_frame_name() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    for (asked, name) in [(5000, 5007), (300000, 262144)] {
        let (state, err) = run_page(&srv.base, &format!("oopif-limits.html?name={asked}"), "site", "renderer:loaded renderer:child frame");
        parent_lives(&state, &err, "long name");
        let children = kids(&state);
        assert!(children.len() == 1 && children[0].ends_with(&format!(" title Child?name name {name}")), "{asked}: {state}");
    }
}

/// A cross-site frame taller than the largest frame the browser draws
/// (17000 px) loads in a renderer of its own, drawn at that largest size.
#[test]
fn window_renderer_messages_tall_frame() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let (state, err) = run_page(&srv.base, "oopif-limits.html?tall", "site", "renderer:loaded renderer:child frame");
    parent_lives(&state, &err, "tall frame");
    let children = kids(&state);
    assert!(children.len() == 1 && children[0].contains(" frame 300 16384 at 0 0 ") && children[0].ends_with(" title Child?tall name 0"), "{state}");
}

/// A page with as many cross-site frames as the browser runs (16) gets a
/// renderer for each. With one more, the page lives: the extra frame
/// stays blank and the console has one warning.
#[test]
fn window_renderer_messages_many_frames() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    for many in [16, 17] {
        let (state, err) = run_page(&srv.base, &format!("oopif-limits.html?many={many}"), "site", "renderer:loaded renderer:child frame");
        parent_lives(&state, &err, "many frames");
        let children = kids(&state);
        assert_eq!(children.len(), 16, "{many}: {state}");
        for k in 1..=16 {
            assert!(children.iter().any(|c| c.ends_with(&format!(" title Child?{k} name 0"))), "{many}: child {k}\n{state}");
        }
        assert_eq!(err.matches("[warn] ").count(), many - 16, "{many}: {err}");
    }
}
