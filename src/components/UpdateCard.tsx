import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { api, type UpdateStatus } from "../lib/api";
import { bouncy } from "./ui";
import { t } from "../lib/i18n";

/** Live update status from the engine. */
export function useUpdateStatus() {
  const [status, setStatus] = useState<UpdateStatus | null>(null);
  useEffect(() => {
    let off: (() => void) | undefined;
    api.updateStatus().then(setStatus).catch(() => {});
    api.onUpdateStatus(setStatus).then((f) => (off = f));
    return () => off?.();
  }, []);
  return [status, setStatus] as const;
}

/** Restart Sorty into the downloaded update. */
export async function installUpdate(toast: (m: string) => void) {
  try {
    await api.installUpdate();
  } catch (e) {
    toast(String(e));
  }
}

/** Small card at the bottom of the sidebar when a new version is ready. */
export function UpdateCard({ status, toast }: { status: UpdateStatus | null; toast: (m: string) => void }) {
  const [busy, setBusy] = useState(false);
  const show = status?.state === "ready";
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="update-card"
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8 }}
          transition={bouncy}
        >
          <div className="update-card-title">{t(`Sorty ${status.version} is ready`, `‏Sorty ${status.version} מוכנה`)}</div>
          <div className="update-card-hint">{t("Takes a few seconds. Your settings and history stay.", "זה לוקח כמה שניות. ההגדרות וההיסטוריה נשמרות.")}</div>
          <button
            className="btn btn-primary btn-small"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await installUpdate(toast);
              setBusy(false);
            }}
          >
            {busy ? t("Restarting…", "מפעילים מחדש…") : t("Restart to update", "הפעלה מחדש לעדכון")}
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
