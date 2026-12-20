//! Sorty speaks English or Hebrew. By default the language follows the
//! Windows display language (Hebrew Windows gets Hebrew, anything else gets
//! English); in Settings it can be set to English or Hebrew instead.

use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU8, Ordering};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum Lang {
    #[default]
    En,
    He,
}

impl Lang {
    pub fn code(self) -> &'static str {
        match self {
            Lang::En => "en",
            Lang::He => "he",
        }
    }
}

/// The language picked in Settings.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum LangChoice {
    /// Follow the Windows display language.
    #[default]
    System,
    En,
    He,
}

/// 0 until the language is known, then 1 for English and 2 for Hebrew.
static CURRENT: AtomicU8 = AtomicU8::new(0);

fn store(l: Lang) {
    CURRENT.store(if l == Lang::He { 2 } else { 1 }, Ordering::Relaxed);
}

/// The app's language now.
pub fn lang() -> Lang {
    // Tests always run in English, whatever the PC's language.
    if cfg!(test) {
        return Lang::En;
    }
    match CURRENT.load(Ordering::Relaxed) {
        1 => Lang::En,
        2 => Lang::He,
        _ => {
            let l = detect();
            store(l);
            l
        }
    }
}

/// Use the language picked in Settings, and return it.
pub fn apply(choice: LangChoice) -> Lang {
    let l = match choice {
        LangChoice::System => detect(),
        LangChoice::En => Lang::En,
        LangChoice::He => Lang::He,
    };
    store(l);
    lang()
}

/// True when Sorty speaks Hebrew.
pub fn he() -> bool {
    lang() == Lang::He
}

/// Pick the text for the app's language.
pub fn t(en: &'static str, he_text: &'static str) -> &'static str {
    if he() { he_text } else { en }
}

fn detect() -> Lang {
    // For testing on any PC: SORTY_LANG=he or SORTY_LANG=en.
    if let Ok(v) = std::env::var("SORTY_LANG") {
        match v.trim().to_ascii_lowercase().as_str() {
            "he" => return Lang::He,
            "en" => return Lang::En,
            _ => {}
        }
    }
    windows_lang()
}

#[cfg(windows)]
fn windows_lang() -> Lang {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        /// The language Windows shows its own menus and dialogs in.
        fn GetUserDefaultUILanguage() -> u16;
    }
    const LANG_HEBREW: u16 = 0x0D;
    // SAFETY: takes no arguments and only returns a language id.
    let id = unsafe { GetUserDefaultUILanguage() };
    if id & 0x3FF == LANG_HEBREW { Lang::He } else { Lang::En }
}

#[cfg(not(windows))]
fn windows_lang() -> Lang {
    Lang::En
}
