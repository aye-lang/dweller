use super::*;

const PAGE: &str = "browser/tests/fonts/shared-var.html";
const CHROME: [f64; 4] = [318.078, 324.891, 328.938, 332.375];

/// P2b.S2: four `@font-face` rules (300, 400, 500, 700) over one variable
/// file, as Google Fonts serves Roboto, draw at four weights: the spans
/// are as wide as Chrome draws them (Chrome 158 on macOS, within 1 px).
#[test]
fn shared_variable_file_weights() {
    if !has_sdl() {
        println!("skipped: no SDL2");
        return;
    }
    let out = dweller_command()
        .current_dir(root())
        .env_remove("DWELLER_FONT_SET")
        .args([PAGE, "--font", "system", "--width", "800", "--height", "300", "--frames", "600", "--until-idle", "--text"])
        .output()
        .unwrap();
    assert!(out.status.success() && out.stderr.is_empty(), "{}\n{}", out.status, text(&out.stderr));
    let got: Vec<f64> = text(&out.stdout)
        .lines()
        .filter_map(|l| l.strip_prefix('w')?.split_once(' ')?.1.parse().ok())
        .collect();
    assert_eq!(got.len(), 4, "no widths in\n{}", text(&out.stdout));
    for (g, c) in got.iter().zip(CHROME) {
        assert!((g - c).abs() < 1.0, "widths {got:?}, Chrome {CHROME:?}");
    }
}
