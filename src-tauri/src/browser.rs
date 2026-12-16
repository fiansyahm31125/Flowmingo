//! Robust "open this URL in the user's browser" helper.
//!
//! `open::that` on Windows goes through `cmd /c start`, which fails with
//! "program not found" when `cmd.exe` is not on the app's PATH and can mangle
//! URLs containing `&` (OAuth URLs). We try the OS launchers by absolute path
//! first and only fall back to the `open` crate at the end.

use std::process::{Command, Stdio};

/// Only plain web URLs are ever handed to the OS launcher.
pub fn is_web_url(url: &str) -> bool {
    let lower = url.trim().to_ascii_lowercase();
    (lower.starts_with("http://") || lower.starts_with("https://"))
        && !url.chars().any(|c| c.is_control() || c == '"')
}

fn spawn_detached(program: &str, args: &[&str]) -> std::io::Result<()> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        cmd.creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS);
    }
    cmd.spawn().map(|_| ())
}

#[cfg(windows)]
fn platform_launchers(url: &str) -> Vec<(String, Vec<String>)> {
    let root = std::env::var("SystemRoot")
        .or_else(|_| std::env::var("windir"))
        .unwrap_or_else(|_| r"C:\Windows".to_owned());
    vec![
        (
            format!(r"{root}\System32\rundll32.exe"),
            vec!["url.dll,FileProtocolHandler".to_owned(), url.to_owned()],
        ),
        (format!(r"{root}\explorer.exe"), vec![url.to_owned()]),
    ]
}

#[cfg(target_os = "macos")]
fn platform_launchers(url: &str) -> Vec<(String, Vec<String>)> {
    vec![("/usr/bin/open".to_owned(), vec![url.to_owned()])]
}

#[cfg(all(unix, not(target_os = "macos")))]
fn platform_launchers(url: &str) -> Vec<(String, Vec<String>)> {
    ["/usr/bin/xdg-open", "/usr/local/bin/xdg-open", "/usr/bin/gio"]
        .iter()
        .filter(|p| std::path::Path::new(p).exists())
        .map(|p| {
            let args = if p.ends_with("gio") {
                vec!["open".to_owned(), url.to_owned()]
            } else {
                vec![url.to_owned()]
            };
            ((*p).to_owned(), args)
        })
        .collect()
}

/// Open `url` in the default browser, trying several launchers.
pub fn open_url(url: &str) -> Result<(), String> {
    let url = url.trim();
    if !is_web_url(url) {
        return Err(format!("URL tidak valid untuk dibuka di browser: {url}"));
    }

    let mut errors: Vec<String> = Vec::new();
    for (program, args) in platform_launchers(url) {
        let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
        match spawn_detached(&program, &arg_refs) {
            Ok(()) => return Ok(()),
            Err(e) => errors.push(format!("{program}: {e}")),
        }
    }

    match open::that_detached(url) {
        Ok(()) => Ok(()),
        Err(e) => {
            errors.push(format!("open: {e}"));
            Err(format!(
                "Browser default tidak ditemukan. Buka manual: {url} ({})",
                errors.join("; ")
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_plain_web_urls() {
        assert!(is_web_url("http://localhost:4325"));
        assert!(is_web_url(
            "https://accounts.google.com/o/oauth2/v2/auth?a=1&b=2"
        ));
        assert!(!is_web_url("file:///C:/Windows/system32"));
        assert!(!is_web_url("javascript:alert(1)"));
        assert!(!is_web_url("http://x\"&calc"));
        assert!(!is_web_url("http://x\nfoo"));
    }

    #[test]
    fn rejects_invalid_url_without_spawning() {
        assert!(open_url("ftp://example.com").is_err());
    }
}
