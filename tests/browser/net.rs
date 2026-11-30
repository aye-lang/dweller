use super::*;

#[test]
fn http() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let base = &srv.base;
    let basic = std::fs::read_to_string(root().join("browser/tests/basic.txt")).unwrap();
    // A page over HTTP reads as from a file, also after a redirect.
    expect(
        &["dump", "--text", &format!("{base}/basic.html")],
        0,
        &basic,
        "",
    );
    expect(
        &["dump", "--text", &format!("{base}/redirect")],
        0,
        &basic,
        "",
    );
    expect(
        &["dump", "--text", &format!("{base}/agent")],
        0,
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36 Dweller/0.1\n",
        "",
    );
    expect(
        &["dump", "--text", &format!("{base}/gzip")],
        0,
        &format!("{}\n", ["compressed"; 50].join(" ")),
        "",
    );
    // Style sheets linked from a page over HTTP are fetched relative to
    // the URL after redirects.
    let link_style =
        std::fs::read_to_string(root().join("browser/tests/style/link.style")).unwrap();
    expect(
        &["dump", "--style", &format!("{base}/redirect-style")],
        0,
        &link_style,
        "",
    );
    // The charset of the Content-Type header decodes the body.
    expect(
        &["dump", "--text", &format!("{base}/latin1")],
        0,
        "Café à la crème\n",
        "",
    );
    expect(
        &["dump", "--text", &format!("{base}/gbk")],
        0,
        "中文网页\n",
        "",
    );
    // An error status still has a page.
    let out = run(&["dump", "--text", &format!("{base}/missing.html")]);
    assert_eq!(out.status.code(), Some(0));
    assert!(text(&out.stdout).contains("404"), "{}", text(&out.stdout));
    expect(
        &["dump", "--text", &format!("{base}/redirect-loop")],
        1,
        "",
        &format!("error: cannot fetch {base}/redirect-loop: too many redirects\n"),
    );
    // Nothing listens on port 1.
    expect(
        &["dump", "--text", "http://127.0.0.1:1/"],
        1,
        "",
        "error: cannot fetch http://127.0.0.1:1/: cannot connect\n",
    );
}

// ---- B8: net

/// Request headers, cookies kept in a file, size limits, TLS errors and
/// `<meta charset>` over HTTP. (Cookies, the Referer and the cache within
/// one session: `browser/tests/agent/http/net_cookies.jsonl`.)
#[test]
fn net_http() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let base = &srv.base;
    // A URL the user typed: no Referer, no cookies yet.
    let headers = "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7\nAccept-Language: en-US,en;q=0.9\nReferer: \nCookie: \n";
    expect(
        &["dump", "--text", &format!("{base}/headers")],
        0,
        headers,
        "",
    );
    // DWELLER_COOKIE_FILE keeps the persistent cookies (p, Max-Age)
    // from one run to the next; session cookies (a, d) end with the run.
    let file = scratch().join("cookies.txt");
    let _ = std::fs::remove_file(&file);
    let with_file = |url: String| {
        dweller_command()
            .current_dir(root())
            .env("DWELLER_COOKIE_FILE", &file)
            .args(["dump", "--text", &url])
            .output()
            .unwrap()
    };
    let first = with_file(format!("{base}/net/start"));
    assert!(
        first.status.success() && first.stderr.is_empty(),
        "{}",
        text(&first.stderr)
    );
    let saved = std::fs::read_to_string(&file).unwrap();
    assert!(
        saved.starts_with("127.0.0.1\t1\t/\t0\t0\t")
            && saved.ends_with("\tp\t5\n")
            && saved.lines().count() == 1,
        "{saved}"
    );
    let second = with_file(format!("{base}/headers"));
    assert!(
        text(&second.stdout).contains("\nCookie: p=5\n"),
        "{}",
        text(&second.stdout)
    );
    // Too large: 33 MiB, with and without a Content-Length.
    for big in ["big", "big?stream"] {
        expect(
            &["dump", "--text", &format!("{base}/{big}")],
            1,
            "",
            &format!("error: cannot fetch {base}/{big}: the response is too large\n"),
        );
    }
    // TLS to a server that speaks plain HTTP.
    let https = base.replace("http://", "https://");
    expect(
        &["dump", "--text", &format!("{https}/")],
        1,
        "",
        &format!("error: cannot fetch {https}/: the server does not support TLS 1.2 or later\n"),
    );
    // No charset in the Content-Type: the <meta charset> decides.
    expect(
        &["dump", "--text", &format!("{base}/meta-charset")],
        0,
        "\u{201c}quoted\u{201d} caf\u{e9}\n",
        "",
    );
}

#[test]
fn tls_errors() {
    use std::io::{BufRead, Write};
    let tls = root().join("browser/tests/tls");
    let Ok(mut child) = Command::new("python3")
        .arg("-I")
        .arg(root().join("browser/tests/tls_server.py"))
        .arg(&tls)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
    else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let mut line = String::new();
    std::io::BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let _srv = Server {
        child,
        base: String::new(),
    };
    let ports: Vec<u16> = line
        .split_whitespace()
        .map(|p| p.parse().unwrap())
        .collect();
    assert_eq!(ports.len(), 6, "{line}");
    let with_ca = |args: &[&str]| {
        dweller_command()
            .current_dir(root())
            .env("DWELLER_TEST", "1")
            .env("DWELLER_TEST_CA", tls.join("ca.pem"))
            .args(args)
            .output()
            .unwrap()
    };
    let at = |port: u16| format!("https://127.0.0.1:{port}/");
    let valid = at(ports[0]);
    let untrusted = "the certificate is self-signed or from an unknown issuer";

    let out = with_ca(&["dump", "--text", &valid]);
    assert_eq!(text(&out.stdout), "secure page\n", "{}", text(&out.stderr));
    expect(
        &["dump", "--text", &valid],
        1,
        "",
        &format!("error: cannot fetch {valid}: {untrusted}\n"),
    );
    let out = dweller_command()
        .current_dir(root())
        .env_remove("DWELLER_TEST")
        .env("DWELLER_TEST_CA", tls.join("ca.pem"))
        .args(["dump", "--text", &valid])
        .output()
        .unwrap();
    assert_eq!(
        text(&out.stderr),
        format!("error: cannot fetch {valid}: {untrusted}\n"),
        "the test CA is trusted only with DWELLER_TEST=1"
    );
    let out = with_ca(&[
        "dump",
        "--text",
        "--js",
        &format!("{valid}fetch.html?{valid}"),
    ]);
    assert_eq!(
        text(&out.stdout),
        "fetch: status 200\nxhr: load status 200\n",
        "{}",
        text(&out.stderr)
    );

    let mut cases = vec![
        (ports[1], "the certificate has expired"),
        (ports[2], untrusted),
        (ports[3], "the certificate is for another host"),
    ];
    if ports[4] == 0 {
        println!("skipped TLS 1.1: this platform's OpenSSL does not offer it");
    } else {
        cases.push((ports[4], "the server does not support TLS 1.2 or later"));
    }
    for (port, why) in cases {
        let bad = at(port);
        let out = with_ca(&["dump", "--text", &bad]);
        assert_eq!(out.status.code(), Some(1), "{bad}");
        assert_eq!(
            text(&out.stderr),
            format!("error: cannot fetch {bad}: {why}\n")
        );

        let out = with_ca(&[
            "dump",
            "--text",
            "--js",
            &format!("{valid}fetch.html?{bad}"),
        ]);
        assert_eq!(
            text(&out.stdout),
            "fetch: TypeError\nxhr: error status 0\n",
            "{bad}: {}",
            text(&out.stderr)
        );

        if has_sdl() {
            let out = with_ca(&[&bad, "--frames", "1", "--text"]);
            let shown = text(&out.stdout);
            assert!(
                shown.contains("Your connection is not private")
                    && shown.contains("127.0.0.1")
                    && shown.contains(why),
                "{bad}: {shown}\n{}",
                text(&out.stderr)
            );
        }

        let mut agent = dweller_command()
            .current_dir(root())
            .env("DWELLER_TEST", "1")
            .env("DWELLER_TEST_CA", tls.join("ca.pem"))
            .arg("agent")
            .stdin(std::process::Stdio::piped())
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .unwrap();
        agent
            .stdin
            .take()
            .unwrap()
            .write_all(format!("{{\"id\":1,\"cmd\":\"navigate\",\"url\":\"{bad}\"}}\n").as_bytes())
            .unwrap();
        let reply = text(&agent.wait_with_output().unwrap().stdout);
        assert!(
            reply.contains("\"ok\":false") && reply.contains(&format!("cannot fetch {bad}: {why}")),
            "{reply}"
        );
    }
}

