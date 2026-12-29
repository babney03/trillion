/**
 * The owner's own trading over a range of sessions, scored against their plan, as plain text for the
 * weekly review agent. Reads a copy of the journal (the blob journal/v1) and prints; it writes nothing.
 *   npx tsx scripts/plan-report.ts <journal.json> <from YYYY-MM-DD> <to YYYY-MM-DD> [time zone]
 * The time zone is the one the trades' times are written in: the owner's phone, UTC-7 all year (Etc/GMT+7).
 */
import { readFileSync } from 'node:fs'
import type { JournalData } from '../src/journal/model'
import { reviewText } from '../src/journal/stats'

const [file, from, to, tz = 'Etc/GMT+7'] = process.argv.slice(2)
if (!file || !/^\d{4}-\d{2}-\d{2}$/.test(from ?? '') || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? '')) {
  console.error('Usage: npx tsx scripts/plan-report.ts <journal.json> <from YYYY-MM-DD> <to YYYY-MM-DD> [time zone]')
  process.exit(1)
}
const raw = readFileSync(file, 'utf8')
const start = raw.search(/[{[]/)
const parsed = start < 0 ? null : JSON.parse(raw.slice(start))
const data: JournalData = { trades: [], days: {}, ...(parsed?.data ?? parsed ?? {}) }
console.log(reviewText(data, from, to, tz))
