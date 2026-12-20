//! Settings and clean history, saved as JSON in the app's data folders
//! (%APPDATA%\com.sorty.app on Windows).

use crate::engine::{RunReport, SortRules};
use crate::i18n::{Lang, LangChoice};
use crate::scheduler::{Schedule, ScheduleState};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const MAX_HISTORY: usize = 30;

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    System,
    Light,
    Dark,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub rules: SortRules,
    pub theme: Theme,
    /// Show the list of moves before a manual clean starts.
    pub preview_before_clean: bool,
    /// The folder picked on the home screen last time.
    pub last_folder: Option<String>,
    /// Timed cleans.
    pub schedules: Vec<Schedule>,
    /// Start Sorty quietly in the tray when Windows starts.
    pub start_with_windows: bool,
    /// The "Sorty is still running in the tray" tip was shown once.
    pub tray_hint_shown: bool,
    /// Install new versions on their own (when Sorty starts with Windows).
    pub auto_update: bool,
    /// The language Sorty's own folder names are in. Settings saved before
    /// Sorty spoke Hebrew have English names.
    #[serde(default)]
    pub folders_lang: Lang,
    /// The language picked in Settings: like Windows, English or Hebrew.
    pub language: LangChoice,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            rules: SortRules::default(),
            theme: Theme::System,
            preview_before_clean: true,
            last_folder: None,
            schedules: Vec::new(),
            start_with_windows: true,
            tray_hint_shown: false,
            auto_update: true,
            folders_lang: crate::i18n::lang(),
            language: LangChoice::System,
        }
    }
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("settings.json"))
}

fn history_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("history.json"))
}

fn read_json<T: DeserializeOwned + Default>(path: &Path) -> T {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

/// Write to a temp file first, then swap it in, so a crash never leaves a
/// half-written file.
fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, path).map_err(|e| e.to_string())
}

pub fn load_settings(app: &AppHandle) -> Settings {
    settings_path(app)
        .map(|p| read_json(&p))
        .unwrap_or_default()
}

pub fn save_settings(app: &AppHandle, settings: &Settings) -> Result<(), String> {
    write_json(&settings_path(app)?, settings)
}

pub fn load_history(app: &AppHandle) -> Vec<RunReport> {
    history_path(app).map(|p| read_json(&p)).unwrap_or_default()
}

pub fn save_history(app: &AppHandle, history: &[RunReport]) -> Result<(), String> {
    write_json(&history_path(app)?, &history)
}

/// Add a run to the front of the history, keeping the newest few.
pub fn push_history(app: &AppHandle, report: &RunReport) -> Result<(), String> {
    let mut history = load_history(app);
    history.insert(0, report.clone());
    history.truncate(MAX_HISTORY);
    save_history(app, &history)
}

fn schedule_state_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("schedule-state.json"))
}

/// When each schedule last ran. Kept apart from settings so a settings save
/// from the window can never roll it back (which could make a clean run twice).
pub fn load_schedule_state(app: &AppHandle) -> HashMap<String, ScheduleState> {
    schedule_state_path(app)
        .map(|p| read_json(&p))
        .unwrap_or_default()
}

pub fn save_schedule_state(
    app: &AppHandle,
    state: &HashMap<String, ScheduleState>,
) -> Result<(), String> {
    write_json(&schedule_state_path(app)?, state)
}
