//! Updates from GitHub Releases.
//!
//! Sorty checks shortly after it starts and then every few hours. A new
//! version is downloaded quietly and verified against the public key in
//! tauri.conf.json (only updates signed with the private key are accepted).
//! Then the user sees "Restart to update". With "Install updates
//! automatically" on, an update found while Sorty runs quietly in the tray
//! after Windows started it is installed right away; the installer restarts
//! Sorty in the tray again.

use crate::{store, Busy};
use serde::Serialize;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;
use crate::i18n::{he, t};
use tauri_plugin_updater::{Update, UpdaterExt};

const FIRST_CHECK_AFTER: Duration = Duration::from_secs(20);
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum UpdateState {
    #[default]
    Idle,
    Checking,
    UpToDate,
    Downloading,
    Ready,
    Failed,
    /// Development build: updates only work in the installed app.
    Dev,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub state: UpdateState,
    /// The version this copy of Sorty is.
    pub current: String,
    /// The new version, when one was found.
    pub version: Option<String>,
    /// Release notes of the new version.
    pub notes: Option<String>,
    pub percent: Option<u8>,
    pub message: Option<String>,
    /// When Sorty last checked (ms).
    pub checked_at: Option<u64>,
}

#[derive(Default)]
pub struct Updates {
    status: Mutex<UpdateStatus>,
    /// A downloaded, verified update waiting to be installed.
    ready: Mutex<Option<(Update, Vec<u8>)>>,
}

fn set(app: &AppHandle, f: impl FnOnce(&mut UpdateStatus)) -> UpdateStatus {
    let updates = app.state::<Updates>();
    let mut status = updates.status.lock().unwrap();
    f(&mut status);
    status.current = app.package_info().version.to_string();
    let copy = status.clone();
    drop(status);
    let _ = app.emit("update-status", copy.clone());
    copy
}

pub fn status(app: &AppHandle) -> UpdateStatus {
    let mut s = app.state::<Updates>().status.lock().unwrap().clone();
    s.current = app.package_info().version.to_string();
    if cfg!(debug_assertions) {
        s.state = UpdateState::Dev;
    }
    s
}

/// Check GitHub for a newer version and download it if there is one.
pub async fn check(app: &AppHandle) -> UpdateStatus {
    if cfg!(debug_assertions) {
        return set(app, |s| {
            s.state = UpdateState::Dev;
            s.message = Some(
                t(
                    "Updates work in the installed app, not in this test build.",
                    "עדכונים עובדים באפליקציה המותקנת, לא בגרסת הבדיקה הזו.",
                )
                .into(),
            );
        });
    }
    {
        let current = status(app);
        if matches!(current.state, UpdateState::Checking | UpdateState::Downloading | UpdateState::Ready) {
            return current;
        }
    }
    set(app, |s| {
        s.state = UpdateState::Checking;
        s.message = None;
    });

    let found = match app.updater().map_err(|e| e.to_string()) {
        Ok(updater) => updater.check().await.map_err(|e| e.to_string()),
        Err(e) => Err(e),
    };
    let update = match found {
        Ok(Some(update)) => update,
        Ok(None) => {
            return set(app, |s| {
                s.state = UpdateState::UpToDate;
                s.checked_at = Some(crate::engine::now_ms());
            })
        }
        Err(e) => {
            return set(app, |s| {
                s.state = UpdateState::Failed;
                s.message = Some(friendly(&e));
                s.checked_at = Some(crate::engine::now_ms());
            })
        }
    };

    let version = update.version.clone();
    let notes = update.body.clone();
    set(app, |s| {
        s.state = UpdateState::Downloading;
        s.version = Some(version.clone());
        s.notes = notes.clone();
        s.percent = Some(0);
    });

    let mut got = 0usize;
    let mut last_percent = 0u8;
    let app2 = app.clone();
    let bytes = update
        .download(
            |chunk, total| {
                got += chunk;
                if let Some(total) = total.filter(|t| *t > 0) {
                    let p = ((got as f64 / total as f64) * 100.0).min(100.0) as u8;
                    if p != last_percent {
                        last_percent = p;
                        set(&app2, |s| s.percent = Some(p));
                    }
                }
            },
            || {},
        )
        .await;

    match bytes {
        Ok(bytes) => {
            *app.state::<Updates>().ready.lock().unwrap() = Some((update, bytes));
            let status = set(app, |s| {
                s.state = UpdateState::Ready;
                s.percent = Some(100);
                s.checked_at = Some(crate::engine::now_ms());
            });
            after_download(app, &version);
            status
        }
        Err(e) => set(app, |s| {
            s.state = UpdateState::Failed;
            s.message = Some(friendly(&e.to_string()));
        }),
    }
}

/// An update is downloaded: install it now if nobody is looking, otherwise
/// let the user know.
fn after_download(app: &AppHandle, version: &str) {
    let window_visible = app.get_webview_window("main").and_then(|w| w.is_visible().ok()).unwrap_or(false);
    let started_by_windows = std::env::args().any(|a| a == "--hidden");
    let auto = store::load_settings(app).auto_update;

    if auto && started_by_windows && !window_visible {
        // The installer restarts Sorty with the same "--hidden" flag, so it
        // comes back quietly in the tray.
        if install(app).is_ok() {
            return;
        }
    }
    if !window_visible {
        let _ = app
            .notification()
            .builder()
            .title(if he() {
                format!("‏Sorty {version} מוכנה")
            } else {
                format!("Sorty {version} is ready")
            })
            .body(t(
                "Open Sorty and press Restart to update. It only takes a few seconds.",
                "פתחו את Sorty ולחצו על \"הפעלה מחדש לעדכון\". זה לוקח רק כמה שניות.",
            ))
            .show();
    }
}

/// Install the downloaded update. Sorty closes; the installer updates it and
/// starts it again.
pub fn install(app: &AppHandle) -> Result<(), String> {
    let busy = app.state::<Busy>();
    let _guard = busy.claim(t(
        "Sorty is in the middle of a clean. Try again in a moment.",
        "‏Sorty באמצע סידור. נסו שוב עוד רגע.",
    ))?;
    let ready = app.state::<Updates>().ready.lock().unwrap().take();
    let Some((update, bytes)) = ready else {
        return Err(t("There's no update ready to install.", "אין עדכון שמוכן להתקנה.").into());
    };
    update.install(bytes).map_err(|e| friendly(&e.to_string()))
}

fn friendly(e: &str) -> String {
    let lower = e.to_lowercase();
    if lower.contains("dns") || lower.contains("connect") || lower.contains("network") || lower.contains("timed out") {
        t(
            "Couldn't reach GitHub. Check your internet connection.",
            "אין חיבור ל־GitHub. בדקו את החיבור לאינטרנט.",
        )
        .into()
    } else if lower.contains("signature") {
        t(
            "The update didn't pass the safety check, so Sorty ignored it.",
            "העדכון לא עבר את בדיקת הבטיחות, ולכן Sorty התעלמה ממנו.",
        )
        .into()
    } else if he() {
        format!("לא הצלחנו לבדוק אם יש עדכונים ({e}).")
    } else {
        format!("Couldn't check for updates ({e}).")
    }
}

/// Check shortly after start, then every few hours.
pub fn start(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio_sleep(FIRST_CHECK_AFTER).await;
        loop {
            let status = check(&app).await;
            if status.state == UpdateState::Ready {
                // Waiting for the user (or the next start) to install it.
                break;
            }
            tokio_sleep(CHECK_EVERY).await;
        }
    });
}

async fn tokio_sleep(d: Duration) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(d)).await;
}
