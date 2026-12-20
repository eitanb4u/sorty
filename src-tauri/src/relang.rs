//! Switching Sorty's own folder names to the language Windows uses.
//!
//! Sorty names its folders in the app's language (Images or תמונות). When the
//! Windows language changes, folders that still have Sorty's default name are
//! renamed to the new language, in every folder Sorty has cleaned. A name the
//! user chose is never touched. If the new folder is already there, the old
//! one's contents move into it, and a name that is taken gets " (1)". The
//! history is updated so Undo still finds every file.
//!
//! Nothing on disk changes until the user agrees on a one-time screen.

use crate::engine::{
    self, EXISTING_BUCKET, OTHER_BUCKET, Problem, RunReport, SortRules, default_name, free_name,
};
use crate::i18n::{Lang, he, t};
use crate::store::Settings;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

/// One folder on disk that will get the new name.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FolderRename {
    /// The folder Sorty cleaned, e.g. C:\Users\me\Downloads.
    pub folder: String,
    /// The current name inside it, e.g. Images.
    pub from: String,
    /// The new name, e.g. תמונות.
    pub to: String,
    /// The new folder is already there: the contents move into it.
    pub merge: bool,
}

/// What switching the folder names would do.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SwitchPlan {
    pub from: Lang,
    pub to: Lang,
    pub renames: Vec<FolderRename>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SwitchResult {
    /// Folders renamed or merged.
    pub done: usize,
    /// Folders or items that stayed with their old name, and why.
    pub failed: Vec<Problem>,
}

/// The rules with Sorty's default names moved to `to`, and the folder names
/// that change (old, new). Names the user changed stay. A new name that
/// another category already uses is skipped so the rules stay valid.
pub fn switch_rules(rules: &SortRules, from: Lang, to: Lang) -> (SortRules, Vec<(String, String)>) {
    let is = |id: &str, name: &str| default_name(id, from).is_some_and(|d| d.eq_ignore_ascii_case(name.trim()));
    let new_name = |id: &str| default_name(id, to).unwrap_or_default().to_string();

    // Proposed folder name for every entry: (id, old folder, new folder).
    let mut entries: Vec<(String, String, String)> = rules
        .categories
        .iter()
        .map(|c| {
            let next = if is(&c.id, &c.folder_name) { new_name(&c.id) } else { c.folder_name.clone() };
            (c.id.clone(), c.folder_name.clone(), next)
        })
        .collect();
    for (id, name) in [
        (OTHER_BUCKET, &rules.other_folder_name),
        (EXISTING_BUCKET, &rules.existing_folders_name),
    ] {
        let next = if is(id, name) { new_name(id) } else { name.clone() };
        entries.push((id.to_string(), name.clone(), next));
    }
    // Undo any change whose new name clashes with another entry's name.
    loop {
        let clash = (0..entries.len()).find(|&i| {
            let (_, old, new) = &entries[i];
            old != new
                && entries
                    .iter()
                    .enumerate()
                    .any(|(j, e)| j != i && e.2.trim().eq_ignore_ascii_case(new.trim()))
        });
        match clash {
            Some(i) => entries[i].2 = entries[i].1.clone(),
            None => break,
        }
    }

    let mut out = rules.clone();
    let folder_of = |id: &str| entries.iter().find(|e| e.0 == id).map(|e| e.2.clone()).unwrap_or_default();
    for c in out.categories.iter_mut() {
        if is(&c.id, &c.name) {
            c.name = new_name(&c.id);
        }
        c.folder_name = folder_of(&c.id);
    }
    out.other_folder_name = folder_of(OTHER_BUCKET);
    out.existing_folders_name = folder_of(EXISTING_BUCKET);
    let changes = entries
        .into_iter()
        .filter(|(_, old, new)| !old.trim().eq_ignore_ascii_case(new.trim()))
        .map(|(_, old, new)| (old.trim().to_string(), new.trim().to_string()))
        .collect();
    (out, changes)
}

