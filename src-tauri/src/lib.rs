use std::cmp;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use directories::ProjectDirs;
use rusqlite::{params, Connection};
use serde::Serialize;

struct AppState {
    db: Mutex<Connection>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathOutcome {
    pub path: String,
    pub ok: bool,
    pub message: String,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncOutcome {
    pub local_path: String,
    pub ok: bool,
    pub message: String,
}

fn now_ms_i64() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| cmp::min(d.as_millis(), i64::MAX as u128) as i64)
        .unwrap_or(0)
}

fn app_data_root() -> Result<PathBuf, String> {
    let dirs = ProjectDirs::from(
        /* qualifier */ "",
        /* org */ "Git Group Sync",
        /* app */ "git-group-sync",
    )
    .ok_or_else(|| "Could not resolve application data directory".to_string())?;
    let root = dirs.data_dir().to_path_buf();
    fs::create_dir_all(&root).map_err(|e| e.to_string())?;
    Ok(root)
}

fn open_connection() -> Result<Connection, String> {
    let root = app_data_root()?;
    let db_path = root.join("app.db");
    let conn =
        Connection::open(db_path).map_err(|e| format!("Failed to open SQLite: {e}"))?;
    conn
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE IF NOT EXISTS kv_cache (
               key TEXT PRIMARY KEY,
               value TEXT NOT NULL,
               updated_ms INTEGER NOT NULL
             );
             CREATE TABLE IF NOT EXISTS sync_history (
               local_path TEXT PRIMARY KEY,
               updated_ms INTEGER NOT NULL,
               status TEXT NOT NULL,
               detail TEXT
             );",
        )
        .map_err(|e| format!("Failed to migrate SQLite schema: {e}"))?;
    Ok(conn)
}

fn key_entry(account_key: &str) -> Result<keyring::Entry, keyring::Error> {
    keyring::Entry::new("Git Group Sync", account_key)
}

#[tauri::command]
fn save_token(provider: String, token: String) -> Result<(), String> {
    let account = format!("token:{provider}");
    let entry = key_entry(&account).map_err(|e| format!("Keyring error (open entry): {e}"))?;
    entry
        .set_password(&token)
        .map_err(|e| format!("Keyring error (set_password): {e}"))
}

#[tauri::command]
fn delete_token(provider: String) -> Result<(), String> {
    let account = format!("token:{provider}");
    if let Ok(entry) = key_entry(&account) {
        let _ = entry.delete_password();
    }
    Ok(())
}

#[tauri::command]
fn get_token(provider: String) -> Result<Option<String>, String> {
    let account = format!("token:{provider}");
    match key_entry(&account) {
        Ok(entry) => match entry.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("Keyring error (get_password): {e}")),
        },
        Err(e) => Err(format!("Keyring error (open entry): {e}")),
    }
}

#[tauri::command]
fn cache_set(state: tauri::State<AppState>, key: String, value: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "SQLite lock poisoned".to_string())?;
    let now = now_ms_i64();
    db.execute(
        "INSERT INTO kv_cache (key, value, updated_ms) VALUES (?1, ?2, ?3)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_ms = excluded.updated_ms;",
        params![key, value, now],
    )
    .map_err(|e| format!("SQLite error: {e}"))?;
    Ok(())
}

#[tauri::command]
fn cache_get(state: tauri::State<AppState>, key: String) -> Result<Option<String>, String> {
    let db = state.db.lock().map_err(|_| "SQLite lock poisoned".to_string())?;
    let mut stmt = db
        .prepare("SELECT value FROM kv_cache WHERE key = ?1")
        .map_err(|e| format!("SQLite error: {e}"))?;
    let mut rows = stmt
        .query_map(params![key], |r| r.get::<_, String>(0))
        .map_err(|e| format!("SQLite error: {e}"))?;
    let first = rows.next().transpose().map_err(|e| format!("SQLite error: {e}"))?;
    Ok(first)
}

