//! Sorty speaks English or Hebrew. The language follows the Windows display
//! language: Hebrew Windows gets Hebrew, anything else gets English.

use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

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

/// The app's language, read from Windows once.
pub fn lang() -> Lang {
    // Tests always run in English, whatever the PC's language.
    if cfg!(test) {
        return Lang::En;
    }
    static LANG: OnceLock<Lang> = OnceLock::new();
    *LANG.get_or_init(detect)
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