/// Every folder Sorty has cleaned or will clean, once each.
pub fn known_folders(settings: &Settings, history: &[RunReport]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let candidates = settings
        .last_folder
        .iter()
        .cloned()
        .chain(settings.schedules.iter().map(|s| s.folder.clone()))
        .chain(history.iter().map(|r| r.folder.clone()));
    for f in candidates {
        let f = f.trim_end_matches(['\\', '/']).to_string();
        if f.is_empty() || out.iter().any(|o| o.eq_ignore_ascii_case(&f)) {
            continue;
        }
        if Path::new(&f).is_dir() && engine::protected_reason(Path::new(&f)).is_none() {
            out.push(f);
        }
    }
    out
}

fn is_real_dir(p: &Path) -> bool {
    fs::symlink_metadata(p).is_ok_and(|m| m.is_dir())
}

/// What switching from `settings.folders_lang` to `to` would do on disk.
pub fn plan(settings: &Settings, history: &[RunReport], to: Lang) -> SwitchPlan {
    let from = settings.folders_lang;
    let (_, changes) = switch_rules(&settings.rules, from, to);
    let mut renames = Vec::new();
    for folder in known_folders(settings, history) {
        for (old, new) in &changes {
            let src = Path::new(&folder).join(old);
            if is_real_dir(&src) {
                renames.push(FolderRename {
                    folder: folder.clone(),
                    from: old.clone(),
                    to: new.clone(),
                    merge: Path::new(&folder).join(new).exists(),
                });
            }
        }
    }
    SwitchPlan { from, to, renames }
}

/// Where paths went: (old path, new path). A folder entry covers everything inside it.
type PathMap = Vec<(String, String)>;

/// `path` rewritten by the first mapping that covers it.
fn remap(path: &str, maps: &PathMap) -> Option<String> {
    for (old, new) in maps {
        let ob = old.as_bytes();
        if path.len() < old.len() || !path.is_char_boundary(old.len()) {
            continue;
        }
        if !path.as_bytes()[..ob.len()].eq_ignore_ascii_case(ob) {
            continue;
        }
        let rest = &path[old.len()..];
        if rest.is_empty() || rest.starts_with(['\\', '/']) {
            return Some(format!("{new}{rest}"));
        }
    }
    None
}

/// Rename (or merge) the folders, switch the rules, and fix the history so
/// Undo still finds everything. Folders that fail keep their old name.
pub fn apply(settings: &mut Settings, history: &mut [RunReport], to: Lang) -> SwitchResult {
    let switch = plan(settings, history, to);
    let mut result = SwitchResult::default();
    // Whole folders renamed, and single items moved during a merge.
    let mut moved: PathMap = Vec::new();
    // Old folders that were merged away (or partly): not "created" anymore.
    let mut merged_from: Vec<String> = Vec::new();

    for r in &switch.renames {
        let src = Path::new(&r.folder).join(&r.from);
        let dst = Path::new(&r.folder).join(&r.to);
        let src_s = src.to_string_lossy().to_string();
        if !is_real_dir(&src) {
            continue;
        }
        if !dst.exists() {
            match fs::rename(&src, &dst) {
                Ok(()) => {
                    moved.push((src_s, dst.to_string_lossy().to_string()));
                    result.done += 1;
                }
                Err(e) => result.failed.push(Problem { path: src_s, reason: engine::friendly_io_error(&e) }),
            }
            continue;
        }
        if !dst.is_dir() {
            result.failed.push(Problem {
                path: src_s,
                reason: if he() {
                    format!("יש כבר קובץ בשם \"{}\" באותו מקום", r.to)
                } else {
                    format!("A file named \"{}\" is already in the way", r.to)
                },
            });
            continue;
        }
        // Merge: move each item in, keeping both when a name is taken.
        let entries = match fs::read_dir(&src) {
            Ok(e) => e,
            Err(e) => {
                result.failed.push(Problem { path: src_s, reason: engine::friendly_io_error(&e) });
                continue;
            }
        };
        let mut all_ok = true;
        for entry in entries.flatten() {
            let item = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
            let mut target: PathBuf = dst.join(&name);
            if fs::symlink_metadata(&target).is_ok() {
                target = free_name(&dst, &name, is_dir);
            }
            match fs::rename(&item, &target) {
                Ok(()) => moved.push((item.to_string_lossy().to_string(), target.to_string_lossy().to_string())),
                Err(e) => {
                    all_ok = false;
                    result.failed.push(Problem {
                        path: item.to_string_lossy().to_string(),
                        reason: engine::friendly_io_error(&e),
                    });
                }
            }
        }
        merged_from.push(src_s);
        if all_ok {
            // Only removes it if it's empty.
            let _ = fs::remove_dir(&src);
            result.done += 1;
        }
    }

    // Undo needs to find every file where it is now.
    for run in history.iter_mut() {
        for rec in run.moved.iter_mut() {
            if let Some(p) = remap(&rec.to, &moved) {
                rec.to = p;
            }
        }
        run.created_dirs.retain(|d| !merged_from.iter().any(|m| m.eq_ignore_ascii_case(d)));
        for d in run.created_dirs.iter_mut() {
            if let Some(p) = remap(d, &moved) {
                *d = p;
            }
        }
    }

    let (rules, _) = switch_rules(&settings.rules, switch.from, to);
    settings.rules = rules;
    settings.folders_lang = to;
    result
}

