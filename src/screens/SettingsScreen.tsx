import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { api, type LanguageChoice, type Settings, type SubfolderMode, type Theme, type UnknownMode, type UpdateStatus } from "../lib/api";
import { Segmented, Toggle, bouncy } from "../components/ui";
import { installUpdate } from "../components/UpdateCard";
import { when } from "../lib/time";
import { iso, t } from "../lib/i18n";

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  update: UpdateStatus | null;
  onUpdate: (s: UpdateStatus) => void;
  toast: (m: string) => void;
}

/** Release notes as plain sentences ("- item" lines, no markdown). */
function plainNotes(notes: string): string {
  return notes
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*]|#+)\s*/, "").replace(/\*\*|__|`/g, "").trim())
    .filter(Boolean)
    .map((l) => (/[.!?]$/.test(l) ? l : `${l}.`))
    .join(" ");
}

/** One line that says where updates stand. */
function updateLine(u: UpdateStatus | null): string {
  if (!u) return "";
  switch (u.state) {
    case "dev":
      return t("Updates work in the installed app, not in this test build.", "עדכונים עובדים באפליקציה המותקנת, לא בגרסת הבדיקה הזו.");
    case "checking":
      return t("Checking for a new version…", "בודקים אם יש גרסה חדשה…");
    case "downloading":
      return t(`Downloading Sorty ${u.version}… ${u.percent ?? 0}%`, `מורידים את Sorty ${u.version}… ${u.percent ?? 0}%`);
    case "ready":
      return (
        t(`Sorty ${u.version} is downloaded and ready.`, `‏Sorty ${u.version} הורדה ומוכנה.`) +
        (u.notes ? t(` What's new: ${plainNotes(u.notes)}`, ` מה חדש: ${plainNotes(u.notes)}`) : "")
      );
    case "upToDate":
      return t("You have the newest version.", "יש לכם את הגרסה החדשה ביותר.") + (u.checkedAt ? t(` Checked ${when(u.checkedAt)}.`, ` נבדק ${when(u.checkedAt)}.`) : "");
    case "failed":
      return u.message ?? t("Couldn't check for updates.", "לא הצלחנו לבדוק אם יש עדכונים.");
    default:
      return t("Sorty checks for new versions on its own every few hours.", "‏Sorty בודקת בעצמה אם יש גרסה חדשה כל כמה שעות.");
  }
}

function Row({ title, hint, children, index }: { title: string; hint?: string; children: ReactNode; index: number }) {
  return (
    <motion.div className="setting-row" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ ...bouncy, delay: index * 0.04 }}>
      <div className="setting-text">
        <div className="setting-title">{title}</div>
        {hint && <div className="setting-hint">{hint}</div>}
      </div>
      <div className="setting-control">{children}</div>
    </motion.div>
  );
}

