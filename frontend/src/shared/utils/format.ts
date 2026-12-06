export type Locale = "mn" | "en";

const tag = (locale: Locale) => (locale === "mn" ? "mn-MN" : "en-US");

export const formatNumber = (n: number, locale: Locale) =>
  new Intl.NumberFormat(tag(locale)).format(n);

export const formatPercent = (ratio: number, locale: Locale) =>
  new Intl.NumberFormat(tag(locale), { style: "percent", maximumFractionDigits: 1 }).format(ratio);

// Date-only strings are parsed as UTC; format in UTC so the day never shifts.
export const formatDate = (isoDate: string, locale: Locale) =>
  locale === "mn"
    ? isoDate.slice(0, 10).replaceAll("-", ".") // design system: YYYY.MM.DD
    : new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(new Date(isoDate));

// Browsers ship no Mongolian month names in Intl, so Mongolian is spelled out by hand.
export const formatMonth = (yearMonth: string, locale: Locale) =>
  locale === "mn"
    ? `${yearMonth.slice(0, 4)} оны ${Number(yearMonth.slice(5, 7))}-р сар`
    : new Intl.DateTimeFormat("en-US", { year: "numeric", month: "long", timeZone: "UTC" }).format(
        new Date(`${yearMonth}-01T00:00:00Z`),
      );

// ponytail: Ulaanbaatar is UTC+8 with no DST, so a fixed shift gives its calendar day and clock.
const ub = (iso: string) => new Date(Date.parse(iso) + 8 * 3_600_000).toISOString();
/** "2026-12-01T16:30:00Z" → "2026-12-02" in Ulaanbaatar. */
export const ubDate = (iso: string) => ub(iso).slice(0, 10);
export const ubMonth = (iso: string) => ub(iso).slice(0, 7);
export const ubTime = (iso: string) => ub(iso).slice(11, 16);
/** Called per render, so a tab left open across a month boundary moves on. */
export const currentMonth = () => ubMonth(new Date().toISOString());

/** "2026-01", -1 → "2025-12". */
export function shiftMonth(yearMonth: string, by: number) {
  const d = new Date(`${yearMonth}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 7);
}
