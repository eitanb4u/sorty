/**
 * Development only: when the UI is opened in a normal browser (not inside
 * the Sorty window), fake the Rust backend so screens can be designed and
 * checked quickly. Never included in the real app.
 */
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import type { Plan, PlannedMove, RunReport, Settings } from "../lib/api";

const FOLDER = "C:\\Users\\demo\\Downloads";

// ?lang=he shows Sorty in Hebrew. ?switch shows the one-time "rename your
// folders" screen (folders still in English, app in Hebrew).
const params = new URLSearchParams(location.search);
// A language picked in Settings wins until the tab closes.
const PICKED = sessionStorage.getItem("mockLang");
const LANG = (PICKED === "en" || PICKED === "he" ? PICKED : params.get("lang")) === "he" ? "he" : "en";
const SWITCH = params.has("switch");
const HE = LANG === "he" && !SWITCH;
const HE_NAMES: Record<string, string> = {
  images: "תמונות",
  pdfs: "PDF",
  documents: "מסמכים",
  videos: "סרטונים",
  audio: "מוזיקה ושמע",
  archives: "קבצים דחוסים",
  installers: "קובצי התקנה",
  code: "קוד",
  __other: "אחר",
  __existing: "תיקיות קיימות",
};
const say = (en: string, he: string) => (LANG === "he" ? he : en);

const files: [string, string, number, boolean?][] = [
  ["beach.jpg", "images", 2_400_000, true],
  ["IMG_2041.PNG", "images", 3_100_000],
  ["screenshot 2026-12-01.png", "images", 900_000],
  ["logo.svg", "images", 12_000],
  ["Invoice-0045.pdf", "pdfs", 180_000],
  ["Lease agreement.pdf", "pdfs", 1_200_000],
  ["boarding-pass.pdf", "pdfs", 90_000],
  ["CV final v3.docx", "documents", 60_000],
  ["budget 2027.xlsx", "documents", 40_000],
  ["pitch deck.pptx", "documents", 8_000_000],
  ["clip.mp4", "videos", 48_000_000],
  ["birthday.mov", "videos", 120_000_000],
  ["podcast-ep12.mp3", "audio", 30_000_000],
  ["project-files.zip", "archives", 15_000_000],
  ["SetupTool.exe", "installers", 70_000_000],
  ["script.py", "code", 3_000],
  ["weird-file.xyz", "__other", 1_000],
];

const names: Record<string, [string, string]> = {
  images: ["Images", "bloom"],
  pdfs: ["PDFs", "ember"],
  documents: ["Documents", "sprout"],
  videos: ["Videos", "wave"],
  audio: ["Audio", "echo"],
  archives: ["Archives", "pebble"],
  installers: ["Installers", "mint"],
  code: ["Code", "pixel"],
  __other: ["Other", "cloud"],
  __existing: ["Existing Folders", "nest"],
};

if (HE) for (const id of Object.keys(names)) names[id] = [HE_NAMES[id], names[id][1]];
const folderOf = (bucket: string) => names[bucket][0];

let sorted = false;

function plan(): Plan {
  const moves: PlannedMove[] = sorted
    ? []
    : [
        ...files.map(([n, b, size, clash]) => ({
          source: `${FOLDER}\\${n}`,
          fileName: n,
          isDir: false,
          bucket: b,
          destDir: `${FOLDER}\\${names[b][0]}`,
          conflict: !!clash,
          size,
        })),
        { source: `${FOLDER}\\Trip photos`, fileName: "Trip photos", isDir: true, bucket: "__existing", destDir: `${FOLDER}\\${folderOf("__existing")}`, conflict: false, size: 0 },
      ];
  const buckets = Object.entries(names).map(([id, [name, mascot]]) => ({
    id,
    name,
    folderName: name,
    mascot,
    color: "",
    count: moves.filter((m) => m.bucket === id).length,
    bytes: moves.filter((m) => m.bucket === id).reduce((s, m) => s + m.size, 0),
  }));
  return {
    folder: FOLDER,
    moves,
    buckets,
    leftAlone: sorted ? [] : [{ path: `${FOLDER}\\movie.mkv.crdownload`, reason: say("Still downloading", "עדיין בהורדה") }],
    conflicts: moves.filter((m) => m.conflict).length,
  };
}

let settings: Settings | null = null;