/// Q3.4b: the window's certificate bar (browser chrome, not the page)
/// offers "Advanced", then "Proceed to HOST (unsafe)". Proceeding past
/// the self-signed server loads its page, whose script fetches the same
/// host, and a reload does not ask again; another process with another
/// profile asks again. A page script that fetches the bad host gets no
/// bar. An HSTS host with a bad certificate has no bar: clicks where
/// the button would be change nothing. Q3.4c: Tab and Enter reach the
/// bar; the exception is for the accepted key (the switching server
/// changes its certificate after `/switch`); an HSTS header over a
/// bypassed connection is not stored.
#[test]
fn cert_bypass() {
    use std::io::BufRead;
    if !has_sdl() {
        println!("skipped: no SDL");
        return;
    }
    let tls = root().join("browser/tests/tls");
    let Ok(mut child) = Command::new("python3")
        .arg("-I")
        .arg(root().join("browser/tests/tls_server.py"))
        .arg(&tls)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
    else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let mut line = String::new();
    std::io::BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let _srv = Server {
        child,
        base: String::new(),
    };
    let ports: Vec<u16> = line
        .split_whitespace()
        .map(|p| p.parse().unwrap())
        .collect();
    let bad = format!("https://127.0.0.1:{}/", ports[2]);
    let valid = format!("https://127.0.0.1:{}/", ports[0]);
    let window = |profile: &Path, page: &str, events: &str| {
        let out = dweller_command()
            .current_dir(root())
            .env("DWELLER_TEST", "1")
            .env("DWELLER_TEST_CA", tls.join("ca.pem"))
            .env("DWELLER_PROFILE", profile)
            .args([page, "--width", "800", "--height", "600", "--frames", "300", "--until-idle", "--state", "--text", "--events", events])
            .output()
            .unwrap();
        (text(&out.stdout), text(&out.stderr))
    };
    let first = scratch().join("cert-bypass-1");
    let second = scratch().join("cert-bypass-2");
    for dir in [&first, &second] {
        let _ = std::fs::remove_dir_all(dir);
        std::fs::create_dir_all(dir).unwrap();
    }
    let button = "click:780,56";
    let page = format!("{bad}fetch.html?{bad}");

    let (shown, err) = window(&first, &page, "frame");
    assert!(
        shown.contains("Your connection is not private") && shown.contains("cert Advanced\n"),
        "{shown}\n{err}"
    );
    let (shown, err) = window(&first, &page, &format!("frame {button} frame"));
    assert!(shown.contains("cert Proceed to 127.0.0.1 (unsafe)\n"), "{shown}\n{err}");

    let (shown, err) = window(&first, &page, &format!("frame {button} {button} loaded key:cmd+r loaded"));
    assert!(
        shown.contains("fetch: status 200\nxhr: load status 200\n") && !shown.contains("cert ") && !shown.contains("not private"),
        "{shown}\n{err}"
    );

    let (shown, err) = window(&first, &page, "frame key:tab key:return frame");
    assert!(shown.contains("cert Proceed to 127.0.0.1 (unsafe)\n"), "Tab and Enter reach the bar: {shown}\n{err}");
    let (shown, err) = window(&first, &page, "frame key:tab key:return key:return loaded");
    assert!(shown.contains("fetch: status 200\n") && !shown.contains("cert "), "{shown}\n{err}");

    let switching = format!("https://127.0.0.1:{}/", ports[5]);
    let switched = format!("frame {button} {button} loaded key:cmd+l text:{switching}switch key:return loaded key:cmd+r loaded");
    let (shown, err) = window(&first, &switching, &switched);
    assert!(
        shown.contains("Your connection is not private") && shown.contains("cert Advanced\n"),
        "an exception is for the key that was accepted: {shown}\n{err}"
    );
    let (shown, err) = window(&first, &switching, &format!("{switched} {button} {button} loaded"));
    assert!(
        shown.contains("secure page") && !shown.contains("cert "),
        "proceeding past the other key too: {shown}\n{err}"
    );

    for (port, why) in [(ports[1], "has expired"), (ports[3], "is for another host")] {
        let other = format!("https://127.0.0.1:{port}/");
        let events = format!("frame {button} {button} loaded key:cmd+l text:{other} key:return loaded");
        let (shown, err) = window(&first, &page, &events);
        assert!(
            shown.contains("Your connection is not private") && shown.contains(why) && shown.contains("cert Advanced\n"),
            "an exception is for one kind of error: {shown}\n{err}"
        );
    }

    let (shown, err) = window(&second, &page, "frame");
    assert!(shown.contains("cert Advanced\n"), "a new profile asks again: {shown}\n{err}");

    let (shown, err) = window(&second, &format!("{valid}fetch.html?{bad}"), &format!("frame {button} {button} frame"));
    assert!(
        shown.contains("fetch: TypeError\nxhr: error status 0\n") && !shown.contains("cert "),
        "a page's fetch gets no bypass: {shown}\n{err}"
    );

    let Some(site) = HstsSite::start() else {
        println!("skipped the HSTS case: cannot start python3 for the test server");
        return;
    };
    let hsts = scratch().join("cert-bypass-hsts");
    let _ = std::fs::remove_dir_all(&hsts);
    std::fs::create_dir_all(&hsts).unwrap();
    let site_url = format!("https://site.test:{}/", site.tls);
    let out = site.run(Some(&hsts), &["dump", "--text", &format!("{site_url}hsts")]);
    assert_eq!(text(&out.stdout), "https page\n", "{}", text(&out.stderr));
    let untrusted_site = |profile: &Path, page: &str, events: &str| {
        let out = dweller_command()
            .current_dir(root())
            .env("DWELLER_TEST", "1")
            .env("DWELLER_TEST_CA", tls.join("ca.pem"))
            .env("DWELLER_RESOLVE", format!("site.test:{}:127.0.0.1", site.tls))
            .env("DWELLER_PROFILE", profile)
            .args([page, "--width", "800", "--height", "600", "--frames", "300", "--until-idle", "--state", "--text", "--events", events])
            .output()
            .unwrap();
        text(&out.stdout)
    };
    let proceed = format!("frame {button} {button} loaded");
    let shown = untrusted_site(&hsts, &site_url, &proceed);
    assert!(
        shown.contains("Your connection is not private") && !shown.contains("cert "),
        "no bypass on an HSTS host: {shown}"
    );
    let fresh = scratch().join("cert-bypass-fresh");
    let _ = std::fs::remove_dir_all(&fresh);
    std::fs::create_dir_all(&fresh).unwrap();
    let shown = untrusted_site(&fresh, &format!("{site_url}hsts"), &proceed);
    assert!(
        shown.contains("https page") && !shown.contains("not private"),
        "the same clicks proceed on the host before its HSTS header: {shown}"
    );
    let saved = std::fs::read_to_string(fresh.join("hsts")).unwrap_or_default();
    assert!(!saved.contains("site.test"), "no HSTS from a bypassed connection: {saved}");
    let insecure = format!("http://site.test:{}/", site.tls);
    let shown = untrusted_site(&fresh, &format!("{site_url}hsts"), &format!("{proceed} key:cmd+l text:{insecure} key:return loaded"));
    assert!(
        shown.contains("Cannot load this page") && !shown.contains("not private"),
        "http to the host is not upgraded after a bypassed HSTS header: {shown}"
    );
}

/// `browser/tests/hsts_server.py`: one TLS and one plain port on
/// 127.0.0.1 with `site.test` (and `sub.site.test`) mapped to both
/// through `DWELLER_RESOLVE`; runs `dweller args...` in `profile` when
/// given.
struct HstsSite {
    _srv: Server,
    tls: u16,
    plain: u16,
}

impl HstsSite {
    fn start() -> Option<HstsSite> {
        use std::io::BufRead;
        let mut child = Command::new("python3")
            .arg("-I")
            .arg(root().join("browser/tests/hsts_server.py"))
            .arg(root().join("browser/tests/hsts"))
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null())
            .spawn()
            .ok()?;
        let mut line = String::new();
        std::io::BufReader::new(child.stdout.take().unwrap())
            .read_line(&mut line)
            .unwrap();
        let ports: Vec<u16> = line
            .split_whitespace()
            .map(|p| p.parse().unwrap())
            .collect();
        Some(HstsSite {
            _srv: Server {
                child,
                base: String::new(),
            },
            tls: ports[0],
            plain: ports[1],
        })
    }

    fn command(&self) -> Command {
        let (t, p) = (self.tls, self.plain);
        let mut c = dweller_command();
        c.current_dir(root())
            .env("DWELLER_TEST", "1")
            .env("DWELLER_TEST_CA", root().join("browser/tests/hsts/ca.pem"))
            .env(
                "DWELLER_RESOLVE",
                format!("site.test:{t}:127.0.0.1,site.test:{p}:127.0.0.1,sub.site.test:{t}:127.0.0.1"),
            );
        c
    }

    fn run(&self, profile: Option<&Path>, args: &[&str]) -> Output {
        let mut c = self.command();
        c.args(args);
        if let Some(dir) = profile {
            c.env("DWELLER_PROFILE", dir);
        }
        c.output().unwrap()
    }
}

/// Q3.5: `Strict-Transport-Security` over https upgrades later http
/// requests to the host (and its subdomains with includeSubDomains) to
/// https on the same port, kept in the profile; max-age=0 clears it;
/// the header over http and on an IP host is ignored. The http URL of
/// the TLS port fails unless upgraded.
#[test]
fn hsts() {
    let Some(site) = HstsSite::start() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let profile = scratch().join("hsts-profile");
    let _ = std::fs::remove_dir_all(&profile);
    std::fs::create_dir_all(&profile).unwrap();
    let at = |scheme: &str, host: &str, path: &str| format!("{scheme}://{host}:{}{path}", site.tls);
    let dump = |url: &str| {
        let out = site.run(Some(&profile), &["dump", "--text", url]);
        (out.status.code(), text(&out.stdout))
    };
    let upgraded = (Some(0), "https page\n".to_string());
    let insecure = at("http", "site.test", "/");
    let sub = at("http", "sub.site.test", "/");

    assert_ne!(dump(&insecure), upgraded);
    let plain_header = format!("http://site.test:{}/hsts", site.plain);
    assert_eq!(dump(&plain_header).0, Some(0));
    assert_ne!(dump(&insecure), upgraded, "the header over http is ignored");
    assert_eq!(dump(&at("https", "127.0.0.1", "/hsts")), upgraded);
    assert_ne!(dump(&at("http", "127.0.0.1", "/")), upgraded, "IP hosts are ignored");

    assert_eq!(dump(&at("https", "site.test", "/hsts")), upgraded);
    assert_eq!(dump(&insecure), upgraded);
    assert_eq!(dump(&sub), upgraded);
    let saved = std::fs::read_to_string(profile.join("hsts")).unwrap();
    assert!(saved.starts_with("site.test ") && saved.ends_with(" *\n"), "{saved}");

    assert_eq!(dump(&at("https", "site.test", "/hsts-clear")), upgraded);
    assert_ne!(dump(&insecure), upgraded);
    assert_ne!(dump(&sub), upgraded);
}

