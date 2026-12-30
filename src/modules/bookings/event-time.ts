/** Events happen in Bangladesh, which is UTC+6 all year. */
const OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const dhakaDay = (date: Date) => Math.floor((date.getTime() + OFFSET_MS) / DAY_MS);

/** Joins "2027-01-10" and "18:30". Returns null for a day like 31 February. */
export function toEventTime(date: string, time: string): Date | null {
  const eventAt = new Date(`${date}T${time}:00+06:00`);
  if (Number.isNaN(eventAt.getTime())) return null;
  const sameDay = new Date(eventAt.getTime() + OFFSET_MS).toISOString().startsWith(date);
  return sameDay ? eventAt : null;
}

export const daysFromToday = (date: Date) => dhakaDay(date) - dhakaDay(new Date());

/** Start and end of the event's day, for finding other events on it. */
export function dayRange(date: Date) {
  const start = new Date(dhakaDay(date) * DAY_MS - OFFSET_MS);
  return { $gte: start, $lt: new Date(start.getTime() + DAY_MS) };
}