#[tauri::command]
fn cache_del(state: tauri::State<AppState>, key: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "SQLite lock poisoned".to_string())?;
    db.execute("DELETE FROM kv_cache WHERE key = ?1", params![key])
        .map_err(|e| format!("SQLite error: {e}"))?;
    Ok(())
}

fn build_authenticated_clone_url(
    provider: &str,
    repo_path: &str,
    token: &str,
    gitlab_base: Option<String>,
) -> Result<String, String> {
    match provider {
        "github" => Ok(format!(
            "https://x-access-token:{}@github.com/{}.git",
            token.trim(),
            repo_path.trim()
        )),
        "gitlab" => {
            let base_raw = gitlab_base
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "https://gitlab.com".to_string());
            let parsed = url::Url::parse(&base_raw).map_err(|e| format!("GitLab URL: {e}"))?;
            let host_port = parsed
                .host_str()
                .ok_or_else(|| "GitLab URL must include host".to_string())?;
            let host_with_port = match parsed.port() {
                Some(p) => format!("{host_port}:{p}"),
                None => host_port.to_string(),
            };
            Ok(format!(
                "https://oauth2:{}@{}/{}.git",
                token.trim(),
                host_with_port,
                repo_path.trim()
            ))
        }
        other => Err(format!("Unknown provider `{other}`")),
    }
}

