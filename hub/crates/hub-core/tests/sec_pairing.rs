//! Pairing (docs/03 §2 "同一 LAN 第三者による不正操作", review log 06 Security Major
//! "承認疲労・deviceName 偽装" and Architect Major "Capacitor 化時の拡張性").

mod common;

use common::*;
use jmremote_hub_core::HubTimings;
use std::time::Duration;

/// Waits until the hub lists a pending approval and returns (request id, code, device, ip).
async fn wait_pending(hub: &jmremote_hub_core::HubHandle) -> (String, String, String, String) {
    for _ in 0..100 {
        if let Some(p) = hub.state.list_pending_approvals().await.into_iter().next() {
            return (p.request_id, p.approval_code, p.device_name, p.peer_ip);
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("no pending approval appeared");
}

#[tokio::test]
async fn pairing_waits_for_pc_approval_with_a_matching_code() {
    let hub = start(timings(), false).await;
    let mut phone = open_phone_socket(&hub).await;
    send(&mut phone, hello_pair(&pair_token(&hub).await, "iPhone")).await;

    let pending = expect_type(&mut phone, "auth.pending").await;
    let (request_id, code, device, ip) = wait_pending(&hub).await;
    // The phone and the PC show the same code; the PC also sees the device and its IP.
    assert_eq!(pending["payload"]["approvalCode"], code.as_str());
    assert!(code.len() == 7 && code.as_bytes()[3] == b'-');
    assert_eq!(device, "iPhone");
    assert_eq!(ip, "127.0.0.1");
    // Nothing is granted before the PC decides.
    expect_silence(&mut phone, Duration::from_millis(200), "before approval").await;

    assert!(hub.state.decide_approval(&request_id, true).await);
    let ok = expect_type(&mut phone, "auth.ok").await;
    assert_eq!(ok["payload"]["sessionToken"].as_str().unwrap().len(), 64);
    hub.shutdown().await;
}

#[tokio::test]
async fn rejected_pairing_is_refused() {
    let hub = start(timings(), false).await;
    let mut phone = open_phone_socket(&hub).await;
    send(&mut phone, hello_pair(&pair_token(&hub).await, "Stranger")).await;
    expect_type(&mut phone, "auth.pending").await;
    let (request_id, ..) = wait_pending(&hub).await;
    assert!(hub.state.decide_approval(&request_id, false).await);
    let seen = expect_closed(&mut phone, Duration::from_secs(2)).await;
    assert_eq!(error_code(seen.last().unwrap()), "AUTH_REJECTED");
    hub.shutdown().await;
}

#[tokio::test]
async fn unanswered_pairing_is_refused_after_the_approval_timeout() {
    let hub = start(
        HubTimings {
            approval_timeout: Duration::from_millis(300),
            ..timings()
        },
        false,
    )
    .await;
    let mut phone = open_phone_socket(&hub).await;
    send(&mut phone, hello_pair(&pair_token(&hub).await, "iPhone")).await;
    expect_type(&mut phone, "auth.pending").await;
    let seen = expect_closed(&mut phone, Duration::from_secs(2)).await;
    assert_eq!(error_code(seen.last().unwrap()), "AUTH_REJECTED");
    assert!(hub.state.list_pending_approvals().await.is_empty());
    hub.shutdown().await;
}

#[tokio::test]
async fn pair_token_works_once_even_while_the_first_request_is_pending() {
    let hub = start(timings(), false).await;
    let token = pair_token(&hub).await;
    let mut first = open_phone_socket(&hub).await;
    send(&mut first, hello_pair(&token, "First")).await;
    expect_type(&mut first, "auth.pending").await;

    // A second device with the same (sniffed) token gets nothing: one token, one request.
    let mut second = open_phone_socket(&hub).await;
    send(&mut second, hello_pair(&token, "Second")).await;
    let seen = expect_closed(&mut second, Duration::from_secs(2)).await;
    assert_eq!(error_code(seen.last().unwrap()), "AUTH_INVALID");
    assert_eq!(hub.state.list_pending_approvals().await.len(), 1);
    hub.shutdown().await;
}

#[tokio::test]
async fn pair_token_expires_and_a_renewed_qr_works() {
    let hub = start(
        HubTimings {
            pair_token_ttl: Duration::from_millis(200),
            ..timings()
        },
        true,
    )
    .await;
    let stale = pair_token(&hub).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    let mut phone = open_phone_socket(&hub).await;
    send(&mut phone, hello_pair(&stale, "Late")).await;
    let seen = expect_closed(&mut phone, Duration::from_secs(2)).await;
    assert_eq!(error_code(seen.last().unwrap()), "AUTH_INVALID");

    hub.state.rotate_pair_token().await;
    let mut phone = open_phone_socket(&hub).await;
    send(&mut phone, hello_pair(&pair_token(&hub).await, "OnTime")).await;
    expect_type(&mut phone, "auth.ok").await;
    hub.shutdown().await;
}

#[tokio::test]
async fn device_name_is_sanitized_before_the_pc_shows_it() {
    let hub = start(timings(), false).await;
    let mut phone = open_phone_socket(&hub).await;
    let hostile = format!("iPhone\u{202E}gnp.exe\n\t{}", "x".repeat(40));
    send(&mut phone, hello_pair(&pair_token(&hub).await, &hostile)).await;
    expect_type(&mut phone, "auth.pending").await;
    let (_, _, device, _) = wait_pending(&hub).await;
    assert!(device.chars().count() <= 64);
    assert!(!device.chars().any(|c| c.is_control() || c == '\u{202E}'));
    assert!(device.starts_with("iPhonegnp.exe"));
    hub.shutdown().await;
}

#[tokio::test]
async fn repeated_failures_block_the_address_for_a_while() {
    let hub = start(
        HubTimings {
            auth_failure_block: Duration::from_millis(600),
            ..timings()
        },
        true,
    )
    .await;
    let bad = "0".repeat(64);
    for _ in 0..5 {
        let mut phone = open_phone_socket(&hub).await;
        send(&mut phone, hello_pair(&bad, "Guess")).await;
        expect_closed(&mut phone, Duration::from_secs(2)).await;
    }
    // Blocked: the WebSocket upgrade itself is refused, even with the right token.
    let host = format!("127.0.0.1:{}", hub.lan_port);
    let origin = format!("http://{host}");
    assert_eq!(
        ws_handshake_status(lan_addr(&hub), "/client", &host, Some(&origin)).await,
        429
    );
    tokio::time::sleep(Duration::from_millis(700)).await;
    let mut phone = open_phone_socket(&hub).await;
    send(&mut phone, hello_pair(&pair_token(&hub).await, "Owner")).await;
    expect_type(&mut phone, "auth.ok").await;
    hub.shutdown().await;
}

#[tokio::test]
async fn the_first_message_must_be_a_timely_auth_hello() {
    let hub = start(
        HubTimings {
            first_message_timeout: Duration::from_millis(300),
            ..timings()
        },
        true,
    )
    .await;
    // Silent connection: dropped after the first-message timeout.
    let mut silent = open_phone_socket(&hub).await;
    expect_closed(&mut silent, Duration::from_secs(2)).await;

    // Anything but auth.hello first: dropped, and nothing is processed.
    let mut eager = open_phone_socket(&hub).await;
    send(&mut eager, subscribe("whatever", 30)).await;
    expect_closed(&mut eager, Duration::from_secs(2)).await;

    // Both released their unauthenticated slot.
    tokio::time::sleep(Duration::from_millis(100)).await;
    assert_eq!(hub.state.unauth_in_use().await, 0);
    hub.shutdown().await;
}

#[tokio::test]
async fn qr_and_auth_ok_carry_what_a_future_native_app_needs() {
    let hub = start(timings(), true).await;
    let hub_id = hub.state.inner.read().await.hub_id.clone();
    // QR: http://<lan>:<port>/#v=1&pair=<256-bit hex>&hub=<hubId> (key/value fragment).
    let url = hub.state.current_qr_url().await;
    let fragment = url.split_once('#').unwrap().1;
    let fields: Vec<(&str, &str)> = fragment
        .split('&')
        .map(|kv| kv.split_once('=').unwrap())
        .collect();
    assert_eq!(fields[0], ("v", "1"));
    assert_eq!(fields[1].0, "pair");
    assert!(fields[1].1.len() == 64 && fields[1].1.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(fields[2], ("hub", hub_id.as_str()));
    assert!(url.starts_with(&format!("http://127.0.0.1:{}/", hub.lan_port)));

    let mut phone = open_phone_socket(&hub).await;
    send(&mut phone, hello_pair(&pair_token(&hub).await, "Phone")).await;
    let ok = expect_type(&mut phone, "auth.ok").await;
    assert_eq!(ok["payload"]["hubId"], hub_id.as_str());
    let caps: Vec<&str> = ok["payload"]["capabilities"]
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c.as_str().unwrap())
        .collect();
    assert!(caps.contains(&"ws-v1") && caps.contains(&"binary-meters"));
    hub.shutdown().await;
}
