/** A stay's dates (YYYY-MM-DD, local to the business) as the owner reads them: "26–28 בדצמ׳", "30 dic – 2 gen". */
export function stayRange(intl: string, checkIn: string, checkOut: string) {
  const a = Date.parse(`${checkIn}T12:00:00Z`);
  const b = Date.parse(`${checkOut}T12:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return `${checkIn} – ${checkOut}`;
  const f = new Intl.DateTimeFormat(intl, { day: "numeric", month: "short", timeZone: "UTC", ...(new Date(a).getUTCFullYear() !== new Date(b).getUTCFullYear() ? { year: "numeric" } : {}) });
  return f.formatRange(a, b);
}
