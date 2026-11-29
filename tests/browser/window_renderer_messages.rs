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
        (106, "?to", "3 of 3", "?pushed", "2 of 3", "pushState, location.href"),
        (150, "?to", "3 of 3", "?a", "2 of 3", "pushState twice, replaceState, location.replace"),
        (194, "?to", "2 of 2", "?replaced", "1 of 2", "location.href, replaceState"),
        (282, "?q=sent", "2 of 2", "?replaced", "1 of 2", "replaceState, form.submit"),
        (326, "?linked", "2 of 2", "?replaced", "1 of 2", "replaceState, link click"),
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

    let (state, err) = run_page(&srv.base, "history-then-navigate.html", "tab", "renderer:loaded click:50,238 renderer:input renderer:loaded");
    assert!(err.is_empty(), "replaceState, reload: {err}\n{state}");
    assert!(state.contains(&format!("\naddress {page}?replaced\nhistory 1 of 1\n")), "replaceState, reload:\n{state}");
}
