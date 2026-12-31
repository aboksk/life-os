/** Календарная дата `YYYY-MM-DD` без времени и пояса. */
export type IsoDate = string;

const DAY = 86_400_000;
const toMs = (d: IsoDate) => Date.parse(`${d}T00:00:00Z`);
const fromMs = (ms: number): IsoDate => new Date(ms).toISOString().slice(0, 10);

/** Годы ограничены: за пределами четырёх цифр строки перестают сравниваться как даты. */
export const isIsoDate = (s: string) => /^(20\d{2}|2100)-\d{2}-\d{2}$/.test(s) && !Number.isNaN(toMs(s)) && fromMs(toMs(s)) === s;
export const addDays = (d: IsoDate, n: number): IsoDate => fromMs(toMs(d) + n * DAY);
export const diffDays = (a: IsoDate, b: IsoDate) => Math.round((toMs(b) - toMs(a)) / DAY);
export const minDate = (a: IsoDate, b: IsoDate) => (a < b ? a : b);
export const maxDate = (a: IsoDate, b: IsoDate) => (a > b ? a : b);
/** 1 = понедельник … 7 = воскресенье. */
export const weekday = (d: IsoDate) => new Date(toMs(d)).getUTCDay() || 7;
export const startOfWeek = (d: IsoDate, weekStart = 1) => addDays(d, -((weekday(d) - weekStart + 7) % 7));
export const startOfMonth = (d: IsoDate): IsoDate => `${d.slice(0, 7)}-01`;
export const startOfNextMonth = (d: IsoDate) => startOfMonth(addDays(startOfMonth(d), 32));
export const endOfMonth = (d: IsoDate) => addDays(startOfNextMonth(d), -1);
export const dayOfMonth = (d: IsoDate) => Number(d.slice(8, 10));

export function eachDay(from: IsoDate, to: IsoDate): IsoDate[] {
  return Array.from({ length: Math.max(0, diffDays(from, to) + 1) }, (_, i) => addDays(from, i));
}

// ─── Часовые пояса ─────────────────────────────────────────────────────────

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    // Регистр в названии пояса не важен, поэтому вариантов написания неограниченно много.
    if (formatters.size >= 500) formatters.clear();
    formatters.set(tz, f);
  }
  return f;
}

export function isTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function localParts(at: Date, tz: string): { date: IsoDate; time: string } {
  const p = Object.fromEntries(formatter(tz).formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

/** Логический день: до `rolloverHour` ночи ещё длится вчерашний. */
export function logicalDate(at: Date, tz: string, rolloverHour = 0): IsoDate {
  const { date, time } = localParts(at, tz);
  return Number(time.slice(0, 2)) < rolloverHour ? addDays(date, -1) : date;
}

function offsetMs(at: number, tz: string) {
  const p = Object.fromEntries(formatter(tz).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const wall = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!);
  return wall - Math.floor(at / 1000) * 1000;
}

/**
 * Местное время → момент UTC. Если время пропущено при переводе часов, сдвигаем
 * вперёд на длину разрыва; если оно бывает дважды, берём первое.
 */
export function zonedToInstant(date: IsoDate, time: string, tz: string): Date {
  const wall = Date.parse(`${date}T${time.slice(0, 5)}:00Z`);
  const before = offsetMs(wall - DAY, tz);
  const after = offsetMs(wall + DAY, tz);
  const candidates = [wall - before, wall - after].filter((t) => t + offsetMs(t, tz) === wall);
  return new Date(candidates.length ? Math.min(...candidates) : wall - before);
}

/** Момент наступления времени `time` внутри логического дня `date`. */
export function logicalToInstant(date: IsoDate, time: string, tz: string, rolloverHour = 0): Date {
  const calendarDate = Number(time.slice(0, 2)) < rolloverHour ? addDays(date, 1) : date;
  return zonedToInstant(calendarDate, time, tz);
}

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Если момент попал в тихие часы, возвращает их конец, иначе null. */
export function quietHoursEnd(at: Date, tz: string, start: string | null, end: string | null): Date | null {
  if (!start || !end || start === end) return null;
  const { date, time } = localParts(at, tz);
  const [now, s, e] = [minutes(time), minutes(start), minutes(end)];
  const overnight = s > e;
  const inside = overnight ? now >= s || now < e : now >= s && now < e;
  if (!inside) return null;
  return zonedToInstant(overnight && now >= s ? addDays(date, 1) : date, end, tz);
}
