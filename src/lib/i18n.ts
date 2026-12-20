import { invoke } from "@tauri-apps/api/core";

/**
 * Sorty speaks English or Hebrew: the language picked in Settings, or by
 * default the Windows display language (the Rust side works it out). It is
 * read before the first screen draws; changing it reloads the window.
 */
export type Lang = "en" | "he";

let current: Lang = "en";

export const lang = () => current;
export const isHe = () => current === "he";

/** Read the language from Sorty and set the page's direction and font. */
export async function initLang() {
  try {
    current = (await invoke<string>("app_language")) === "he" ? "he" : "en";
  } catch {
    current = "en";
  }
  const root = document.documentElement;
  root.lang = current;
  root.dir = current === "he" ? "rtl" : "ltr";
}

/** The text for the app's language. */
export function t(en: string, he: string): string {
  return current === "he" ? he : en;
}

/**
 * Keep a name or number in its own direction inside a Hebrew sentence, so
 * "Downloads" or "6.1 MB" doesn't get mixed into the words around it.
 */
export const iso = (s: string) => (current === "he" ? `\u2068${s}\u2069` : s);

/** Locale for dates and times: Hebrew names in Hebrew, Windows' own format otherwise. */
export const locale = () => (current === "he" ? "he-IL" : undefined);

/**
 * A count with its noun: "1 file" / "3 files", "קובץ אחד" / "3 קבצים".
 * Hebrew puts "one" after the noun, so the singular is written whole.
 */
export function count(n: number, en1: string, enMany: string, he1: string, heMany: string): string {
  if (current === "he") return n === 1 ? he1 : `${n.toLocaleString()} ${heMany}`;
  return `${n.toLocaleString()} ${n === 1 ? en1 : enMany}`;
}

export const files = (n: number) => count(n, "file", "files", "קובץ אחד", "קבצים");
export const items = (n: number) => count(n, "item", "items", "פריט אחד", "פריטים");
export const folders = (n: number) => count(n, "folder", "folders", "תיקייה אחת", "תיקיות");
