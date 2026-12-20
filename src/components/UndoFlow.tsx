import { useState } from "react";
import { api, baseName, type UndoCheck, type UndoReport } from "../lib/api";
import { isHe, iso, items, t } from "../lib/i18n";
import { Blob } from "./Blob";
import { Button, Icon, Sheet } from "./ui";

/**
 * Undo, the careful way. First Sorty checks what can safely go back.
 * If everything can, it just does it. If the user changed things after the
 * clean (moved, deleted, edited a file, or put a new file with the same name
 * in the old spot), a sheet explains what can't go back before anything moves.
 */
export function useUndo({ toast, onDone, onHome = false }: { toast: (msg: string) => void; onDone?: (r: UndoReport) => void; onHome?: boolean }) {
  const [pending, setPending] = useState<{ id: string; folder: string; check: UndoCheck } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const run = async (id: string) => {
    setBusyId(id);
    try {
      const r = await api.undoRun(id);
      toast(summary(r, onHome));
      onDone?.(r);
    } catch (e) {
      toast(String(e));
    } finally {
      setBusyId(null);
      setPending(null);
    }
  };

  const start = async (id: string, folder: string) => {
    setBusyId(id);
    try {
      const check = await api.checkUndo(id);
      if (!check.blocked && check.issues.length === 0) return run(id);
      setPending({ id, folder, check });
    } catch (e) {
      toast(String(e));
    } finally {
      setBusyId((b) => (b === id ? null : b));
    }
  };

  const sheet = (
    <Sheet open={!!pending} onClose={() => setPending(null)} width={580}>
      {pending && <UndoSheet folder={pending.folder} check={pending.check} onCancel={() => setPending(null)} onConfirm={() => run(pending.id)} busy={busyId === pending.id} />}
    </Sheet>
  );

  return { start, sheet, busyId };
}

function summary(r: UndoReport, onHome: boolean): string {
  const parts: string[] = [];
  parts.push(
    r.restored > 0
      ? t(`Put back ${items(r.restored)}.`, r.restored === 1 ? "פריט אחד חזר למקומו." : `${items(r.restored)} חזרו למקומם.`)
      : t("Nothing went back.", "שום דבר לא חזר."),
  );
  // Items still waiting (fixable) plus items that can never go back.
  const fixable = r.issues.filter((i) => i.fixable).length;
  const stayed = fixable + r.leftBehind;
  if (stayed > 0) {
    if (isHe()) parts.push(`${stayed === 1 ? "פריט אחד נשאר במקומו" : `${items(stayed)} נשארו במקומם`}${onHome ? ". הסיבה מופיעה בהיסטוריה" : ""}.`);
    else parts.push(`${items(stayed)} stayed where ${stayed === 1 ? "it is" : "they are"}${onHome ? ", see History for why" : ""}.`);
  } else if (r.restored > 0) parts.push(t("Everything is where it was.", "הכול חזר למקום שבו היה."));
  if (r.notes.length) parts.push(r.notes[0]);
  return parts.join(" ");
}

function UndoSheet({ folder, check, onCancel, onConfirm, busy }: { folder: string; check: UndoCheck; onCancel: () => void; onConfirm: () => void; busy: boolean }) {
  const fixable = check.issues.filter((i) => i.fixable);
  const lost = check.issues.filter((i) => !i.fixable);

  if (check.blocked) {
    return (
      <div className="undo-sheet">
        <div className="undo-hero">
          <Blob mascot="pebble" size={84} mood="sleep" watch={false} />
          <div>
            <h2 className="sheet-title">{t("Can't undo this clean", "אי אפשר לבטל את הסידור הזה")}</h2>
            <p className="sheet-sub">{check.blocked}</p>
          </div>
        </div>
        <div className="sheet-footer">
          <Button onClick={onCancel}>{t("OK", "אישור")}</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="undo-sheet">
      <div className="undo-hero">
        <Blob mascot="echo" size={84} mood="wow" watch={false} />
        <div>
          <h2 className="sheet-title">
            {check.ready > 0 ? t("Some things can't go back", "חלק מהדברים לא יכולים לחזור") : t("Nothing can go back right now", "כרגע שום דבר לא יכול לחזור")}
          </h2>
          <p className="sheet-sub">
            {t(`Things changed in ${baseName(folder)} after this clean. `, `דברים השתנו ב־${iso(baseName(folder))} אחרי הסידור הזה. `)}
            {check.ready > 0
              ? t(`${items(check.ready)} can go back safely. `, check.ready === 1 ? "פריט אחד יכול לחזור בבטחה. " : `${items(check.ready)} יכולים לחזור בבטחה. `)
              : ""}
            {t("Sorty never overwrites or deletes anything, so the rest stays where it is.", "‏Sorty אף פעם לא דורסת או מוחקת כלום, אז השאר נשאר במקום.")}
          </p>
        </div>
      </div>

      <div className="undo-lists">
        {fixable.length > 0 && (
          <IssueGroup
            title={t("Fix these, then try again", "תקנו את אלה ונסו שוב")}
            hint={t("Undo stays available for them.", "הביטול נשאר זמין עבורם.")}
            items={fixable}
            tone="fixable"
          />
        )}
        {lost.length > 0 && (
          <IssueGroup title={t("These stay where they are", "אלה נשארים במקומם")} hint={t("Sorty leaves them alone.", "‏Sorty לא נוגעת בהם.")} items={lost} tone="lost" />
        )}
      </div>

      <div className="sheet-footer">
        <Button variant="ghost" onClick={onCancel}>
          {t("Cancel", "ביטול")}
        </Button>
        {check.ready > 0 && (
          <Button icon={Icon.undo} onClick={onConfirm} disabled={busy}>
            {busy ? t("Putting back…", "מחזירים…") : t(`Put back ${items(check.ready)}`, `החזרת ${items(check.ready)}`)}
          </Button>
        )}
      </div>
    </div>
  );
}

function IssueGroup({ title, hint, items, tone }: { title: string; hint: string; items: { path: string; reason: string }[]; tone: "fixable" | "lost" }) {
  return (
    <div className={`issue-group ${tone}`}>
      <div className="issue-head">
        <span className="issue-title">{title}</span>
        <span className="issue-hint">{hint}</span>
      </div>
      <ul className="issue-list">
        {items.map((i) => (
          <li key={i.path + i.reason}>
            <span className="issue-name" title={i.path}>
              {baseName(i.path)}
            </span>
            <span className="issue-reason">{i.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
