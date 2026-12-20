import { useEffect, useState } from "react";
import { api, baseName, type SwitchOutcome, type SwitchPlan } from "../lib/api";
import { folders, isHe, t } from "../lib/i18n";
import { Blob } from "./Blob";
import { Button, Sheet } from "./ui";

/**
 * Once, after Windows changes language (or the first time Sorty runs in
 * Hebrew): offer to rename Sorty's own folders to the new language. Nothing
 * moves until the user agrees. "Not now" asks again next time Sorty opens.
 */
export function FolderSwitch({ onDone }: { onDone: () => void }) {
  const [plan, setPlan] = useState<SwitchPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<SwitchOutcome | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    api
      .folderSwitchPlan()
      .then((p) => {
        if (p && p.renames.length) {
          setPlan(p);
          setOpen(true);
        }
      })
      .catch(() => {});
  }, []);

  if (!plan) return null;

  const close = () => setOpen(false);
  const rename = async () => {
    setBusy(true);
    try {
      setOutcome(await api.applyFolderSwitch());
      onDone();
    } catch (e) {
      setOutcome({ done: 0, failed: [{ path: "", reason: String(e) }], summary: String(e) });
    } finally {
      setBusy(false);
    }
  };

  // Group by the folder Sorty cleans: "Downloads: Images → תמונות, …".
  const byFolder = new Map<string, SwitchPlan["renames"]>();
  plan.renames.forEach((r) => byFolder.set(r.folder, [...(byFolder.get(r.folder) ?? []), r]));
  const toHe = plan.to === "he";
  const arrow = isHe() ? "←" : "→";

  return (
    <Sheet open={open} onClose={busy ? () => {} : close} width={600}>
      <div className="undo-sheet">
        <div className="undo-hero">
          <Blob mascot="sprout" size={84} mood={outcome ? "happy" : "wow"} watch={false} />
          <div>
            <h2 className="sheet-title">
              {outcome
                ? t("Folders renamed", "שמות התיקיות שונו")
                : toHe
                  ? t("Sorty now speaks Hebrew", "‏Sorty מדברת עכשיו עברית")
                  : t("Sorty now speaks English", "‏Sorty מדברת עכשיו אנגלית")}
            </h2>
            <p className="sheet-sub">
              {outcome
                ? outcome.summary
                : toHe
                  ? t(
                      "Sorty can give its folders Hebrew names too. Only folders that still have Sorty's own name change. Nothing is deleted, and Undo keeps working.",
                      "‏Sorty יכולה לתת גם לתיקיות שלה שמות בעברית. רק תיקיות שעדיין נקראות בשם המקורי של Sorty ישתנו. שום דבר לא נמחק, והביטול בהיסטוריה ממשיך לעבוד.",
                    )
                  : t(
                      "Sorty can give its folders English names too. Only folders that still have Sorty's own name change. Nothing is deleted, and Undo keeps working.",
                      "‏Sorty יכולה לתת גם לתיקיות שלה שמות באנגלית. רק תיקיות שעדיין נקראות בשם המקורי של Sorty ישתנו. שום דבר לא נמחק, והביטול בהיסטוריה ממשיך לעבוד.",
                    )}
            </p>
          </div>
        </div>

        {!outcome && (
          <div className="sheet-list">
            {[...byFolder.entries()].map(([folder, list]) => (
              <div key={folder} className="preview-group">
                <div className="preview-head">
                  <span className="preview-name" title={folder}>
                    {baseName(folder)}
                  </span>
                  <span className="preview-count">{folders(list.length)}</span>
                </div>
                <div className="preview-files">
                  {list.map((r) => (
                    <span key={r.from} className="file-pill" style={{ unicodeBidi: "isolate" }} title={r.merge ? t(`"${r.to}" is already there: the contents move into it`, `"${r.to}" כבר קיימת: התוכן יעבור אליה`) : undefined}>
                      <bdi>{r.from}</bdi> {arrow} <bdi>{r.to}</bdi>
                      {r.merge ? t(" (merge)", " (מיזוג)") : ""}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {outcome && outcome.failed.length > 0 && (
          <div className="undo-lists">
            <div className="issue-group lost">
              <div className="issue-head">
                <span className="issue-title">{t("Kept the old name", "נשארו עם השם הישן")}</span>
                <span className="issue-hint">{t("Sorty leaves them alone and never moves them.", "‏Sorty משאירה אותם במקום ולא מזיזה אותם.")}</span>
              </div>
              <ul className="issue-list">
                {outcome.failed.map((f) => (
                  <li key={f.path + f.reason}>
                    <span className="issue-name" title={f.path}>
                      {baseName(f.path)}
                    </span>
                    <span className="issue-reason">{f.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div className="sheet-footer">
          {outcome ? (
            <Button onClick={close}>{t("Done", "סיום")}</Button>
          ) : (
            <>
              <Button variant="ghost" onClick={close} disabled={busy}>
                {t("Not now", "לא עכשיו")}
              </Button>
              <Button onClick={rename} disabled={busy}>
                {busy ? t("Renaming…", "משנים שמות…") : t("Rename folders", "שינוי שמות התיקיות")}
              </Button>
            </>
          )}
        </div>
      </div>
    </Sheet>
  );
}