/// Q3.5: on an https page an http script, iframe and fetch are blocked
/// and an http image is upgraded (the image URL is the TLS port, so it
/// loads only when upgraded); on an http page all of them load as
/// asked. `upgrade-insecure-requests` (CSP header or `<meta>`) upgrades
/// the page's script and fetch; Q3.5b: also its same-host navigation
/// (`location` to the http URL of the TLS port shows the https page),
/// and its frames inherit it (the frame's own http script is upgraded).
#[test]
fn mixed_content() {
    let Some(site) = HstsSite::start() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let (t, p) = (site.tls, site.plain);
    for page in ["uir-header.html", "uir-meta.html"] {
        let out = site.run(None, &["dump", "--text", "--js", &format!("https://site.test:{t}/{page}")]);
        assert_eq!(
            text(&out.stdout),
            "script: https\nfetch: https data\ndone\n",
            "{page}: {}",
            text(&out.stderr)
        );
    }
    if !has_sdl() {
        println!("skipped the iframe and image cases: no SDL");
        return;
    }
    let cases = [
        (
            format!("https://site.test:{t}/mixed.html?{t},{p}"),
            "script: error\nfetch: TypeError\nimg: load\ndone\n",
        ),
        (
            format!("http://site.test:{p}/mixed.html?{t},{p}"),
            "script: http\niframe: http:\nfetch: http data\nimg: error\ndone\n",
        ),
    ];
    for (page, want) in cases {
        let out = site.run(None, &[&page, "--frames", "200", "--until-idle", "--text"]);
        let shown = text(&out.stdout);
        assert!(shown.starts_with(&format!("Mixed content\n{want}")), "{page}: {shown}\n{}", text(&out.stderr));
    }
    let uir = [
        ("uir-nav.html", "https page"),
        ("uir-frame.html", "UIR frame\nframe: https: script: https\n"),
    ];
    for (page, want) in uir {
        let at = format!("https://site.test:{t}/{page}");
        let out = site.run(None, &[&at, "--frames", "200", "--until-idle", "--text"]);
        let shown = text(&out.stdout);
        assert!(shown.contains(want), "{page}: {shown}\n{}", text(&out.stderr));
    }
}

/// Q2.18: with `DWELLER_PROCESS=site` the window holds a renderer's
/// fetch of an http image on an https page (mixed content, upgraded to
/// https) in the background, as it holds an https one: the three images
/// of `browser/tests/hsts/upgraded-images.html` take 2 s each
/// (`/slow.gif`), the window's loop never runs one of them (no
/// `ui_loop` of 100 ms or more, no `net_sync` request) and the first
/// paint does not wait for them. Before, `startLoadAs` refused a URL
/// that net upgrades, and the window fetched each image synchronously
/// on its loop (6 s of `ui_loop`, the first paint after it).
#[test]
fn window_renderer_upgraded_images_held() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(site) = HstsSite::start() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let page = format!("https://site.test:{}/upgraded-images.html", site.tls);
    let out = site
        .command()
        .env("DWELLER_PROCESS", "site")
        .env("DWELLER_TIMING", "1")
        .arg(&page)
        .args(["--font", "fixed", "--width", "400", "--height", "300", "--frames", "4000", "--until-idle", "--text"])
        .output()
        .unwrap();
    let err = text(&out.stderr);
    assert!(out.status.success(), "{}\n{err}", out.status);
    assert!(text(&out.stdout).contains("images: 3 loaded"), "{}\n{err}", text(&out.stdout));
    let ms = |phase: &str| -> Vec<u64> {
        let head = format!("info: DWELLER_TIMING\t{phase}\t");
        err.lines()
            .filter_map(|l| l.strip_prefix(head.as_str()))
            .filter_map(|l| l.split('\t').next()?.parse::<u64>().ok())
            .map(|ns| ns / 1_000_000)
            .collect()
    };
    let longest = ms("ui_loop").into_iter().max().unwrap_or(0);
    let first_paint = ms("ui_first_paint").first().copied().expect("no ui_first_paint record");
    let synced = err.lines().filter(|l| l.starts_with("info: DWELLER_TIMING\tnet_sync\t") && l.ends_with("\trequest")).count();
    println!("longest ui_loop {longest} ms, first paint {first_paint} ms, {synced} net_sync requests");
    assert_eq!(synced, 0, "the window fetched on its loop:\n{err}");
    assert!(longest < 100, "a ui_loop of {longest} ms");
    assert!(first_paint < 2000, "the first paint took {first_paint} ms");
}

/// P10.21: SameSite (Lax by default), the third-party policy and
/// fetch/XHR `credentials`, on the test server's two sites (`127.0.0.1`
/// and `localhost` of one port; `/samesite/` in `server.py`), cookies
/// kept between runs in a profile. `localhost` sets strict, lax, dflt
/// (no SameSite) and none (`SameSite=None` without Secure: rejected).
/// A same-site request gets all three; a cross-site top-level GET
/// navigation (a redirect from the other site, a form) lax and dflt; a
/// cross-site POST navigation and every third-party request (an
/// iframe, a script, fetch with any credentials mode) none. fetch with
/// `omit` sends none and does not store its Set-Cookie. (The public
/// suffix list: the unit tests "net: public suffixes..." and "net:
/// SameSite, the public suffix list...".)
#[test]
fn net_samesite() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let site = srv.base.clone();
    let other = site.replace("127.0.0.1", "localhost");
    let dir = profile("samesite");
    let dump = |args: &[&str]| {
        let out = dweller_command()
            .current_dir(root())
            .env("DWELLER_PROFILE", &dir)
            .arg("dump")
            .args(args)
            .output()
            .unwrap();
        assert!(
            out.status.success() && out.stderr.is_empty(),
            "{args:?}: {}",
            text(&out.stderr)
        );
        text(&out.stdout)
    };
    assert_eq!(dump(&["--text", &format!("{other}/samesite/set")]), "set\n");
    let saved = std::fs::read_to_string(dir.join("cookies")).unwrap();
    assert_eq!(
        saved,
        "localhost\t1\t/\t0\t0\t0\tstrict\tstrict\t1\n\
         localhost\t1\t/\t0\t0\t0\tlax\tlax\t1\n\
         localhost\t1\t/\t0\t0\t0\tlax\tdflt\t1\n"
    );
    let all = "strict=1; lax=1; dflt=1";
    // A URL the user typed: same-site.
    assert_eq!(
        dump(&["--text", &format!("{other}/samesite/show")]),
        format!("GET cookies: {all}\n")
    );
    // Typed on 127.0.0.1, redirected to localhost: cross-site GET.
    assert_eq!(
        dump(&[
            "--text",
            &format!("{site}/samesite/go?to={other}/samesite/show")
        ]),
        "GET cookies: lax=1; dflt=1\n"
    );
    // Embedded in a page of the other site: nothing (third-party); in
    // a page of its own site: all, but for fetch's omit. The frames'
    // requests are in the server's log.
    assert_eq!(
        dump(&[
            "--text",
            "--js",
            &format!("{site}/samesite/embed?host=localhost")
        ]),
        "script cookies:\n\nomit:\n\nsame:\n\ninclude:\n\nxhr:\n\nxhrcred:\n\nafter:\n"
    );
    assert_eq!(
        dump(&[
            "--text",
            "--js",
            &format!("{other}/samesite/embed?host=localhost")
        ]),
        format!(
            "script cookies: {all}\n\nomit:\n\nsame: {all}\n\ninclude: {all}\n\n\
             xhr: {all}\n\nxhrcred: {all}\n\nafter: {all}\n"
        )
    );
    let log = dump(&["--text", &format!("{site}/log")]);
    let frames: Vec<&str> = log
        .lines()
        .filter(|l| l.contains("samesite-frame"))
        .collect();
    assert!(
        frames.len() == 2
            && frames.iter().filter(|l| l.contains("| cookie:")).count() == 1
            && frames.iter().any(|l| l.contains(&format!(
                "referer: {other}/samesite/embed?host=localhost | cookie: {all}"
            ))),
        "{log}"
    );
    // fetch with omit stored nothing.
    assert_eq!(
        dump(&["--text", &format!("{other}/samesite/show")]),
        format!("GET cookies: {all}\n")
    );
    if !has_sdl() {
        println!("skipped the navigations: no SDL2");
        return;
    }
    // A form submitted by the page's script: by GET from the other site
    // Lax goes, by POST nothing; from its own site all.
    let all_get = format!("GET cookies: {all}");
    let all_post = format!("POST cookies: {all}");
    for (method, from, want) in [
        ("get", &site, "GET cookies: lax=1; dflt=1"),
        ("post", &site, "POST cookies:"),
        ("get", &other, all_get.as_str()),
        ("post", &other, all_post.as_str()),
    ] {
        let got = login_window(
            &format!("{from}/samesite/nav?method={method}&to={other}/samesite/show"),
            "frame frame",
            Some(&dir),
        );
        assert!(
            got.contains(&format!("url {other}/samesite/show")) && got.trim_end().ends_with(want),
            "{method} from {from}: want {want:?}, got:\n{got}"
        );
    }
}

/// `fetch` with each method, kind of body and request headers
/// (`browser/tests/net/fetch_methods.html`, through the server's
/// `/fetch-echo`) must print `fetch_methods.txt`: what the server
/// received, as Node 22's fetch sends it (Content-Type defaults, the
/// multipart body, redirects that keep or drop the method and body),
/// except that forbidden headers (Sec-*, Proxy-*, Content-Length) are
/// not sent.
#[test]
fn fetch_methods() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/fetch_methods.html", srv.base),
    ]);
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}\n{}",
        out.status,
        text(&out.stderr)
    );
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/fetch_methods.txt"),
        &text(&out.stdout),
        "fetch_methods",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// XMLHttpRequest with each method, kind of body and request header
/// (`browser/tests/net/xhr_methods.html`, through `/fetch-echo`) must
/// print `xhr_methods.txt`: the bodies and Content-Type defaults of
/// `fetch_methods`, plus a Document body; GET and HEAD send no body;
/// setRequestHeader combines repeated names and drops forbidden ones;
/// redirects as fetch's; InvalidStateError, SyntaxError and SecurityError
/// where the XHR standard throws them.
#[test]
fn xhr_methods() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/xhr_methods.html", srv.base),
    ]);
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}\n{}",
        out.status,
        text(&out.stderr)
    );
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/xhr_methods.txt"),
        &text(&out.stdout),
        "xhr_methods",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// CORS is enforced in net (Q3.2a): from `127.0.0.1` to `localhost` of