export function SettingsScreen({ settings, onSettings, update, onUpdate, toast }: Props) {
  const [restarting, setRestarting] = useState(false);
  const working = update?.state === "checking" || update?.state === "downloading";
  const rules = settings.rules;
  const setRules = (patch: Partial<Settings["rules"]>) => onSettings({ ...settings, rules: { ...rules, ...patch } });

  return (
    <div className="page">
      <h1 className="page-title">{t("Settings", "הגדרות")}</h1>

      <div className="card settings-group">
        <div className="group-label">{t("Look", "מראה")}</div>
        <Row index={0} title={t("Theme", "ערכת נושא")} hint={t("System follows your Windows setting.", "״מערכת״ עוקבת אחרי ההגדרה של Windows.")}>
          <Segmented<Theme>
            layoutId="theme"
            value={settings.theme}
            onChange={(theme) => onSettings({ ...settings, theme })}
            options={[
              { value: "system", label: t("System", "מערכת") },
              { value: "light", label: t("Light", "בהיר") },
              { value: "dark", label: t("Dark", "כהה") },
            ]}
          />
        </Row>
        <Row
          index={1}
          title={t("Language", "שפה")}
          hint={t("\u201cLike Windows\u201d uses the language Windows is in.", "״כמו Windows״ משתמשת בשפה של Windows.")}
        >
          <Segmented<LanguageChoice>
            layoutId="language"
            value={settings.language}
            onChange={(language) =>
              // Saved first, then the window reopens in the new language.
              api
                .saveSettings({ ...settings, language })
                .then(() => window.location.reload())
                .catch((e) => toast(t(`Couldn't save: ${e}`, `השמירה לא הצליחה: ${e}`)))
            }
            options={[
              { value: "system", label: t("Like Windows", "כמו Windows") },
              { value: "en", label: "English" },
              { value: "he", label: "עברית" },
            ]}
          />
        </Row>
      </div>

      <div className="card settings-group">
        <div className="group-label">{t("Startup", "הפעלה")}</div>
        <Row
          index={1}
          title={t("Start with Windows", "הפעלה עם Windows")}
          hint={t(
            "Sorty waits quietly in the tray so your schedules always run. Closing the window keeps it there; quit from the tray icon.",
            "‏Sorty מחכה בשקט באזור ההודעות כדי שהתזמונים תמיד ירוצו. סגירת החלון משאירה אותה שם; יוצאים דרך הסמל שלה.",
          )}
        >
          <Toggle label={t("Start with Windows", "הפעלה עם Windows")} checked={settings.startWithWindows} onChange={(startWithWindows) => onSettings({ ...settings, startWithWindows })} />
        </Row>
      </div>

      <div className="card settings-group">
        <div className="group-label">{t("Updates", "עדכונים")}</div>
        <Row index={2} title={`Sorty ${update?.current ?? ""}`} hint={updateLine(update)}>
          {update?.state === "ready" ? (
            <button
              className="btn btn-primary btn-small"
              disabled={restarting}
              onClick={async () => {
                setRestarting(true);
                await installUpdate(toast);
                setRestarting(false);
              }}
            >
              {restarting ? t("Restarting…", "מפעילים מחדש…") : t("Restart to update", "הפעלה מחדש לעדכון")}
            </button>
          ) : (
            <button
              className="btn btn-secondary btn-small"
              disabled={working || update?.state === "dev"}
              onClick={() => api.checkForUpdate().then(onUpdate).catch((e) => toast(String(e)))}
            >
              {working ? t("Checking…", "בודקים…") : t("Check now", "בדיקה עכשיו")}
            </button>
          )}
        </Row>
        <Row
          index={3}
          title={t("Install updates automatically", "התקנת עדכונים אוטומטית")}
          hint={t(
            "When Windows starts Sorty in the tray, a new version installs quietly in the background. Otherwise Sorty asks you to restart.",
            "כש־Windows מפעילה את Sorty באזור ההודעות, גרסה חדשה מותקנת בשקט ברקע. אחרת Sorty מבקשת להפעיל אותה מחדש.",
          )}
        >
          <Toggle label={t("Install updates automatically", "התקנת עדכונים אוטומטית")} checked={settings.autoUpdate} onChange={(autoUpdate) => onSettings({ ...settings, autoUpdate })} />
        </Row>
      </div>

      <div className="card settings-group">
        <div className="group-label">{t("Cleaning", "סידור")}</div>
        <Row
          index={1}
          title={t("Preview before cleaning", "תצוגה מקדימה לפני סידור")}
          hint={t("See every move before it happens. Scheduled cleans never wait for this.", "רואים כל העברה לפני שהיא קורית. סידורים מתוזמנים לא מחכים לזה.")}
        >
          <Toggle label={t("Preview before cleaning", "תצוגה מקדימה לפני סידור")} checked={settings.previewBeforeClean} onChange={(v) => onSettings({ ...settings, previewBeforeClean: v })} />
        </Row>
        <Row index={2} title={t("Folders inside the folder", "תיקיות שבתוך התיקייה")} hint={subfolderHint(rules.subfolderMode, rules.existingFoldersName)}>
          <Segmented<SubfolderMode>
            layoutId="subfolders"
            value={rules.subfolderMode}
            onChange={(subfolderMode) => setRules({ subfolderMode })}
            options={[
              { value: "moveToExisting", label: t("Group them", "לקבץ אותן") },
              { value: "sortInside", label: t("Sort inside", "לסדר בפנים") },
              { value: "leave", label: t("Leave", "להשאיר") },
            ]}
          />
        </Row>
        <Row
          index={3}
          title={t("Files with no category", "קבצים בלי קטגוריה")}
          hint={rules.unknownMode === "moveToOther" ? t(`They go into "${rules.otherFolderName}".`, `הם עוברים ל־${iso(`"${rules.otherFolderName}"`)}.`) : t("They stay where they are.", "הם נשארים במקום.")}
        >
          <Segmented<UnknownMode>
            layoutId="unknown"
            value={rules.unknownMode}
            onChange={(unknownMode) => setRules({ unknownMode })}
            options={[
              { value: "moveToOther", label: t("Move to Other", `העברה ל${iso(`"${rules.otherFolderName}"`)}`) },
              { value: "leave", label: t("Leave", "להשאיר") },
            ]}
          />
        </Row>
        <Row
          index={4}
          title={t("Files from a turned-off category", "קבצים מקטגוריה כבויה")}
          hint={rules.disabledCategoryMode === "moveToOther" ? t(`They go into "${rules.otherFolderName}".`, `הם עוברים ל־${iso(`"${rules.otherFolderName}"`)}.`) : t("They stay where they are.", "הם נשארים במקום.")}
        >
          <Segmented<UnknownMode>
            layoutId="disabled"
            value={rules.disabledCategoryMode}
            onChange={(disabledCategoryMode) => setRules({ disabledCategoryMode })}
            options={[
              { value: "moveToOther", label: t("Move to Other", `העברה ל${iso(`"${rules.otherFolderName}"`)}`) },
              { value: "leave", label: t("Leave", "להשאיר") },
            ]}
          />
        </Row>
        <Row
          index={5}
          title={t("Skip hidden and system files", "לדלג על קבצים מוסתרים וקובצי מערכת")}
          hint={t("Keeps files like desktop.ini where Windows expects them.", "משאיר קבצים כמו desktop.ini איפה ש־Windows מצפה להם.")}
        >
          <Toggle label={t("Skip hidden and system files", "לדלג על קבצים מוסתרים וקובצי מערכת")} checked={rules.skipHidden} onChange={(skipHidden) => setRules({ skipHidden })} />
        </Row>
      </div>
    </div>
  );
}

function subfolderHint(mode: SubfolderMode, name: string) {
  switch (mode) {
    case "moveToExisting":
      return t(`Each folder moves, as it is, into "${name}".`, `כל תיקייה עוברת כמו שהיא אל ${iso(`"${name}"`)}.`);
    case "sortInside":
      return t("Sorty looks inside folders and sorts their files too.", "‏Sorty נכנסת לתיקיות ומסדרת גם את הקבצים שבהן.");
    default:
      return t("Folders stay exactly where they are.", "התיקיות נשארות בדיוק איפה שהן.");
  }
}