/** A few past cleans so the History page has something to show. */
function sampleHistory(): RunReport[] {
  const day = 86_400_000;
  const mv = (name: string, _folder: string, bucket: string, renamed = false) => ({
    from: `${FOLDER}\\${name}`,
    to: `${FOLDER}\\${folderOf(bucket)}\\${renamed ? name.replace(/(\.[^.]+)$/, " (1)$1") : name}`,
    bucket,
    isDir: false,
    renamed,
    undo: "pending" as const,
  });
  return [
    {
      id: "h1",
      folder: FOLDER,
      finishedAt: Date.now() - 2 * 3_600_000,
      scheduled: true,
      moved: [mv("beach.jpg", "Images", "images"), mv("IMG_2041.HEIC", "Images", "images"), mv("invoice-march.pdf", "PDFs", "pdfs"), mv("song.mp3", "Audio", "audio", true)],
      skipped: [{ path: `${FOLDER}\\movie.mkv.crdownload`, reason: say("Still downloading", "עדיין בהורדה") }],
      errors: [],
      createdDirs: [],
      undone: false,
    },
    {
      id: "h2",
      folder: FOLDER,
      finishedAt: Date.now() - day - 5 * 3_600_000,
      scheduled: false,
      moved: [mv("report.docx", "Documents", "documents"), mv("budget.xlsx", "Documents", "documents"), mv("setup.exe", "Installers", "installers"), mv("photos.zip", "Archives", "archives"), mv("clip.mp4", "Videos", "videos"), mv("main.py", "Code", "code"), mv("notes.xyz", "Other", "__other")],
      skipped: [],
      errors: [{ path: `${FOLDER}\\locked.pdf`, reason: say("It's open in another app", "הוא פתוח באפליקציה אחרת") }],
      createdDirs: [],
      undone: false,
    },
    {
      id: "h4",
      folder: "C:\\Users\\demo\\Desktop",
      finishedAt: Date.now() - 2 * day,
      scheduled: true,
      moved: [mv("todo.txt", "Documents", "documents"), mv("wallpaper.png", "Images", "images")],
      skipped: [],
      errors: [],
      createdDirs: [],
      undone: false,
    },
    {
      id: "h5",
      folder: FOLDER,
      finishedAt: Date.now() - 3 * day,
      scheduled: true,
      moved: [mv("old-photo.jpg", "Images", "images")],
      skipped: [],
      errors: [],
      createdDirs: [],
      undone: false,
    },
    {
      id: "h3",
      folder: "C:\\Users\\demo\\Desktop",
      finishedAt: Date.now() - 4 * day,
      scheduled: false,
      moved: [mv("screenshot.png", "Images", "images"), mv("cv.pdf", "PDFs", "pdfs")].map((m) => ({ ...m, undo: "restored" as const })),
      skipped: [],
      errors: [],
      createdDirs: [],
      undone: true,
    },
  ];
}
let history: RunReport[] = [];

