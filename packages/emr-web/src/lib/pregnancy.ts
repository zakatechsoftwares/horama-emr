/**
 * Gestational age / EDD on the screen — the same rules as the backend
 * (emr-backend/src/utils/ancCalculators.ts):
 *  - dates are CALENDAR DAYS in the hospital's time zone (West Africa Time, UTC+1,
 *    no daylight saving), whatever time zone the viewer's computer is set to;
 *  - EDD = LMP + 280 days;
 *  - gestational age = completed days since the LMP (today's day minus the LMP's),
 *    so it never jumps a day depending on the time of day.
 */
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const HOSPITAL_UTC_OFFSET_MS = 60 * 60 * 1000;

/** Calendar-day number of a date (or ISO / yyyy-mm-dd string) in the hospital's time zone. */
export const dayNumber = (d: string | Date) => Math.floor((new Date(d).getTime() + HOSPITAL_UTC_OFFSET_MS) / MS_PER_DAY);
const fromDayNumber = (n: number) => new Date(n * MS_PER_DAY); // UTC midnight of that calendar date

/** EDD (LMP + 280 days) as UTC midnight of its calendar date. */
export const eddFromLmp = (lmp: string | Date) => fromDayNumber(dayNumber(lmp) + 280);

/** Completed days of gestation on a date (default today). */
export const gestationalAgeDays = (lmp: string | Date, on: string | Date = new Date()) => dayNumber(on) - dayNumber(lmp);

/** "13 weeks 6 days" (never negative). */
export const formatGestationalAge = (days: number) => {
  const d = Math.max(0, days);
  return `${Math.floor(d / 7)} weeks ${d % 7} days`;
};

/** A calendar date (LMP, EDD, visit date) as dd/mm/yyyy, the same in every browser. */
export const formatCalendarDate = (d: string | Date | null | undefined) =>
  d ? fromDayNumber(dayNumber(d)).toLocaleDateString("en-GB", { timeZone: "UTC" }) : "—";

/** Today's date in the hospital as yyyy-mm-dd (for date inputs / visit dates). */
export const hospitalToday = () => fromDayNumber(dayNumber(new Date())).toISOString().slice(0, 10);
