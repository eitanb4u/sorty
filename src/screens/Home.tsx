import { AnimatePresence, motion } from "motion/react";
import { open } from "@tauri-apps/plugin-dialog";
import { downloadDir } from "@tauri-apps/api/path";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  api,
  baseName,
  formatBytes,
  type BucketSummary,
  type ConflictChoice,
  type Plan,
  type RunReport,
  type Settings,
} from "../lib/api";
import { lookFor } from "../lib/mascots";
import { Blob, type Mood } from "../components/Blob";
import { Button, Count, Icon, Segmented, Sheet, bouncy, snappy } from "../components/ui";
import { useUndo } from "../components/UndoFlow";
import { files, folders, isHe, iso, items, t } from "../lib/i18n";

type Phase = "empty" | "scanning" | "ready" | "cleaning" | "done" | "error";

interface Flyer {
  id: number;
  bucket: string;
  mascot: string;
  color: string;
  share: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  delay: number;
}

interface Props {
  settings: Settings;
  onSettings: (s: Settings) => void;
  toast: (msg: string) => void;
}

const MAX_FLYERS = 42;

export function Home({ settings, onSettings, toast }: Props) {
  const [folder, setFolder] = useState<string | null>(settings.lastFolder);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [phase, setPhase] = useState<Phase>(settings.lastFolder ? "scanning" : "empty");
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<RunReport | null>(null);
  const [landed, setLanded] = useState<Record<string, number>>({});
  const [pulses, setPulses] = useState<Record<string, number>>({});
  const [flyers, setFlyers] = useState<Flyer[]>([]);
  const [pressing, setPressing] = useState(false);
  const [sheet, setSheet] = useState<"none" | "preview" | "conflicts" | "leftAlone">("none");
  const [decisions, setDecisions] = useState<Record<string, ConflictChoice>>({});
  // Undo on Home is only for the clean you just ran here, and only while it is
  // still the newest clean of this folder (a schedule may have run since).
  const [canUndo, setCanUndo] = useState(false);
  const reportRef = useRef<RunReport | null>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const launchRef = useRef<HTMLDivElement>(null);
  const remaining = useRef(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const scanRef = useRef<((silent?: boolean) => Promise<void>) | null>(null);
  // A clean elsewhere (a schedule, or Undo in History) may change this folder: look again.
  useEffect(() => {
    const un = api.onHistoryChanged(() => {
      if (phaseRef.current === "ready") scanRef.current?.(true);
      const mine = reportRef.current;
      if (mine)
        api
          .history()
          .then((h) => setCanUndo(!!h.find((r) => r.id === mine.id)?.canUndo))
          .catch(() => {});
    });
    return () => {
      un.then((f) => f());
    };
  }, []);
  // First run: start with the user's Downloads folder (nothing moves until they press Clean).
  useEffect(() => {
    if (folder) return;
    downloadDir()
      .then((d) => setFolder(d))
      .catch(() => setPhase("empty"));
  }, []);

  const scan = useCallback(
    async (silent = false) => {
      if (!folder) return;
      if (!silent) setPhase("scanning");
      try {
        const p = await api.scanFolder(folder);
        setPlan(p);
        setError(null);
        if (!silent || phaseRef.current === "error") setPhase("ready");
      } catch (e) {
        setPlan(null);
        setError(String(e));
        setPhase("error");
      }
    },
    [folder],
  );
  scanRef.current = scan;

  // Scan when the folder or the sorting rules change.
  useEffect(() => {
    if (folder && phaseRef.current !== "cleaning") scan();
  }, [folder, settings.rules]);

  // Rescan quietly when the user comes back to the window (files may have changed).
  useEffect(() => {
    const onFocus = () => {
      if (phaseRef.current === "ready" || phaseRef.current === "error") scan(true);
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [scan]);

  const chooseFolder = async () => {
    const picked = await open({ directory: true, multiple: false, defaultPath: folder ?? undefined, title: t("Choose a folder for Sorty to tidy", "בחרו תיקייה ש־Sorty תסדר") });
    if (typeof picked !== "string") return;
    setReport(null);
    setFolder(picked);
    onSettings({ ...settings, lastFolder: picked });
  };

  const total = plan?.moves.length ?? 0;
  const totalBytes = useMemo(() => plan?.moves.reduce((s, m) => s + m.size, 0) ?? 0, [plan]);
  const hasFolders = plan?.moves.some((m) => m.isDir) ?? false;
  const byItems = hasFolders || !!report?.moved.some((m) => m.isDir);
  const things = (n: number) => (byItems ? items(n) : files(n));

  // ---- The clean flow: preview → name clashes → run → flying files ----

  const startClean = () => {
    if (!plan || total === 0) return;
    if (settings.previewBeforeClean) setSheet("preview");
    else afterPreview();
  };

  const afterPreview = () => {
    if (!plan) return;
    const clashes = plan.moves.filter((m) => m.conflict);
    if (clashes.length > 0) {
      setDecisions(Object.fromEntries(clashes.map((m) => [m.source, "rename" as ConflictChoice])));
      setSheet("conflicts");
    } else {
      run({});
    }
  };

  const run = async (dec: Record<string, ConflictChoice>) => {
    if (!plan) return;
    setSheet("none");
    setLanded({});
    setPhase("cleaning");
    try {
      // A clash that appears after the user decided keeps both files (rename): nothing is ever overwritten.
      const rep = await api.runClean(plan.folder, plan.moves, dec, "rename");
      setReport(rep);
      reportRef.current = rep;
      setCanUndo(rep.moved.length > 0);
      launchFlyers(rep);
    } catch (e) {
      toast(String(e));
      setPhase("ready");
      scan(true);
    }
  };

  const launchFlyers = (rep: RunReport) => {
    const counts: Record<string, number> = {};
    rep.moved.forEach((m) => (counts[m.bucket] = (counts[m.bucket] ?? 0) + 1));
    const moved = rep.moved.length;
    const origin = launchRef.current?.getBoundingClientRect();
    if (moved === 0 || !origin) {
      setLanded(counts);
      finish();
      return;
    }
    const n = Math.min(moved, MAX_FLYERS);
    // Particles per bucket, at least one each, then shares of the real count.
    const per: [string, number[]][] = Object.entries(counts).map(([b, c]) => {
      const k = Math.max(1, Math.min(c, Math.round((c / moved) * n)));
      const shares = Array.from({ length: k }, (_, i) => Math.floor(c / k) + (i < c % k ? 1 : 0));
      return [b, shares];
    });
    // Interleave buckets so files fly everywhere at once.
    const queue: { bucket: string; share: number }[] = [];
    for (let i = 0; per.some(([, s]) => i < s.length); i++) {
      per.forEach(([b, s]) => i < s.length && queue.push({ bucket: b, share: s[i] }));
    }
    const stagger = Math.min(0.08, 1.5 / queue.length);
    const from = { x: origin.left + origin.width / 2, y: origin.top + origin.height / 2 };
    const list: Flyer[] = queue.map((q, i) => {
      const card = cardRefs.current[q.bucket]?.getBoundingClientRect();
      const to = card ? { x: card.left + card.width / 2, y: card.top + 56 } : from;
      const b = plan?.buckets.find((x) => x.id === q.bucket);
      return { id: i, bucket: q.bucket, mascot: b?.mascot ?? "cloud", color: b?.color ?? "", share: q.share, from, to, delay: i * stagger };
    });
    remaining.current = list.length;
    setFlyers(list);
    // Safety net: if animations are paused (window hidden), still finish.
    const longest = (list[list.length - 1]?.delay ?? 0) + 0.8;
    window.setTimeout(() => {
      if (remaining.current > 0) {
        remaining.current = 0;
        setLanded(counts);
        setFlyers([]);
        finish();
      }
    }, (longest + 1.5) * 1000);
  };

  const onLand = (f: Flyer) => {
    if (remaining.current <= 0) return;
    setLanded((l) => ({ ...l, [f.bucket]: (l[f.bucket] ?? 0) + f.share }));
    setPulses((p) => ({ ...p, [f.bucket]: (p[f.bucket] ?? 0) + 1 }));
    remaining.current -= 1;
    if (remaining.current <= 0) {
      setFlyers([]);
      finish();
    }
  };

  const finish = () => {
    // Exaggerated feedback: the big mascots hop when the last file lands.
    setPulses((p) => ({ ...p, __crowd: (p.__crowd ?? 0) + 1, __crowd2: (p.__crowd2 ?? 0) + 1 }));
    setPhase("done");
    scan(true);
  };

  const undoFlow = useUndo({
    toast,
    onHome: true,
    onDone: () => {
      setReport(null);
      reportRef.current = null;
      setCanUndo(false);
      setLanded({});
      scan();
    },
  });
  const undoing = !!report && undoFlow.busyId === report.id;
  const undo = () => report && undoFlow.start(report.id, report.folder);
  const backToReady = () => {
    setReport(null);
    reportRef.current = null;
    setCanUndo(false);
    setLanded({});
    setPhase("ready");
  };

  // ---- What the hero says and how the mascots feel ----

  const movedCount = report?.moved.length ?? 0;
  const notMoved = (report?.skipped.length ?? 0) + (report?.errors.length ?? 0);
  const usedFolders = new Set(report?.moved.map((m) => m.bucket)).size;

  let headline: React.ReactNode;
  let sub: string;
  let mood: Mood = "idle";
  switch (phase) {
    case "empty":
      headline = t("Pick a folder to tidy", "בחרו תיקייה לסידור");
      sub = t(
        "Sorty sorts everything in it into neat folders like Images, PDFs and Videos.",
        "‏Sorty מסדרת את כל מה שבתוכה לתיקיות מסודרות כמו תמונות, PDF וסרטונים.",
      );
      break;
    case "scanning":
      headline = t("Taking a look…", "מסתכלים…");
      sub = folder ? t(`Checking ${baseName(folder)}`, `בודקים את ${iso(baseName(folder))}`) : "";
      mood = "wow";
      break;
    case "error":
      headline = t("Can't tidy this one", "אי אפשר לסדר את התיקייה הזו");
      sub = error ?? "";
      mood = "sleep";
      break;
    case "cleaning":
      headline = t("Sorting…", "מסדרים…");
      sub = t(`Moving ${things(total)} into place`, `מעבירים ${things(total)} למקום`);
      mood = "wow";
      break;
    case "done": {
      headline = movedCount > 0 ? t("All tidy!", "הכול מסודר!") : t("Nothing moved", "שום דבר לא זז");
      const stayed = notMoved === 1 ? t("1 item stayed put.", "פריט אחד נשאר במקום.") : t(`${items(notMoved)} stayed put.`, `${items(notMoved)} נשארו במקום.`);
      const sorted = isHe()
        ? `${things(movedCount)} ${movedCount === 1 ? "סודר" : "סודרו"} ${usedFolders === 1 ? "לתיקייה אחת" : `ל־${usedFolders} תיקיות`}.`
        : `${things(movedCount)} sorted into ${folders(usedFolders)}.`;
      sub = movedCount > 0 ? sorted + (notMoved ? ` ${stayed}` : "") : stayed;
      mood = "happy";
      break;
    }
    default:
      if (total > 0) {
        headline = isHe() ? (
          <>
            {total === 1 ? (byItems ? "פריט אחד" : "קובץ אחד") : <><Count value={total} /> {byItems ? "פריטים" : "קבצים"}</>} לסידור
          </>
        ) : (
          <>
            <Count value={total} /> {byItems ? (total === 1 ? "item" : "items") : total === 1 ? "file" : "files"} to sort
          </>
        );
        sub = t(`in ${baseName(folder ?? "")} · ${formatBytes(totalBytes)}`, `ב־${iso(baseName(folder ?? ""))} · ${formatBytes(totalBytes)}`);
      } else {
        headline = t("Already tidy", "כבר מסודר");
        sub = t(`Nothing to sort in ${baseName(folder ?? "")} right now.`, `אין כרגע מה לסדר ב־${iso(baseName(folder ?? ""))}.`);
        mood = "sleep";
      }
  }

  const buckets = plan?.buckets ?? [];
  const leftAlone = plan?.leftAlone ?? [];

  return (
    <div className="home">
      <section className="hero card">
        <div className="hero-copy">
          <button className="folder-chip" onClick={chooseFolder} disabled={phase === "cleaning"} title={folder ?? undefined}>
            <span className="folder-chip-icon">{Icon.folder}</span>
            <span className="folder-chip-text">
              <span className="folder-chip-name">{folder ? baseName(folder) : t("No folder yet", "עוד אין תיקייה")}</span>
              <span className="folder-chip-path">{folder ?? t("Choose one to start", "בחרו אחת כדי להתחיל")}</span>
            </span>
            <span className="folder-chip-action">{t("Change", "החלפה")}</span>
          </button>

          <AnimatePresence mode="wait">
            <motion.div
              key={phase + (phase === "ready" && total === 0 ? "-tidy" : "")}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={snappy}
            >
              <h1 className="hero-title">{headline}</h1>
              <p className="hero-sub">{sub}</p>
            </motion.div>
          </AnimatePresence>

          <div className="hero-actions" ref={launchRef}>
            {phase === "done" ? (
              <>
                {movedCount > 0 && (
                  <Button size="lg" icon={Icon.open} onClick={() => folder && api.openFolder(folder).catch((e) => toast(String(e)))}>
                    {t("Open folder", "פתיחת התיקייה")}
                  </Button>
                )}
                {movedCount > 0 && canUndo && (
                  <Button size="lg" variant="secondary" icon={Icon.undo} onClick={undo} disabled={undoing}>
                    {undoing ? t("Putting back…", "מחזירים…") : t("Undo", "ביטול")}
                  </Button>
                )}
                <Button size="lg" variant="ghost" onClick={backToReady}>
                  {t("Done", "סיום")}
                </Button>
              </>
            ) : phase === "empty" || phase === "error" ? (
              <Button size="lg" icon={Icon.folder} onClick={chooseFolder}>
                {t("Choose folder", "בחירת תיקייה")}
              </Button>
            ) : (
              <>
                <Button
                  size="lg"
                  icon={Icon.sparkle}
                  onClick={startClean}
                  disabled={phase !== "ready" || total === 0}
                  onPressStart={() => setPressing(true)}
                  onPressEnd={() => setPressing(false)}
                  className="btn-clean"
                >
                  {phase === "cleaning" ? t("Sorting…", "מסדרים…") : total > 0 ? t("Clean up", "סידור") : t("Nothing to clean", "אין מה לסדר")}
                </Button>
                {phase === "ready" && total > 0 && !settings.previewBeforeClean && (
                  <Button size="lg" variant="ghost" icon={Icon.list} onClick={() => setSheet("preview")}>
                    {t("See the plan", "לראות את התוכנית")}
                  </Button>
                )}
              </>
            )}
          </div>

          {leftAlone.length > 0 && phase === "ready" && (
            <button className="link-quiet" onClick={() => setSheet("leftAlone")}>
              {leftAlone.length === 1
                ? t("1 item will stay put · why?", "פריט אחד יישאר במקום · למה?")
                : t(`${items(leftAlone.length)} will stay put · why?`, `${items(leftAlone.length)} יישארו במקום · למה?`)}
            </button>
          )}
          {phase === "done" && notMoved > 0 && report && (
            <ProblemList report={report} />
          )}
        </div>

        <div className="hero-crowd">
          <motion.div className="crowd crowd-left" animate={{ y: phase === "cleaning" ? -8 : 0 }} transition={bouncy}>
            <Blob mascot="bloom" size={120} mood={mood} windUp={pressing} pulse={pulses.__crowd} />
          </motion.div>
          <motion.div className="crowd crowd-mid" animate={{ y: phase === "cleaning" ? -14 : 0 }} transition={{ ...bouncy, delay: 0.05 }}>
            <Blob mascot="sprout" size={170} mood={mood} windUp={pressing} pulse={pulses.__crowd2} />
          </motion.div>
          <motion.div className="crowd crowd-right" animate={{ y: phase === "cleaning" ? -8 : 0 }} transition={{ ...bouncy, delay: 0.1 }}>
            <Blob mascot="wave" size={124} mood={mood} windUp={pressing} pulse={pulses.__crowd} />
          </motion.div>
        </div>
      </section>

      <div className="section-head">
        <h2>{phase === "done" ? t("Where everything went", "לאן הכול הלך") : t("Where things will go", "לאן הדברים ילכו")}</h2>
        {plan && <span className="section-note">{t("Sorty only moves files. Nothing is ever deleted.", "‏Sorty רק מעבירה קבצים. שום דבר לא נמחק אף פעם.")}</span>}
      </div>

      <motion.div className="bucket-grid" layout>
        {buckets.map((b, i) => (
          <BucketCard
            key={b.id}
            bucket={b}
            index={i}
            phase={phase}
            landed={landed[b.id] ?? 0}
            pulse={pulses[b.id] ?? 0}
            folder={folder}
            refCb={(el) => (cardRefs.current[b.id] = el)}
            toast={toast}
          />
        ))}
      </motion.div>

      {/* Files flying in arcs to their new homes */}
      <div className="flyer-layer" aria-hidden>
        {flyers.map((f) => (
          <FlyingFile key={f.id} flyer={f} onLand={onLand} />
        ))}
      </div>

      <PreviewSheet
        open={sheet === "preview"}
        plan={plan}
        onClose={() => setSheet("none")}
        onConfirm={afterPreview}
      />
      <ConflictSheet
        open={sheet === "conflicts"}
        plan={plan}
        decisions={decisions}
        setDecisions={setDecisions}
        onClose={() => setSheet("none")}
        onConfirm={() => run(decisions)}
      />
      <Sheet open={sheet === "leftAlone"} onClose={() => setSheet("none")}>
        <h2 className="sheet-title">{t("Staying put", "נשארים במקום")}</h2>
        <p className="sheet-sub">
          {t("Sorty leaves these alone so nothing breaks. You can change most of this in Settings.", "‏Sorty לא נוגעת באלה כדי ששום דבר לא יישבר. את רוב זה אפשר לשנות בהגדרות.")}
        </p>
        <ul className="sheet-list">
          {leftAlone.map((l) => (
            <li key={l.path} className="sheet-row">
              <span className="row-name">{baseName(l.path)}</span>
              <span className="row-meta">{l.reason}</span>
            </li>
          ))}
        </ul>
        <div className="sheet-footer">
          <Button onClick={() => setSheet("none")}>{t("Got it", "הבנתי")}</Button>
        </div>
      </Sheet>
      {undoFlow.sheet}
    </div>
  );
}

// ---------------------------------------------------------------------------

function BucketCard({
  bucket,
  index,
  phase,
  landed,
  pulse,
  folder,
  refCb,
  toast,
}: {
  bucket: BucketSummary;
  index: number;
  phase: Phase;
  landed: number;
  pulse: number;
  folder: string | null;
  refCb: (el: HTMLDivElement | null) => void;
  toast: (m: string) => void;
}) {
  const [hover, setHover] = useState(false);
  const showLanded = phase === "cleaning" || phase === "done";
  const n = showLanded ? landed : bucket.count;
  const empty = n === 0;
  const mood: Mood = landed > 0 && showLanded ? "happy" : empty ? "sleep" : hover ? "wow" : "idle";
  const path = folder ? `${folder.replace(/[\\/]+$/, "")}\\${bucket.folderName}` : null;
  const look = lookFor(bucket.mascot, bucket.color);
  const isFolders = bucket.id === "__existing";

  return (
    <motion.div
      ref={refCb}
      className={`bucket card ${empty ? "is-empty" : ""}`}
      initial={{ opacity: 0, y: 24, scale: 0.94 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ ...bouncy, delay: index * 0.035 }}
      whileHover={{ y: -5 }}
      onHoverStart={() => setHover(true)}
      onHoverEnd={() => setHover(false)}
      onClick={() => path && showLanded && landed > 0 && api.openFolder(path).catch((e) => toast(String(e)))}
      style={{ ["--accent" as string]: look.from, cursor: showLanded && landed > 0 ? "pointer" : "default" }}
      title={showLanded && landed > 0 ? t(`Open ${bucket.folderName}`, `פתיחת ${iso(bucket.folderName)}`) : undefined}
    >
      <div className="bucket-blob">
        <Blob mascot={bucket.mascot} color={bucket.color} size={84} mood={mood} pulse={pulse} />
      </div>
      <div className="bucket-name">{bucket.name}</div>
      <div className="bucket-meta">
        {showLanded ? (
          landed > 0 ? (
            <span className="bucket-landed">
              +<Count value={landed} /> {t("sorted", "סודרו")}
            </span>
          ) : (
            <span>—</span>
          )
        ) : empty ? (
          <span>{t("Nothing here", "אין כאן כלום")}</span>
        ) : (
          <span>
            <Count value={bucket.count} />{" "}
            {isFolders ? (bucket.count === 1 ? t("folder", "תיקייה") : t("folders", "תיקיות")) : bucket.count === 1 ? t("file", "קובץ") : t("files", "קבצים")}
            {!isFolders && ` · ${formatBytes(bucket.bytes)}`}
          </span>
        )}
      </div>
    </motion.div>
  );
}

const FlyingFile = memo(
  function FlyingFile({ flyer, onLand }: { flyer: Flyer; onLand: (f: Flyer) => void }) {
  const look = lookFor(flyer.mascot, flyer.color);
  const { from, to } = flyer;
  // Fixed once per file so re-renders never restart the flight.
  const [mid] = useState(() => ({ x: (from.x + to.x) / 2 + (to.x - from.x) * 0.1, y: Math.min(from.y, to.y) - 90 - Math.random() * 60 }));
  return (
    <motion.div
      className="flyer"
      style={{ background: `linear-gradient(135deg, ${look.from}, ${look.to})` }}
      initial={{ x: from.x, y: from.y, scale: 0.2, rotate: -30, opacity: 0 }}
      animate={{
        x: [from.x, mid.x, to.x],
        y: [from.y, mid.y, to.y],
        scale: [0.4, 1.15, 0.5],
        rotate: [-30, 20, 0],
        opacity: [1, 1, 0.9],
      }}
      transition={{ duration: 0.8, delay: flyer.delay, times: [0, 0.45, 1], ease: ["easeOut", "easeIn"] }}
      onAnimationComplete={() => onLand(flyer)}
    />
  );
  },
  (a, b) => a.flyer === b.flyer,
);


function PreviewSheet({ open, plan, onClose, onConfirm }: { open: boolean; plan: Plan | null; onClose: () => void; onConfirm: () => void }) {
  const groups = plan?.buckets.filter((b) => b.count > 0) ?? [];
  const total = plan?.moves.length ?? 0;
  return (
    <Sheet open={open} onClose={onClose} width={600}>
      <h2 className="sheet-title">{t("Here's the plan", "זאת התוכנית")}</h2>
      <p className="sheet-sub">
        {isHe()
          ? `${items(total)} ${total === 1 ? "יעבור" : "יעברו"} ${groups.length === 1 ? "לתיקייה אחת" : `ל־${groups.length} תיקיות`}. שום דבר לא נמחק, ואפשר לבטל.`
          : `${items(total)} will move into ${folders(groups.length)}. Nothing is deleted, and you can undo it.`}
      </p>
      <div className="sheet-list">
        {groups.map((b) => {
          const inBucket = plan!.moves.filter((m) => m.bucket === b.id);
          return (
            <div key={b.id} className="preview-group">
              <div className="preview-head">
                <Blob mascot={b.mascot} color={b.color} size={34} watch={false} />
                <span className="preview-name">{b.folderName}</span>
                <span className="preview-count">{b.count.toLocaleString()}</span>
              </div>
              <div className="preview-files">
                {inBucket.slice(0, 8).map((m) => (
                  <span key={m.source} className={`file-pill ${m.conflict ? "is-clash" : ""}`} title={m.source}>
                    {m.fileName}
                  </span>
                ))}
                {inBucket.length > 8 && <span className="file-more">{t(`+${(inBucket.length - 8).toLocaleString()} more`, `ועוד ${(inBucket.length - 8).toLocaleString()}`)}</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="sheet-footer">
        <Button variant="ghost" onClick={onClose}>
          {t("Cancel", "ביטול")}
        </Button>
        <Button icon={Icon.sparkle} onClick={onConfirm}>
          {t(`Clean up ${total.toLocaleString()}`, `סידור ${total.toLocaleString()}`)}
        </Button>
      </div>
    </Sheet>
  );
}

function ConflictSheet({
  open,
  plan,
  decisions,
  setDecisions,
  onClose,
  onConfirm,
}: {
  open: boolean;
  plan: Plan | null;
  decisions: Record<string, ConflictChoice>;
  setDecisions: (d: Record<string, ConflictChoice>) => void;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const clashes = plan?.moves.filter((m) => m.conflict) ?? [];
  const setAll = (c: ConflictChoice) => setDecisions(Object.fromEntries(clashes.map((m) => [m.source, c])));
  const renames = Object.values(decisions).filter((d) => d === "rename").length;
  const first = clashes[0]?.fileName ?? "photo.jpg";
  const dot = first.lastIndexOf(".");
  const renamedEx = dot > 0 ? `${first.slice(0, dot)} (1)${first.slice(dot)}` : `${first} (1)`;
  const example = t(`${first} becomes ${renamedEx}`, `\u2068${first}\u2069 הופך ל־\u2068${renamedEx}\u2069`);
  return (
    <Sheet open={open} onClose={onClose} width={620}>
      <h2 className="sheet-title">
        {clashes.length === 1 ? t("One name is taken", "שם אחד כבר תפוס") : t(`${clashes.length} names are taken`, `${clashes.length} שמות כבר תפוסים`)}
      </h2>
      <p className="sheet-sub">
        {isHe() ? (
          <>
            בתיקייה החדשה כבר יש קובץ עם אותו שם. <b>שינוי שם</b> שומר את שניהם ({example}). <b>דילוג</b> משאיר אותו במקום.
          </>
        ) : (
          <>
            A file with the same name is already in the new folder. <b>Rename</b> keeps both ({example}). <b>Skip</b> leaves it where it is.
          </>
        )}
      </p>
      <div className="sheet-quick">
        <Button variant="secondary" onClick={() => setAll("rename")}>
          {t("Rename all", "שינוי שם לכולם")}
        </Button>
        <Button variant="secondary" onClick={() => setAll("skip")}>
          {t("Skip all", "דילוג על כולם")}
        </Button>
      </div>
      <ul className="sheet-list">
        {clashes.map((m, i) => (
          <li key={m.source} className="sheet-row">
            <span className="row-text">
              <span className="row-name">{m.fileName}</span>
              <span className="row-meta">{t(`into ${baseName(m.destDir)}`, `אל ${iso(baseName(m.destDir))}`)}</span>
            </span>
            <Segmented
              layoutId={`clash-${i}`}
              value={decisions[m.source] ?? "rename"}
              options={[
                { value: "rename", label: t("Rename", "שינוי שם") },
                { value: "skip", label: t("Skip", "דילוג") },
              ]}
              onChange={(v) => setDecisions({ ...decisions, [m.source]: v })}
            />
          </li>
        ))}
      </ul>
      <div className="sheet-footer">
        <Button variant="ghost" onClick={onClose}>
          {t("Cancel", "ביטול")}
        </Button>
        <Button icon={Icon.sparkle} onClick={onConfirm}>
          {t("Continue", "המשך")}
          {renames ? t(` · rename ${renames}`, ` · שינוי שם ל־${renames}`) : ""}
        </Button>
      </div>
    </Sheet>
  );
}

function ProblemList({ report }: { report: RunReport }) {
  const [open, setOpen] = useState(false);
  const all = [...report.skipped, ...report.errors];
  return (
    <div className="problems">
      <button className="link-quiet" onClick={() => setOpen(!open)}>
        {open ? t("Hide what stayed put", "הסתרת מה שנשאר במקום") : t("See what stayed put", "לראות מה נשאר במקום")}
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul className="problem-list" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}>
            {all.map((p) => (
              <li key={p.path}>
                <b>{baseName(p.path)}</b> · {p.reason}
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
