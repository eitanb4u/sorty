//! Sorty's sorting engine.
//!
//! The engine works in two steps so the app can always show what will happen
//! before anything moves:
//!
//! 1. [`plan`] scans a folder and decides where every item should go. It never
//!    touches the disk beyond reading it.
//! 2. [`execute`] carries out a plan, resolving name clashes with the choices
//!    the user made (or auto-renaming on scheduled runs), and returns a
//!    [`RunReport`] that records every move so the run can be undone.

use crate::i18n::{Lang, he, t};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Bucket id for files whose type matches no category.
pub const OTHER_BUCKET: &str = "__other";
/// Bucket id for subfolders found inside the folder being cleaned.
pub const EXISTING_BUCKET: &str = "__existing";

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: String,
    pub name: String,
    /// Name of the folder created inside the cleaned folder.
    pub folder_name: String,
    /// Lower-case extensions without the dot, e.g. "jpg".
    pub extensions: Vec<String>,
    /// Which mascot shape this category uses (see the frontend's mascot list).
    pub mascot: String,
    /// Color palette id. Empty means "the mascot's own colors".
    #[serde(default)]
    pub color: String,
    pub enabled: bool,
}

/// What to do with folders found inside the folder being cleaned.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum SubfolderMode {
    /// Move each subfolder, as it is, into the "Existing Folders" folder.
    MoveToExisting,
    /// Look inside subfolders and sort their files too.
    SortInside,
    /// Leave subfolders where they are.
    Leave,
}

/// What to do with files whose type matches no category.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum UnknownMode {
    MoveToOther,
    Leave,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct SortRules {
    pub categories: Vec<Category>,
    pub unknown_mode: UnknownMode,
    /// What to do with files whose category is turned off.
    pub disabled_category_mode: UnknownMode,
    pub other_folder_name: String,
    pub subfolder_mode: SubfolderMode,
    pub existing_folders_name: String,
    /// Skip files Windows marks as hidden or system (e.g. desktop.ini).
    pub skip_hidden: bool,
    /// Extensions that are never moved: downloads still in progress.
    pub ignored_extensions: Vec<String>,
}

/// Sorty's own names for its default folders: (id, English, Hebrew).
/// The category name and its folder name start out the same.
pub const DEFAULT_NAMES: &[(&str, &str, &str)] = &[
    ("images", "Images", "תמונות"),
    ("pdfs", "PDFs", "PDF"),
    ("documents", "Documents", "מסמכים"),
    ("videos", "Videos", "סרטונים"),
    ("audio", "Audio", "מוזיקה ושמע"),
    ("archives", "Archives", "קבצים דחוסים"),
    ("installers", "Installers", "קובצי התקנה"),
    ("code", "Code", "קוד"),
    (OTHER_BUCKET, "Other", "אחר"),
    (EXISTING_BUCKET, "Existing Folders", "תיקיות קיימות"),
];

/// Sorty's default name for a category or special folder, in a language.
pub fn default_name(id: &str, lang: Lang) -> Option<&'static str> {
    DEFAULT_NAMES
        .iter()
        .find(|(i, _, _)| *i == id)
        .map(|(_, en, he)| if lang == Lang::He { *he } else { *en })
}

/// True when `name` is Sorty's default name for `id` in any language.
pub fn is_default_name(id: &str, name: &str) -> bool {
    let n = name.trim();
    [Lang::En, Lang::He]
        .iter()
        .any(|l| default_name(id, *l).is_some_and(|d| d.eq_ignore_ascii_case(n)))
}

fn cat(lang: Lang, id: &str, mascot: &str, exts: &[&str]) -> Category {
    let name = default_name(id, lang).unwrap_or(id);
    Category {
        id: id.into(),
        name: name.into(),
        folder_name: name.into(),
        extensions: exts.iter().map(|e| e.to_string()).collect(),
        mascot: mascot.into(),
        color: String::new(),
        enabled: true,
    }
}

pub fn default_categories(lang: Lang) -> Vec<Category> {
    vec![
        cat(
            lang,
            "images",
            "bloom",
            &[
                "jpg", "jpeg", "png", "gif", "bmp", "webp", "heic", "heif", "tif", "tiff", "svg",
                "ico", "avif", "raw", "cr2", "cr3", "nef", "arw", "dng", "psd", "ai", "eps",
            ],
        ),
        cat(lang, "pdfs", "ember", &["pdf"]),
        cat(
            lang,
            "documents",
            "sprout",
            &[
                "doc", "docx", "odt", "rtf", "txt", "md", "pages", "tex", "epub", "xls", "xlsx",
                "xlsm", "ods", "csv", "tsv", "numbers", "ppt", "pptx", "odp", "key",
            ],
        ),
        cat(
            lang,
            "videos",
            "wave",
            &[
                "mp4", "mov", "avi", "mkv", "wmv", "flv", "webm", "m4v", "mpg", "mpeg", "3gp",
            ],
        ),
        cat(
            lang,
            "audio",
            "echo",
            &[
                "mp3", "wav", "flac", "aac", "ogg", "m4a", "wma", "opus", "aiff", "aif", "mid",
                "midi",
            ],
        ),
        cat(
            lang,
            "archives",
            "pebble",
            &[
                "zip", "rar", "7z", "tar", "gz", "tgz", "bz2", "xz", "iso", "cab",
            ],
        ),
        cat(
            lang,
            "installers",
            "mint",
            &[
                "exe",
                "msi",
                "msix",
                "msixbundle",
                "appx",
                "appxbundle",
                "dmg",
                "pkg",
                "apk",
            ],
        ),
        cat(
            lang,
            "code",
            "pixel",
            &[
                "js", "jsx", "ts", "tsx", "py", "html", "htm", "css", "json", "xml", "yml", "yaml",
                "java", "c", "cpp", "h", "cs", "go", "rs", "php", "rb", "sh", "bat", "ps1", "sql",
                "ipynb",
            ],
        ),
    ]
}

impl Default for SortRules {
    fn default() -> Self {
        Self::for_lang(crate::i18n::lang())
    }
}

