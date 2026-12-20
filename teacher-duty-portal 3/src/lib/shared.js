// Constants and small date helpers shared by the UI and the data layer.

export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const DAY_FULL = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday" };

// 8 periods with the recess after period 4 (index 4 is the recess).
export const PERIOD_TIMES = [
  "08:00 – 08:40", "08:40 – 09:20", "09:20 – 10:00", "10:00 – 10:40",
  "10:40 – 11:00", // recess
  "11:00 – 11:40", "11:40 – 12:20", "12:20 – 13:00", "13:00 – 13:40",
];
// period number (1-8) -> time label, skipping the recess slot
export const periodTime = (period) => (period <= 4 ? PERIOD_TIMES[period - 1] : PERIOD_TIMES[period]);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Local-time YYYY-MM-DD (toISOString() would shift the date for users east of UTC, e.g. India).
export const toISODate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const parseISO = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (iso, n) => {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
};

// "Mon".."Sat" for a YYYY-MM-DD date, or null for Sundays.
export const dayKeyFromISO = (iso) => {
  const w = parseISO(iso).getDay();
  return w === 0 ? null : DAYS[w - 1];
};

// "Today" / "Tomorrow" / "Yesterday" / "18 Aug"
export function formatDateLabel(iso) {
  if (!iso) return "";
  const today = toISODate();
  if (iso === today) return "Today";
  if (iso === addDays(today, 1)) return "Tomorrow";
  if (iso === addDays(today, -1)) return "Yesterday";
  const d = parseISO(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// Index (0-7) of the period running right now, or -1 outside school hours / on Sundays.
// Uses the real period times above, so the 40-minute periods and the recess are respected.
export function currentPeriodIndex(now = new Date()) {
  if (now.getDay() === 0) return -1;
  const minutes = now.getHours() * 60 + now.getMinutes();
  for (let i = 0; i < 8; i++) {
    const [a, b] = periodTime(i + 1).split("–").map((t) => { const [h, m] = t.trim().split(":").map(Number); return h * 60 + m; });
    if (minutes >= a && minutes < b) return i;
  }
  return -1;
}
