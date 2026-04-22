// Lightweight date helpers. The calendar is Monday-based to match how most
// people think about "this week".

export const MS_DAY = 86400000;
export const fmtMonth = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
export const fmtDayShort = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
export const fmtDay3 = ['S','M','T','W','T','F','S'];

export function dateKey(d) { return d.toISOString().slice(0, 10); }
export function fmtDate(d) { return `${fmtMonth[d.getMonth()]} ${d.getDate()}`; }
export function addDays(d, n) { return new Date(d.getTime() + n * MS_DAY); }
export function monthKey(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }

export function startOfWeek(d) {
  const x = new Date(d);
  const day = (x.getDay() + 6) % 7; // Monday = 0
  x.setHours(0, 0, 0, 0);
  return addDays(x, -day);
}
