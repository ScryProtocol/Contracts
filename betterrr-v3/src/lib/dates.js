// Lightweight date helpers. The calendar is Monday-based to match how most
// people think about "this week".

export const MS_DAY = 86400000;
export const fmtMonth = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const fmtDayShort = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const fmtDay3 = ['S','M','T','W','T','F','S'];

// dateKey and parseDate are a matched pair: both treat a YYYY-MM-DD string as
// a pure local calendar day. Using d.toISOString() / new Date("YYYY-MM-DD")
// would silently shift the day by one in non-UTC timezones because those APIs
// interpret date-only strings as UTC midnight, then render in local time.
export function dateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
export function parseDate(dk) {
  if (dk instanceof Date) return dk;
  if (!dk) return new Date(NaN);
  const [y, m, d] = dk.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function fmtDate(d) { return `${fmtMonth[d.getMonth()]} ${d.getDate()}`; }
export function addDays(d, n) { return new Date(d.getTime() + n * MS_DAY); }
export function monthKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }

export function startOfWeek(d) {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // Monday = 0
  x.setHours(0, 0, 0, 0);
  return addDays(x, -day);
}
