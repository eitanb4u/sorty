import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, type Settings } from "./lib/api";
import { Blob } from "./components/Blob";
import { Icon, snappy } from "./components/ui";
import { TitleBar } from "./components/TitleBar";
import { Home } from "./screens/Home";
import { SettingsScreen } from "./screens/SettingsScreen";
import { CategoriesScreen } from "./screens/CategoriesScreen";
import { SchedulesScreen } from "./screens/SchedulesScreen";
import { HistoryScreen } from "./screens/HistoryScreen";
import { UpdateCard, useUpdateStatus } from "./components/UpdateCard";
import { FolderSwitch } from "./components/FolderSwitch";
import { t } from "./lib/i18n";
import "./App.css";

type Page = "home" | "categories" | "schedules" | "history" | "settings";

const NAV: { id: Page; label: string; icon: React.ReactNode; soon?: boolean }[] = [
  { id: "home", label: t("Home", "בית"), icon: Icon.home },
  { id: "categories", label: t("Categories", "קטגוריות"), icon: Icon.shapes },
  { id: "schedules", label: t("Schedules", "תזמונים"), icon: Icon.clock },
  { id: "history", label: t("History", "היסטוריה"), icon: Icon.history },
  { id: "settings", label: t("Settings", "הגדרות"), icon: Icon.gear },
];

function useResolvedTheme(theme: Settings["theme"] | undefined) {
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme !== "light" && mq.matches);
      document.documentElement.dataset.theme = dark ? "dark" : "light";
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
}

export default function App() {
  const [settings, setSettings] = useState<Settings | null>(null);
  // Development preview only: ?page=history opens that page first.
  const [page, setPage] = useState<Page>(
    () => ((import.meta.env.DEV && new URLSearchParams(location.search).get("page")) as Page) || "home",
  );
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimer = useRef<number>(0);
  const [update, setUpdate] = useUpdateStatus();

  useEffect(() => {
    api.getSettings().then(setSettings);
  }, []);
  useResolvedTheme(settings?.theme);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 4200);
  }, []);

  const updateSettings = useCallback(
    (s: Settings) => {
      setSettings(s);
      api.saveSettings(s).catch((e) => {
        // The engine refused these settings: show why and go back to what is saved.
        toast(t(`Couldn't save: ${e}`, `השמירה לא הצליחה: ${e}`));
        api.getSettings().then(setSettings);
      });
    },
    [toast],
  );

  if (!settings) return <div className="app loading" />;

  return (
    <div className="app">
      <TitleBar />
      <aside className="sidebar">
        <div className="brand">
          <Blob mascot="sprout" size={40} watch={false} />
          <span className="brand-name">Sorty</span>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <button key={n.id} className={`nav-item ${page === n.id ? "active" : ""}`} onClick={() => setPage(n.id)}>
              {page === n.id && <motion.span layoutId="nav-pill" className="nav-pill" transition={snappy} />}
              <span className="nav-icon">{n.icon}</span>
              <span className="nav-label">{n.label}</span>
              {n.soon && <span className="nav-soon">{t("Soon", "בקרוב")}</span>}
            </button>
          ))}
        </nav>
        <UpdateCard status={update} toast={toast} />
        <div className="sidebar-foot">
          {t("Free & open source", "חינמית וקוד פתוח")}
          {update?.current ? ` · v${update.current}` : ""}
        </div>
      </aside>

      <main className="main">
        <AnimatePresence mode="wait">
          <motion.div
            key={page}
            className="page-wrap"
            initial={{ opacity: 0, y: 16, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.99 }}
            transition={snappy}
          >
            {page === "home" && <Home settings={settings} onSettings={updateSettings} toast={toast} />}
            {page === "settings" && <SettingsScreen settings={settings} onSettings={updateSettings} update={update} onUpdate={setUpdate} toast={toast} />}
            {page === "categories" && <CategoriesScreen settings={settings} onSettings={updateSettings} toast={toast} />}
            {page === "schedules" && <SchedulesScreen settings={settings} onSettings={updateSettings} toast={toast} />}
            {page === "history" && <HistoryScreen settings={settings} toast={toast} />}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Renamed folders change the rules: load them again. */}
      <FolderSwitch onDone={() => api.getSettings().then(setSettings)} />

      <AnimatePresence>
        {toastMsg && (
          <motion.div
            className="toast"
            initial={{ y: 40, opacity: 0, scale: 0.9 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 30, opacity: 0, scale: 0.95 }}
            transition={snappy}
            onClick={() => setToastMsg(null)}
          >
            {toastMsg}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