impl SortRules {
    /// The default rules, with folder names in the given language.
    pub fn for_lang(lang: Lang) -> Self {
        Self {
            categories: default_categories(lang),
            unknown_mode: UnknownMode::MoveToOther,
            disabled_category_mode: UnknownMode::MoveToOther,
            other_folder_name: default_name(OTHER_BUCKET, lang).unwrap_or("Other").into(),
            subfolder_mode: SubfolderMode::MoveToExisting,
            existing_folders_name: default_name(EXISTING_BUCKET, lang)
                .unwrap_or("Existing Folders")
                .into(),
            skip_hidden: true,
            ignored_extensions: [
                "crdownload",
                "part",
                "partial",
                "download",
                "opdownload",
                "tmp",
                "!ut",
            ]
            .iter()
            .map(|e| e.to_string())
            .collect(),
        }
    }
}

impl SortRules {
    /// Names of the folders Sorty manages inside a cleaned folder (lower-case).
    /// These are never moved or looked into.
    fn managed_folder_names(&self) -> HashSet<String> {
        let mut names: HashSet<String> = self
            .categories
            .iter()
            .map(|c| c.folder_name.trim().to_lowercase())
            .collect();
        names.insert(self.other_folder_name.trim().to_lowercase());
        names.insert(self.existing_folders_name.trim().to_lowercase());
        // A folder that still has Sorty's default name is Sorty's in either
        // language. If renaming it to the new language failed (a file in it
        // was open), it must never be swept into "Existing Folders".
        let mut add_both = |id: &str, name: &str| {
            if is_default_name(id, name) {
                for l in [Lang::En, Lang::He] {
                    if let Some(d) = default_name(id, l) {
                        names.insert(d.to_lowercase());
                    }
                }
            }
        };
        for c in &self.categories {
            add_both(&c.id, &c.folder_name);
        }
        add_both(OTHER_BUCKET, &self.other_folder_name);
        add_both(EXISTING_BUCKET, &self.existing_folders_name);
        names
    }

    /// Map of extension → category. Enabled categories come first, so an
    /// extension claimed by an enabled and a turned-off category goes to the
    /// enabled one. Otherwise the first category in the list wins.
    fn extension_map(&self) -> HashMap<String, &Category> {
        let mut map = HashMap::new();
        let ordered = self
            .categories
            .iter()
            .filter(|c| c.enabled)
            .chain(self.categories.iter().filter(|c| !c.enabled));
        for c in ordered {
            for ext in &c.extensions {
                let key = normalize_ext(ext);
                if !key.is_empty() {
                    map.entry(key).or_insert(c);
                }
            }
        }
        map
    }
}

/// Why a folder name can't be used on Windows, if it can't.
pub fn folder_name_problem(name: &str) -> Option<&'static str> {
    let n = name.trim();
    if n.is_empty() {
        return Some(t("needs a folder name", "חסר שם תיקייה"));
    }
    if n.len() > 120 {
        return Some(t("has a folder name that is too long", "שם התיקייה ארוך מדי"));
    }
    if n == "." || n == ".." || n.ends_with('.') {
        return Some(t(
            "has a folder name that can't end with a dot",
            "שם תיקייה לא יכול להסתיים בנקודה",
        ));
    }
    if n.chars().any(|ch| {
        matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || (ch as u32) < 32
    }) {
        return Some(t(
            r#"has a folder name with a character Windows doesn't allow (< > : " / \ | ? *)"#,
            r#"בשם התיקייה יש תו ש־Windows לא מאפשרת (< > : " / \ | ? *)"#,
        ));
    }
    let stem = n.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"];
    let numbered = (stem.starts_with("COM") || stem.starts_with("LPT"))
        && stem.len() == 4
        && stem.as_bytes()[3].is_ascii_digit();
    if reserved.contains(&stem.as_str()) || numbered {
        return Some(t(
            "has a folder name Windows reserves",
            "Windows שומרת את שם התיקייה הזה לעצמה",
        ));
    }
    None
}

/// Check rules before they are saved or used. Folder names must be valid,
/// stay inside the cleaned folder, and not repeat.
pub fn validate_rules(rules: &SortRules) -> Result<(), String> {
    let mut seen: HashMap<String, String> = HashMap::new();
    let mut check = |label: &str, folder: &str| -> Result<(), String> {
        if let Some(p) = folder_name_problem(folder) {
            return Err(if he() {
                format!("\"{label}\": {p}.")
            } else {
                format!("\"{label}\" {p}.")
            });
        }
        let key = folder.trim().to_lowercase();
        if let Some(other) = seen.insert(key, label.to_string()) {
            return Err(if he() {
                format!("ל\"{label}\" ול\"{other}\" יש אותו שם תיקייה.")
            } else {
                format!("\"{label}\" and \"{other}\" use the same folder name.")
            });
        }
        Ok(())
    };
    for c in &rules.categories {
        if c.name.trim().is_empty() {
            return Err(t("Every category needs a name.", "לכל קטגוריה צריך להיות שם.").into());
        }
        check(&c.name, &c.folder_name)?;
    }
    check(t("Other", "אחר"), &rules.other_folder_name)?;
    check(t("Existing Folders", "תיקיות קיימות"), &rules.existing_folders_name)?;
    Ok(())
}

