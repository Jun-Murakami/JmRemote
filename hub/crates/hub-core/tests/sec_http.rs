//! Browser-borne attacks and network exposure (review log 06 Security Major "Host / Origin 検証の
//! 抜け道", Blocker "0.0.0.0 バインド", Minor "HTTP セキュリティヘッダ"; docs/03 §2 DNS
//! Rebinding / CSWSH / clickjacking).

mod common;

use common::*;
use jmremote_hub_core::security::LanInterface;
use jmremote_hub_core::{start_hub, HubConfig};
use std::net::{Ipv4Addr, SocketAddr};
use tokio::net::TcpSocket;

#[tokio::test]
async fn phone_websocket_needs_the_exact_origin_and_host() {
    let hub = start(timings(), true).await;
    let addr = lan_addr(&hub);
    let host = format!("127.0.0.1:{}", hub.lan_port);
    let origin = format!("http://{host}");
    let cases: Vec<(&str, &str, Option<&str>, u16)> = vec![
        ("right Host and Origin", &host, Some(origin.as_str()), 101),
        ("no Origin", &host, None, 403),
        ("Origin null", &host, Some("null"), 403),
        (
            "foreign Origin (CSWSH)",
            &host,
            Some("http://evil.example"),
            403,
        ),
        ("https Origin", &host, Some("https://127.0.0.1"), 403),
        (
            "rebinding Host",
            "evil.example:80",
            Some(origin.as_str()),
            403,
        ),
        ("Host without port", "127.0.0.1", Some(origin.as_str()), 403),
    ];
    for (what, host, origin, expected) in cases {
        assert_eq!(
            ws_handshake_status(addr, "/client", host, origin).await,
            expected,
            "{what}"
        );
    }
    hub.shutdown().await;
}

#[tokio::test]
async fn plugin_websocket_refuses_any_browser_and_foreign_host() {
    let hub = start(timings(), true).await;
    let addr = loopback_addr(&hub);
    let host = format!("127.0.0.1:{}", hub.loopback_port);
    assert_eq!(ws_handshake_status(addr, "/plugin", &host, None).await, 101);
    // Any Origin means a browser page is trying: refused, even a "local" one.
    for origin in ["http://evil.example", "null", "http://127.0.0.1"] {
        assert_eq!(
            ws_handshake_status(addr, "/plugin", &host, Some(origin)).await,
            403,
            "Origin {origin}"
        );
    }
    let localhost = format!("localhost:{}", hub.loopback_port);
    assert_eq!(
        ws_handshake_status(addr, "/plugin", &localhost, None).await,
        403
    );
    assert_eq!(
        ws_handshake_status(addr, "/plugin", "evil.example", None).await,
        403
    );
    hub.shutdown().await;
}

#[tokio::test]
async fn phone_page_is_served_only_for_the_exact_host_with_security_headers() {
    let hub = start(timings(), true).await;
    let addr = lan_addr(&hub);
    let host = format!("127.0.0.1:{}", hub.lan_port);

    let ok = http_raw(addr, "GET", "/", &[("Host", &host)]).await;
    assert_eq!(ok.status, 200);
    assert_eq!(ok.header("x-frame-options"), Some("DENY"));
    assert_eq!(ok.header("x-content-type-options"), Some("nosniff"));
    assert_eq!(ok.header("referrer-policy"), Some("no-referrer"));
    let csp = ok.header("content-security-policy").unwrap();
    assert!(csp.contains("frame-ancestors 'none'") && csp.contains("default-src 'self'"));

    // Unknown paths fall back to the app shell, served as HTML (not with the path's type).
    let fallback = http_raw(addr, "GET", "/missing.js", &[("Host", &host)]).await;
    assert_eq!(fallback.status, 200);
    assert!(fallback
        .header("content-type")
        .unwrap()
        .starts_with("text/html"));

    let rebinding = http_raw(addr, "GET", "/", &[("Host", "evil.example")]).await;
    assert_eq!(rebinding.status, 403);
    hub.shutdown().await;
}

#[tokio::test]
async fn admin_api_refuses_dns_rebinding_and_cross_site_requests() {
    let hub = start(timings(), true).await;
    let addr = loopback_addr(&hub);
    let host = format!("127.0.0.1:{}", hub.loopback_port);
    let origin = format!("http://{host}");

    // Same-origin use of the CLI management page works (127.0.0.1 or localhost).
    let status = http_raw(addr, "GET", "/admin/status", &[("Host", &host)]).await;
    assert_eq!(status.status, 200);
    assert!(status.body.contains("qrUrl"));
    let local = format!("localhost:{}", hub.loopback_port);
    assert_eq!(
        http_raw(addr, "GET", "/admin", &[("Host", &local)])
            .await
            .status,
        200
    );
    let same_origin_post = http_raw(
        addr,
        "POST",
        "/admin/rotate-qr",
        &[
            ("Host", &host),
            ("Origin", &origin),
            ("Sec-Fetch-Site", "same-origin"),
        ],
    )
    .await;
    assert_eq!(same_origin_post.status, 200);

    // DNS rebinding: a hostile name pointing at 127.0.0.1 sends its own Host.
    let rebinding = http_raw(addr, "GET", "/admin/status", &[("Host", "evil.example:80")]).await;
    assert_eq!(rebinding.status, 403);
    assert!(
        !rebinding.body.contains("pair="),
        "the pair token must not leak"
    );

    // CSRF: another site posting to the real address.
    let token_before = pair_token(&hub).await;
    for (what, headers) in [
        (
            "foreign Origin",
            vec![("Host", host.as_str()), ("Origin", "http://evil.example")],
        ),
        (
            "Origin null",
            vec![("Host", host.as_str()), ("Origin", "null")],
        ),
        (
            "cross-site fetch",
            vec![("Host", host.as_str()), ("Sec-Fetch-Site", "cross-site")],
        ),
    ] {
        let resp = http_raw(addr, "POST", "/admin/rotate-qr", &headers).await;
        assert_eq!(resp.status, 403, "{what}");
        let resp = http_raw(addr, "POST", "/admin/revoke-all", &headers).await;
        assert_eq!(resp.status, 403, "{what}");
    }
    assert_eq!(pair_token(&hub).await, token_before, "nothing was changed");

    // Reading the status from another site is refused as well.
    let cross_read = http_raw(
        addr,
        "GET",
        "/admin/status",
        &[("Host", &host), ("Sec-Fetch-Site", "cross-site")],
    )
    .await;
    assert_eq!(cross_read.status, 403);
    hub.shutdown().await;
}

