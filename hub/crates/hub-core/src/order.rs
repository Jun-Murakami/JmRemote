//! The order of the plugin list (docs/02-protocol.md §4.2 `instances.reorder`).
//!
//! A phone sets it by dragging the cards of its list. The hub keeps it, so every phone and the
//! hub window show the same order, and saves it next to the hub id so it survives restarts.
//! Instance ids are stable across DAW sessions (the plugin saves its id in the project), so a
//! plugin that comes back later takes its old place.

use crate::protocol::{PublicInstanceInfo, MAX_ID_CHARS};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::io::Write;
use std::path::{Path, PathBuf};

/// The most ids the saved order keeps (connected or not). Beyond it, the last ids of plugins
/// that are not connected are dropped.
pub const MAX_SAVED_IDS: usize = 256;

/// File name of the saved order in [`crate::security::user_config_dir`].
pub const ORDER_FILE_NAME: &str = "instance-order.json";

/// Where the Tauri app and the CLI keep the order.
pub fn default_instance_order_path() -> PathBuf {
    crate::security::user_config_dir().join(ORDER_FILE_NAME)
}

/// The saved order: instance ids, first shown first. It also keeps ids of plugins that are not
/// connected now, so they come back in place.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct InstanceOrder {
    ids: Vec<String>,
}

#[derive(Serialize, Deserialize)]
struct OrderFile {
    #[serde(rename = "instanceOrder")]
    instance_order: Vec<serde_json::Value>,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.chars().count() <= MAX_ID_CHARS
}

