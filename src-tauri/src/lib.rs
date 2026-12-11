mod engine;
mod scheduler;
mod store;
mod updates;

use engine::{ConflictChoice, MoveRecord, Plan, PlannedMove, RunReport, UndoReport};
use scheduler::{Schedule, ScheduleState};
use serde::Serialize;
use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use store::Settings;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_notification::NotificationExt;

/// Only one clean or undo runs at a time.
#[derive(Default)]
struct Busy(AtomicBool);

/// Holds the busy flag while alive and clears it when dropped.
struct BusyGuard<'a>(&'a AtomicBool);

impl Busy {
    fn claim(&self, message: &str) -> Result<BusyGuard<'_>, String> {
        self.0
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .map(|_| BusyGuard(&self.0))
            .map_err(|_| message.to_string())
    }
}

impl Drop for BusyGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::SeqCst);
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ProgressEvent {
    done: usize,
    total: usize,
    bucket: String,
    file_name: String,
}

// ---------------------------------------------------------------------------
// Settings and manual cleans
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_settings(app: AppHandle) -> Settings {
    store::load_settings(&app)
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: Settings) -> Result<(), String> {
    engine::validate_rules(&settings.rules)?;
    let before = store::load_settings(&app).start_with_windows;
    store::save_settings(&app, &settings)?;
    if before != settings.start_with_windows {
        apply_autostart(&app, settings.start_with_windows);
    }
    Ok(())
}

#[tauri::command]
fn default_rules() -> engine::SortRules {
    engine::SortRules::default()
}

#[tauri::command]
async fn scan_folder(app: AppHandle, folder: String) -> Result<Plan, String> {
    let rules = store::load_settings(&app).rules;
    tauri::async_runtime::spawn_blocking(move || engine::plan(Path::new(&folder), &rules))
        .await
        .map_err(|e| e.to_string())?
}

/// Run a manual clean. `moves` is the plan the user saw; `decisions` holds
/// their rename/skip choice for each name clash.
#[tauri::command]
async fn run_clean(
    app: AppHandle,
    busy: State<'_, Busy>,
    folder: String,
    moves: Vec<PlannedMove>,
    decisions: HashMap<String, ConflictChoice>,
    default_choice: ConflictChoice,
) -> Result<RunReport, String> {
    let _guard = busy.claim("Sorty is already cleaning.")?;
    let app2 = app.clone();
    let report = tauri::async_runtime::spawn_blocking(move || {
        let mut on_progress = |done: usize, total: usize, rec: &MoveRecord| {
            let file_name = Path::new(&rec.to)
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let _ = app2.emit(
                "clean-progress",
                ProgressEvent {
                    done,
                    total,
                    bucket: rec.bucket.clone(),
                    file_name,
                },
            );
        };
        engine::execute(
            &folder,
            &moves,
            &decisions,
            default_choice,
            false,
            &mut on_progress,
        )
    })
    .await
    .map_err(|e| e.to_string())?;

    if !report.moved.is_empty() {
        store::push_history(&app, &report)?;
        let _ = app.emit("history-changed", ());
    }
    Ok(report)
}

/// A past clean, plus whether it can still be undone.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct HistoryEntry {
    #[serde(flatten)]
    run: RunReport,
    can_undo: bool,
}

/// Past cleans, newest first.
#[tauri::command]
fn history(app: AppHandle) -> Vec<HistoryEntry> {
    let runs = store::load_history(&app);
    let undoable = engine::undoable_ids(&runs);
    runs.into_iter()
        .map(|run| HistoryEntry {
            can_undo: undoable.contains(&run.id),
            run,
        })
        .collect()
}

fn find_undoable(history: &[RunReport], id: &str) -> Result<usize, String> {
    let index = history
        .iter()
        .position(|r| r.id == id)
        .ok_or("That clean isn't in the history anymore.")?;
    if history[index].undone {
        return Err("That clean was already undone.".into());
    }
    if !engine::undoable_ids(history).contains(id) {
        return Err("Only the latest clean of a folder can be undone, and a newer clean of this folder happened since.".into());
    }
    Ok(index)
}

/// What Undo would do for this clean right now, without changing anything.
#[tauri::command]
async fn check_undo(app: AppHandle, id: String) -> Result<engine::UndoCheck, String> {
    let history = store::load_history(&app);
    let index = find_undoable(&history, &id)?;
    let run = history[index].clone();
    tauri::async_runtime::spawn_blocking(move || engine::check_undo(&run))
        .await
        .map_err(|e| e.to_string())
}

