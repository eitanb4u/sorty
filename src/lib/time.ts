import type { Schedule } from "./api";
import { isHe, locale, t } from "./i18n";

const DAY_SHORT_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_SHORT_HE = ["ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳", "א׳"];

/** Short day names, 0 = Monday … 6 = Sunday. */
export const dayShort = (i: number) => (isHe() ? DAY_SHORT_HE : DAY_SHORT_EN)[i];

/** The days in the order the week is shown: Sunday first in Hebrew, Monday first in English. */
export const weekOrder = () => (isHe() ? [6, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6]);

/** Default days for a new "Some days" schedule: the work week. */
export const workWeek = () => (isHe() ? [0, 1, 2, 3, 6] : [0, 1, 2, 3, 4]);

/** True when the clock shows AM/PM. */
export function uses12h(): boolean {
  // Format 1 PM and see whether the result has a day-period (AM/PM) part.
  return new Intl.DateTimeFormat(locale(), { hour: "numeric" }).formatToParts(new Date(2000, 0, 1, 13)).some((p) => p.type === "dayPeriod");
}

export function clock(hour: number, minute: number): string {
  const d = new Date(2000, 0, 1, hour, minute);
  return d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
}

/** "Every day at 10:00 PM", "Weekdays at 9:30 AM", "Every hour at :15". */
export function describe(s: Schedule): string {
  const mm = String(s.minute).padStart(2, "0");
  if (s.repeat === "hourly") return t(`Every hour at :${mm}`, `כל שעה, ${mm} דקות אחרי השעה העגולה`);
  const at = clock(s.hour, s.minute);
  const every = t(`Every day at ${at}`, `כל יום ב־${at}`);
  if (s.repeat === "daily") return every;
  const days = [...s.days].sort();
  const key = days.join(",");
  if (days.length === 7) return every;
  if (days.length === 0) return t("No days picked", "לא נבחרו ימים");
  if (isHe()) {
    if (key === "0,1,2,3,6") return `בימים א׳–ה׳ ב־${at}`;
    if (key === "4,5") return `בסופי שבוע (ו׳–ש׳) ב־${at}`;
    const ordered = weekOrder().filter((d) => days.includes(d));
    return `בימים ${ordered.map(dayShort).join(", ")} ב־${at}`;
  }
  if (key === "0,1,2,3,4") return `Weekdays at ${at}`;
  if (key === "5,6") return `Weekends at ${at}`;
  return `${days.map(dayShort).join(", ")} at ${at}`;
}

/** "Today at 10:00 PM", "Tomorrow at 9:30 AM", "Mon at 9:30 AM". */
export function when(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(d) - startOf(now)) / 86_400_000);
  const tm = d.toLocaleTimeString(locale(), { hour: "numeric", minute: "2-digit" });
  if (days === 0) return t(`Today at ${tm}`, `היום ב־${tm}`);
  if (days === 1) return t(`Tomorrow at ${tm}`, `מחר ב־${tm}`);
  if (days === -1) return t(`Yesterday at ${tm}`, `אתמול ב־${tm}`);
  if (days > 1 && days < 7) {
    const wd = d.toLocaleDateString(locale(), { weekday: "long" });
    return t(`${wd} at ${tm}`, `${wd} ב־${tm}`);
  }
  const date = d.toLocaleDateString(locale(), { day: "numeric", month: "short" });
  return t(`${date} at ${tm}`, `${date} ב־${tm}`);
}

/** "in 3 h 20 min", "in 5 min", "in under a minute". */
export function countdown(ms: number): string {
  const mins = Math.max(0, Math.round((ms - Date.now()) / 60_000));
  if (mins < 1) return t("in under a minute", "בעוד פחות מדקה");
  if (mins < 60) return t(`in ${mins} min`, `בעוד ${mins} דק׳`);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 24) {
    if (isHe()) return m ? `בעוד ${h} שע׳ ו־${m} דק׳` : `בעוד ${h} שע׳`;
    return m ? `in ${h} h ${m} min` : `in ${h} h`;
  }
  const days = Math.round(h / 24);
  if (isHe()) return days === 1 ? "בעוד יום" : days === 2 ? "בעוד יומיים" : `בעוד ${days} ימים`;
  return `in ${days} day${days === 1 ? "" : "s"}`;
}
