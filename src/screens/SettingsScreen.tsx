import { motion } from "motion/react";
import { useState, type ReactNode } from "react";
import { api, type Settings, type SubfolderMode, type Theme, type UnknownMode, type UpdateStatus } from "../lib/api";
import { Segmented, Toggle, bouncy } from "../components/ui";
import { installUpdate } from "../components/UpdateCard";
import { when } from "../lib/time";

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
      return "Updates work in the installed app, not in this test build.";
    case "checking":
      return "Checking for a new version…";
    case "downloading":
      return `Downloading Sorty ${u.version}… ${u.percent ?? 0}%`;
    case "ready":
      return `Sorty ${u.version} is downloaded and ready.${u.notes ? ` What's new: ${plainNotes(u.notes)}` : ""}`;
    case "upToDate":
      return `You have the newest version.${u.checkedAt ? ` Checked ${when(u.checkedAt)}.` : ""}`;
    case "failed":
      return u.message ?? "Couldn't check for updates.";
    default:
      return "Sorty checks for new versions on its own every few hours.";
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
      <h1 className="page-title">Settings</h1>

      <div className="card settings-group">
        <div className="group-label">Look</div>
        <Row index={0} title="Theme" hint="System follows your Windows setting.">
          <Segmented<Theme>
            layoutId="theme"
            value={settings.theme}
            onChange={(theme) => onSettings({ ...settings, theme })}
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </Row>
      </div>

      <div className="card settings-group">
        <div className="group-label">Startup</div>
        <Row index={1} title="Start with Windows" hint="Sorty waits quietly in the tray so your schedules always run. Closing the window keeps it there; quit from the tray icon.">
          <Toggle label="Start with Windows" checked={settings.startWithWindows} onChange={(startWithWindows) => onSettings({ ...settings, startWithWindows })} />
        </Row>
      </div>

      <div className="card settings-group">
        <div className="group-label">Updates</div>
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
              {restarting ? "Restarting…" : "Restart to update"}
            </button>
          ) : (
            <button
              className="btn btn-secondary btn-small"
              disabled={working || update?.state === "dev"}
              onClick={() => api.checkForUpdate().then(onUpdate).catch((e) => toast(String(e)))}
            >
              {working ? "Checking…" : "Check now"}
            </button>
          )}
        </Row>
        <Row index={3} title="Install updates automatically" hint="When Windows starts Sorty in the tray, a new version installs quietly in the background. Otherwise Sorty asks you to restart.">
          <Toggle label="Install updates automatically" checked={settings.autoUpdate} onChange={(autoUpdate) => onSettings({ ...settings, autoUpdate })} />
        </Row>
      </div>

      <div className="card settings-group">
        <div className="group-label">Cleaning</div>
        <Row index={1} title="Preview before cleaning" hint="See every move before it happens. Scheduled cleans never wait for this.">
          <Toggle label="Preview before cleaning" checked={settings.previewBeforeClean} onChange={(v) => onSettings({ ...settings, previewBeforeClean: v })} />
        </Row>
        <Row index={2} title="Folders inside the folder" hint={subfolderHint(rules.subfolderMode, rules.existingFoldersName)}>
          <Segmented<SubfolderMode>
            layoutId="subfolders"
            value={rules.subfolderMode}
            onChange={(subfolderMode) => setRules({ subfolderMode })}
            options={[
              { value: "moveToExisting", label: "Group them" },
              { value: "sortInside", label: "Sort inside" },
              { value: "leave", label: "Leave" },
            ]}
          />
        </Row>
        <Row index={3} title="Files with no category" hint={rules.unknownMode === "moveToOther" ? `They go into "${rules.otherFolderName}".` : "They stay where they are."}>
          <Segmented<UnknownMode>
            layoutId="unknown"
            value={rules.unknownMode}
            onChange={(unknownMode) => setRules({ unknownMode })}
            options={[
              { value: "moveToOther", label: "Move to Other" },
              { value: "leave", label: "Leave" },
            ]}
          />
        </Row>
        <Row
          index={4}
          title="Files from a turned-off category"
          hint={rules.disabledCategoryMode === "moveToOther" ? `They go into "${rules.otherFolderName}".` : "They stay where they are."}
        >
          <Segmented<UnknownMode>
            layoutId="disabled"
            value={rules.disabledCategoryMode}
            onChange={(disabledCategoryMode) => setRules({ disabledCategoryMode })}
            options={[
              { value: "moveToOther", label: "Move to Other" },
              { value: "leave", label: "Leave" },
            ]}
          />
        </Row>
        <Row index={5} title="Skip hidden and system files" hint="Keeps files like desktop.ini where Windows expects them.">
          <Toggle label="Skip hidden and system files" checked={rules.skipHidden} onChange={(skipHidden) => setRules({ skipHidden })} />
        </Row>
      </div>
    </div>
  );
}

function subfolderHint(mode: SubfolderMode, name: string) {
  switch (mode) {
    case "moveToExisting":
      return `Each folder moves, as it is, into "${name}".`;
    case "sortInside":
      return "Sorty looks inside folders and sorts their files too.";
    default:
      return "Folders stay exactly where they are.";
  }
}