/// the same port, XHR and fetch read a body only when the response's
/// Access-Control-Allow-Origin allows the page (`*` not for a
/// credentialed request); else XHR ends with status 0 and `error`, fetch
/// rejects. A request whose preflight fails is not sent.
/// (`browser/tests/net/cors.html` must print `cors.txt`.)
#[test]
fn cors_in_net() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/cors.html", srv.base),
    ]);
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}\n{}",
        out.status,
        text(&out.stderr)
    );
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/cors.txt"),
        &text(&out.stdout),
        "cors_in_net",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// Q3.11: a cross-origin redirect drops `Authorization` (a script's,
/// fetch and sync XHR) and the URL's credentials; a same-origin one
/// keeps them.
#[test]
fn redirect_credentials() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/redirect-credentials.html", srv.base),
    ]);
    assert_eq!(
        text(&out.stdout).trim_end(),
        "fetch same-origin: authorization true\n\
         fetch cross-origin: authorization false\n\
         sync xhr cross-origin: authorization false",
        "{}",
        text(&out.stderr)
    );
    let userinfo = srv.base.replace("http://", "http://u:p@");
    let other = srv.base.replace("127.0.0.1", "localhost");
    let direct = run(&["dump", "--text", &format!("{userinfo}/fetch-echo")]);
    assert!(text(&direct.stdout).contains("\"authorization\""));
    let moved = run(&[
        "dump",
        "--text",
        &format!("{userinfo}/fetch-redirect-to?{other}/fetch-echo"),
    ]);
    assert!(text(&moved.stdout).contains("/fetch-echo"), "{}", text(&moved.stdout));
    assert!(!text(&moved.stdout).contains("\"authorization\""), "{}", text(&moved.stdout));
}

/// Q3.11: window.name survives a same-origin navigation and is cleared
/// on a cross-origin one (no opener); a page cannot navigate the top
/// level to `data:` (it stays, with a console error), a `data:` iframe
/// loads, and a `data:` URL the person types loads.
#[test]
fn window_name_and_top_data() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let base = &srv.base;
    let other = base.replace("127.0.0.1", "localhost");
    let window = |url: &str| {
        let out = dweller_command()
            .current_dir(root())
            .env("DWELLER_CONSOLE", "1")
            .args([
                url, "--font", "fixed", "--width", "400", "--height", "300", "--frames", "200",
                "--until-idle", "--state", "--text",
            ])
            .output()
            .unwrap();
        assert!(out.status.success(), "{url}: {}\n{}", out.status, text(&out.stderr));
        format!("{}{}", text(&out.stdout), text(&out.stderr))
    };
    let same = window(&format!("{base}/net/name-set.html?/net/name-show.html"));
    assert!(same.contains("name \"secret\""), "{same}");
    let cross = window(&format!("{base}/net/name-set.html?{other}/net/name-show.html"));
    assert!(cross.contains("name \"\""), "{cross}");
    let stayed = window(&format!("{base}/net/data-nav.html"));
    assert!(
        stayed.contains(&format!("url {base}/net/data-nav.html\n"))
            && stayed.contains("history 1 of 1\n")
            && stayed.contains("stayed, frame data loaded")
            && stayed.contains("[error] Not allowed to navigate top frame to data URL: data:text/html,"),
        "{stayed}"
    );
    let typed = window("data:text/html,<p>typed data</p>");
    assert!(typed.contains("typed data"), "{typed}");
}

/// Q3.11: a public page (`DWELLER_PUBLIC_ADDRESS` makes 127.0.0.1 public)
/// cannot fetch or XHR a loopback address (`[::1]`); a loopback page can.
#[test]
fn private_network_access() {
    let (Some(page), Some(local)) = (server(), server_on("::1")) else {
        println!("skipped: cannot start python3 for the test servers");
        return;
    };
    let href = format!("{}/net/pna.html?{}", page.base, local.base);
    let public = dweller_command()
        .current_dir(root())
        .env("DWELLER_PUBLIC_ADDRESS", "127.0.0.1")
        .args(["dump", "--text", "--js", &href])
        .output()
        .unwrap();
    assert_eq!(
        text(&public.stdout).trim_end(),
        "fetch: TypeError\nsync xhr: NetworkError",
        "{}",
        text(&public.stderr)
    );
    let loopback = run(&["dump", "--text", "--js", &href]);
    assert_eq!(
        text(&loopback.stdout).trim_end(),
        "fetch: 200\nsync xhr: 200",
        "{}",
        text(&loopback.stderr)
    );
}

/// CORS preflight in net (Q3.2b): a cross-origin PUT with `x-test` is
/// preceded by one OPTIONS, the same request within Max-Age by none; a
/// denied preflight leaves the PUT unsent; a redirect to another URL is
/// preflighted again, one to a URL with credentials fails. Both the
/// background loader (fetch) and the synchronous path (sync XHR).
/// (`browser/tests/net/cors-preflight.html` must print `cors-preflight.txt`.)
#[test]
fn cors_preflight() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/cors-preflight.html", srv.base),
    ]);
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}\n{}",
        out.status,
        text(&out.stderr)
    );
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/cors-preflight.txt"),
        &text(&out.stdout),
        "cors_preflight",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// `crossorigin` on script, img and link (Q3.3): a CORS-mode request
/// that loads when the other origin sends ACAO and is a load error when
/// it does not; a CORS image is readable by canvas, a no-cors one taints
/// it. ORB in net: a no-cors script, image or fetch of a cross-origin
/// JSON, HTML or nosniff text/plain response is blocked, a real script
/// or image is not. (`browser/tests/net/crossorigin.html` must print
/// `crossorigin.txt`.)
#[test]
fn crossorigin_orb() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/crossorigin.html", srv.base),
    ]);
    assert!(out.status.success(), "{}\n{}", out.status, text(&out.stderr));
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/crossorigin.txt"),
        &text(&out.stdout),
        "crossorigin_orb",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// Module scripts are fetched in CORS mode (Q3.3b): a cross-origin module,
/// or a module it imports, without ACAO is a load error (an error event,
/// a rejected import()); with ACAO it runs, as a same-origin graph does.
/// Credentials are same-origin by default and sent cross-origin only for
/// `crossorigin=use-credentials`, which also needs ACAC. The other origin
/// is a second server on 127.0.0.1: same-site, so its cookies are sent.
/// (`browser/tests/net/module-cors.html` must print `module-cors.txt`.)
#[test]
fn module_cors() {
    let (Some(srv), Some(other)) = (server(), server()) else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/module-cors.html?other={}", srv.base, other.base),
    ]);
    assert!(out.status.success(), "{}\n{}", out.status, text(&out.stderr));
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/module-cors.txt"),
        &text(&out.stdout),
        "module_cors",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// Scripts of the page's HTML fire `load` once they ran and `error` when
/// the fetch or its CORS check failed (Q3.3c); `import()` takes the
/// credentials of the script that calls it, a module worker those of its
/// `credentials` option. A cross-origin module with ACAO is fetched by the
/// page's prefetch (also when a script removes it before it runs) and runs
/// from the cache, without a second request.
/// (`browser/tests/net/script-events.html` must print `script-events.txt`.)
#[test]
fn script_events() {
    let (Some(srv), Some(other)) = (server(), server()) else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/with-other/net/script-events.html?other={}", srv.base, other.base),
    ]);
    assert!(out.status.success(), "{}\n{}", out.status, text(&out.stderr));
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/script-events.txt"),
        &text(&out.stdout),
        "script_events",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    let log = text(&run(&["dump", "--text", &format!("{}/log", other.base)]).stdout);
    let origin = format!("origin={}", srv.base);
    for query in ["kept", "gone"] {
        let hits: Vec<&str> = log.lines().filter(|l| l.contains(&format!("ran.js?{query} "))).collect();
        assert_eq!(hits.len(), 1, "{query}: {log}");
        assert!(hits[0].ends_with(&format!("{origin} cookie=")), "{query}: {log}");
    }
}

/// The HTTP cache is keyed by the top-level site, the frame site and the
/// credentials (Q3.13). A page on `127.0.0.1` embeds a script of
/// `localhost`, then a frame of `localhost` embeds it (another frame
/// site: a second request), then a frame of `127.0.0.1` (the page's
/// partition: from the cache). A credentialed load of a script, then an
/// uncredentialed one (`crossorigin=anonymous`): a second request.
#[test]
fn cache_partition() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let other = srv.base.replace("127.0.0.1", "localhost");
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/with-other/net/cache-partition.html?other={other}", srv.base),
    ]);
    assert_eq!(
        text(&out.stdout).trim_end(),
        "credentialed: load\nuncredentialed: load\ndone",
        "{}",
        text(&out.stderr)
    );
    let log = text(&run(&["dump", "--text", &format!("{}/log", srv.base)]).stdout);
    for query in ["embed", "cred"] {
        let hits = log.lines().filter(|l| l.contains(&format!("r.js?{query} "))).count();
        assert_eq!(hits, 2, "{query}: {log}");
    }
}