/// Undo one clean: only the newest clean of its folder (see
/// `engine::undoable_ids`). Puts back what can safely go back.
#[tauri::command]
async fn undo_run(app: AppHandle, busy: State<'_, Busy>, id: String) -> Result<UndoReport, String> {
    let _guard = busy.claim("Sorty is busy, try again in a moment.")?;
    let mut history = store::load_history(&app);
    let index = find_undoable(&history, &id)?;
    let mut run = history[index].clone();
    let (result, run) = tauri::async_runtime::spawn_blocking(move || {
        let result = engine::undo(&mut run);
        (result, run)
    })
    .await
    .map_err(|e| e.to_string())?;
    let result = result?;
    history[index] = run;
    store::save_history(&app, &history)?;
    let _ = app.emit("history-changed", ());
    Ok(result)
}
/// Forget past cleans. Files are not touched, but Undo is no longer possible.
#[tauri::command]
fn clear_history(app: AppHandle, busy: State<'_, Busy>) -> Result<(), String> {
    let _guard = busy.claim("Sorty is busy, try again in a moment.")?;
    store::save_history(&app, &[])?;
    let _ = app.emit("history-changed", ());
    Ok(())
}

/// Open Explorer with the file selected.
#[tauri::command]
fn reveal_file(path: String) -> Result<(), String> {
    if !Path::new(&path).exists() {
        return Err(
            "That item isn't there anymore. It may have been moved or deleted since.".into(),
        );
    }
    tauri_plugin_opener::reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    if !Path::new(&path).is_dir() {
        return Err("That folder doesn't exist anymore.".into());
    }
    tauri_plugin_opener::open_path(path, None::<&str>).map_err(|e| e.to_string())
}

// ---------------------------------------------------------------------------
// Schedules
// ---------------------------------------------------------------------------

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ScheduleInfo {
    id: String,
    next_run: Option<u64>,
    last_run: Option<u64>,
    last_ok: bool,
    last_result: String,
}

#[tauri::command]
fn schedule_status(app: AppHandle) -> Vec<ScheduleInfo> {
    let settings = store::load_settings(&app);
    let state = store::load_schedule_state(&app);
    let now = chrono::Local::now().naive_local();
    settings
        .schedules
        .iter()
        .map(|s| {
            let st = state.get(&s.id).cloned().unwrap_or_default();
            let next = if s.enabled {
                scheduler::next_occurrence(s, now).and_then(scheduler::local_ms)
            } else {
                None
            };
            ScheduleInfo {
                id: s.id.clone(),
                next_run: next,
                last_run: st.last_run,
                last_ok: st.last_ok,
                last_result: st.last_result,
            }
        })
        .collect()
}

/// "Run now" from the Schedules screen. Works like a scheduled run.
#[tauri::command]
async fn run_schedule_now(app: AppHandle, id: String) -> Result<String, String> {
    let settings = store::load_settings(&app);
    let schedule = settings
        .schedules
        .iter()
        .find(|s| s.id == id)
        .cloned()
        .ok_or("That schedule is gone.")?;
    tauri::async_runtime::spawn_blocking(move || run_schedule(&app, &schedule, false))
        .await
        .map_err(|e| e.to_string())?
}

/// Run one schedule: sort with auto-rename, record it, tell the user.
fn run_schedule(app: &AppHandle, s: &Schedule, notify: bool) -> Result<String, String> {
    let busy = app.state::<Busy>();
    let _guard = busy.claim("Sorty is busy with another clean. Try again in a moment.")?;
    let rules = store::load_settings(app).rules;
    let folder_label = Path::new(&s.folder)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or(s.folder.clone());

    let outcome = engine::plan(Path::new(&s.folder), &rules).map(|plan| {
        engine::execute(
            &plan.folder,
            &plan.moves,
            &HashMap::new(),
            ConflictChoice::Rename,
            true,
            &mut |_, _, _| {},
        )
    });

    let (ok, summary) = match &outcome {
        Ok(report) => {
            if !report.moved.is_empty() {
                let _ = store::push_history(app, report);
                let _ = app.emit("history-changed", ());
            }
            let moved = report.moved.len();
            let left = report.skipped.len() + report.errors.len();
            let mut text = match moved {
                0 => "Already tidy, nothing to sort.".to_string(),
                1 => "Sorted 1 item.".to_string(),
                n => format!("Sorted {n} items."),
            };
            if left > 0 {
                text.push_str(&format!(" {left} stayed put."));
            }
            (report.errors.is_empty(), text)
        }
        Err(e) => (false, e.clone()),
    };

    let mut state = store::load_schedule_state(app);
    state.insert(
        s.id.clone(),
        ScheduleState {
            last_run: Some(engine::now_ms()),
            last_ok: ok,
            last_result: summary.clone(),
        },
    );
    let _ = store::save_schedule_state(app, &state);
    let _ = app.emit("schedules-changed", ());

    let moved = outcome.as_ref().map(|r| r.moved.len()).unwrap_or(0);
    if notify && (moved > 0 || !ok) {
        let body = if ok {
            format!("{summary} Open History in Sorty to see where everything went, or to undo it.")
        } else {
            summary.clone()
        };
        let title = if ok {
            format!("Sorty tidied {folder_label}")
        } else {
            format!("Sorty couldn't tidy {folder_label}")
        };
        let _ = app.notification().builder().title(title).body(body).show();
    }
    if ok { Ok(summary) } else { Err(summary) }
}

