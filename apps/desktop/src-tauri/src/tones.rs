//! Pedal tones of a library song (fork, docs/pedal-tones): `library/<id>/tones.json`, written
//! through the key/value store as `tones.<id>`. Each write first copies the current file to
//! `tones-history/<revision>.json` and keeps the newest 20, like song revisions (docs/09). The
//! history has its own folder so the song's `history/` stays exactly as upstream expects.

use crate::fsutil::atomic_write;
use serde_json::Value;
use std::fs;
use std::path::Path;

pub const FILE: &str = "tones.json";
const HISTORY: &str = "tones-history";
const HISTORY_KEEP: usize = 20;

/// Writes tones.json in a song folder, keeping the file it replaces in tones-history/.
pub fn write(song_dir: &Path, value: &Value) -> Result<(), String> {
    let target = song_dir.join(FILE);
    if let Ok(old) = fs::read(&target) {
        if let Some(rev) = serde_json::from_slice::<Value>(&old)
            .ok()
            .and_then(|v| v.get("revision")?.as_u64())
        {
            let history = song_dir.join(HISTORY);
            fs::create_dir_all(&history).map_err(|e| e.to_string())?;
            atomic_write(&history.join(format!("{rev}.json")), &old).map_err(|e| e.to_string())?;
            prune(&history);
        }
    }
    let bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    atomic_write(&target, &bytes).map_err(|e| e.to_string())
}

fn prune(history: &Path) {
    let Ok(dir) = fs::read_dir(history) else {
        return;
    };
    let mut revs: Vec<u64> = dir
        .flatten()
        .filter_map(|e| e.file_name().into_string().ok())
        .filter_map(|n| n.strip_suffix(".json")?.parse().ok())
        .collect();
    revs.sort_unstable();
    for r in revs.iter().take(revs.len().saturating_sub(HISTORY_KEEP)) {
        let _ = fs::remove_file(history.join(format!("{r}.json")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_the_last_20_revisions() {
        let dir = std::env::temp_dir().join(format!("fretline-tones-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        for rev in 1..=25u64 {
            write(
                &dir,
                &json!({ "format": "fretline.tones", "version": 1, "revision": rev }),
            )
            .unwrap();
        }
        let current: Value = serde_json::from_slice(&fs::read(dir.join(FILE)).unwrap()).unwrap();
        assert_eq!(current["revision"], 25);
        let mut kept: Vec<String> = fs::read_dir(dir.join(HISTORY))
            .unwrap()
            .flatten()
            .map(|e| e.file_name().into_string().unwrap())
            .collect();
        kept.sort_by_key(|n| n.trim_end_matches(".json").parse::<u64>().unwrap());
        assert_eq!(kept.len(), 20);
        assert_eq!(kept.first().unwrap(), "5.json");
        assert_eq!(kept.last().unwrap(), "24.json");
        assert!(
            !dir.join("history").exists(),
            "the song's own history/ is never touched"
        );
        fs::remove_dir_all(dir).unwrap();
    }
}
