import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { api, baseName, plural, type HistoryEntry, type MoveRecord, type Settings } from "../lib/api";
import { Blob } from "../components/Blob";
import { Button, Icon, Segmented, bouncy } from "../components/ui";
import { useUndo } from "../components/UndoFlow";

interface Props {
  settings: Settings;
  toast: (msg: string) => void;
}

type Filter = "all" | "manual" | "scheduled";

const FILES_SHOWN = 40;

/** The folder a record landed in ("Images"), read from its path. */
function destFolder(m: MoveRecord): string {
  const parts = m.to.split(/[\\/]/);
  return parts[parts.length - 2] ?? "";
}

function dayLabel(ms: number): string {
  const d = new Date(ms);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(new Date()) - start(d)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

const time = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export function HistoryScreen({ settings, toast }: Props) {
  const [runs, setRuns] = useState<HistoryEntry[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const load = () => api.history().then(setRuns).catch(() => setRuns([]));
  useEffect(() => {
    load();
    const un = api.onHistoryChanged(load);
    return () => {
      un.then((f) => f());
    };
  }, []);

  // Look of each bucket: the category's blob if it still exists.
  const lookOf = useMemo(() => {
    const map = new Map(settings.rules.categories.map((c) => [c.id, { mascot: c.mascot, color: c.color }]));
    map.set("__other", { mascot: "cloud", color: "" });
    map.set("__existing", { mascot: "nest", color: "" });
    return (bucket: string) => map.get(bucket) ?? { mascot: "cloud", color: "" };
  }, [settings.rules.categories]);

  const q = query.trim().toLowerCase();
  const visible = useMemo(() => {
    if (!runs) return [];
    return runs
      .filter((r) => filter === "all" || (filter === "scheduled") === r.scheduled)
      .map((r) => ({ run: r, matches: q ? r.moved.filter((m) => baseName(m.from).toLowerCase().includes(q) || baseName(m.to).toLowerCase().includes(q)) : null }))
      .filter((x) => !x.matches || x.matches.length > 0);
  }, [runs, filter, q]);

  const groups = useMemo(() => {
    const out: { label: string; items: typeof visible }[] = [];
    for (const item of visible) {
      const label = dayLabel(item.run.finishedAt);
      const last = out[out.length - 1];
      if (last && last.label === label) last.items.push(item);
      else out.push({ label, items: [item] });
    }
    return out;
  }, [visible]);

  const undoFlow = useUndo({ toast, onDone: () => load() });
  const undoing = undoFlow.busyId;
  const clear = async () => {
    if (!confirmClear) return setConfirmClear(true);
    try {
      await api.clearHistory();
      setConfirmClear(false);
      toast("History cleared. Your files weren't touched.");
      load();
    } catch (e) {
      toast(String(e));
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">History</h1>
          <p className="page-sub">Your last 30 cleans and where every file went. You can undo the latest clean of each folder, whether you ran it or a schedule did.</p>
        </div>
      </div>

      {runs && runs.length > 0 && (
        <div className="history-tools">
          <label className="search">
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
              <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.8" fill="none" />
              <path d="M10.6 10.6L14 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Where did my file go? Type its name" aria-label="Search files in history" />
            {query && (
              <button className="search-clear" aria-label="Clear search" onClick={() => setQuery("")}>
                ×
              </button>
            )}
          </label>
          <Segmented<Filter>
            layoutId="history-filter"
            value={filter}
            onChange={setFilter}
            options={[
              { value: "all", label: "All" },
              { value: "manual", label: "Manual" },
              { value: "scheduled", label: "Scheduled" },
            ]}
          />
        </div>
      )}

      {runs && runs.length === 0 && (
        <motion.div className="empty card" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={bouncy}>
          <Blob mascot="pebble" size={130} mood="sleep" />
          <h2>Nothing here yet</h2>
          <p>Every clean shows up here, with where each file went.</p>
        </motion.div>
      )}

      {runs && runs.length > 0 && visible.length === 0 && (
        <div className="empty card slim">
          <Blob mascot="echo" size={90} mood="wow" watch={false} />
          <h2>No matches</h2>
          <p>{q ? `No file named like "${query.trim()}" in your history.` : "No cleans of this kind yet."}</p>
        </div>
      )}

      <div className="timeline">
        {groups.map((g) => (
          <section key={g.label} className="day-group">
            <h3 className="day-label">{g.label}</h3>
            <AnimatePresence initial={false}>
              {g.items.map(({ run, matches }, i) => (
                <RunCard
                  key={run.id}
                  run={run}
                  index={i}
                  matches={matches}
                  expanded={open === run.id || !!matches}
                  onToggle={() => setOpen(open === run.id ? null : run.id)}
                  canUndo={run.canUndo}
                  undoing={undoing === run.id}
                  disabled={undoing !== null}
                  onUndo={() => undoFlow.start(run.id, run.folder)}
                  lookOf={lookOf}
                  toast={toast}
                />
              ))}
            </AnimatePresence>
          </section>
        ))}
      </div>

      {runs && runs.length > 0 && (
        <div className="history-foot">
          <Button variant={confirmClear ? "danger" : "ghost"} onClick={clear}>
            {confirmClear ? "Tap again: Undo won't be possible after this" : "Clear history"}
          </Button>
          {confirmClear && (
            <Button variant="ghost" onClick={() => setConfirmClear(false)}>
              Keep it
            </Button>
          )}
        </div>
      )}
      {undoFlow.sheet}
    </div>
  );
}

// ---------------------------------------------------------------------------

function RunCard({
  run,
  index,
  matches,
  expanded,
  onToggle,
  canUndo,
  undoing,
  disabled,
  onUndo,
  lookOf,
  toast,
}: {
  run: HistoryEntry;
  index: number;
  matches: MoveRecord[] | null;
  expanded: boolean;
  onToggle: () => void;
  canUndo: boolean;
  undoing: boolean;
  disabled: boolean;
  onUndo: () => void;
  lookOf: (bucket: string) => { mascot: string; color: string };
  toast: (msg: string) => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const left = [...run.skipped, ...run.errors];

  // Buckets, biggest first.
  const buckets = useMemo(() => {
    const m = new Map<string, { bucket: string; label: string; count: number }>();
    for (const r of run.moved) {
      const b = m.get(r.bucket) ?? { bucket: r.bucket, label: destFolder(r), count: 0 };
      b.count++;
      m.set(r.bucket, b);
    }
    return [...m.values()].sort((a, b) => b.count - a.count);
  }, [run.moved]);

  const files = matches ?? run.moved;
  const restoredCount = run.moved.filter((m) => m.undo === "restored").length;
  const stayedCount = run.moved.filter((m) => m.undo === "missing" || m.undo === "changed").length;
  const partly = !run.undone && run.moved.some((m) => m.undo !== "pending");
  const shown = showAll ? files : files.slice(0, FILES_SHOWN);

  const reveal = (path: string) => api.revealFile(path).catch((e) => toast(String(e)));

  return (
    <motion.article
      layout
      className={`run card ${run.undone ? "is-undone" : ""}`}
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.95 }}
      transition={{ ...bouncy, delay: index * 0.04 }}
    >
      <button type="button" className="run-head" onClick={onToggle} aria-expanded={expanded}>
        <div className="run-crowd">
          {buckets.slice(0, 3).map((b, i) => {
            const look = lookOf(b.bucket);
            return (
              <span key={b.bucket} className="run-crowd-blob" style={{ zIndex: 3 - i }}>
                <Blob mascot={look.mascot} color={look.color} size={i === 0 ? 50 : 40} mood={run.undone ? "sleep" : "idle"} watch={false} />
              </span>
            );
          })}
        </div>
        <div className="run-text">
          <div className="run-title">
            {plural(run.moved.length, run.moved.some((m) => m.isDir) ? "item" : "file")} sorted in <b>{baseName(run.folder)}</b>
          </div>
          <div className="run-meta">
            <span>{time(run.finishedAt)}</span>
            <span className={`tag ${run.scheduled ? "tag-sched" : ""}`}>
              {run.scheduled ? Icon.clock : Icon.sparkle}
              {run.scheduled ? "Scheduled" : "Manual"}
            </span>
            {run.undone && (
              <span className="tag tag-undone">
                {Icon.undo}
                {stayedCount === 0 ? "Undone" : restoredCount === 0 ? "Couldn't undo" : `Undone, ${stayedCount} stayed`}
              </span>
            )}
            {partly && <span className="tag tag-undone">{Icon.undo}Partly undone</span>}
            {left.length > 0 && <span className="run-left">{left.length} stayed put</span>}
          </div>
        </div>
        <motion.span className="run-chevron" animate={{ rotate: expanded ? 180 : 0 }} transition={bouncy} aria-hidden>
          <svg width="16" height="16" viewBox="0 0 16 16"><path d="M4 6l4 4 4-4" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </motion.span>
      </button>

      <div className="run-chips">
        {buckets.map((b) => (
          <span key={b.bucket} className="chip">
            {b.label} <b>{b.count}</b>
          </span>
        ))}
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div className="run-body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: "spring", stiffness: 300, damping: 32 }}>
            <ul className="file-list">
              {shown.map((m) => {
                const now = m.undo === "restored" ? m.from : m.to;
                const renamedTo = m.renamed ? baseName(m.to) : null;
                const status =
                  m.undo === "restored"
                    ? "put back"
                    : m.undo === "missing"
                      ? "couldn't go back: moved or deleted after the clean"
                      : m.undo === "changed"
                        ? "stayed: changed after the clean"
                        : partly
                          ? "not back yet"
                          : null;
                return (
                  <li key={m.from + m.to} className="file-row">
                    <span className="file-icon">{m.isDir ? Icon.folder : <FileGlyph />}</span>
                    <span className="file-name" title={m.from}>
                      {baseName(m.from)}
                    </span>
                    <span className="file-arrow" aria-hidden>
                      →
                    </span>
                    <span className="file-dest">{m.undo === "restored" ? "put back" : destFolder(m)}</span>
                    {renamedTo && m.undo !== "restored" && <span className="file-renamed">renamed to {renamedTo}</span>}
                    {status && m.undo !== "restored" && <span className={`file-status ${m.undo}`}>{status}</span>}
                    <button type="button" className="file-reveal" onClick={() => reveal(now)} disabled={m.undo === "missing"}>
                      Show in folder
                    </button>
                  </li>
                );
              })}
            </ul>
            {files.length > shown.length && (
              <button type="button" className="show-more" onClick={() => setShowAll(true)}>
                Show all {files.length}
              </button>
            )}

            {left.length > 0 && !matches && (
              <div className="left-list">
                <div className="left-title">Stayed put</div>
                {left.map((p) => (
                  <div key={p.path} className="left-row">
                    <span className="file-name">{baseName(p.path)}</span>
                    <span className="left-reason">{p.reason}</span>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="run-actions">
        {canUndo && (
          <Button variant="secondary" icon={Icon.undo} onClick={onUndo} disabled={disabled}>
            {undoing ? "Checking…" : partly ? "Try the rest again" : "Undo this clean"}
          </Button>
        )}
        <Button variant="ghost" icon={Icon.open} onClick={() => api.openFolder(run.folder).catch((e) => toast(String(e)))}>
          Open folder
        </Button>
        <Button variant="ghost" onClick={onToggle}>
          {expanded ? "Hide files" : "See files"}
        </Button>
      </div>
    </motion.article>
  );
}

function FileGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
      <path d="M4 1.8h5l3.2 3.2v9.2H4z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M9 1.8V5h3.2" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}
