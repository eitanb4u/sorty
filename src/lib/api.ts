import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { isHe } from "./i18n";

export type SubfolderMode = "moveToExisting" | "sortInside" | "leave";
export type UnknownMode = "moveToOther" | "leave";
export type Theme = "system" | "light" | "dark";
export type ConflictChoice = "rename" | "skip";

export interface Category {
  id: string;
  name: string;
  folderName: string;
  extensions: string[];
  mascot: string;
  /** Palette id; empty = the mascot's own colors. */
  color: string;
  enabled: boolean;
}

export interface SortRules {
  categories: Category[];
  unknownMode: UnknownMode;
  disabledCategoryMode: UnknownMode;
  otherFolderName: string;
  subfolderMode: SubfolderMode;
  existingFoldersName: string;
  skipHidden: boolean;
  ignoredExtensions: string[];
}

export type Repeat = "daily" | "weekly" | "hourly";

export interface Schedule {
  id: string;
  folder: string;
  repeat: Repeat;
  /** 0 = Monday … 6 = Sunday (for "weekly"). */
  days: number[];
  hour: number;
  minute: number;
  enabled: boolean;
  catchUp: boolean;
  /** ms; only planned times after this count. Reset on every edit. */
  activeSince: number;
}

export interface ScheduleInfo {
  id: string;
  nextRun: number | null;
  lastRun: number | null;
  lastOk: boolean;
  lastResult: string;
}

export interface Settings {
  rules: SortRules;
  theme: Theme;
  previewBeforeClean: boolean;
  lastFolder: string | null;
  schedules: Schedule[];
  startWithWindows: boolean;
  trayHintShown: boolean;
  autoUpdate: boolean;
  /** The language Sorty's own folder names are in. */
  foldersLang: "en" | "he";
  /** The language picked in Settings. */
  language: LanguageChoice;
}

/** "system" follows the Windows display language. */
export type LanguageChoice = "system" | "en" | "he";

/** One folder that gets its name in the new language. */
export interface FolderRename {
  folder: string;
  from: string;
  to: string;
  /** The new folder is already there: the contents move into it. */
  merge: boolean;
}

export interface SwitchPlan {
  from: "en" | "he";
  to: "en" | "he";
  renames: FolderRename[];
}

export interface SwitchOutcome {
  done: number;
  failed: Problem[];
  summary: string;
}

export type UpdateState = "idle" | "checking" | "upToDate" | "downloading" | "ready" | "failed" | "dev";

export interface UpdateStatus {
  state: UpdateState;
  current: string;
  version: string | null;
  notes: string | null;
  percent: number | null;
  message: string | null;
  checkedAt: number | null;
}

export interface PlannedMove {
  source: string;
  fileName: string;
  isDir: boolean;
  bucket: string;
  destDir: string;
  conflict: boolean;
  size: number;
}

export interface BucketSummary {
  id: string;
  name: string;
  folderName: string;
  mascot: string;
  color: string;
  count: number;
  bytes: number;
}

export interface Plan {
  folder: string;
  moves: PlannedMove[];
  buckets: BucketSummary[];
  leftAlone: { path: string; reason: string }[];
  conflicts: number;
}

export interface MoveRecord {
  from: string;
  to: string;
  bucket: string;
  isDir: boolean;
  renamed: boolean;
  size?: number | null;
  modified?: number | null;
  /** What Undo did with this item. */
  undo: UndoState;
}

export type UndoState = "pending" | "restored" | "missing" | "changed";

export interface Problem {
  path: string;
  reason: string;
}

export interface RunReport {
  id: string;
  folder: string;
  finishedAt: number;
  scheduled: boolean;
  moved: MoveRecord[];
  skipped: Problem[];
  errors: Problem[];
  createdDirs: string[];
  undone: boolean;
}

/** A past clean, plus whether it can still be undone. */
export interface HistoryEntry extends RunReport {
  canUndo: boolean;
}

export interface UndoIssue {
  path: string;
  reason: string;
  /** The user can fix it and try again; otherwise it stays where it is. */
  fixable: boolean;
}

/** What Undo would do right now, before anything moves. */
export interface UndoCheck {
  ready: number;
  issues: UndoIssue[];
  /** Set when nothing can be undone at all. */
  blocked: string | null;
}

export interface UndoReport {
  restored: number;
  issues: UndoIssue[];
  notes: string[];
  /** Nothing left to try again. */
  finished: boolean;
  /** Items of this clean that can never go back, counting earlier tries. */
  leftBehind: number;
}

export interface ProgressEvent {
  done: number;
  total: number;
  bucket: string;
  fileName: string;
}

export const api = {
  getSettings: () => invoke<Settings>("get_settings"),
  saveSettings: (settings: Settings) => invoke<void>("save_settings", { settings }),
  defaultRules: () => invoke<SortRules>("default_rules"),
  folderSwitchPlan: () => invoke<SwitchPlan | null>("folder_switch_plan"),
  applyFolderSwitch: () => invoke<SwitchOutcome>("apply_folder_switch"),
  scanFolder: (folder: string) => invoke<Plan>("scan_folder", { folder }),
  runClean: (
    folder: string,
    moves: PlannedMove[],
    decisions: Record<string, ConflictChoice>,
    defaultChoice: ConflictChoice,
  ) => invoke<RunReport>("run_clean", { folder, moves, decisions, defaultChoice }),
  checkUndo: (id: string) => invoke<UndoCheck>("check_undo", { id }),
  undoRun: (id: string) => invoke<UndoReport>("undo_run", { id }),
  openFolder: (path: string) => invoke<void>("open_folder", { path }),
  history: () => invoke<HistoryEntry[]>("history"),
  clearHistory: () => invoke<void>("clear_history"),
  revealFile: (path: string) => invoke<void>("reveal_file", { path }),
  updateStatus: () => invoke<UpdateStatus>("update_status"),
  checkForUpdate: () => invoke<UpdateStatus>("check_for_update"),
  installUpdate: () => invoke<void>("install_update"),
  onUpdateStatus: (cb: (s: UpdateStatus) => void): Promise<UnlistenFn> => listen<UpdateStatus>("update-status", (e) => cb(e.payload)),
  scheduleStatus: () => invoke<ScheduleInfo[]>("schedule_status"),
  runScheduleNow: (id: string) => invoke<string>("run_schedule_now", { id }),
  onSchedulesChanged: (cb: () => void): Promise<UnlistenFn> => listen("schedules-changed", () => cb()),
  onHistoryChanged: (cb: () => void): Promise<UnlistenFn> => listen("history-changed", () => cb()),
  onProgress: (cb: (e: ProgressEvent) => void): Promise<UnlistenFn> =>
    listen<ProgressEvent>("clean-progress", (e) => cb(e.payload)),
};

export function formatBytes(bytes: number): string {
  const he = isHe();
  if (bytes < 1024) return he ? `${bytes} בייט` : `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const text = `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
  // In Hebrew, keep "6.1 MB" in this order.
  return he ? `\u2066${text}\u2069` : text;
}

export function plural(n: number, word: string, many = `${word}s`): string {
  return `${n.toLocaleString()} ${n === 1 ? word : many}`;
}

/** Last part of a path, for display. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] ?? path;
}