/// Q3.14: Fetch Metadata, `Origin` on a POST navigation and referrer
/// policies, over https (`server.py` with `hsts/site.pem`; `site.test`
/// and `127.0.0.1` are two sites of one port). `/meta/` records the
/// headers in `/meta-log`. A plain http host that is not potentially
/// trustworthy gets no `Sec-Fetch-*`. Q3.14b: `referrerpolicy` and
/// `rel=noreferrer` on links, forms and frames, fetch's `referrerPolicy`,
/// a redirect's `Referrer-Policy`, no `Origin` after a POST's 303,
/// `referrerpolicy` on `img` and `link`. Q3.14c: `font` and `worker`
/// destinations; a script's `form.submit()` without user activation
/// sends no `Sec-Fetch-User`.
#[test]
fn fetch_metadata() {
    use std::io::BufRead;
    let tests = root().join("browser/tests");
    let Ok(mut child) = Command::new("python3")
        .arg("-I")
        .arg(tests.join("server.py"))
        .arg(&tests)
        .arg("127.0.0.1")
        .arg(tests.join("hsts/site.pem"))
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
    else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let mut line = String::new();
    std::io::BufReader::new(child.stdout.take().unwrap())
        .read_line(&mut line)
        .unwrap();
    let _srv = Server { child, base: String::new() };
    let port: u16 = line.trim().parse().unwrap();
    let site = format!("https://site.test:{port}");
    let ip = format!("https://127.0.0.1:{port}");
    let resolve = format!("site.test:{port}:127.0.0.1");
    let ca = tests.join("hsts/ca.pem");
    let ca = ca.to_str().unwrap();
    let tls = [("DWELLER_TEST", "1"), ("DWELLER_TEST_CA", ca), ("DWELLER_RESOLVE", resolve.as_str())];
    let dump = |args: &[&str]| {
        let out = dweller_command().current_dir(root()).envs(tls).arg("dump").args(args).output().unwrap();
        assert!(out.status.success(), "{args:?}: {}", text(&out.stderr));
        text(&out.stdout)
    };
    let meta = |path: &str, want: &str| {
        let log = dump(&["--text", &format!("{ip}/meta-log")]);
        assert!(log.lines().any(|l| l.starts_with(path) && l.ends_with(want)), "{path}: want {want:?} in\n{log}");
    };
    let page = format!("{site}/with-other/net/fetch-metadata.html?other={ip}");
    dump(&["--text", "--js", &page]);
    let shot = scratch().join("fetch_metadata_font.png");
    let fonts = dweller_command().current_dir(root()).envs(tls).args(["screenshot", &page, "-o", shot.to_str().unwrap(), "--font", "system", "--width", "400", "--height", "300"]).output().unwrap();
    dump(&["--text", &format!("{site}/meta/typed.html")]);
    dump(&["--text", "--js", &format!("{site}/net/fetch-metadata-meta.html")]);
    dump(&["--text", "--js", &format!("{site}/policy/no-referrer/net/fetch-metadata-plain.html")]);
    let policy = format!("{site}/with-other/net/fetch-metadata-policy.html?other={ip}");
    dump(&["--text", "--js", &policy]);
    let none = "sec-fetch-user= | origin=";
    meta("GET /meta/same.png", &format!("sec-fetch-site=same-origin | sec-fetch-mode=no-cors | sec-fetch-dest=image | {none} | referer={page}"));
    meta("GET /meta/cross.js", &format!("sec-fetch-site=cross-site | sec-fetch-mode=no-cors | sec-fetch-dest=script | {none} | referer={site}/"));
    meta("GET /meta/frame.html", &format!("sec-fetch-site=cross-site | sec-fetch-mode=navigate | sec-fetch-dest=iframe | {none} | referer={site}/"));
    meta("GET /meta/noref.js", &format!("sec-fetch-dest=script | {none} | referer="));
    meta("GET /meta/typed.html", "sec-fetch-site=none | sec-fetch-mode=navigate | sec-fetch-dest=document | sec-fetch-user=?1 | origin= | referer=");
    meta("GET /meta/meta-origin.png", &format!("sec-fetch-site=same-origin | sec-fetch-mode=no-cors | sec-fetch-dest=image | {none} | referer={site}/"));
    meta("GET /meta/header-none.png", &format!("sec-fetch-dest=image | {none} | referer="));
    meta("GET /meta/frame-noref.html", &format!("sec-fetch-dest=iframe | {none} | referer="));
    meta("GET /meta/redirected.js", &format!("sec-fetch-dest=script | {none} | referer="));
    meta("GET /meta/fetch-noref", "referer=");
    meta("GET /meta/fetch-303", &format!("origin= | referer={policy}"));
    meta("GET /meta/img-noref.png", &format!("sec-fetch-dest=image | {none} | referer="));
    meta("GET /meta/img-unsafe.png", &format!("sec-fetch-dest=image | {none} | referer={policy}"));
    meta("GET /meta/sheet-noref.css", &format!("sec-fetch-dest=style | {none} | referer="));
    if !text(&fonts.stderr).contains("no system font found") {
        meta("GET /meta/font.ttf", &format!("sec-fetch-site=same-origin | sec-fetch-mode=no-cors | sec-fetch-dest=font | {none} | referer={page}"));
    }
    meta("GET /meta/worker.js", &format!("sec-fetch-site=same-origin | sec-fetch-mode=no-cors | sec-fetch-dest=worker | {none} | referer={page}"));

    if let Some(plain) = server() {
        let plain_port = plain.base.rsplit(':').next().unwrap().to_string();
        let out = dweller_command()
            .current_dir(root())
            .env("DWELLER_RESOLVE", format!("plain.test:{plain_port}:127.0.0.1"))
            .args(["dump", "--text", &format!("http://plain.test:{plain_port}/meta/plain.html")])
            .output()
            .unwrap();
        assert!(out.status.success(), "{}", text(&out.stderr));
        let log = text(&run(&["dump", "--text", &format!("{}/meta-log", plain.base)]).stdout);
        assert_eq!(log, "GET /meta/plain.html | sec-fetch-site= | sec-fetch-mode= | sec-fetch-dest= | sec-fetch-user= | origin= | referer=\n");
    }

    if !has_sdl() {
        println!("skipped the navigations: no SDL2");
        return;
    }
    let scripted = format!("{site}/net/scripted_submit.html?{ip}/meta/scripted.html");
    let out = dweller_command()
        .current_dir(root())
        .envs(tls)
        .args([scripted.as_str(), "--font", "fixed", "--width", "400", "--height", "300", "--frames", "400", "--until-idle", "--state", "--text", "--events", "loaded loaded"])
        .output()
        .unwrap();
    assert!(out.status.success() && out.stderr.is_empty(), "scripted submit: {}", text(&out.stderr));
    meta("GET /meta/scripted.html", &format!("sec-fetch-site=cross-site | sec-fetch-mode=navigate | sec-fetch-dest=document | {none} | referer={site}/"));
    for tab in [false, true] {
        let name = if tab { "tab" } else { "window" };
        let target = format!("{ip}/meta/nav-{name}.html");
        let samesite = format!("{site}/net/samesite_links.html?{target}");
        let referrer = format!("{site}/net/referrer_links.html?{ip}/meta/policy-{name}-");
        let (wait, then) = if tab { ("renderer:loaded ", " renderer:input renderer:loaded") } else { ("loaded ", " loaded") };
        let clicks = [(&samesite, "click:80,65"), (&samesite, "click:60,115"), (&referrer, "click:80,65"), (&referrer, "click:80,115"), (&referrer, "click:60,165"), (&referrer, "click:60,215")];
        for (links, click) in clicks {
            let mut c = dweller_command();
            c.current_dir(root()).envs(tls);
            if tab {
                c.env("DWELLER_PROCESS", "tab");
            }
            let events = format!("{wait}{click}{then}");
            let out = c
                .args([links, "--font", "fixed", "--width", "400", "--height", "300", "--frames", "400", "--until-idle", "--state", "--text", "--events", &events])
                .output()
                .unwrap();
            assert!(out.status.success() && out.stderr.is_empty(), "{name} {click}: {}", text(&out.stderr));
        }
        let path = format!("/meta/nav-{name}.html");
        meta(&format!("GET {path}"), &format!("sec-fetch-site=cross-site | sec-fetch-mode=navigate | sec-fetch-dest=document | sec-fetch-user=?1 | origin= | referer={site}/"));
        meta(&format!("POST {path}"), &format!("sec-fetch-site=cross-site | sec-fetch-mode=navigate | sec-fetch-dest=document | sec-fetch-user=?1 | origin={site} | referer={site}/"));
        let nav = "sec-fetch-site=cross-site | sec-fetch-mode=navigate | sec-fetch-dest=document | sec-fetch-user=?1";
        meta(&format!("GET /meta/policy-{name}-unsafe.html"), &format!("{nav} | origin= | referer={referrer}"));
        meta(&format!("GET /meta/policy-{name}-noref.html"), &format!("{nav} | origin= | referer="));
        meta(&format!("POST /meta/policy-{name}-nopost.html"), &format!("{nav} | origin=null | referer="));
        meta(&format!("GET /meta/policy-{name}-see.html"), &format!("{nav} | origin= | referer={site}/"));
    }
}

/// An asynchronous XMLHttpRequest fires its events in the XHR standard's
/// order (`browser/tests/net/xhr_events.html` must print
/// `xhr_events.txt`): loadstart at send, then in a networking task
/// readystatechange 2 and 3, progress, readystatechange 4, load and
/// loadend; a network error ends with readystatechange 4, error and
/// loadend; abort() in flight fires readystatechange 4, abort and
/// loadend and nothing after; open() again drops the request in flight.
/// A synchronous one is done when send returns; fetch() settles in a
/// task (after the microtasks), and aborting its signal rejects it.
#[test]
fn xhr_events() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/xhr_events.html", srv.base),
    ]);
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}\n{}",
        out.status,
        text(&out.stderr)
    );
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/xhr_events.txt"),
        &text(&out.stdout),
        "xhr_events",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// P10.22: an agent never gets the sign-in prompt: its navigation to a