fn normalize_ext(ext: &str) -> String {
    ext.trim().trim_start_matches('.').to_lowercase()
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct PlannedMove {
    pub source: String,
    pub file_name: String,
    pub is_dir: bool,
    /// Category id, [`OTHER_BUCKET`] or [`EXISTING_BUCKET`].
    pub bucket: String,
    pub dest_dir: String,
    /// True when something with the same name is already there (or another
    /// item in this plan is going to the same place with the same name).
    pub conflict: bool,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct BucketSummary {
    pub id: String,
    pub name: String,
    pub folder_name: String,
    pub mascot: String,
    pub color: String,
    pub count: usize,
    pub bytes: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LeftAlone {
    pub path: String,
    pub reason: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub folder: String,
    pub moves: Vec<PlannedMove>,
    /// One entry per enabled category, plus Other and Existing Folders when
    /// they are in use, in display order.
    pub buckets: Vec<BucketSummary>,
    pub left_alone: Vec<LeftAlone>,
    pub conflicts: usize,
}

const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
const FILE_ATTRIBUTE_SYSTEM: u32 = 0x4;
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;

fn attributes(meta: &fs::Metadata) -> u32 {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        meta.file_attributes()
    }
    #[cfg(not(windows))]
    {
        let _ = meta;
        0
    }
}

fn is_hidden(name: &str, meta: &fs::Metadata) -> bool {
    attributes(meta) & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM) != 0 || name.starts_with('.')
}

/// Symlinks and junctions: never moved into or followed.
fn is_link(meta: &fs::Metadata) -> bool {
    meta.file_type().is_symlink() || attributes(meta) & FILE_ATTRIBUTE_REPARSE_POINT != 0
}

fn extension_of(name: &str) -> String {
    Path::new(name)
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default()
}

/// Folders Sorty refuses to clean because sorting them would break Windows
/// or installed apps: drive roots, the user's own profile folder, and
/// anything inside Windows, Program Files, ProgramData or AppData.
pub fn protected_reason(folder: &Path) -> Option<String> {
    let canon = |p: &Path| -> String {
        let s = fs::canonicalize(p)
            .unwrap_or_else(|_| p.to_path_buf())
            .to_string_lossy()
            .to_lowercase();
        s.trim_start_matches(r"\\?\")
            .trim_end_matches(['\\', '/'])
            .to_string()
    };
    let target = canon(folder);
    if Path::new(&target).parent().is_none() || target.len() <= 3 {
        return Some(
            t(
                "Sorty can't clean a whole drive. Pick a folder inside it.",
                "‏Sorty לא יכולה לסדר כונן שלם. בחרו תיקייה בתוכו.",
            )
            .into(),
        );
    }
    let env = |k: &str| std::env::var_os(k).map(|v| canon(Path::new(&v)));
    if env("USERPROFILE").as_deref() == Some(target.as_str()) {
        return Some(
            t(
                "Sorty can't clean your whole user folder. Pick one inside it, like Downloads.",
                "‏Sorty לא יכולה לסדר את כל תיקיית המשתמש. בחרו תיקייה בתוכה, כמו הורדות.",
            )
            .into(),
        );
    }
    for key in [
        "SystemRoot",
        "ProgramFiles",
        "ProgramFiles(x86)",
        "ProgramData",
        "APPDATA",
        "LOCALAPPDATA",
    ] {
        if let Some(p) = env(key) {
            if target == p || target.starts_with(&format!("{p}\\")) {
                return Some(
                    t(
                        "This is a system folder. Sorting it could break Windows or your apps.",
                        "זו תיקיית מערכת. סידור שלה עלול לשבש את Windows או את האפליקציות שלכם.",
                    )
                    .into(),
                );
            }
        }
    }
    None
}

pub fn plan(folder: &Path, rules: &SortRules) -> Result<Plan, String> {
    let meta = fs::metadata(folder).map_err(|e| {
        if he() {
            format!("אי אפשר לפתוח את התיקייה הזו: {e}")
        } else {
            format!("Can't open this folder: {e}")
        }
    })?;
    if !meta.is_dir() {
        return Err(t("This is not a folder.", "זו לא תיקייה.").into());
    }
    if let Some(reason) = protected_reason(folder) {
        return Err(reason);
    }
    validate_rules(rules)?;

    let ext_map = rules.extension_map();
    let managed = rules.managed_folder_names();
    let ignored: HashSet<String> = rules
        .ignored_extensions
        .iter()
        .map(|e| normalize_ext(e))
        .collect();

    let mut moves: Vec<PlannedMove> = Vec::new();
    let mut left_alone: Vec<LeftAlone> = Vec::new();

    // Collect (path, name, meta) of every file to sort, plus top-level
    // subfolders to move as a whole.
    let mut files: Vec<(PathBuf, String, u64)> = Vec::new();
    let mut folders: Vec<(PathBuf, String)> = Vec::new();
    collect(
        folder,
        rules,
        &managed,
        true,
        &mut files,
        &mut folders,
        &mut left_alone,
    )?;

    for (path, name, size) in files {
        let ext = extension_of(&name);
        if !ext.is_empty() && ignored.contains(&ext) {
            left_alone.push(LeftAlone {
                path: path.to_string_lossy().into(),
                reason: t("Still downloading", "עדיין בהורדה").into(),
            });
            continue;
        }
        let category = ext_map.get(&ext);
        let mode = match category {
            Some(c) if c.enabled => None,
            Some(_) => Some((
                rules.disabled_category_mode,
                t("Its category is turned off", "הקטגוריה שלו כבויה"),
            )),
            None => Some((rules.unknown_mode, t("No matching category", "אין לו קטגוריה מתאימה"))),
        };
        let (bucket, folder_name) = match (category, mode) {
            (Some(c), None) => (c.id.clone(), c.folder_name.trim().to_string()),
            (_, Some((mode, reason))) => match mode {
                UnknownMode::MoveToOther => (
                    OTHER_BUCKET.to_string(),
                    rules.other_folder_name.trim().to_string(),
                ),
                UnknownMode::Leave => {
                    if path.parent() == Some(folder) {
                        left_alone.push(LeftAlone {
                            path: path.to_string_lossy().into(),
                            reason: reason.into(),
                        });
                    }
                    continue;
                }
            },
            (None, None) => unreachable!(),
        };
        let dest_dir = folder.join(&folder_name);
        moves.push(PlannedMove {
            source: path.to_string_lossy().into(),
            file_name: name,
            is_dir: false,
            bucket,
            dest_dir: dest_dir.to_string_lossy().into(),
            conflict: false,
            size,
        });
    }

    let existing_dir = folder.join(rules.existing_folders_name.trim());
    for (path, name) in folders {
        moves.push(PlannedMove {
            source: path.to_string_lossy().into(),
            file_name: name,
            is_dir: true,
            bucket: EXISTING_BUCKET.into(),
            dest_dir: existing_dir.to_string_lossy().into(),
            conflict: false,
            size: 0,
        });
    }

    // Name clashes: with what is already in the destination, or with an
    // earlier item in this plan. Windows names are case-insensitive.
    let mut claimed: HashSet<String> = HashSet::new();
    let mut conflicts = 0;
    for m in moves.iter_mut() {
        let target = Path::new(&m.dest_dir).join(&m.file_name);
        let key = target.to_string_lossy().to_lowercase();
        let exists = fs::symlink_metadata(&target).is_ok();
        if exists || claimed.contains(&key) {
            m.conflict = true;
            conflicts += 1;
        }
        claimed.insert(key);
    }

    // Bucket summaries, in display order.
    let mut buckets: Vec<BucketSummary> = rules
        .categories
        .iter()
        .filter(|c| c.enabled)
        .map(|c| BucketSummary {
            id: c.id.clone(),
            name: c.name.clone(),
            folder_name: c.folder_name.clone(),
            mascot: c.mascot.clone(),
            color: c.color.clone(),
            count: 0,
            bytes: 0,
        })
        .collect();
    let any_disabled = rules.categories.iter().any(|c| !c.enabled);
    if rules.unknown_mode == UnknownMode::MoveToOther
        || (any_disabled && rules.disabled_category_mode == UnknownMode::MoveToOther)
    {
        buckets.push(BucketSummary {
            id: OTHER_BUCKET.into(),
            name: rules.other_folder_name.clone(),
            folder_name: rules.other_folder_name.clone(),
            mascot: "cloud".into(),
            color: String::new(),
            count: 0,
            bytes: 0,
        });
    }
    if rules.subfolder_mode == SubfolderMode::MoveToExisting {
        buckets.push(BucketSummary {
            id: EXISTING_BUCKET.into(),
            name: rules.existing_folders_name.clone(),
            folder_name: rules.existing_folders_name.clone(),
            mascot: "nest".into(),
            color: String::new(),
            count: 0,
            bytes: 0,
        });
    }
    for m in &moves {
        if let Some(b) = buckets.iter_mut().find(|b| b.id == m.bucket) {
            b.count += 1;
            b.bytes += m.size;
        }
    }

    Ok(Plan {
        folder: folder.to_string_lossy().into(),
        moves,
        buckets,
        left_alone,
        conflicts,
    })
}

#[allow(clippy::too_many_arguments)]
fn collect(
    dir: &Path,
    rules: &SortRules,
    managed: &HashSet<String>,
    top_level: bool,
    files: &mut Vec<(PathBuf, String, u64)>,
    folders: &mut Vec<(PathBuf, String)>,
    left_alone: &mut Vec<LeftAlone>,
) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|e| format!("Can't read {}: {e}", dir.display()))?;
    let mut entries: Vec<_> = entries.filter_map(|e| e.ok()).collect();
    entries.sort_by_key(|e| e.file_name().to_string_lossy().to_lowercase());

    for entry in entries {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };

        if rules.skip_hidden && is_hidden(&name, &meta) {
            if top_level {
                left_alone.push(LeftAlone {
                    path: path.to_string_lossy().into(),
                    reason: t("Hidden or system file", "קובץ מוסתר או קובץ מערכת").into(),
                });
            }
            continue;
        }
        if is_link(&meta) {
            if top_level {
                left_alone.push(LeftAlone {
                    path: path.to_string_lossy().into(),
                    reason: t("Shortcut link", "קיצור דרך").into(),
                });
            }
            continue;
        }

        if meta.is_dir() {
            // Sorty's own folders are never touched, only at the top level
            // (a subfolder called "Images" deep inside is just a folder).
            if top_level && managed.contains(&name.trim().to_lowercase()) {
                continue;
            }
            match rules.subfolder_mode {
                SubfolderMode::MoveToExisting if top_level => folders.push((path, name)),
                SubfolderMode::SortInside => {
                    collect(&path, rules, managed, false, files, folders, left_alone)?
                }
                _ => {
                    if top_level {
                        left_alone.push(LeftAlone {
                            path: path.to_string_lossy().into(),
                            reason: "Folder".into(),
                        });
                    }
                }
            }
        } else if meta.is_file() {
            files.push((path, name, meta.len()));
        }
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Execute
// ---------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum ConflictChoice {
    Rename,
    Skip,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct MoveRecord {
    pub from: String,
    pub to: String,
    pub bucket: String,
    pub is_dir: bool,
    pub renamed: bool,
    /// Size and last-modified time (ms) of a file when it was moved, so Undo
    /// can tell if it was edited or replaced since. None for folders.
    #[serde(default)]
    pub size: Option<u64>,
    #[serde(default)]
    pub modified: Option<u64>,
    /// What Undo did with this item.
    #[serde(default)]
    pub undo: UndoState,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum UndoState {
    /// Not put back (yet).
    #[default]
    Pending,
    /// Back in its old spot.
    Restored,
    /// Moved, renamed or deleted after the clean: can't be put back.
    Missing,
    /// Edited or replaced after the clean: left where it is.
    Changed,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    pub path: String,
    pub reason: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RunReport {
    pub id: String,
    pub folder: String,
    pub finished_at: u64,
    pub scheduled: bool,
    pub moved: Vec<MoveRecord>,
    pub skipped: Vec<Problem>,
    pub errors: Vec<Problem>,
    /// Category folders this run had to create, removed again on undo if empty.
    pub created_dirs: Vec<String>,
    pub undone: bool,
}

/// Progress callback: (items done, total, record of the move just made).
pub type Progress<'a> = &'a mut dyn FnMut(usize, usize, &MoveRecord);

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// "photo.jpg" → "photo (1).jpg", "photo (2).jpg", … the first free name.
pub fn free_name(dir: &Path, name: &str, is_dir: bool) -> PathBuf {
    let p = Path::new(name);
    let (stem, ext) = if is_dir {
        (name.to_string(), None)
    } else {
        (
            p.file_stem()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| name.to_string()),
            p.extension().map(|e| e.to_string_lossy().to_string()),
        )
    };
    for n in 1.. {
        let candidate = match &ext {
            Some(e) => format!("{stem} ({n}).{e}"),
            None => format!("{stem} ({n})"),
        };
        let path = dir.join(candidate);
        if fs::symlink_metadata(&path).is_err() {
            return path;
        }
    }
    unreachable!()
}

/// Carry out `moves`. `decisions` maps a source path to the user's choice for
/// that clash; any clash without a decision uses `default_choice`.
pub fn execute(
    folder: &str,
    moves: &[PlannedMove],
    decisions: &HashMap<String, ConflictChoice>,
    default_choice: ConflictChoice,
    scheduled: bool,
    progress: Progress,
) -> RunReport {
    let mut report = RunReport {
        id: format!("run-{}", now_ms()),
        folder: folder.to_string(),
        finished_at: 0,
        scheduled,
        moved: Vec::new(),
        skipped: Vec::new(),
        errors: Vec::new(),
        created_dirs: Vec::new(),
        undone: false,
    };
    let total = moves.len();

    for (i, m) in moves.iter().enumerate() {
        let source = Path::new(&m.source);
        let dest_dir = Path::new(&m.dest_dir);

        if fs::symlink_metadata(source).is_err() {
            report.skipped.push(Problem {
                path: m.source.clone(),
                reason: t("It's no longer there", "הוא כבר לא שם").into(),
            });
            continue;
        }

        if !dest_dir.exists() {
            if let Err(e) = fs::create_dir_all(dest_dir) {
                report.errors.push(Problem {
                    path: m.source.clone(),
                    reason: if he() {
                        format!("לא הצלחנו ליצור את התיקייה {}: {e}", m.dest_dir)
                    } else {
                        format!("Couldn't create the {} folder: {e}", m.dest_dir)
                    },
                });
                continue;
            }
            report.created_dirs.push(m.dest_dir.clone());
        }

        let mut target = dest_dir.join(&m.file_name);
        let mut renamed = false;
        if fs::symlink_metadata(&target).is_ok() {
            match decisions.get(&m.source).copied().unwrap_or(default_choice) {
                ConflictChoice::Skip => {
                    report.skipped.push(Problem {
                        path: m.source.clone(),
                        reason: t(
                            "A file with this name was already there",
                            "כבר היה שם קובץ עם אותו שם",
                        )
                        .into(),
                    });
                    continue;
                }
                ConflictChoice::Rename => {
                    target = free_name(dest_dir, &m.file_name, m.is_dir);
                    renamed = true;
                }
            }
        }

        match fs::rename(source, &target) {
            Ok(()) => {
                let print = fingerprint(&target);
                let record = MoveRecord {
                    from: m.source.clone(),
                    to: target.to_string_lossy().into(),
                    bucket: m.bucket.clone(),
                    is_dir: m.is_dir,
                    renamed,
                    size: print.map(|p| p.0),
                    modified: print.map(|p| p.1),
                    undo: UndoState::Pending,
                };
                progress(i + 1, total, &record);
                report.moved.push(record);
            }
            Err(e) => report.errors.push(Problem {
                path: m.source.clone(),
                reason: friendly_io_error(&e),
            }),
        }
    }

    report.finished_at = now_ms();
    report
}

pub fn friendly_io_error(e: &std::io::Error) -> String {
    match e.raw_os_error() {
        Some(32) | Some(33) => t("It's open in another app", "הוא פתוח באפליקציה אחרת").into(),
        Some(5) => t(
            "Windows didn't allow this move (access denied)",
            "‏Windows לא אישרה את ההעברה (אין הרשאה)",
        )
        .into(),
        _ => e.to_string(),
    }
}

// ---------------------------------------------------------------------------
// Undo
// ---------------------------------------------------------------------------

/// Size and last-modified time (ms) of a file. None for folders and links.
fn fingerprint(p: &Path) -> Option<(u64, u64)> {
    let m = fs::symlink_metadata(p).ok()?;
    if !m.is_file() {
        return None;
    }
    let modified = m
        .modified()
        .ok()?
        .duration_since(UNIX_EPOCH)
        .ok()?
        .as_millis() as u64;
    Some((m.len(), modified))
}

/// Something Undo can't do for one item, and why.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UndoIssue {
    pub path: String,
    pub reason: String,
    /// The user can fix it (close the app using it, move a file out of the
    /// way) and try again. Otherwise the item stays where it is for good.
    pub fixable: bool,
}

/// What Undo would do right now, without touching anything.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UndoCheck {
    /// Items that can go back.
    pub ready: usize,
    pub issues: Vec<UndoIssue>,
    /// Set when nothing can be undone at all (e.g. the folder is gone).
    pub blocked: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct UndoReport {
    pub restored: usize,
    pub issues: Vec<UndoIssue>,
    /// Extra things worth knowing, like a category folder that was kept.
    pub notes: Vec<String>,
    /// True when nothing is left to try again.
    pub finished: bool,
    /// Items of this clean that can never go back (changed or gone), counting
    /// earlier tries too.
    pub left_behind: usize,
}

enum Verdict {
    Ready,
    AlreadyBack,
    Missing,
    Changed(&'static str),
    Blocked(&'static str),
}

/// Look at one moved item as it is on disk now.
fn judge(rec: &MoveRecord) -> Verdict {
    let to = Path::new(&rec.to);
    let from = Path::new(&rec.from);
    let same_as_moved = |p: &Path| match fs::symlink_metadata(p) {
        Err(_) => false,
        Ok(m) if m.is_dir() != rec.is_dir || m.file_type().is_symlink() => false,
        Ok(_) => match (rec.size, rec.modified) {
            (Some(size), Some(modified)) => fingerprint(p) == Some((size, modified)),
            _ => true, // folders, or a clean from an older version of Sorty
        },
    };
    if fs::symlink_metadata(to).is_err() {
        // Maybe the user already put it back by hand.
        return if same_as_moved(from) {
            Verdict::AlreadyBack
        } else {
            Verdict::Missing
        };
    }
    if !same_as_moved(to) {
        return Verdict::Changed(if rec.is_dir {
            t("Something else is in its place now", "משהו אחר נמצא עכשיו במקומו")
        } else {
            t(
                "It was edited or replaced after the clean",
                "הוא נערך או הוחלף אחרי הסידור",
            )
        });
    }
    if fs::symlink_metadata(from).is_ok() {
        return Verdict::Blocked(t(
            "Something new with the same name is in its old spot. Move or rename that, then try again",
            "במקום הישן שלו יש עכשיו משהו חדש עם אותו שם. העבירו אותו או שנו את שמו, ואז נסו שוב",
        ));
    }
    Verdict::Ready
}

fn folder_gone(report: &RunReport) -> Option<String> {
    (!Path::new(&report.folder).is_dir()).then(|| {
        let name = Path::new(&report.folder).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or(report.folder.clone());
        if he() {
            format!("התיקייה \"{name}\" כבר לא שם (שמה שונה, היא הועברה או נמחקה), ולכן אי אפשר לבטל את הסידור הזה.")
        } else {
            format!("The folder \"{name}\" isn't there anymore (it was renamed, moved or deleted), so this clean can't be undone.")
        }
    })
}

fn missing_reason() -> &'static str {
    t(
        "It was moved, renamed or deleted after the clean",
        "הוא הועבר, שמו שונה או שהוא נמחק אחרי הסידור",
    )
}

/// What Undo would do, without changing anything.
pub fn check_undo(report: &RunReport) -> UndoCheck {
    let mut check = UndoCheck {
        ready: 0,
        issues: Vec::new(),
        blocked: folder_gone(report),
    };
    if check.blocked.is_some() {
        return check;
    }
    for rec in report.moved.iter().filter(|r| r.undo == UndoState::Pending) {
        match judge(rec) {
            Verdict::Ready | Verdict::AlreadyBack => check.ready += 1,
            Verdict::Missing => check.issues.push(UndoIssue {
                path: rec.to.clone(),
                reason: missing_reason().into(),
                fixable: false,
            }),
            Verdict::Changed(r) => check.issues.push(UndoIssue {
                path: rec.to.clone(),
                reason: r.into(),
                fixable: false,
            }),
            Verdict::Blocked(r) => check.issues.push(UndoIssue {
                path: rec.from.clone(),
                reason: r.into(),
                fixable: true,
            }),
        }
    }
    if check.ready == 0 && check.issues.is_empty() {
        check.blocked = Some(
            t(
                "Everything from this clean was already put back.",
                "כל מה שהסידור הזה העביר כבר חזר למקומו.",
            )
            .into(),
        );
    }
    check
}

/// Put back what can safely go back, newest move first, and record the
/// result on each item. Never overwrites, never deletes a file.
pub fn undo(report: &mut RunReport) -> Result<UndoReport, String> {
    if let Some(msg) = folder_gone(report) {
        return Err(msg);
    }
    let mut out = UndoReport {
        restored: 0,
        issues: Vec::new(),
        notes: Vec::new(),
        finished: false,
        left_behind: 0,
    };
    for rec in report
        .moved
        .iter_mut()
        .rev()
        .filter(|r| r.undo == UndoState::Pending)
    {
        match judge(rec) {
            Verdict::AlreadyBack => {
                rec.undo = UndoState::Restored;
                out.restored += 1;
            }
            Verdict::Missing => {
                rec.undo = UndoState::Missing;
                out.issues.push(UndoIssue {
                    path: rec.to.clone(),
                    reason: missing_reason().into(),
                    fixable: false,
                });
            }
            Verdict::Changed(r) => {
                rec.undo = UndoState::Changed;
                out.issues.push(UndoIssue {
                    path: rec.to.clone(),
                    reason: r.into(),
                    fixable: false,
                });
            }
            Verdict::Blocked(r) => out.issues.push(UndoIssue {
                path: rec.from.clone(),
                reason: r.into(),
                fixable: true,
            }),
            Verdict::Ready => {
                let from = Path::new(&rec.from);
                if let Some(parent) = from.parent() {
                    let _ = fs::create_dir_all(parent);
                }
                match fs::rename(&rec.to, from) {
                    Ok(()) => {
                        rec.undo = UndoState::Restored;
                        out.restored += 1;
                    }
                    Err(e) => out.issues.push(UndoIssue {
                        path: rec.to.clone(),
                        reason: friendly_io_error(&e),
                        fixable: true,
                    }),
                }
            }
        }
    }
    // Remove the category folders this clean made, but only if they're empty:
    // anything the user put there since stays.
    for dir in report.created_dirs.iter().rev() {
        let path = Path::new(dir);
        if path.is_dir() && fs::remove_dir(path).is_err() {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            out.notes.push(if he() {
                format!("התיקייה \"{name}\" נשארה, כי יש בה עכשיו דברים אחרים.")
            } else {
                format!("Kept the \"{name}\" folder because other things are in it now.")
            });
        }
    }
    out.finished = report.moved.iter().all(|r| r.undo != UndoState::Pending);
    out.left_behind = report
        .moved
        .iter()
        .filter(|r| matches!(r.undo, UndoState::Missing | UndoState::Changed))
        .count();
    report.undone = out.finished;
    Ok(out)
}

/// A folder path in a form that can be compared: lower case, backslashes,
/// no trailing slash.
fn folder_key(f: &str) -> String {
    f.replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

/// True if one folder is the same as, inside, or around the other.
fn overlaps(a: &str, b: &str) -> bool {
    a == b || a.starts_with(&format!("{b}\\")) || b.starts_with(&format!("{a}\\"))
}

/// Which cleans in the history (newest first) can be undone: only the newest
/// clean of each folder, manual or scheduled. A newer clean of the same folder
/// (or of a folder inside it, or around it) locks the older ones, even if that
/// newer clean was undone. A partly undone clean can be tried again.
pub fn undoable_ids(history: &[RunReport]) -> std::collections::HashSet<String> {
    let mut newer: Vec<String> = Vec::new();
    let mut out = std::collections::HashSet::new();
    for run in history {
        let key = folder_key(&run.folder);
        let locked = newer.iter().any(|n| overlaps(n, &key));
        if !locked && !run.undone && run.moved.iter().any(|m| m.undo == UndoState::Pending) {
            out.insert(run.id.clone());
        }
        newer.push(key);
    }
    out
}
// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// Test folders live under target/, because the system temp folder is
    /// inside AppData, which Sorty refuses to clean.
    fn tmp() -> tempfile::TempDir {
        let base = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-tmp");
        fs::create_dir_all(&base).unwrap();
        tempfile::tempdir_in(base).unwrap()
    }

    fn touch(dir: &Path, rel: &str) {
        let p = dir.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, rel.as_bytes()).unwrap();
    }

    fn run(dir: &Path, rules: &SortRules, choice: ConflictChoice) -> RunReport {
        let p = plan(dir, rules).unwrap();
        execute(
            &p.folder,
            &p.moves,
            &HashMap::new(),
            choice,
            false,
            &mut |_, _, _| {},
        )
    }

    #[test]
    fn sorts_files_into_category_folders() {
        let t = tmp();
        let d = t.path();
        for f in [
            "a.JPG", "b.pdf", "c.docx", "d.mp4", "e.mp3", "f.zip", "g.exe", "h.py", "i.xyz",
            "noext",
        ] {
            touch(d, f);
        }
        let r = run(d, &SortRules::default(), ConflictChoice::Rename);
        assert_eq!(r.moved.len(), 10);
        assert!(r.errors.is_empty());
        for f in [
            "Images/a.JPG",
            "PDFs/b.pdf",
            "Documents/c.docx",
            "Videos/d.mp4",
            "Audio/e.mp3",
            "Archives/f.zip",
            "Installers/g.exe",
            "Code/h.py",
            "Other/i.xyz",
            "Other/noext",
        ] {
            assert!(d.join(f).exists(), "{f} missing");
        }
    }

    #[test]
    fn subfolders_go_to_existing_folders_and_sorty_folders_stay() {
        let t = tmp();
        let d = t.path();
        touch(d, "Project/notes.txt");
        touch(d, "Images/old.png");
        let r = run(d, &SortRules::default(), ConflictChoice::Rename);
        assert_eq!(r.moved.len(), 1);
        assert!(d.join("Existing Folders/Project/notes.txt").exists());
        assert!(d.join("Images/old.png").exists());
    }

    #[test]
    fn sort_inside_subfolders() {
        let t = tmp();
        let d = t.path();
        touch(d, "Trip/pic.png");
        touch(d, "Trip/deep/song.mp3");
        let rules = SortRules {
            subfolder_mode: SubfolderMode::SortInside,
            ..Default::default()
        };
        let r = run(d, &rules, ConflictChoice::Rename);
        assert_eq!(r.moved.len(), 2);
        assert!(d.join("Images/pic.png").exists());
        assert!(d.join("Audio/song.mp3").exists());
    }

    #[test]
    fn clashes_rename_or_skip() {
        let t = tmp();
        let d = t.path();
        touch(d, "Images/photo.jpg");
        touch(d, "photo.jpg");
        let p = plan(d, &SortRules::default()).unwrap();
        assert_eq!(p.conflicts, 1);

        let r = run(d, &SortRules::default(), ConflictChoice::Skip);
        assert_eq!(r.skipped.len(), 1);
        assert!(d.join("photo.jpg").exists());

        let r = run(d, &SortRules::default(), ConflictChoice::Rename);
        assert!(r.moved[0].renamed);
        assert!(d.join("Images/photo (1).jpg").exists());
    }

    #[test]
    fn same_name_twice_in_one_run_is_a_clash() {
        let t = tmp();
        let d = t.path();
        touch(d, "A/x.png");
        touch(d, "B/x.png");
        let rules = SortRules {
            subfolder_mode: SubfolderMode::SortInside,
            ..Default::default()
        };
        let p = plan(d, &rules).unwrap();
        assert_eq!(p.conflicts, 1);
        let r = run(d, &rules, ConflictChoice::Rename);
        assert_eq!(r.moved.len(), 2);
        assert!(d.join("Images/x.png").exists());
        assert!(d.join("Images/x (1).png").exists());
    }

    #[test]
    fn leaves_downloads_in_progress_and_unknown_when_asked() {
        let t = tmp();
        let d = t.path();
        touch(d, "movie.mp4.crdownload");
        touch(d, "thing.xyz");
        let rules = SortRules {
            unknown_mode: UnknownMode::Leave,
            ..Default::default()
        };
        let r = run(d, &rules, ConflictChoice::Rename);
        assert!(r.moved.is_empty());
        assert!(d.join("movie.mp4.crdownload").exists());
        assert!(d.join("thing.xyz").exists());
    }

    #[test]
    fn undo_puts_everything_back_and_removes_new_folders() {
        let t = tmp();
        let d = t.path();
        touch(d, "a.png");
        touch(d, "b.pdf");
        touch(d, "Stuff/c.txt");
        let mut r = run(d, &SortRules::default(), ConflictChoice::Rename);
        assert_eq!(r.moved.len(), 3);
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 3);
        assert!(u.issues.is_empty());
        assert!(u.finished && r.undone);
        assert!(d.join("a.png").exists());
        assert!(d.join("b.pdf").exists());
        assert!(d.join("Stuff/c.txt").exists());
        assert!(!d.join("Images").exists());
        assert!(!d.join("Existing Folders").exists());
    }

    #[test]
    fn refuses_system_folders() {
        assert!(protected_reason(Path::new("C:\\")).is_some());
        if let Some(home) = std::env::var_os("USERPROFILE") {
            assert!(protected_reason(Path::new(&home)).is_some());
        }
        if let Some(win) = std::env::var_os("SystemRoot") {
            assert!(protected_reason(&Path::new(&win).join("System32")).is_some());
        }
        let t = tmp();
        assert!(protected_reason(t.path()).is_none());
    }

    #[test]
    fn rejects_unsafe_or_duplicate_folder_names() {
        for bad in [
            "", "  ", "..", "a\\b", "x/y", "C:", "CON", "com1", "what?", "dot.",
        ] {
            let mut rules = SortRules::default();
            rules.categories[0].folder_name = bad.into();
            assert!(
                validate_rules(&rules).is_err(),
                "{bad:?} should be rejected"
            );
        }
        let mut rules = SortRules::default();
        rules.categories[1].folder_name = "images".into();
        assert!(validate_rules(&rules).is_err());
        assert!(validate_rules(&SortRules::default()).is_ok());
        let mut ok = SortRules::default();
        ok.categories[0].folder_name = "My Photos (2026)".into();
        assert!(validate_rules(&ok).is_ok());
    }

    #[test]
    fn disabled_category_files_go_to_other() {
        let t = tmp();
        let d = t.path();
        touch(d, "a.png");
        let mut rules = SortRules::default();
        rules.categories[0].enabled = false;
        run(d, &rules, ConflictChoice::Rename);
        assert!(d.join("Other/a.png").exists());
    }

    #[test]
    fn disabled_category_files_can_stay_put() {
        let t = tmp();
        let d = t.path();
        touch(d, "a.png");
        touch(d, "b.xyz");
        let mut rules = SortRules {
            disabled_category_mode: UnknownMode::Leave,
            ..Default::default()
        };
        rules.categories[0].enabled = false;
        let p = plan(d, &rules).unwrap();
        assert!(
            p.left_alone
                .iter()
                .any(|l| l.reason == "Its category is turned off")
        );
        run(d, &rules, ConflictChoice::Rename);
        assert!(d.join("a.png").exists());
        assert!(d.join("Other/b.xyz").exists());
    }

    fn fake_run(id: &str, folder: &str, scheduled: bool, undone: bool) -> RunReport {
        RunReport {
            id: id.into(),
            folder: folder.into(),
            finished_at: 0,
            scheduled,
            moved: vec![MoveRecord {
                from: "a".into(),
                to: "b".into(),
                bucket: "images".into(),
                is_dir: false,
                renamed: false,
                size: None,
                modified: None,
                undo: if undone {
                    UndoState::Restored
                } else {
                    UndoState::Pending
                },
            }],
            skipped: vec![],
            errors: vec![],
            created_dirs: vec![],
            undone,
        }
    }

    fn sorted_ids(history: &[RunReport]) -> Vec<String> {
        let mut ids: Vec<_> = undoable_ids(history).into_iter().collect();
        ids.sort();
        ids
    }

    #[test]
    fn undo_only_the_newest_clean_of_each_folder() {
        // Newest first. Manual and scheduled count the same.
        let history = vec![
            fake_run("s3", "C:\\Downloads", true, false),
            fake_run("m2", "C:\\Desktop", false, false),
            fake_run("s2", "C:\\Desktop", true, false), // Desktop: m2 is newer
            fake_run("m1", "c:\\downloads\\", false, false), // Downloads: s3 is newer
            fake_run("s1", "D:\\Photos", true, false),
        ];
        assert_eq!(sorted_ids(&history), vec!["m2", "s1", "s3"]);
    }

    #[test]
    fn manual_clean_then_scheduled_clean_of_same_folder() {
        let history = vec![
            fake_run("sched", "C:\\A", true, false),
            fake_run("mine", "C:\\A", false, false),
        ];
        assert_eq!(sorted_ids(&history), vec!["sched"]);
    }

    #[test]
    fn folders_inside_each_other_count_as_the_same_folder() {
        let history = vec![
            fake_run("inner", "C:\\A\\Images", false, false),
            fake_run("outer", "C:\\A", false, false),
            fake_run("other", "C:\\AB", false, false), // only shares the start of the name
        ];
        assert_eq!(sorted_ids(&history), vec!["inner", "other"]);
    }

    #[test]
    fn undone_newest_keeps_older_ones_locked() {
        let history = vec![
            fake_run("s2", "C:\\Downloads", true, true),
            fake_run("s1", "C:\\Downloads", true, false),
        ];
        assert!(undoable_ids(&history).is_empty());
    }

    // ---- Undo after the user changed things on disk ----

    fn one_clean(d: &Path, files: &[&str]) -> RunReport {
        for f in files {
            touch(d, f);
        }
        run(d, &SortRules::default(), ConflictChoice::Rename)
    }

    #[test]
    fn undo_skips_a_file_deleted_or_moved_after_the_clean() {
        let t = tmp();
        let d = t.path();
        let mut r = one_clean(d, &["a.png", "b.png"]);
        fs::remove_file(d.join("Images/a.png")).unwrap();
        let check = check_undo(&r);
        assert_eq!(check.ready, 1);
        assert_eq!(check.issues.len(), 1);
        assert!(!check.issues[0].fixable);
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 1);
        assert!(d.join("b.png").exists());
        assert!(!d.join("a.png").exists());
        // Nothing left to try again.
        assert!(u.finished && r.undone);
    }

    #[test]
    fn undo_leaves_an_edited_or_replaced_file_where_it_is() {
        let t = tmp();
        let d = t.path();
        let mut r = one_clean(d, &["report.pdf"]);
        fs::write(
            d.join("PDFs/report.pdf"),
            b"edited after the clean, now longer",
        )
        .unwrap();
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 0);
        assert_eq!(r.moved[0].undo, UndoState::Changed);
        assert!(d.join("PDFs/report.pdf").exists());
        assert!(!d.join("report.pdf").exists());
        // The PDFs folder still has the file, so it's kept and the user is told.
        assert_eq!(u.notes.len(), 1);
    }

    #[test]
    fn undo_never_overwrites_a_new_file_in_the_old_spot_and_can_try_again() {
        let t = tmp();
        let d = t.path();
        let mut r = one_clean(d, &["song.mp3"]);
        fs::write(d.join("song.mp3"), b"a different song").unwrap();
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 0);
        assert!(u.issues[0].fixable);
        assert!(!u.finished && !r.undone);
        assert_eq!(fs::read(d.join("song.mp3")).unwrap(), b"a different song");
        // Still the newest clean of the folder, so it can be tried again.
        assert_eq!(undoable_ids(&[r.clone()]).len(), 1);
        // The user moves the new file away and tries again.
        fs::rename(d.join("song.mp3"), d.join("other.mp3")).unwrap();
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 1);
        assert!(u.finished && r.undone);
        assert_eq!(fs::read(d.join("song.mp3")).unwrap(), b"song.mp3");
    }

    #[test]
    fn undo_counts_a_file_the_user_already_put_back() {
        let t = tmp();
        let d = t.path();
        let mut r = one_clean(d, &["a.png"]);
        fs::rename(d.join("Images/a.png"), d.join("a.png")).unwrap();
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 1);
        assert!(u.issues.is_empty() && r.undone);
    }

    #[test]
    fn undo_keeps_category_folders_that_got_new_files() {
        let t = tmp();
        let d = t.path();
        let mut r = one_clean(d, &["a.png"]);
        touch(d, "Images/new-photo.png");
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 1);
        assert!(d.join("Images/new-photo.png").exists());
        assert_eq!(u.notes.len(), 1);
    }

    #[test]
    fn undo_refuses_when_the_folder_is_gone() {
        let t = tmp();
        let d = t.path().join("Gone");
        fs::create_dir_all(&d).unwrap();
        let mut r = one_clean(&d, &["a.png"]);
        fs::rename(&d, t.path().join("Renamed")).unwrap();
        assert!(check_undo(&r).blocked.is_some());
        assert!(undo(&mut r).is_err());
        // Nothing was recreated.
        assert!(!d.exists());
    }

    #[test]
    fn undo_puts_back_a_moved_subfolder_with_new_files_inside() {
        let t = tmp();
        let d = t.path();
        let mut r = one_clean(d, &["Project/notes.txt"]);
        touch(d, "Existing Folders/Project/added-later.txt");
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 1);
        assert!(d.join("Project/added-later.txt").exists());
    }

    #[cfg(windows)]
    #[test]
    fn undo_waits_for_a_file_that_is_open_in_another_app() {
        use std::os::windows::fs::OpenOptionsExt;
        let t = tmp();
        let d = t.path();
        let mut r = one_clean(d, &["movie.mp4"]);
        // Open it the way a video player might: no sharing at all.
        let lock = fs::OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(d.join("Videos/movie.mp4"))
            .unwrap();
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 0);
        assert!(u.issues[0].fixable);
        assert!(!r.undone);
        drop(lock);
        let u = undo(&mut r).unwrap();
        assert_eq!(u.restored, 1);
        assert!(r.undone && d.join("movie.mp4").exists());
    }
}
