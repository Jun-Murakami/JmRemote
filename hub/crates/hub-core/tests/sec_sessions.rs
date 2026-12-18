//! Sessions (review log 06 Security Blocker "平文 ws:// 上のトークン盗聴" and Major
//! "sessionToken ライフサイクル").

mod common;

use common::*;
use jmremote_hub_core::HubTimings;
use std::time::Duration;

#[tokio::test]
async fn reconnecting_rotates_the_session_token() {
    let hub = start(timings(), true).await;
    let phone = pair_phone(&hub, "Phone").await;
    let first_token = phone.session_token.clone();
    drop(phone.ws);
    tokio::time::sleep(Duration::from_millis(100)).await;

    let (mut ws, ok) = reconnect(&hub, &first_token).await;
    assert_eq!(ok["type"], "auth.ok");
    assert_eq!(ok["payload"]["clientId"], phone.client_id.as_str());
    let second_token = ok["payload"]["sessionToken"].as_str().unwrap().to_string();
    assert_ne!(
        second_token, first_token,
        "every reconnect issues a new token"
    );
    drop(ws);
    tokio::time::sleep(Duration::from_millis(100)).await;

    // The old (possibly sniffed) token is dead.
    let first;
    (ws, first) = reconnect(&hub, &first_token).await;
    assert_eq!(error_code(&first), "AUTH_INVALID");
    expect_closed(&mut ws, Duration::from_secs(2)).await;
    hub.shutdown().await;
}

#[tokio::test]
async fn using_a_live_session_twice_revokes_both_connections() {
    let hub = start(timings(), true).await;
    let mut owner = pair_phone(&hub, "Owner").await;

    // Someone replays the token while the owner is connected.
    let (mut thief, answer) = reconnect(&hub, &owner.session_token).await;
    assert_eq!(error_code(&answer), "SESSION_CONFLICT");
    expect_closed(&mut thief, Duration::from_secs(2)).await;

    // The owner is told too and the session is gone (the PC must pair it again).
    let msg = expect_type(&mut owner.ws, "sys.error").await;
    assert_eq!(error_code(&msg), "SESSION_CONFLICT");
    assert!(hub.state.list_connected_clients().await.is_empty());
    hub.shutdown().await;
}

#[tokio::test]
async fn a_disconnected_session_expires_after_the_idle_lifetime() {
    let hub = start(
        HubTimings {
            session_idle_ttl: Duration::from_millis(300),
            ..timings()
        },
        true,
    )
    .await;
    let phone = pair_phone(&hub, "Phone").await;
    drop(phone.ws);
    tokio::time::sleep(Duration::from_millis(600)).await;
    assert!(
        hub.state.list_connected_clients().await.is_empty(),
        "sweeper removed it"
    );
    let (mut ws, first) = reconnect(&hub, &phone.session_token).await;
    assert_eq!(error_code(&first), "AUTH_INVALID");
    expect_closed(&mut ws, Duration::from_secs(2)).await;
    hub.shutdown().await;
}

#[tokio::test]
async fn a_connected_session_ends_at_the_absolute_lifetime() {
    let hub = start(
        HubTimings {
            session_absolute_ttl: Duration::from_millis(500),
            ..timings()
        },
        true,
    )
    .await;
    let mut phone = pair_phone(&hub, "Phone").await;
    let seen = expect_closed(&mut phone.ws, Duration::from_secs(3)).await;
    assert!(seen.iter().any(|m| m["payload"]["code"] == "AUTH_INVALID"));
    let (mut ws, first) = reconnect(&hub, &phone.session_token).await;
    assert_eq!(error_code(&first), "AUTH_INVALID");
    expect_closed(&mut ws, Duration::from_secs(2)).await;
    hub.shutdown().await;
}

#[tokio::test]
async fn a_revoked_session_cannot_come_back() {
    let hub = start(timings(), true).await;
    let mut phone = pair_phone(&hub, "Phone").await;
    assert!(hub.state.revoke_client(&phone.client_id).await);
    expect_closed(&mut phone.ws, Duration::from_secs(2)).await;
    let (mut ws, first) = reconnect(&hub, &phone.session_token).await;
    assert_eq!(error_code(&first), "AUTH_INVALID");
    expect_closed(&mut ws, Duration::from_secs(2)).await;
    hub.shutdown().await;
}

#[tokio::test]
async fn session_tokens_are_256_bit_and_unique() {
    let hub = start(timings(), true).await;
    let a = pair_phone(&hub, "A").await;
    let b = pair_phone(&hub, "B").await;
    for t in [&a.session_token, &b.session_token] {
        assert_eq!(t.len(), 64);
        assert!(t.chars().all(|c| c.is_ascii_hexdigit()));
    }
    assert_ne!(a.session_token, b.session_token);
    assert_ne!(a.client_id, b.client_id);
    hub.shutdown().await;
}