/// 401 with a Basic challenge shows the 401 page and the reply says
/// `auth_required` with the realm; it signs in with URL userinfo, and
/// the credentials are cached for the process. `dump` shows the 401
/// page.
#[test]
fn net_basic_auth() {
    use std::io::Write;
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let basic = format!("{}/basic", srv.base);
    let userinfo = basic.replace("http://", "http://alice:wonderland@");
    let mut child = dweller_command()
        .current_dir(root())
        .arg("agent")
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .unwrap();
    let input = format!(
        "{{\"id\":1,\"cmd\":\"navigate\",\"url\":\"{basic}\"}}\n\
         {{\"id\":2,\"cmd\":\"navigate\",\"url\":\"{userinfo}\"}}\n\
         {{\"id\":3,\"cmd\":\"navigate\",\"url\":\"{basic}\"}}\n"
    );
    child
        .stdin
        .take()
        .unwrap()
        .write_all(input.as_bytes())
        .unwrap();
    let out = child.wait_with_output().unwrap();
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}\n{}",
        out.status,
        text(&out.stderr)
    );
    let got = text(&out.stdout);
    let lines: Vec<&str> = got.lines().collect();
    assert_eq!(lines.len(), 3, "{got}");
    assert!(
        lines[0].contains(&format!("\"result\":\"loaded {basic} (status 401)\""))
            && lines[0].contains("\"auth_required\":{\"scheme\":\"Basic\",\"realm\":\"r\"}"),
        "{got}"
    );
    for line in &lines[1..] {
        assert!(
            line.contains("Basic: signed in as alice") && !line.contains("auth_required"),
            "{got}"
        );
    }
    expect(
        &["dump", "--text", &basic],
        0,
        "401: sign in to realm r\n",
        "",
    );
}

/// With `nosniff`, a script must have a JavaScript MIME type and a sheet
/// `text/css`, else it is a load error (script error event, sheet not
/// applied); without it any type loads. (`browser/tests/net/nosniff.html`
/// must print `nosniff.txt`.)
#[test]
fn nosniff_script_style() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let out = run(&[
        "dump",
        "--text",
        "--js",
        &format!("{}/net/nosniff.html", srv.base),
    ]);
    assert!(out.status.success(), "{}\n{}", out.status, text(&out.stderr));
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/nosniff.txt"),
        &text(&out.stdout),
        "nosniff_script_style",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// A popup whose Cross-Origin-Opener-Policy does not match its opener's
/// leaves the browsing context group (Q3.10): its `window.opener` is null
/// and the opener's handle is closed. `/coop/POLICY/NAME` serves a file
/// with the header; the opener page is loaded without one, with
/// `same-origin` and with `same-origin-allow-popups`. (`coop-opener.html`
/// must print `coop-none.txt`, `coop-same-origin.txt`,
/// `coop-allow-popups.txt`.)
#[test]
fn coop_popups() {
    let mut failures = Vec::new();
    for (path, golden) in [
        ("net/coop-opener.html", "coop-none.txt"),
        ("coop/same-origin/net/coop-opener.html", "coop-same-origin.txt"),
        ("coop/same-origin-allow-popups/net/coop-opener.html", "coop-allow-popups.txt"),
    ] {
        let Some(srv) = server() else {
            println!("skipped: cannot start python3 for the test server");
            return;
        };
        let out = run(&["dump", "--text", "--js", &format!("{}/{path}", srv.base)]);
        assert!(out.status.success(), "{}\n{}", out.status, text(&out.stderr));
        check_golden(
            &root().join("browser/tests/net").join(golden),
            &text(&out.stdout),
            golden,
            &mut failures,
        );
    }
    assert!(failures.is_empty(), "{}", failures.join("\n"));
}

/// Q5.8 (left list): `fetch` settles at the head of a response and its
/// `body` is read while the response arrives. `/event-stream-open` sends
/// one part and ends only after `/event-stream-end`, which the page asks
/// for once it has read that part ("timed out" or one part holding both
/// would mean the body came only when the response ended). With
/// `dump`, in the window, and with `DWELLER_PROCESS=site`.
#[test]
fn fetch_body_streams_while_open() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let href = format!("{}/net/fetch_stream_open.html", srv.base);
    let out = run(&["dump", "--text", "--js", &format!("{href}?dump")]);
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}\n{}",
        out.status,
        text(&out.stderr)
    );
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/fetch_stream_open.txt"),
        &text(&out.stdout),
        "fetch_body_streams_while_open",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    if !has_sdl() {
        println!("skipped the window: no SDL2");
        return;
    }
    let want = std::fs::read_to_string(root().join("browser/tests/net/fetch_stream_open.txt")).unwrap();
    let window = login_window_with(&format!("{href}?window"), "frame", None, &[]);
    assert!(window.contains(want.trim_end()), "{window}");
    let site = login_window_with(&format!("{href}?site"), "frame", None, &[("DWELLER_PROCESS", "site")]);
    assert!(site.contains(want.trim_end()), "{site}");
}

/// A response whose body keeps arriving does not hold the page's clock:
/// `/trickle` sends a byte every 10 ms until `/event-stream-end`, the page
/// reads its body with `arrayBuffer()` and a 250 ms timer aborts it, so
/// the read rejects with `AbortError`. Before, with `dump` each part was
/// read at the same time on the page's clock, the timer never came and
/// the body was read until the server gave up (WPT
/// `service-workers/cache-storage/cache-abort.https.any.js`). With
/// `dump`, in the window, and with `DWELLER_PROCESS=site`.
#[test]
fn fetch_abort_while_body_arrives() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let href = format!("{}/net/fetch_abort_trickle.html", srv.base);
    let want = std::fs::read_to_string(root().join("browser/tests/net/fetch_abort_trickle.txt")).unwrap();
    let out = run(&["dump", "--text", "--js", &format!("{href}?dump")]);
    assert!(out.status.success() && out.stderr.is_empty(), "{}\n{}", out.status, text(&out.stderr));
    assert!(text(&out.stdout).contains(want.trim_end()), "{}", text(&out.stdout));
    if !has_sdl() {
        println!("skipped the window: no SDL2");
        return;
    }
    let window = login_window_with(&format!("{href}?window"), "frame", None, &[]);
    assert!(window.contains(want.trim_end()), "{window}");
    let site = login_window_with(&format!("{href}?site"), "frame", None, &[("DWELLER_PROCESS", "site")]);
    assert!(site.contains(want.trim_end()), "{site}");
}

/// Q5.8 (left list): an asynchronous `XMLHttpRequest` reaches
/// HEADERS_RECEIVED at the head of the response and fires LOADING and
/// `progress` with the text so far for each part that arrives; the page
/// asks `/event-stream-end` from its first `progress`. With `dump`, in
/// the window, and with `DWELLER_PROCESS=site`.
#[test]
fn xhr_progress_while_open() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let href = format!("{}/net/xhr_stream_open.html", srv.base);
    let out = run(&["dump", "--text", "--js", &format!("{href}?dump")]);
    assert!(
        out.status.success() && out.stderr.is_empty(),
        "{}\n{}",
        out.status,
        text(&out.stderr)
    );
    let mut failures = Vec::new();
    check_golden(
        &root().join("browser/tests/net/xhr_stream_open.txt"),
        &text(&out.stdout),
        "xhr_progress_while_open",
        &mut failures,
    );
    assert!(failures.is_empty(), "{}", failures.join("\n"));
    if !has_sdl() {
        println!("skipped the window: no SDL2");
        return;
    }
    let want = std::fs::read_to_string(root().join("browser/tests/net/xhr_stream_open.txt")).unwrap();
    let window = login_window_with(&format!("{href}?window"), "frame", None, &[]);
    assert!(window.contains(want.trim_end()), "{window}");
    let site = login_window_with(&format!("{href}?site"), "frame", None, &[("DWELLER_PROCESS", "site")]);
    assert!(site.contains(want.trim_end()), "{site}");
}

/// The window on `page` of `browser/tests/net/` with a stall limit of 2 s
/// and the console on stderr, until the page's title is `done`: its
/// stdout and stderr. `envs` is the process mode.
fn stall_window(srv: &Server, page: &str, envs: &[(&str, &str)]) -> (String, String) {
    let out = dweller_command()
        .current_dir(root())
        .envs(envs.iter().copied())
        .env("DWELLER_STALL_SECONDS", "2")
        .env("DWELLER_CONSOLE", "1")
        .args([
            &format!("{}/net/{page}", srv.base),
            "--font", "fixed", "--width", "400", "--height", "300", "--frames", "3000",
            "--until-idle", "--text", "--events", "renderer:title:done",
        ])
        .output()
        .unwrap();
    assert!(out.status.success(), "{page} {envs:?}: {}\n{}", out.status, text(&out.stderr));
    (text(&out.stdout), text(&out.stderr))
}

/// Q4.12a: a transfer has no total time limit, only a stall limit: a
/// script that `/drip/500/8` sends in 8 parts over 4 s, twice the limit,
/// loads. Before, any transfer ended at 30 s, so a script that trickled
/// in for longer (zol's ad CDN: 818 KB at about 10 KB/s) failed. By
/// default and with `DWELLER_PROCESS=single`.
#[test]
fn stall_limit_lets_a_slow_response_load() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    for envs in [&[][..], &[IN_PROCESS][..]] {
        let (out, err) = stall_window(&srv, "stall_trickle.html", envs);
        assert!(out.contains("dripped script: loaded"), "{envs:?}: {out}");
        assert_eq!(err, "", "{envs:?}");
    }
}

/// Q4.12a: a response that sends its head and then no byte fails once
/// the stall limit (2 s here) passed, with the console error of any
/// failed script. The server times the request until the browser closes
/// it (`/hang-took`): from 1.5 s to 10 s. Before, it failed only at the
/// 30 s total limit. By default and with `DWELLER_PROCESS=single`.
#[test]
fn stall_limit_fails_a_stalled_response() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    for envs in [&[][..], &[IN_PROCESS][..]] {
        let (out, err) = stall_window(&srv, "stall_head.html", envs);
        assert!(out.contains("stalled script: failed after the limit"), "{envs:?}: {out}");
        assert_eq!(err, format!("[error] Failed to load script: {}/head-hang?stall\n", srv.base), "{envs:?}");
    }
}

/// Q0.3d: a CORS preflight is a request of mode `cors`, so ORB does not
/// check its response. cdn.privacy-mgmt.com answers bbc's preflights with
/// `text/html` and `nosniff`, which ORB blocks for a `no-cors` request:
/// the request the preflight allowed failed with "network error". With
/// `dump` and in the window.
#[test]
fn preflight_answered_with_nosniff_html() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let href = format!("{}/net/preflight_nosniff.html", srv.base);
    let want = "put: 200 PUT /preflight/nosniff";
    let out = run(&["dump", "--text", "--js", &href]);
    assert!(out.status.success() && out.stderr.is_empty(), "{}\n{}", out.status, text(&out.stderr));
    assert!(text(&out.stdout).contains(want), "{}", text(&out.stdout));
    if !has_sdl() {
        println!("skipped the window: no SDL2");
        return;
    }
    let window = login_window_with(&href, "frame", None, &[]);
    assert!(window.contains(want), "{window}");
}