impl InstanceOrder {
    /// Builds an order from untrusted ids: invalid and repeated ids are dropped, and at most
    /// [`MAX_SAVED_IDS`] are kept.
    pub fn from_ids<I, S>(ids: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: AsRef<str>,
    {
        let mut seen = HashSet::new();
        let ids = ids
            .into_iter()
            .filter_map(|id| {
                let id = id.as_ref();
                (valid_id(id) && seen.insert(id.to_string())).then(|| id.to_string())
            })
            .take(MAX_SAVED_IDS)
            .collect();
        Self { ids }
    }

    pub fn ids(&self) -> &[String] {
        &self.ids
    }

    /// Sorts connected instances: ids in the saved order first, in that order; the others
    /// after them by short id (the order they connected in).
    pub fn sort(&self, instances: &mut [PublicInstanceInfo]) {
        instances.sort_by_key(|i| {
            let pos = self
                .ids
                .iter()
                .position(|id| *id == i.instance_id)
                .unwrap_or(usize::MAX);
            (pos, i.instance_short_id)
        });
    }

    /// Applies the order a phone asked for. `requested` is the phone's list after the drag;
    /// `connected` is the ids of the connected instances in the current list order.
    ///
    /// Ids that are not connected are ignored, and connected ids the phone did not list (one
    /// that connected while it dragged) follow in their current order. The connected ids take
    /// the places connected ids had in the saved order, so a plugin that is away keeps its
    /// place. Returns whether the order changed.
    pub fn reorder(&mut self, requested: &[String], connected: &[String]) -> bool {
        let connected_set: HashSet<&str> = connected.iter().map(String::as_str).collect();
        let mut seen = HashSet::new();
        let mut visible: Vec<&str> = requested
            .iter()
            .map(String::as_str)
            .filter(|id| connected_set.contains(id) && seen.insert(*id))
            .collect();
        for id in connected {
            if seen.insert(id.as_str()) {
                visible.push(id.as_str());
            }
        }

        let mut next_visible = visible.into_iter();
        let mut ids: Vec<String> = Vec::with_capacity(self.ids.len() + connected.len());
        for id in &self.ids {
            if connected_set.contains(id.as_str()) {
                if let Some(v) = next_visible.next() {
                    ids.push(v.to_string());
                }
            } else {
                ids.push(id.clone());
            }
        }
        ids.extend(next_visible.map(str::to_string));

        while ids.len() > MAX_SAVED_IDS {
            match ids
                .iter()
                .rposition(|id| !connected_set.contains(id.as_str()))
            {
                Some(i) => {
                    ids.remove(i);
                }
                None => break,
            }
        }

        if ids == self.ids {
            return false;
        }
        self.ids = ids;
        true
    }

    /// Reads a saved order. A missing or unreadable file is an empty order.
    pub fn load(path: &Path) -> Self {
        let Ok(text) = std::fs::read_to_string(path) else {
            return Self::default();
        };
        match serde_json::from_str::<OrderFile>(&text) {
            Ok(file) => Self::from_ids(
                file.instance_order
                    .iter()
                    .filter_map(|v| v.as_str().map(str::to_string)),
            ),
            Err(_) => Self::default(),
        }
    }

    /// Saves the order (written to a temporary file, then renamed over the old one).
    pub fn save(&self, path: &Path) -> std::io::Result<()> {
        let dir = path.parent().unwrap_or_else(|| Path::new("."));
        crate::security::create_private_dir(dir)?;
        let file = OrderFile {
            instance_order: self
                .ids
                .iter()
                .map(|id| serde_json::Value::String(id.clone()))
                .collect(),
        };
        let json = serde_json::to_string_pretty(&file).map_err(std::io::Error::other)?;
        let tmp = dir.join(format!(
            "{ORDER_FILE_NAME}.{}.tmp",
            &crate::security::generate_token_256()[..16]
        ));
        {
            let mut opts = std::fs::OpenOptions::new();
            opts.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let mut f = opts.open(&tmp)?;
            f.write_all(json.as_bytes())?;
            f.sync_all()?;
        }
        #[cfg(target_os = "windows")]
        if path.exists() {
            let _ = std::fs::remove_file(path);
        }
        std::fs::rename(&tmp, path)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(ids: &[&str]) -> Vec<String> {
        ids.iter().map(|i| i.to_string()).collect()
    }

    fn info(id: &str, short: u32) -> PublicInstanceInfo {
        PublicInstanceInfo {
            instance_id: id.to_string(),
            instance_short_id: short,
            plugin_type: "generic".into(),
            plugin_name: "P".into(),
            track_name: String::new(),
            track_color: String::new(),
            nickname: String::new(),
            format: String::new(),
            schema_hash: "h".into(),
        }
    }

    #[test]
    fn empty_order_keeps_the_connection_order() {
        let order = InstanceOrder::default();
        let mut list = vec![info("c", 3), info("a", 1), info("b", 2)];
        order.sort(&mut list);
        let ids: Vec<_> = list.iter().map(|i| i.instance_id.as_str()).collect();
        assert_eq!(ids, ["a", "b", "c"]);
    }

    #[test]
    fn saved_ids_come_first_and_new_ones_follow() {
        let order = InstanceOrder::from_ids(["c", "a"]);
        let mut list = vec![info("a", 1), info("b", 2), info("c", 3), info("d", 4)];
        order.sort(&mut list);
        let ids: Vec<_> = list.iter().map(|i| i.instance_id.as_str()).collect();
        assert_eq!(ids, ["c", "a", "b", "d"]);
    }

    #[test]
    fn reorder_takes_the_requested_order() {
        let mut order = InstanceOrder::default();
        assert!(order.reorder(&s(&["b", "c", "a"]), &s(&["a", "b", "c"])));
        assert_eq!(order.ids(), s(&["b", "c", "a"]));
        assert!(!order.reorder(&s(&["b", "c", "a"]), &s(&["b", "c", "a"])));
    }

    #[test]
    fn a_plugin_that_is_away_keeps_its_place() {
        let mut order = InstanceOrder::from_ids(["a", "x", "b", "c"]);
        // x is not connected; the phone swaps a and c.
        assert!(order.reorder(&s(&["c", "b", "a"]), &s(&["a", "b", "c"])));
        assert_eq!(order.ids(), s(&["c", "x", "b", "a"]));
    }

    #[test]
    fn unknown_ids_are_ignored_and_unlisted_connected_ids_follow() {
        let mut order = InstanceOrder::default();
        // "zz" is not connected; "d" connected while the phone dragged.
        assert!(order.reorder(&s(&["c", "zz", "a", "b"]), &s(&["a", "b", "c", "d"])));
        assert_eq!(order.ids(), s(&["c", "a", "b", "d"]));
    }

    #[test]
    fn from_ids_drops_bad_and_repeated_ids_and_caps_the_length() {
        let long = "x".repeat(MAX_ID_CHARS + 1);
        let order = InstanceOrder::from_ids(["a", "", "a", long.as_str(), "b"]);
        assert_eq!(order.ids(), s(&["a", "b"]));

        let many: Vec<String> = (0..MAX_SAVED_IDS + 10).map(|i| format!("id-{i}")).collect();
        assert_eq!(InstanceOrder::from_ids(&many).ids().len(), MAX_SAVED_IDS);
    }

    #[test]
    fn reorder_drops_ids_that_are_away_when_full() {
        let away: Vec<String> = (0..MAX_SAVED_IDS).map(|i| format!("away-{i}")).collect();
        let mut order = InstanceOrder::from_ids(&away);
        assert!(order.reorder(&s(&["new"]), &s(&["new"])));
        assert_eq!(order.ids().len(), MAX_SAVED_IDS);
        assert_eq!(order.ids().last().map(String::as_str), Some("new"));
        assert!(!order.ids().contains(&format!("away-{}", MAX_SAVED_IDS - 1)));
    }

    #[test]
    fn saves_and_loads() {
        let dir = std::env::temp_dir().join(format!(
            "jmremote-order-test-{}",
            &crate::security::generate_token_256()[..12]
        ));
        let path = dir.join(ORDER_FILE_NAME);
        assert_eq!(InstanceOrder::load(&path), InstanceOrder::default());

        let order = InstanceOrder::from_ids(["b", "a"]);
        order.save(&path).expect("save");
        assert_eq!(InstanceOrder::load(&path), order);

        // A second save replaces the file.
        let order = InstanceOrder::from_ids(["a"]);
        order.save(&path).expect("save again");
        assert_eq!(InstanceOrder::load(&path), order);

        std::fs::write(&path, "not json").unwrap();
        assert_eq!(InstanceOrder::load(&path), InstanceOrder::default());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