/// A one-line summary for the screen.
pub fn summary(r: &SwitchResult) -> String {
    match (r.done, r.failed.len()) {
        (_, 0) => t("All set.", "הכול מוכן.").into(),
        (_, n) if he() => format!("{n} פריטים נשארו עם השם הישן. ‏Sorty לא תעביר אותם."),
        (_, n) => format!("{n} item{} kept the old name. Sorty won't move {}.", if n == 1 { "" } else { "s" }, if n == 1 { "it" } else { "them" }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::{ConflictChoice, MoveRecord, UndoState};
    use std::collections::HashMap;

    /// Under target/, because the system temp folder is inside AppData,
    /// which Sorty refuses to clean.
    fn tmp() -> tempfile::TempDir {
        let base = Path::new(env!("CARGO_MANIFEST_DIR")).join("target").join("test-tmp");
        fs::create_dir_all(&base).unwrap();
        tempfile::tempdir_in(base).unwrap()
    }

    fn touch(dir: &Path, rel: &str) {
        let p = dir.join(rel);
        fs::create_dir_all(p.parent().unwrap()).unwrap();
        fs::write(p, rel.as_bytes()).unwrap();
    }

    fn settings_for(folder: &Path) -> Settings {
        Settings {
            rules: SortRules::for_lang(Lang::En),
            last_folder: Some(folder.to_string_lossy().to_string()),
            folders_lang: Lang::En,
            ..Settings::default()
        }
    }

    #[test]
    fn rules_switch_only_default_names() {
        let mut rules = SortRules::for_lang(Lang::En);
        rules.categories[0].name = "Photos".into(); // images: renamed by the user
        rules.categories[0].folder_name = "Photos".into();
        rules.categories[1].name = "My PDFs".into(); // pdfs: label changed, folder still default
        rules.other_folder_name = "Misc".into();
        let (he_rules, changes) = switch_rules(&rules, Lang::En, Lang::He);
        assert_eq!(he_rules.categories[0].folder_name, "Photos");
        assert_eq!(he_rules.categories[1].name, "My PDFs");
        assert_eq!(he_rules.categories[1].folder_name, "PDF");
        assert_eq!(he_rules.categories[2].name, "מסמכים");
        assert_eq!(he_rules.other_folder_name, "Misc");
        assert_eq!(he_rules.existing_folders_name, "תיקיות קיימות");
        assert!(changes.contains(&("Documents".into(), "מסמכים".into())));
        assert!(!changes.iter().any(|c| c.0 == "Photos" || c.0 == "Misc"));
        assert!(engine::validate_rules(&he_rules).is_ok());

        // And back again.
        let (en_rules, _) = switch_rules(&he_rules, Lang::He, Lang::En);
        assert_eq!(en_rules.categories[1].folder_name, "PDFs");
        assert_eq!(en_rules.categories[2].name, "Documents");
        assert_eq!(en_rules.existing_folders_name, "Existing Folders");
    }

    #[test]
    fn a_taken_name_is_not_used_twice() {
        let mut rules = SortRules::for_lang(Lang::En);
        // The user made their own category that already uses "קוד".
        let mut mine = rules.categories[0].clone();
        mine.id = "custom-1".into();
        mine.name = "קוד".into();
        mine.folder_name = "קוד".into();
        mine.extensions = vec!["xyz".into()];
        rules.categories.push(mine);
        let (he_rules, changes) = switch_rules(&rules, Lang::En, Lang::He);
        let code = he_rules.categories.iter().find(|c| c.id == "code").unwrap();
        assert_eq!(code.folder_name, "Code");
        assert!(!changes.iter().any(|c| c.0 == "Code"));
        assert!(engine::validate_rules(&he_rules).is_ok());
    }

    #[test]
    fn renames_merges_and_keeps_undo_working() {
        let tmp = tmp();
        let d = tmp.path();
        touch(d, "photo.jpg");
        touch(d, "report.pdf");
        touch(d, "song.mp3");

        let mut settings = settings_for(d);
        let rules = settings.rules.clone();
        let p = engine::plan(d, &rules).unwrap();
        let report = engine::execute(&p.folder, &p.moves, &HashMap::new(), ConflictChoice::Rename, false, &mut |_, _, _| {});
        assert!(d.join("Images/photo.jpg").exists());
        let mut history = vec![report];

        // A Hebrew "PDF" folder is already there, with a file of the same name.
        touch(d, "PDF/report.pdf");
        // Something else the user owns stays as it is.
        touch(d, "Projects/x.txt");

        let switch = plan(&settings, &history, Lang::He);
        let froms: Vec<&str> = switch.renames.iter().map(|r| r.from.as_str()).collect();
        assert!(froms.contains(&"Images") && froms.contains(&"PDFs") && froms.contains(&"Audio"));
        assert!(switch.renames.iter().find(|r| r.from == "PDFs").unwrap().merge);

        let result = apply(&mut settings, &mut history, Lang::He);
        assert!(result.failed.is_empty(), "{:?}", result.failed);
        assert!(d.join("תמונות/photo.jpg").exists());
        assert!(!d.join("Images").exists());
        assert!(d.join("PDF/report.pdf").exists());
        assert!(d.join("PDF/report (1).pdf").exists());
        assert!(!d.join("PDFs").exists());
        assert!(d.join("Projects/x.txt").exists());
        assert_eq!(settings.folders_lang, Lang::He);
        assert_eq!(settings.rules.categories[0].folder_name, "תמונות");

        // The history follows the files, so Undo puts everything back.
        let run = &mut history[0];
        assert!(run.moved.iter().all(|m| Path::new(&m.to).exists()), "{:?}", run.moved);
        let undo = engine::undo(run).unwrap();
        assert_eq!(undo.restored, 3);
        assert!(d.join("photo.jpg").exists() && d.join("report.pdf").exists() && d.join("song.mp3").exists());
        assert!(run.moved.iter().all(|m: &MoveRecord| m.undo == UndoState::Restored));
        // The Hebrew PDF folder was already there with its own file: it stays.
        assert!(d.join("PDF/report.pdf").exists());
    }

    #[test]
    fn back_to_english() {
        let tmp = tmp();
        let d = tmp.path();
        touch(d, "תמונות/a.png");
        let mut settings = settings_for(d);
        settings.rules = SortRules::for_lang(Lang::He);
        settings.folders_lang = Lang::He;
        let mut history: Vec<RunReport> = Vec::new();
        let result = apply(&mut settings, &mut history, Lang::En);
        assert!(result.failed.is_empty());
        assert!(d.join("Images/a.png").exists());
        assert_eq!(settings.rules.other_folder_name, "Other");
    }

    #[test]
    fn a_leftover_old_folder_is_never_swept_away() {
        // If renaming failed, the old English folder must not be moved into
        // "תיקיות קיימות" by the next clean.
        let tmp = tmp();
        let d = tmp.path();
        touch(d, "Images/old.png");
        touch(d, "Projects/x.txt");
        let rules = SortRules::for_lang(Lang::He);
        let p = engine::plan(d, &rules).unwrap();
        assert!(!p.moves.iter().any(|m| m.file_name == "Images"));
        assert!(p.moves.iter().any(|m| m.file_name == "Projects"));
    }

    #[test]
    fn remap_only_matches_whole_names() {
        let maps: PathMap = vec![(r"C:\d\Images".into(), r"C:\d\תמונות".into())];
        assert_eq!(remap(r"C:\d\images\a.png", &maps).as_deref(), Some(r"C:\d\תמונות\a.png"));
        assert_eq!(remap(r"C:\d\Images", &maps).as_deref(), Some(r"C:\d\תמונות"));
        assert_eq!(remap(r"C:\d\Images2\a.png", &maps), None);
    }
}