/// The background loop that runs due schedules.
fn start_scheduler(app: AppHandle) {
    std::thread::spawn(move || {
        // Give the app a moment to start, then check (this is where catch-up happens).
        std::thread::sleep(Duration::from_secs(5));
        loop {
            let settings = store::load_settings(&app);
            let state = store::load_schedule_state(&app);
            let now = chrono::Local::now().naive_local();
            for s in settings.schedules.iter() {
                if scheduler::is_due(s, state.get(&s.id), now) {
                    // If another clean is running, this one is tried again next round.
                    let _ = run_schedule(&app, s, true);
                }
            }
            std::thread::sleep(Duration::from_secs(15));
        }
    });
}

// ---------------------------------------------------------------------------
// Window, tray and startup
// ---------------------------------------------------------------------------

/// Turn "start with Windows" on or off. Only for the installed app: a
/// development build must not register itself to start with Windows.
fn apply_autostart(app: &AppHandle, enable: bool) {
    if cfg!(debug_assertions) {
        return;
    }
    let launcher = app.autolaunch();
    let _ = if enable {
        launcher.enable()
    } else {
        launcher.disable()
    };
}

#[tauri::command]
fn update_status(app: AppHandle) -> updates::UpdateStatus {
    updates::status(&app)
}

#[tauri::command]
async fn check_for_update(app: AppHandle) -> updates::UpdateStatus {
    updates::check(&app).await
}

/// Sorty closes, the installer updates it and starts it again.
#[tauri::command]
fn install_update(app: AppHandle) -> Result<(), String> {
    updates::install(&app)
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "Open Sorty", true, None::<&str>)?;
    let quit = MenuItem::with_id(
        app,
        "quit",
        "Quit Sorty (schedules stop)",
        true,
        None::<&str>,
    )?;
    let menu = Menu::with_items(app, &[&open, &PredefinedMenuItem::separator(app)?, &quit])?;
    let mut tray = TrayIconBuilder::with_id("sorty")
        .tooltip("Sorty")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // Must come first. Opening Sorty again just shows the running one
        // (never two schedulers).
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| show_main(app)))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::Builder::new().args(["--hidden"]).build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Busy::default())
        .manage(updates::Updates::default())
        .setup(|app| {
            let handle = app.handle().clone();
            build_tray(&handle)?;

            // Started by Windows at sign-in: stay quietly in the tray.
            let hidden = std::env::args().any(|a| a == "--hidden");
            if !hidden {
                show_main(&handle);
            }

            let settings = store::load_settings(&handle);
            apply_autostart(&handle, settings.start_with_windows);
            updates::start(handle.clone());
            start_scheduler(handle);
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps Sorty in the tray so schedules keep running.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                let app = window.app_handle();
                let mut settings = store::load_settings(app);
                if !settings.tray_hint_shown {
                    settings.tray_hint_shown = true;
                    let _ = store::save_settings(app, &settings);
                    let _ = app
                        .notification()
                        .builder()
                        .title("Sorty is still here")
                        .body("Sorty keeps running in the tray so your schedules can run. Right-click its icon to quit.")
                        .show();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            default_rules,
            scan_folder,
            run_clean,
            check_undo,
            undo_run,
            open_folder,
            history,
            clear_history,
            reveal_file,
            schedule_status,
            run_schedule_now,
            update_status,
            check_for_update,
            install_update,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sorty");
}