#[tokio::test]
async fn admin_responses_cannot_be_framed_or_cached() {
    let hub = start(timings(), true).await;
    let host = format!("127.0.0.1:{}", hub.loopback_port);
    for path in ["/admin", "/admin/status"] {
        let resp = http_raw(loopback_addr(&hub), "GET", path, &[("Host", &host)]).await;
        assert_eq!(resp.status, 200, "{path}");
        assert_eq!(resp.header("x-frame-options"), Some("DENY"), "{path}");
        assert_eq!(
            resp.header("content-security-policy"),
            Some("frame-ancestors 'none'"),
            "{path}"
        );
        assert_eq!(resp.header("cache-control"), Some("no-store"), "{path}");
        assert_eq!(
            resp.header("referrer-policy"),
            Some("no-referrer"),
            "{path}"
        );
    }
    hub.shutdown().await;
}

#[tokio::test]
async fn hub_never_listens_on_all_interfaces_or_a_public_address() {
    for ip in [
        Ipv4Addr::UNSPECIFIED,
        Ipv4Addr::new(8, 8, 8, 8),
        Ipv4Addr::BROADCAST,
    ] {
        let result = start_hub(HubConfig {
            lan_interface: Some(LanInterface {
                name: "bad".into(),
                ip,
                netmask: Ipv4Addr::new(255, 255, 255, 0),
            }),
            loopback_port_range: (31000, 31999),
            lan_port_range: (32000, 32999),
            write_lock_file: false,
            auto_approve_for_tests: true,
            hub_id: None,
            timings: timings(),
        })
        .await;
        let err = result.err().expect("must refuse");
        assert_eq!(err.kind(), std::io::ErrorKind::InvalidInput, "{ip}");
    }
}

/// Binds a client socket to 127.0.0.2 when the OS allows it (Windows and Linux do; macOS has
/// only 127.0.0.1 configured by default, so the checks below are skipped there).
async fn from_127_0_0_2(to: SocketAddr) -> Option<tokio::net::TcpStream> {
    let socket = TcpSocket::new_v4().ok()?;
    socket.bind(SocketAddr::from(([127, 0, 0, 2], 0))).ok()?;
    socket.connect(to).await.ok()
}

#[tokio::test]
async fn phones_outside_the_lan_subnet_are_refused() {
    // The LAN interface is 127.0.0.1/32: 127.0.0.2 is "another network".
    let hub = start_with(HubConfig {
        lan_interface: Some(localhost_iface([255, 255, 255, 255])),
        loopback_port_range: (31000, 31999),
        lan_port_range: (32000, 32999),
        write_lock_file: false,
        auto_approve_for_tests: true,
        hub_id: None,
        timings: timings(),
    })
    .await;
    let host = format!("127.0.0.1:{}", hub.lan_port);
    let origin = format!("http://{host}");
    let Some(stream) = from_127_0_0_2(lan_addr(&hub)).await else {
        eprintln!("127.0.0.2 not available on this OS; skipped");
        hub.shutdown().await;
        return;
    };
    assert_eq!(
        ws_handshake_status_on(stream, "/client", &host, Some(&origin)).await,
        403
    );
    let stream = from_127_0_0_2(lan_addr(&hub)).await.unwrap();
    let page = http_raw_on(stream, "GET", "/", &[("Host", &host)]).await;
    assert_eq!(page.status, 403);
    // Same address, same subnet: allowed.
    assert_eq!(
        ws_handshake_status(lan_addr(&hub), "/client", &host, Some(&origin)).await,
        101
    );
    hub.shutdown().await;
}

#[tokio::test]
async fn the_lan_listener_is_bound_to_the_chosen_address_only() {
    let hub = start(timings(), true).await;
    // Listening on 127.0.0.1 only: the same port on 127.0.0.2 has nobody behind it.
    let other = SocketAddr::from(([127, 0, 0, 2], hub.lan_port));
    if let Ok(socket) = TcpSocket::new_v4() {
        let refused =
            tokio::time::timeout(std::time::Duration::from_secs(3), socket.connect(other))
                .await
                .map(|r| r.is_err())
                .unwrap_or(true);
        assert!(refused, "nothing may listen on {other}");
    }
    hub.shutdown().await;
}
