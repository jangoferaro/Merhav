/**
 * 7D.13-B race helper (run by booking7d13.race.test.ts in separate processes, never in production):
 * opens the shared test database file, waits for the common start instant, then books.
 * args: <db file> <workspace> <date> <time> <customer name> <phone> <start at ms> [staff]
 */
import { openDb, setDb } from "./db";
import { createBooking } from "./modules/booking";

const [file, ws, date, time, name, phone, startAt, staff] = process.argv.slice(2);
setDb(openDb(file));
while (Date.now() < Number(startAt)) {
  /* all processes start the booking in the same millisecond window */
}
try {
  const b = createBooking(ws, { service: "Race", date, time, customer_name: name, phone, source: "agent", staff: staff || undefined });
  console.log(`BOOKED ${b.id} ${b.staff_id}`);
} catch (e) {
  console.log(`REFUSED ${(e as Error).message}`);
}
