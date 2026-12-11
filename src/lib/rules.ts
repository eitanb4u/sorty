import type { Category, SortRules } from "./api";

/** Same checks as the Rust engine (engine.rs, folder_name_problem). */
export function folderNameProblem(name: string): string | null {
  const n = name.trim();
  if (!n) return "Give it a folder name.";
  if (n.length > 120) return "That folder name is too long.";
  if (n === "." || n === ".." || n.endsWith(".")) return "A folder name can't end with a dot.";
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(n)) return 'Windows doesn\'t allow these in folder names: < > : " / \\ | ? *';
  const stem = n.split(".")[0].toUpperCase();
  if (["CON", "PRN", "AUX", "NUL"].includes(stem) || /^(COM|LPT)\d$/.test(stem)) return "Windows reserves that name. Try another.";
  return null;
}

/** Folder names already used by other categories and the special folders (lower-case → who uses it). */
export function usedFolderNames(rules: SortRules, exceptId?: string): Map<string, string> {
  const used = new Map<string, string>();
  rules.categories.filter((c) => c.id !== exceptId).forEach((c) => used.set(c.folderName.trim().toLowerCase(), c.name));
  if (exceptId !== "__other") used.set(rules.otherFolderName.trim().toLowerCase(), "Other");
  if (exceptId !== "__existing") used.set(rules.existingFoldersName.trim().toLowerCase(), "Existing Folders");
  return used;
}

/**
 * Turn whatever the user typed or pasted into clean extensions.
 * ".JPG, *.png; tar.gz  heic" → ["jpg", "png", "gz", "heic"]
 */
export function parseExtensions(text: string): { ok: string[]; bad: string[] } {
  const ok: string[] = [];
  const bad: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    if (!raw) continue;
    let e = raw.trim().toLowerCase().replace(/^\*+/, "");
    if (e.includes(".")) e = e.split(".").filter(Boolean).pop() ?? "";
    if (/^[a-z0-9!_\-]{1,15}$/.test(e)) {
      if (!ok.includes(e)) ok.push(e);
    } else {
      bad.push(raw);
    }
  }
  return { ok, bad };
}

/** For each extension, the first *other* enabled category above or below that also claims it. */
export function sharedWith(cat: Category, all: Category[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of cat.extensions) {
    const other = all.find((c) => c.id !== cat.id && c.enabled && c.extensions.includes(e));
    if (other) out.set(e, other.name);
  }
  return out;
}
