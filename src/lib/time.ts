import type { Schedule } from "./api";

export const DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** True when the user's Windows clock shows AM/PM. */
export const uses12h = (() => {
  // Format 1 PM and see whether the result has a day-period (AM/PM) part.
  return new Intl.DateTimeFormat(undefined, { hour: "numeric" }).formatToParts(new Date(2000, 0, 1, 13)).some((p) => p.type === "dayPeriod");
})();

export function clock(hour: number, minute: number): string {
  const d = new Date(2000, 0, 1, hour, minute);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** "Every day at 10:00 PM", "Weekdays at 9:30 AM", "Every hour at :15". */
export function describe(s: Schedule): string {
  if (s.repeat === "hourly") return `Every hour at :${String(s.minute).padStart(2, "0")}`;
  const at = clock(s.hour, s.minute);
  if (s.repeat === "daily") return `Every day at ${at}`;
  const days = [...s.days].sort();
  const key = days.join(",");
  if (key === "0,1,2,3,4") return `Weekdays at ${at}`;
  if (key === "5,6") return `Weekends at ${at}`;
  if (days.length === 7) return `Every day at ${at}`;
  if (days.length === 0) return "No days picked";
  return `${days.map((d) => DAY_SHORT[d]).join(", ")} at ${at}`;
}

/** "Today at 10:00 PM", "Tomorrow at 9:30 AM", "Mon at 9:30 AM". */
export function when(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(d) - startOf(now)) / 86_400_000);
  const t = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (days === 0) return `Today at ${t}`;
  if (days === 1) return `Tomorrow at ${t}`;
  if (days === -1) return `Yesterday at ${t}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString(undefined, { weekday: "long" })} at ${t}`;
  return `${d.toLocaleDateString(undefined, { day: "numeric", month: "short" })} at ${t}`;
}

/** "in 3 h 20 min", "in 5 min", "in under a minute". */
export function countdown(ms: number): string {
  const mins = Math.max(0, Math.round((ms - Date.now()) / 60_000));
  if (mins < 1) return "in under a minute";
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h < 24) return m ? `in ${h} h ${m} min` : `in ${h} h`;
  const days = Math.round(h / 24);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}