export async function installMockBackend() {
  mockWindows("main");
  history = sampleHistory();
  const { defaultRules } = await import("./mockRules");
  const rules = HE
    ? {
        ...defaultRules,
        categories: defaultRules.categories.map((c) => ({ ...c, name: HE_NAMES[c.id], folderName: HE_NAMES[c.id] })),
        otherFolderName: HE_NAMES.__other,
        existingFoldersName: HE_NAMES.__existing,
      }
    : defaultRules;
  settings = {
    rules,
    theme: "system",
    previewBeforeClean: true,
    lastFolder: FOLDER,
    schedules: [
      { id: "s1", folder: FOLDER, repeat: "daily", days: [], hour: 22, minute: 0, enabled: true, catchUp: true, activeSince: Date.now() },
      { id: "s2", folder: "C:\\Users\\demo\\Desktop", repeat: "weekly", days: [0, 2, 4], hour: 9, minute: 30, enabled: false, catchUp: true, activeSince: Date.now() },
    ],
    startWithWindows: true,
    trayHintShown: false,
    autoUpdate: true,
    foldersLang: HE ? "he" : "en",
    language: PICKED === "en" || PICKED === "he" ? PICKED : "system",
  };
  mockIPC(async (cmd, args) => {
    const a = args as Record<string, unknown>;
    switch (cmd) {
      case "get_settings":
        return settings;
      case "app_language":
        return LANG;
      case "folder_switch_plan":
        if (!SWITCH || settings?.foldersLang === LANG) return null;
        return {
          from: "en",
          to: LANG,
          renames: [
            { folder: FOLDER, from: "Images", to: "תמונות", merge: false },
            { folder: FOLDER, from: "PDFs", to: "PDF", merge: true },
            { folder: FOLDER, from: "Documents", to: "מסמכים", merge: false },
            { folder: FOLDER, from: "Other", to: "אחר", merge: false },
            { folder: "C:\\Users\\demo\\Desktop", from: "Images", to: "תמונות", merge: false },
          ],
        };
      case "apply_folder_switch":
        await new Promise((r) => setTimeout(r, 600));
        if (settings) settings = { ...settings, foldersLang: LANG };
        return { done: 5, failed: [], summary: say("All set.", "הכול מוכן.") };
      case "save_settings":
        settings = a.settings as Settings;
        if (settings.language === "system") sessionStorage.removeItem("mockLang");
        else sessionStorage.setItem("mockLang", settings.language);
        return null;
      case "scan_folder":
        await new Promise((r) => setTimeout(r, 120));
        return plan();
      case "run_clean": {
        const moves = a.moves as PlannedMove[];
        const report: RunReport = {
          id: "run-1",
          folder: FOLDER,
          finishedAt: Date.now(),
          scheduled: false,
          moved: moves
            .filter((m) => (a.decisions as Record<string, string>)[m.source] !== "skip")
            .map((m) => ({ from: m.source, to: `${m.destDir}\\${m.fileName}`, bucket: m.bucket, isDir: m.isDir, renamed: m.conflict, undo: "pending" as const })),
          skipped: [],
          errors: [],
          createdDirs: [],
          undone: false,
        };
        sorted = true;
        history.unshift(report);
        return report;
      }
      case "check_undo": {
        // The sample Desktop clean pretends one file was edited after the clean.
        const r = history.find((x) => x.id === a.id);
        const pending = r?.moved.filter((m) => m.undo === "pending") ?? [];
        if (r?.id === "h4")
          return { ready: pending.length - 1, issues: [{ path: pending[0].to, reason: say("It was edited or replaced after the clean", "הוא נערך או הוחלף אחרי הסידור"), fixable: false }], blocked: null };
        return { ready: pending.length, issues: [], blocked: null };
      }
      case "undo_run": {
        sorted = false;
        let restored = 0;
        const issues: { path: string; reason: string; fixable: boolean }[] = [];
        history = history.map((r) => {
          if (r.id !== a.id) return r;
          const moved = r.moved.map((m, i) => {
            if (m.undo !== "pending") return m;
            if (r.id === "h4" && i === 0) {
              issues.push({ path: m.to, reason: say("It was edited or replaced after the clean", "הוא נערך או הוחלף אחרי הסידור"), fixable: false });
              return { ...m, undo: "changed" as const };
            }
            restored++;
            return { ...m, undo: "restored" as const };
          });
          return { ...r, moved, undone: true };
        });
        return { restored, issues, notes: [], finished: true, leftBehind: issues.length };
      }
        return { restored: files.length + 1, problems: [] };
      case "update_status":
        // ?clean: no update waiting, as in the README screenshots.
        if (params.has("clean")) return { state: "upToDate", current: "1.0.4", version: null, notes: null, percent: null, message: null, checkedAt: Date.now() };
        return { state: "ready", current: "1.0.0", version: "1.0.1", notes: "Faster scans and a few fixes.", percent: 100, message: null, checkedAt: Date.now() };
      case "check_for_update":
        await new Promise((r) => setTimeout(r, 700));
        return { state: "upToDate", current: "1.0.0", version: null, notes: null, percent: null, message: null, checkedAt: Date.now() };
      case "install_update":
        return null;
      case "history": {
        // Same rule as the app: only the newest clean of each folder.
        const seen = new Set<string>();
        return history.map((r) => {
          const key = r.folder.toLowerCase();
          const first = !seen.has(key);
          seen.add(key);
          return { ...r, canUndo: first && !r.undone && r.moved.some((m) => m.undo === "pending") };
        });
      }
      case "clear_history":
        history = [];
        return null;
      case "reveal_file":
        return null;
      case "schedule_status":
        return (settings?.schedules ?? []).map((s, i) => ({
          id: s.id,
          nextRun: s.enabled ? Date.now() + (i + 1) * 3_600_000 * 3 : null,
          lastRun: i === 0 ? Date.now() - 86_400_000 : null,
          lastOk: true,
          lastResult: i === 0 ? say("Sorted 12 items.", "12 פריטים סודרו.") : "",
        }));
      case "run_schedule_now":
        await new Promise((r) => setTimeout(r, 400));
        return say("Sorted 4 items.", "4 פריטים סודרו.");
      case "open_folder":
        return null;
      case "plugin:path|resolve_directory":
        return FOLDER;
      case "plugin:dialog|open":
        return FOLDER;
      case "plugin:event|listen":
        return 1;
      default:
        console.warn("mock: unhandled", cmd, args);
        return null;
    }
  });
}
