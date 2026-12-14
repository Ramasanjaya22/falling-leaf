// Minimal static file server for trying the web build locally (std only).
// Usage: serve <folder> <port>. Listens on 127.0.0.1; see tools/serve.sh.
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript",
        "css" => "text/css",
        "woff2" => "font/woff2",
        "webp" => "image/webp",
        "m4a" => "audio/mp4",
        "png" => "image/png",
        _ => "application/octet-stream",
    }
}

fn answer(mut stream: TcpStream, root: &Path) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request = String::new();
    reader.read_line(&mut request)?;
    let mut header = String::new();
    while reader.read_line(&mut header)? > 2 {
        header.clear();
    }
    let target = request.split_whitespace().nth(1).unwrap_or("/");
    let name = target.split(['?', '#']).next().unwrap_or("").trim_start_matches('/');
    let relative = PathBuf::from(if name.is_empty() { "index.html" } else { name });
    let safe = relative.components().all(|c| matches!(c, Component::Normal(_)));
    let path = root.join(&relative);
    let (status, kind, body) = match safe.then(|| std::fs::read(&path)) {
        Some(Ok(body)) => ("200 OK", mime(&path), body),
        _ => ("404 Not Found", "text/plain", b"not found\n".to_vec()),
    };
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    stream.write_all(&body)
}

fn main() {
    let mut args = std::env::args().skip(1);
    let root = PathBuf::from(args.next().unwrap_or_else(|| "build/web".into()));
    let port: u16 = args.next().and_then(|p| p.parse().ok()).unwrap_or(8060);
    let listener = TcpListener::bind(("127.0.0.1", port)).expect("cannot listen on that port");
    println!("serving {} at http://127.0.0.1:{port}/", root.display());
    for stream in listener.incoming().flatten() {
        let root = root.clone();
        std::thread::spawn(move || {
            let _ = answer(stream, &root);
        });
    }
}
