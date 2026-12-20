import { AnimatePresence, motion, useAnimate } from "motion/react";
import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useRef, useState } from "react";
import { api, baseName, type Repeat, type Schedule, type ScheduleInfo, type Settings } from "../lib/api";
import { clock, countdown, dayShort, describe, uses12h, weekOrder, when, workWeek } from "../lib/time";
import { iso, t } from "../lib/i18n";
import { Blob } from "../components/Blob";
import { Button, Icon, Segmented, Sheet, Toggle, bouncy } from "../components/ui";

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  toast: (msg: string) => void;
}

const MASCOTS = ["wave", "bloom", "sprout", "ember", "echo", "mint", "pebble", "pixel"];

export function SchedulesScreen({ settings, onSettings, toast }: Props) {
  const schedules = settings.schedules;
  const [status, setStatus] = useState<Record<string, ScheduleInfo>>({});
  const [editing, setEditing] = useState<{ draft: Schedule; isNew: boolean } | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [, tick] = useState(0);

  const refresh = () =>
    api
      .scheduleStatus()
      .then((list) => setStatus(Object.fromEntries(list.map((s) => [s.id, s]))))
      .catch(() => {});

  useEffect(() => {
    refresh();
    const un = api.onSchedulesChanged(refresh);
    // Keep "in 2 h 5 min" fresh.
    const t = window.setInterval(() => tick((n) => n + 1), 30_000);
    return () => {
      un.then((f) => f());
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    refresh();
  }, [schedules]);

  const save = (next: Schedule[]) => onSettings({ ...settings, schedules: next });

  const addNew = () =>
    setEditing({
      isNew: true,
      draft: {
        id: `sched-${Date.now()}`,
        folder: settings.lastFolder ?? "",
        repeat: "daily",
        days: workWeek(),
        hour: 22,
        minute: 0,
        enabled: true,
        catchUp: true,
        activeSince: Date.now(),
      },
    });

  const runNow = async (s: Schedule) => {
    setRunning(s.id);
    try {
      const msg = await api.runScheduleNow(s.id);
      toast(`${baseName(s.folder)}: ${msg}`);
    } catch (e) {
      toast(String(e));
    } finally {
      setRunning(null);
      refresh();
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">{t("Schedules", "תזמונים")}</h1>
          <p className="page-sub">
            {t(
              "Sorty tidies these folders on its own, even when the window is closed. Name clashes are renamed automatically, and you can undo the latest clean.",
              "‏Sorty מסדרת את התיקיות האלה בעצמה, גם כשהחלון סגור. כששם כבר תפוס, השם משתנה אוטומטית, ואפשר לבטל את הסידור האחרון.",
            )}
          </p>
        </div>
        <div className="page-actions">
          <Button onClick={addNew} icon={<span className="plus">+</span>}>
            {t("New schedule", "תזמון חדש")}
          </Button>
        </div>
      </div>

      {schedules.length === 0 ? (
        <motion.div className="empty card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={bouncy}>
          <Blob mascot="wave" size={130} mood="sleep" />
          <h2>{t("No schedules yet", "עוד אין תזמונים")}</h2>
          <p>{t(`For example: tidy Downloads every day at ${clock(22, 0)}.`, `לדוגמה: לסדר את ההורדות כל יום ב־${clock(22, 0)}.`)}</p>
          <Button size="lg" onClick={addNew} icon={<span className="plus">+</span>}>
            {t("New schedule", "תזמון חדש")}
          </Button>
        </motion.div>
      ) : (
        <div className="sched-grid">
          <AnimatePresence initial={false}>
            {schedules.map((s, i) => {
              const st = status[s.id];
              const isRunning = running === s.id;
              return (
                <motion.div
                  key={s.id}
                  layout
                  className={`sched card ${s.enabled ? "" : "is-off"}`}
                  initial={{ opacity: 0, y: 20, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ ...bouncy, delay: i * 0.04 }}
                  whileHover={{ y: -3 }}
                >
                  <div className="sched-top">
                    <Blob mascot={MASCOTS[i % MASCOTS.length]} size={64} mood={isRunning ? "wow" : s.enabled ? "idle" : "sleep"} watch={false} />
                    <div className="sched-title">
                      <span className="sched-folder" title={s.folder}>
                        {s.folder ? baseName(s.folder) : t("No folder", "אין תיקייה")}
                      </span>
                      <span className="sched-when">{describe(s)}</span>
                    </div>
                    <Toggle
                      label={t(`${baseName(s.folder)} schedule on or off`, `הפעלה או כיבוי של התזמון של ${iso(baseName(s.folder))}`)}
                      checked={s.enabled}
                      onChange={(enabled) => save(schedules.map((x) => (x.id === s.id ? { ...x, enabled, activeSince: enabled ? Date.now() : x.activeSince } : x)))}
                    />
                  </div>

                  <div className="sched-facts">
                    <div className="fact">
                      <span className="fact-label">{t("Next", "הבא")}</span>
                      <span className="fact-value">
                        {s.enabled && st?.nextRun ? (
                          <>
                            {when(st.nextRun)} <span className="fact-soft">· {countdown(st.nextRun)}</span>
                          </>
                        ) : (
                          <span className="fact-soft">{t("Paused", "מושהה")}</span>
                        )}
                      </span>
                    </div>
                    <div className="fact">
                      <span className="fact-label">{t("Last", "אחרון")}</span>
                      <span className="fact-value">
                        {st?.lastRun ? (
                          <>
                            <span className={`dot ${st.lastOk ? "ok" : "bad"}`} />
                            {when(st.lastRun)} <span className="fact-soft">· {st.lastResult}</span>
                          </>
                        ) : (
                          <span className="fact-soft">{t("Hasn't run yet", "עוד לא רץ")}</span>
                        )}
                      </span>
                    </div>
                  </div>

                  <div className="sched-actions">
                    <Button variant="secondary" icon={Icon.sparkle} onClick={() => runNow(s)} disabled={isRunning || !s.folder}>
                      {isRunning ? t("Sorting…", "מסדרים…") : t("Run now", "להריץ עכשיו")}
                    </Button>
                    <Button variant="ghost" onClick={() => setEditing({ draft: { ...s, days: [...s.days] }, isNew: false })}>
                      {t("Edit", "עריכה")}
                    </Button>
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
      )}

      <div className="tray-note">
        <span className="tray-dot" />
        {settings.startWithWindows
          ? t("Sorty starts with Windows and waits quietly in the tray, so schedules always run.", "‏Sorty עולה עם Windows ומחכה בשקט באזור ההודעות, כך שהתזמונים תמיד רצים.")
          : t(
              "Sorty won't start with Windows (see Settings). Schedules only run while Sorty is open or in the tray.",
              "‏Sorty לא תעלה עם Windows (ראו הגדרות). תזמונים רצים רק כש־Sorty פתוחה או באזור ההודעות.",
            )}
      </div>

      <ScheduleEditor
        editing={editing}
        onClose={() => setEditing(null)}
        onSave={(draft, isNew) => {
          const fresh = { ...draft, activeSince: Date.now() };
          save(isNew ? [...schedules, fresh] : schedules.map((s) => (s.id === draft.id ? fresh : s)));
          setEditing(null);
          toast(t(`Scheduled: ${baseName(draft.folder)}, ${describe(draft).toLowerCase()}.`, `תוזמן: ${iso(baseName(draft.folder))}, ${describe(draft)}.`));
        }}
        onDelete={(id) => {
          save(schedules.filter((s) => s.id !== id));
          setEditing(null);
          toast(t("Schedule deleted.", "התזמון נמחק."));
        }}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function ScheduleEditor({
  editing,
  onClose,
  onSave,
  onDelete,
}: {
  editing: { draft: Schedule; isNew: boolean } | null;
  onClose: () => void;
  onSave: (s: Schedule, isNew: boolean) => void;
  onDelete: (id: string) => void;
}) {
  const [d, setD] = useState<Schedule | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [folderError, setFolderError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) return;
    setD(editing.draft);
    setConfirmDelete(false);
    setFolderError(null);
  }, [editing]);

  if (!d) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const set = (patch: Partial<Schedule>) => setD({ ...d, ...patch });

  const pickFolder = async () => {
    const picked = await open({ directory: true, multiple: false, defaultPath: d.folder || undefined, title: t("Choose a folder to tidy on a schedule", "בחרו תיקייה לסידור מתוזמן") });
    if (typeof picked === "string") set({ folder: picked });
  };

  const save = async () => {
    if (!d.folder) return setFolderError(t("Choose a folder first.", "קודם בחרו תיקייה."));
    if (d.repeat === "weekly" && d.days.length === 0) return;
    // Check the folder now (exists, not a system folder) so the schedule won't fail later.
    try {
      await api.scanFolder(d.folder);
    } catch (e) {
      return setFolderError(String(e));
    }
    onSave(d, editing!.isNew);
  };

  const toggleDay = (i: number) => set({ days: d.days.includes(i) ? d.days.filter((x) => x !== i) : [...d.days, i].sort() });

  return (
    <Sheet open={!!editing} onClose={onClose} width={600}>
      <div className="editor">
        <div className="editor-hero">
          <Blob mascot="wave" size={96} mood="happy" />
          <div>
            <h2 className="sheet-title">{editing?.isNew ? t("New schedule", "תזמון חדש") : t("Edit schedule", "עריכת תזמון")}</h2>
            <p className="sheet-sub">
              {d.folder ? t(`${baseName(d.folder)}, ${describe(d).toLowerCase()}`, `${iso(baseName(d.folder))}, ${describe(d)}`) : t("Pick a folder and a time.", "בחרו תיקייה ושעה.")}
            </p>
          </div>
        </div>

        <div className="editor-scroll">
          <div className="field">
            <span className="field-label">{t("Folder", "תיקייה")}</span>
            <button type="button" className="folder-chip wide" onClick={pickFolder}>
              <span className="folder-chip-icon">{Icon.folder}</span>
              <span className="folder-chip-text">
                <span className="folder-chip-name">{d.folder ? baseName(d.folder) : t("Choose a folder", "בחירת תיקייה")}</span>
                <span className="folder-chip-path">{d.folder || t("Any folder, like Downloads or Desktop", "כל תיקייה, כמו הורדות או שולחן העבודה")}</span>
              </span>
              <span className="folder-chip-action">{d.folder ? t("Change", "החלפה") : t("Choose", "בחירה")}</span>
            </button>
            {folderError && <span className="field-error">{folderError}</span>}
          </div>

          <div className="field">
            <span className="field-label">{t("Repeat", "חזרה")}</span>
            <Segmented<Repeat>
              layoutId="repeat"
              value={d.repeat}
              onChange={(repeat) => set({ repeat })}
              options={[
                { value: "daily", label: t("Every day", "כל יום") },
                { value: "weekly", label: t("Some days", "ימים מסוימים") },
                { value: "hourly", label: t("Every hour", "כל שעה") },
              ]}
            />
          </div>

          <AnimatePresence initial={false}>
            {d.repeat === "weekly" && (
              <motion.div className="field" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={bouncy}>
                <span className="field-label">{t("Days", "ימים")}</span>
                <div className="day-row">
                  {weekOrder().map((i) => (
                    <motion.button key={i} type="button" className={`day ${d.days.includes(i) ? "on" : ""}`} onClick={() => toggleDay(i)} whileTap={{ scale: 0.88 }} transition={bouncy}>
                      {dayShort(i)}
                    </motion.button>
                  ))}
                </div>
                {d.days.length === 0 && <span className="field-error">{t("Pick at least one day.", "בחרו לפחות יום אחד.")}</span>}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="field">
            <span className="field-label">{d.repeat === "hourly" ? t("Minute past the hour", "דקות אחרי השעה העגולה") : t("Time", "שעה")}</span>
            <TimePicker hour={d.hour} minute={d.minute} hourly={d.repeat === "hourly"} onChange={(hour, minute) => set({ hour, minute })} />
          </div>

          <div className="setting-row compact">
            <div className="setting-text">
              <div className="setting-title">{t("Catch up if missed", "השלמה אם פוספס")}</div>
              <div className="setting-hint">{t("If the PC was off at that time, clean once when it's back on.", "אם המחשב היה כבוי בזמן הזה, הסידור ירוץ פעם אחת כשהמחשב יידלק.")}</div>
            </div>
            <Toggle label={t("Catch up if missed", "השלמה אם פוספס")} checked={d.catchUp} onChange={(catchUp) => set({ catchUp })} />
          </div>
        </div>

        <div className="sheet-footer editor-footer">
          {!editing?.isNew && (
            <Button variant={confirmDelete ? "danger" : "ghost"} className="footer-left" onClick={() => (confirmDelete ? onDelete(d.id) : setConfirmDelete(true))}>
              {confirmDelete ? t("Tap again to delete", "לחצו שוב למחיקה") : t("Delete", "מחיקה")}
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            {t("Cancel", "ביטול")}
          </Button>
          <Button onClick={save} disabled={d.repeat === "weekly" && d.days.length === 0}>
            {editing?.isNew ? t("Add schedule", "הוספת תזמון") : t("Save", "שמירה")}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------

/**
 * Two little wheels (hour, minute) plus AM/PM when Windows uses a 12-hour clock.
 * Arrow buttons jump minutes by 5; the mouse wheel and the keyboard arrows move
 * by 1; clicking a number lets you type it.
 */
function TimePicker({ hour, minute, hourly, onChange }: { hour: number; minute: number; hourly: boolean; onChange: (h: number, m: number) => void }) {
  const pm = hour >= 12;
  const twelve = uses12h();
  const shownHour = twelve ? ((hour + 11) % 12) + 1 : hour;
  const stepHour = (delta: number) => onChange((hour + delta + 24) % 24, minute);
  const stepMinute = (delta: number, coarse: boolean) => {
    if (!coarse) return onChange(hour, (minute + delta + 60) % 60);
    // Jump to the next multiple of 5 in that direction: 16 → 20 up, 16 → 15 down.
    const next = delta > 0 ? Math.floor(minute / 5) * 5 + 5 : Math.ceil(minute / 5) * 5 - 5;
    onChange(hour, (next + 60) % 60);
  };
  const typeHour = (n: number) => {
    if (twelve) {
      if (n < 1 || n > 12) return false;
      onChange((n % 12) + (pm ? 12 : 0), minute);
    } else {
      if (n < 0 || n > 23) return false;
      onChange(n, minute);
    }
    return true;
  };
  const typeMinute = (n: number) => {
    if (n < 0 || n > 59) return false;
    onChange(hour, n);
    return true;
  };

  return (
    <div className="time-block">
      <div className="time-picker">
        {!hourly && (
          <>
            <Wheel value={twelve ? String(shownHour) : String(hour).padStart(2, "0")} onStep={(d) => stepHour(d)} onType={typeHour} label={t("Hour", "שעה")} />
            <span className="time-colon">:</span>
          </>
        )}
        {hourly && <span className="time-colon">:</span>}
        <Wheel value={String(minute).padStart(2, "0")} onStep={stepMinute} onType={typeMinute} label={t("Minute", "דקה")} />
        {twelve && !hourly && (
          <Segmented<"am" | "pm">
            layoutId="ampm"
            value={pm ? "pm" : "am"}
            onChange={(v) => onChange(v === "pm" ? (hour % 12) + 12 : hour % 12, minute)}
            options={[
              { value: "am", label: "AM" },
              { value: "pm", label: "PM" },
            ]}
          />
        )}
        {!hourly && <span className="time-preview">{clock(hour, minute)}</span>}
      </div>
      <span className="time-hint">
        {t("Arrows jump 5 minutes. Scroll on a number to move by 1, or click it to type.", "החצים קופצים ב־5 דקות. גלילה על מספר מזיזה ב־1, ולחיצה עליו מאפשרת להקליד.")}
      </span>
    </div>
  );
}

function Wheel({
  value,
  onStep,
  onType,
  label,
}: {
  value: string;
  /** coarse = the arrow buttons; fine = mouse wheel and keyboard arrows. */
  onStep: (d: number, coarse: boolean) => void;
  /** Returns false when the typed number is out of range. */
  onType: (n: number) => boolean;
  label: string;
}) {
  const [dir, setDir] = useState(1);
  const [typing, setTyping] = useState<string | null>(null);
  const [ref, animate] = useAnimate<HTMLDivElement>();
  const shake = () => animate(ref.current, { x: [0, -6, 6, -4, 4, 0] }, { duration: 0.35 });
  const stepRef = useRef<(d: number, coarse: boolean) => void>(() => {});

  const step = (d: number, coarse: boolean) => {
    setDir(d);
    onStep(d, coarse);
  };
  stepRef.current = step;

  // A native listener so the wheel changes the number instead of scrolling the sheet.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY !== 0) stepRef.current(e.deltaY < 0 ? 1 : -1, false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const commit = () => {
    if (typing === null) return;
    const text = typing.trim();
    if (text !== "" && (!/^\d{1,2}$/.test(text) || !onType(Number(text)))) {
      shake();
      return;
    }
    setTyping(null);
  };

  return (
    <div
      ref={ref}
      className="wheel"
      aria-label={label}
      tabIndex={typing === null ? 0 : -1}
      onKeyDown={(e) => {
        if (typing !== null) return;
        if (e.key === "ArrowUp") (e.preventDefault(), step(1, false));
        if (e.key === "ArrowDown") (e.preventDefault(), step(-1, false));
        if (/^\d$/.test(e.key)) setTyping(e.key);
      }}
    >
      <button type="button" className="wheel-btn" aria-label={t(`${label} up`, `${label} למעלה`)} onClick={() => step(1, true)}>
        <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 9l4-4 4 4" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <div className="wheel-window" onClick={() => typing === null && setTyping("")} title={t("Click to type", "לחצו כדי להקליד")}>
        {typing !== null ? (
          <input
            className="wheel-input"
            autoFocus
            inputMode="numeric"
            maxLength={2}
            value={typing}
            placeholder={value}
            aria-label={t(`Type the ${label.toLowerCase()}`, `הקלדת ${label}`)}
            onChange={(e) => setTyping(e.target.value.replace(/\D/g, ""))}
            onBlur={() => {
              commit();
              setTyping(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setTyping(null);
            }}
          />
        ) : (
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={value}
              className="wheel-value"
              initial={{ y: dir > 0 ? 22 : -22, opacity: 0, scale: 0.8 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: dir > 0 ? -22 : 22, opacity: 0, scale: 0.8 }}
              transition={bouncy}
            >
              {value}
            </motion.span>
          </AnimatePresence>
        )}
      </div>
      <button type="button" className="wheel-btn" aria-label={t(`${label} down`, `${label} למטה`)} onClick={() => step(-1, true)}>
        <svg width="14" height="14" viewBox="0 0 14 14"><path d="M3 5l4 4 4-4" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </div>
  );
}