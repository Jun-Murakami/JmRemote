//! macOS starts apps with a limit of 256 open files, and every plugin connection is one: the hub
//! raises the limit when it starts. Alone in its test binary, because the limit is per process.
#![cfg(unix)]

mod common;

use common::*;
use jmremote_hub_core::admin::admin_status;
use rustix::process::{getrlimit, setrlimit, Resource};

#[tokio::test]
async fn the_hub_takes_more_plugins_than_the_limit_macos_gives_an_app() {
    let mut limit = getrlimit(Resource::Nofile);
    limit.current = Some(256);
    setrlimit(Resource::Nofile, limit).expect("lower the limit");

    let hub = start(timings(), true).await;
    // Both ends of each connection are in this process: 300 plugins are 600 files.
    let mut plugins = Vec::new();
    for i in 0..300 {
        plugins.push(connect_plugin(&hub, &format!("plugin-{i}")).await);
    }
    assert_eq!(admin_status(&hub.state).await.instances.len(), 300);
    // And a phone still gets in.
    pair_phone(&hub, "Phone").await;
    hub.shutdown().await;
}