fn run_git(repo_dir: Option<&Path>, args: &[String]) -> Result<String, String> {
    let mut cmd = std::process::Command::new("git");
    if let Some(dir) = repo_dir {
        cmd.current_dir(dir);
    }
    cmd.args(args);
    cmd.stdin(Stdio::null());
    cmd.stdout(Stdio::piped());
    cmd.stderr(Stdio::piped());

    let out = cmd.output().map_err(|e| format!("Failed to spawn git: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
    if !out.status.success() {
        if stderr.is_empty() {
            Err(format!(
                "`git {:?}` exited with {}",
                args,
                out.status.code().unwrap_or(-1)
            ))
        } else {
            Err(stderr)
        }
    } else if stdout.is_empty() {
        Ok(stderr) // pulls often emit progress on stderr branch; keep whichever is useful
    } else {
        Ok(stdout)
    }
}

#[tauri::command]
async fn clone_or_pull(
    state: tauri::State<'_, AppState>,
    root: String,
    provider: String,
    repo_path: String,
    gitlab_base: Option<String>,
    prefer_ff_pull: Option<bool>,
) -> Result<SyncOutcome, String> {
    let token = match get_token(provider.clone()).map_err(|e| e)?
        .filter(|t| !t.trim().is_empty())
    {
        Some(t) => t,
        None => return Err(format!("Missing token for `{provider}` in keychain")),
    };

    let url = build_authenticated_clone_url(
        provider.trim(),
        repo_path.trim(),
        &token,
        gitlab_base,
    )?;

    let repo_path_normalized = repo_path.trim().trim_matches('/').to_string();
    let folder_name = {
        let base = repo_path_normalized.replace("/", "__");
        let safe: String = base
            .chars()
            .map(|c| match c {
                'a'..='z' | 'A'..='Z' | '0'..='9' | '-' | '_' | '.' => c,
                _ => '_',
            })
            .collect();
        if safe.is_empty() {
            "repo".to_string()
        } else if safe.len() > 180 {
            safe[..180].to_string()
        } else {
            safe
        }
    };

    let root_pb = PathBuf::from(root.trim());
    fs::create_dir_all(&root_pb).map_err(|e| e.to_string())?;
    let dest = root_pb.join(&folder_name);
    let local_path_string = dest.to_string_lossy().to_string();

    let outcome_message = tokio::task::spawn_blocking(move || {
        if dest.join(".git").exists() {
            let ff = prefer_ff_pull.unwrap_or(true);
            if ff {
                run_git(Some(&dest), &["pull".into(), "--ff-only".into()])
            } else {
                run_git(Some(&dest), &["pull".into()])
            }
        } else if dest.exists() {
            Err(format!(
                "Destination exists but is not a git repo: {}",
                dest.display()
            ))
        } else {
            let dest_str = dest.to_string_lossy().to_string();
            run_git(
                Some(&root_pb),
                &["clone".into(), "--".into(), url, dest_str],
            )
        }
    })
    .await
    .map_err(|_| "blocking task failed".to_string())?;

    let ok = outcome_message.is_ok();
    let message = outcome_message.unwrap_or_else(|err| err);
    let now = now_ms_i64();

    let status = if ok { "ok".to_string() } else { "error".to_string() };
    {
        let conn = state.db.lock().map_err(|_| "SQLite poisoned".to_string())?;
        let _ = conn.execute(
            "INSERT INTO sync_history (local_path, updated_ms, status, detail)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(local_path) DO UPDATE SET updated_ms = excluded.updated_ms,
              status = excluded.status, detail = excluded.detail;",
            params![local_path_string, now, status, message.clone()],
        );
    }

    Ok(SyncOutcome {
        local_path: local_path_string,
        ok,
        message,
    })
}

#[tauri::command]
async fn checkout_branch_bulk(
    repo_absolute_paths: Vec<String>,
    branch: String,
    max_parallel: u8,
    create_branch: Option<bool>,
) -> Result<Vec<PathOutcome>, String> {
    if branch.trim().is_empty() {
        return Err("Branch name cannot be empty".to_string());
    }
    let cap = usize::max(1, usize::from(max_parallel.clamp(1, 24)));
    let sem = std::sync::Arc::new(tokio::sync::Semaphore::new(cap));

    let mut tasks = Vec::new();
    for path in repo_absolute_paths {
        let fallback_path = path.clone();
        let sem = sem.clone();
        let branch = branch.trim().to_string();
        tasks.push(tokio::spawn(async move {
            let _permit = match sem.acquire().await {
                Ok(p) => p,
                Err(_) => {
                    return PathOutcome {
                        path: path.clone(),
                        ok: false,
                        message: "Semaphore acquire failed".to_string(),
                    }
                }
            };

            tokio::task::spawn_blocking(move || {
                let pb = PathBuf::from(path.trim());
                if !pb.join(".git").exists() {
                    return PathOutcome {
                        path: pb.to_string_lossy().to_string(),
                        ok: false,
                        message: "Not a git repository".to_string(),
                    };
                }
                let args = if create_branch.unwrap_or(false) {
                    vec!["checkout".into(), "-B".into(), branch.clone()]
                } else {
                    vec!["checkout".into(), branch.clone()]
                };
                match run_git(Some(&pb), &args) {
                    Ok(_) => PathOutcome {
                        path: pb.to_string_lossy().to_string(),
                        ok: true,
                        message: format!("checked out `{branch}`"),
                    },
                    Err(e) => PathOutcome {
                        path: pb.to_string_lossy().to_string(),
                        ok: false,
                        message: e,
                    },
                }
            })
            .await
            .unwrap_or_else(|_| PathOutcome {
                path: fallback_path,
                ok: false,
                message: "Join error".to_string(),
            })
        }));
    }

    let mut outs = Vec::new();
    for t in tasks {
        outs.push(
            t.await
                .unwrap_or_else(|_| PathOutcome {
                    path: "".into(),
                    ok: false,
                    message: "Task join failed".into(),
                }),
        );
    }

    Ok(outs)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    use tauri::Manager;

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_opener::init())
        .setup(move |app| {
            match open_connection() {
                Ok(conn) => {
                    app.manage(AppState {
                        db: Mutex::new(conn),
                    });
                }
                Err(e) => {
                    eprintln!("{e}");
                    return Err(e.into());
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            save_token,
            delete_token,
            get_token,
            cache_set,
            cache_get,
            cache_del,
            clone_or_pull,
            checkout_branch_bulk,
        ])
        .run(tauri::generate_context!())
        .expect("error while running application");
}