/// Q0.3e: a recording asks for what its replay asks for. A script's
/// request ran in the background while recording: its body came in the
/// parts the network sent, each a task 10 ms later on `dump`'s clock, and
/// a request the page dropped before it ended was never recorded. The
/// replay answers both at once, so bbc's ad URLs (`Date.now()`,
/// `Math.random()`) and a request sent at its end missed. Now a
/// recording makes them as the replay does (`net.liveRequest`). The page
/// drops an XHR of `/delay/300/`, reads `/drip/100/3` (three parts), then
/// asks for a URL with `performance.now()`. `dump` records and replays
/// the same output with no miss; the window records the dropped request.
/// By default and with `DWELLER_PROCESS=single`.
#[test]
fn archive_records_as_replayed() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let dir = scratch().join("net-archive-replayed");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let base = srv.base.clone();
    let page = |key: &str| format!("{base}/net/archive_as_replayed.html?{key}");
    let dumps = [("dump-default", &[][..]), ("dump-single", &[IN_PROCESS][..])];
    let windows = if has_sdl() { vec![("window-default", &[][..]), ("window-single", &[IN_PROCESS][..])] } else { vec![] };
    let dump = |env: &str, key: &str, envs: &[(&str, &str)]| {
        dweller_command().current_dir(root()).envs(envs.iter().copied()).env(env, &dir).args(["dump", "--text", "--js", &page(key)]).output().unwrap()
    };
    let mut recorded = Vec::new();
    for (key, envs) in dumps {
        let out = dump("DWELLER_RECORD", key, envs);
        assert!(out.status.success() && out.stderr.is_empty(), "{key}: {}\n{}", out.status, text(&out.stderr));
        assert!(text(&out.stdout).contains("window.dripped = 3;"), "{key}: {}", text(&out.stdout));
        recorded.push(text(&out.stdout));
    }
    for (key, envs) in &windows {
        let href = page(key);
        let args = [&href[..], "--font", "fixed", "--frames", "400", "--until-idle", "--text", "--events", "frame"];
        let out = dweller_command().current_dir(root()).envs(envs.iter().copied()).env("DWELLER_RECORD", &dir).args(args).output().unwrap();
        assert!(out.status.success() && out.stderr.is_empty(), "{key}: {}\n{}", out.status, text(&out.stderr));
    }
    drop(srv);
    for ((key, envs), want) in dumps.iter().zip(&recorded) {
        let out = dump("DWELLER_REPLAY", key, envs);
        assert!(out.status.success() && out.stderr.is_empty(), "{key}: {}\n{}", out.status, text(&out.stderr));
        assert_eq!(&text(&out.stdout), want, "{key}");
    }
    let urls: Vec<String> = std::fs::read_dir(&dir).unwrap().map(|e| text(&std::fs::read(e.unwrap().path()).unwrap()).lines().next().unwrap_or("").to_string()).collect();
    for (key, _) in &windows {
        let dropped = format!("{base}/delay/300/dropped.txt?{key}");
        assert!(urls.contains(&dropped), "{key}: {urls:?}");
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

/// P1.S7: a recording makes a page's background load (a script's image
/// request) as its replay does. It ran live in the background while
/// recording, and a load that failed was never recorded; the replay
/// answers the load at once, so it asked the archive for the URL and
/// missed (zol's `pvhit0001.gif`, whose host times out now and then, was
/// recorded later by the capture's screenshot, so the replay got an image
/// where the recording had an error). Now the request that reads the load
/// fetches it, as the replay's reads the archive, and records the
/// failure. The page's image is on a port that refuses; `dump` records
/// and replays the same output with no miss. By default and with
/// `DWELLER_PROCESS=single`.
#[test]
fn archive_records_failed_image() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let dir = scratch().join("net-archive-failed-image");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let base = srv.base.clone();
    let page = |key: &str| format!("{base}/net/archive_failed_image.html?{key}");
    let dumps = [("dump-default", &[][..]), ("dump-single", &[IN_PROCESS][..])];
    let dump = |env: &str, key: &str, envs: &[(&str, &str)]| {
        dweller_command().current_dir(root()).envs(envs.iter().copied()).env(env, &dir).args(["dump", "--text", "--js", &page(key)]).output().unwrap()
    };
    for (key, envs) in dumps {
        let out = dump("DWELLER_RECORD", key, envs);
        assert!(out.status.success() && out.stderr.is_empty(), "{key}: {}\n{}", out.status, text(&out.stderr));
        assert!(text(&out.stdout).contains("image failed"), "{key}: {}", text(&out.stdout));
    }
    drop(srv);
    for (key, envs) in dumps {
        let out = dump("DWELLER_REPLAY", key, envs);
        assert!(out.status.success() && out.stderr.is_empty(), "{key}: {}\n{}", out.status, text(&out.stderr));
        assert!(text(&out.stdout).contains("image failed"), "{key}: {}", text(&out.stdout));
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

/// P1.S10b: a page loaded from or into an archive has no WebGL. WebGL's
/// values come from the machine: whether ANGLE is found (`DWELLER_ANGLE`,
/// next to the binary, `target/angle` under the working directory) and
/// the GPU's limits and extensions. zol's FingerprintJS hashes them into
/// `tck`, so its recording, made where ANGLE was found, missed in a
/// worktree without it. Live, the page sees WebGL on SwiftShader; it
/// records with SwiftShader and replays with SwiftShader and with
/// `DWELLER_GL=off`: the same output, no miss. By default and with
/// `DWELLER_PROCESS=single`.
#[test]
fn archive_has_no_webgl() {
    let Some(srv) = server() else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let dir = scratch().join("net-archive-no-webgl");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let base = srv.base.clone();
    let page = |key: &str| format!("{base}/net/archive_no_webgl.html?{key}");
    let dumps = [("dump-default", &[][..]), ("dump-single", &[IN_PROCESS][..])];
    let dump = |archive: Option<&str>, gl: &str, key: &str, envs: &[(&str, &str)]| {
        let mut command = dweller_command();
        command.current_dir(root()).envs(envs.iter().copied()).env("DWELLER_GL", gl).args(["dump", "--text", "--js", &page(key)]);
        if let Some(name) = archive {
            command.env(name, &dir);
        }
        command.output().unwrap()
    };
    if angle_present() {
        let live = dump(None, "swiftshader", "live", &[]);
        assert!(text(&live.stdout).contains("webgl on-"), "{}\n{}", text(&live.stdout), text(&live.stderr));
    }
    let mut recorded = Vec::new();
    for (key, envs) in dumps {
        let out = dump(Some("DWELLER_RECORD"), "swiftshader", key, envs);
        assert!(out.status.success() && out.stderr.is_empty(), "{key}: {}\n{}", out.status, text(&out.stderr));
        assert!(text(&out.stdout).contains("webgl off"), "{key}: {}", text(&out.stdout));
        recorded.push(text(&out.stdout));
    }
    drop(srv);
    for ((key, envs), want) in dumps.iter().zip(&recorded) {
        for gl in ["swiftshader", "off"] {
            let out = dump(Some("DWELLER_REPLAY"), gl, key, envs);
            assert!(out.status.success() && out.stderr.is_empty(), "{key} {gl}: {}\n{}", out.status, text(&out.stderr));
            assert_eq!(&text(&out.stdout), want, "{key} {gl}");
        }
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

/// P1.S4b: the TLS ClientHello is Chrome 158's
/// (docs/plans/cards/daily/P1.S3.md). A plain TCP listener on 127.0.0.1
/// takes the ClientHello of `dweller dump https://localhost:PORT/` (the
/// handshake then fails) and the test computes its JA4
/// (https://github.com/FoxIO-LLC/ja4/blob/main/technical_details/JA4.md):
/// `a` but its SNI flag, the `b` and `c` hashes of Chrome's JA4
/// `t13d1517h2_8daaf6152771_cb7bf5808d99`. Also GREASE in the ciphers,
/// groups and extensions, an X25519MLKEM768 key share, and extensions in
/// another order on a second connection (permuted).
#[test]
fn net_client_hello() {
    let first = client_hello();
    let second = client_hello();
    let (a, b, c) = ja4(&first);
    assert_eq!(format!("{}{}", &a[..3], &a[4..]), "t131517h2", "JA4 a {a}");
    assert_eq!(b, "8daaf6152771", "JA4 b of ciphers {:04x?}", first.ciphers);
    assert_eq!(c, "cb7bf5808d99", "JA4 c of extensions {:04x?} and sig. algs {:04x?}", first.extensions, first.sigalgs);
    assert!(first.ciphers.iter().any(|&v| grease(v)), "GREASE cipher in {:04x?}", first.ciphers);
    assert!(first.groups.iter().any(|&v| grease(v)), "GREASE group in {:04x?}", first.groups);
    assert!(first.extensions.iter().any(|&v| grease(v)), "GREASE extension in {:04x?}", first.extensions);
    assert!(first.key_shares.contains(&0x11ec), "X25519MLKEM768 key share in {:04x?}", first.key_shares);
    let order = |h: &Hello| h.extensions.iter().copied().filter(|&v| !grease(v)).collect::<Vec<_>>();
    assert_ne!(order(&first), order(&second), "extensions in the same order twice");
}

/// A parsed ClientHello: cipher suites, extension types (in order),
/// supported groups, key share groups, signature algorithms, the
/// highest supported version and the first ALPN protocol.
struct Hello {
    ciphers: Vec<u16>,
    extensions: Vec<u16>,
    groups: Vec<u16>,
    key_shares: Vec<u16>,
    sigalgs: Vec<u16>,
    version: u16,
    alpn: String,
}

/// TLS GREASE values (RFC 8701): 0x0a0a, 0x1a1a ... 0xfafa.
fn grease(v: u16) -> bool {
    v & 0x0f0f == 0x0a0a && v >> 8 == v & 0xff
}

/// The ClientHello of `dweller dump --text https://localhost:PORT/` at a
/// plain TCP listener, which closes the connection after it.
fn client_hello() -> Hello {
    use std::io::Read;
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let child = dweller_command()
        .current_dir(root())
        .args(["dump", "--text", &format!("https://localhost:{port}/")])
        .spawn_drained();
    listener.set_nonblocking(true).unwrap();
    let start = std::time::Instant::now();
    let mut stream = loop {
        match listener.accept() {
            Ok((s, _)) => break s,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock && start.elapsed().as_secs() < 30 => {
                std::thread::sleep(std::time::Duration::from_millis(20))
            }
            Err(e) => panic!("no connection from dweller: {e}"),
        }
    };
    drop(listener);
    stream.set_nonblocking(false).unwrap();
    stream.set_read_timeout(Some(std::time::Duration::from_secs(10))).unwrap();
    let mut head = [0u8; 5];
    stream.read_exact(&mut head).unwrap();
    assert_eq!(head[0], 22, "a handshake record");
    let mut record = vec![0u8; u16::from_be_bytes([head[3], head[4]]) as usize];
    stream.read_exact(&mut record).unwrap();
    drop(stream);
    let _ = child.wait_with_output_within(std::time::Duration::from_secs(30));
    parse_hello(&record)
}

fn parse_hello(m: &[u8]) -> Hello {
    let u16_at = |at: usize| u16::from_be_bytes([m[at], m[at + 1]]);
    let list = |from: usize, len: usize| (from..from + len).step_by(2).map(|i| u16::from_be_bytes([m[i], m[i + 1]])).collect::<Vec<u16>>();
    assert_eq!(m[0], 1, "a ClientHello");
    let mut at = 4 + 2 + 32;
    at += 1 + m[at] as usize;
    let n = u16_at(at) as usize;
    let ciphers = list(at + 2, n);
    at += 2 + n;
    at += 1 + m[at] as usize;
    let end = at + 2 + u16_at(at) as usize;
    at += 2;
    let mut h = Hello { ciphers, extensions: vec![], groups: vec![], key_shares: vec![], sigalgs: vec![], version: 0, alpn: String::new() };
    while at < end {
        let (kind, len, data) = (u16_at(at), u16_at(at + 2) as usize, at + 4);
        h.extensions.push(kind);
        match kind {
            0x000a => h.groups = list(data + 2, u16_at(data) as usize),
            0x000d => h.sigalgs = list(data + 2, u16_at(data) as usize),
            0x002b => h.version = list(data + 1, m[data] as usize).into_iter().filter(|&v| !grease(v)).max().unwrap_or(0),
            0x0010 => h.alpn = String::from_utf8_lossy(&m[data + 3..data + 3 + m[data + 2] as usize]).into_owned(),
            0x0033 => {
                let mut k = data + 2;
                while k < data + 2 + u16_at(data) as usize {
                    h.key_shares.push(u16_at(k));
                    k += 4 + u16_at(k + 2) as usize;
                }
            }
            _ => {}
        }
        at = data + len;
    }
    h
}

/// JA4's three parts: `a` (`t13d1517h2`), `b` (hash of the sorted
/// ciphers) and `c` (hash of the sorted extensions but SNI and ALPN, and
/// the signature algorithms in order), GREASE left out.
fn ja4(h: &Hello) -> (String, String, String) {
    let hex = |v: &[u16]| v.iter().map(|x| format!("{x:04x}")).collect::<Vec<_>>().join(",");
    let sorted = |v: &[u16], skip: &[u16]| {
        let mut s: Vec<u16> = v.iter().copied().filter(|&x| !grease(x) && !skip.contains(&x)).collect();
        s.sort();
        s
    };
    let version = match h.version {
        0x0304 => "13",
        0x0303 => "12",
        _ => "00",
    };
    let sni = if h.extensions.contains(&0) { 'd' } else { 'i' };
    let alpn = match (h.alpn.chars().next(), h.alpn.chars().last()) {
        (Some(f), Some(l)) => format!("{f}{l}"),
        _ => "00".into(),
    };
    let a = format!("t{version}{sni}{:02}{:02}{alpn}", sorted(&h.ciphers, &[]).len(), sorted(&h.extensions, &[]).len());
    let b = sha256_12(&hex(&sorted(&h.ciphers, &[])));
    let sigalgs: Vec<u16> = h.sigalgs.iter().copied().filter(|&x| !grease(x)).collect();
    let c = sha256_12(&format!("{}_{}", hex(&sorted(&h.extensions, &[0x0000, 0x0010])), hex(&sigalgs)));
    (a, b, c)
}

/// The first 12 hex digits of the SHA-256 of `s` (`shasum` or `sha256sum`).
fn sha256_12(s: &str) -> String {
    use std::io::Write;
    let tool = if Command::new("sha256sum").arg("--version").output().is_ok() { vec!["sha256sum"] } else { vec!["shasum", "-a", "256"] };
    let mut child = Command::new(tool[0]).args(&tool[1..]).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped()).spawn().unwrap();
    child.stdin.take().unwrap().write_all(s.as_bytes()).unwrap();
    let out = child.wait_with_output().unwrap();
    text(&out.stdout)[..12].to_string()
}

/// Dweller's HTTP/2 connection and request headers as Chrome 158's
/// (P1.S4c, docs/plans/cards/daily/P1.S3.md). `browser/tests/h2_server.py`
/// serves h2 on TLS with the test CA, decodes each HEADERS (HPACK) and
/// prints the SETTINGS, WINDOW_UPDATE, PRIORITY and HEADERS frames it gets
/// for a page with one stylesheet and one script: the akamai fingerprint
/// `1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p`, HEADERS priority
/// weight 256 exclusive on stream 0, Chrome's header order and the
/// accept, accept-encoding and priority values.
#[test]
fn net_h2_frames() {
    use std::io::BufRead;
    let tls = root().join("browser/tests/tls");
    let Ok(mut child) = Command::new("python3")
        .arg("-I")
        .arg(root().join("browser/tests/h2_server.py"))
        .arg(&tls)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
    else {
        println!("skipped: cannot start python3 for the test server");
        return;
    };
    let mut lines = std::io::BufReader::new(child.stdout.take().unwrap()).lines();
    let port = lines.next().unwrap().unwrap();
    let mut srv = Server { child, base: String::new() };
    let page = format!("https://127.0.0.1:{port}/");
    let out = dweller_command()
        .current_dir(root())
        .env("DWELLER_TEST", "1")
        .env("DWELLER_TEST_CA", tls.join("ca.pem"))
        .args(["dump", "--text", "--js", &page])
        .output()
        .unwrap();
    assert_eq!(text(&out.stdout), "h2 page\n", "{}", text(&out.stderr));
    let _ = srv.child.kill();
    let frames: Vec<Vec<String>> = lines.map_while(Result::ok).map(|l| l.split('\t').map(String::from).collect()).collect();
    let seen = frames.iter().map(|f| f.join(" ")).collect::<Vec<_>>().join("\n");
    let first = |kind: &str| frames.iter().position(|f| f[0] == kind).unwrap_or_else(|| panic!("no {kind} in\n{seen}"));
    assert_eq!(frames[first("settings")][1], "1:65536;2:0;4:6291456;6:262144", "{seen}");
    assert_eq!(frames[first("window")][1..], ["0", "15663105"], "{seen}");
    assert!(first("settings") < first("window") && first("window") < first("headers"), "frame order\n{seen}");
    assert!(!frames.iter().any(|f| f[0] == "priority"), "PRIORITY frames\n{seen}");
    let request = |path: &str| {
        frames
            .iter()
            .find(|f| f[0] == "headers" && f[3..].iter().any(|h| *h == format!(":path={path}")))
            .unwrap_or_else(|| panic!("no request of {path} in\n{seen}"))
    };
    let names = |f: &Vec<String>| f[3..].iter().map(|h| h.split('=').next().unwrap().to_string()).collect::<Vec<_>>();
    let value = |f: &Vec<String>, name: &str| {
        f[3..].iter().find_map(|h| h.strip_prefix(&format!("{name}="))).unwrap_or_else(|| panic!("no {name} in {f:?}")).to_string()
    };
    let nav = request("/");
    assert_eq!(nav, &frames[first("headers")], "the navigation first");
    assert_eq!(nav[2], "256,0,1", "HEADERS priority weight,depends on,exclusive");
    assert_eq!(names(nav)[..4], [":method", ":authority", ":scheme", ":path"]);
    let hints = ["sec-ch-ua", "sec-ch-ua-mobile", "sec-ch-ua-platform"];
    let mut nav_order = [&hints[..], &["upgrade-insecure-requests", "user-agent", "accept"]].concat();
    nav_order.extend(["sec-fetch-site", "sec-fetch-mode", "sec-fetch-user", "sec-fetch-dest", "accept-encoding", "accept-language", "priority"]);
    assert_eq!(names(nav)[4..], nav_order, "{nav:?}");
    assert_eq!(value(nav, "upgrade-insecure-requests"), "1");
    assert_eq!(
        value(nav, "accept"),
        "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7"
    );
    assert_eq!(value(nav, "accept-encoding"), "gzip, deflate, br, zstd");
    assert_eq!(value(nav, "accept-language"), "en-US,en;q=0.9");
    assert_eq!(value(nav, "priority"), "u=0, i");
    let mut sub_order = [&hints[..], &["user-agent", "accept"]].concat();
    sub_order.extend(["sec-fetch-site", "sec-fetch-mode", "sec-fetch-dest", "referer", "accept-encoding", "accept-language", "priority"]);
    for (path, priority) in [("/h2.css", "u=0"), ("/h2.js", "u=1")] {
        let sub = request(path);
        assert_eq!(names(sub)[4..], sub_order, "{sub:?}");
        assert_eq!(value(sub, "priority"), priority, "{path}");
        assert_eq!(value(sub, "accept-encoding"), "gzip, deflate, br, zstd", "{path}");
    }
}
