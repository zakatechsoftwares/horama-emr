// Dates here are CALENDAR DAYS in the hospital's time zone (West Africa Time, UTC+1,
// no daylight saving). LMP/EDD are stored as UTC midnight of their calendar date;
// shifting by +1h before taking the day keeps that date, and also maps "now" to the
// hospital's current date (so just after midnight WAT counts as the new day, not the
// previous UTC day). Working in whole day numbers avoids every time-of-day and
// rounding error: gestational age is simply today's day number minus the LMP's.
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const HOSPITAL_UTC_OFFSET_MS = 60 * 60 * 1000;
const dayNumber = (d: string | Date) => Math.floor((new Date(d).getTime() + HOSPITAL_UTC_OFFSET_MS) / MS_PER_DAY);

/** EDD by the 280-day rule (LMP + 40 weeks), as UTC midnight of that calendar date. */
export function calculateEDD(lmp: string | Date): Date {
  return new Date((dayNumber(lmp) + 280) * MS_PER_DAY);
}

/** Completed days of gestation on a given date (default: today in the hospital). */
export function calculateGestationalAgeDays(lmp: string | Date, onDate: string | Date = new Date()): number {
  return dayNumber(onDate) - dayNumber(lmp);
}

/** "W weeks D days" on a given date (default: today). Never negative. */
export function calculateEGA(lmp: string | Date, onDate: string | Date = new Date()): string {
  const days = Math.max(0, calculateGestationalAgeDays(lmp, onDate));
  return `${Math.floor(days / 7)} weeks ${days % 7} days`;
}

export function calculateBMI(weightKg: number, heightCm: number): number {
  if (!weightKg || !heightCm) return 0;
  const heightM = heightCm / 100;
  return parseFloat((weightKg / (heightM * heightM)).toFixed(1));
}
