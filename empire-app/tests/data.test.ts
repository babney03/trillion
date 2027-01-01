import { describe, expect, it } from 'vitest'
import { barcode } from '../src/data/barcode'
import { checklist, litres, portion, streak, totals } from '../src/data/checklist'
import { clock, dayName, span } from '../src/data/dates'
import { parseQuickAdd } from '../src/data/quickAdd'

// A Thursday, 2:20 in the afternoon.
const now = new Date(2026, 11, 31, 14, 20)
const at = (h: number, m = 0) => h * 60 + m

describe('quick add', () => {
  const cases: [string, string, string, number?, number?][] = [
    ['gym tomorrow 6pm', 'Gym', '2027-01-01', at(18), at(19)],
    ['dentist jan 5 at 2:30pm for 45 min', 'Dentist', '2027-01-05', at(14, 30), at(15, 15)],
    ['lunch with sam friday 12-1pm', 'Lunch with sam', '2027-01-01', at(12), at(13)],
    ['shift 11-1pm', 'Shift', '2027-01-01', at(11), at(13)],
    ['study trading 7 to 9pm', 'Study trading', '2026-12-31', at(19), at(21)],
    ['call at 9', 'Call', '2027-01-01', at(9), at(10)],
    ['dinner tonight at 8', 'Dinner', '2026-12-31', at(20), at(21)],
    ['read 20 min 9:30pm', 'Read', '2026-12-31', at(21, 30), at(21, 50)],
    ['quote for deck monday 10am', 'Quote for deck', '2027-01-04', at(10), at(11)],
    ['stretch 19:15', 'Stretch', '2026-12-31', at(19, 15), at(20, 15)],
    ['mom birthday 14 march', 'Mom birthday', '2027-03-14'],
    ['pay rent in 3 days', 'Pay rent', '2027-01-03'],
    ['party 10pm-1am', 'Party', '2026-12-31', at(22), at(25)],
    ['market open 6:30am', 'Market open', '2027-01-01', at(6, 30), at(7, 30)],
    ['breakfast 8-9', 'Breakfast', '2027-01-01', at(8), at(9)],
  ]
  it.each(cases)('%s', (text, title, day, start, end) => {
    const d = parseQuickAdd(text, now)
    expect(d).toMatchObject({ title, day })
    expect([d?.start, d?.end]).toEqual([start, end])
  })
  it('understands repeats and its own reminders', () => {
    expect(parseQuickAdd('study trading every weekday 7pm', now)).toMatchObject({ title: 'Study trading', repeat: 'weekday', day: '2026-12-31', start: at(19) })
    expect(parseQuickAdd('meditate daily 7am for 10 min', now)).toMatchObject({ title: 'Meditate', repeat: 'day', day: '2027-01-01', start: at(7), end: at(7, 10) })
    expect(parseQuickAdd('review every sunday 5pm', now)).toMatchObject({ title: 'Review', repeat: 'week', day: '2027-01-03' })
    expect(parseQuickAdd('rent monthly jan 1', now)).toMatchObject({ title: 'Rent', repeat: 'month', day: '2027-01-01' })
    expect(parseQuickAdd('gym tomorrow 6pm remind me 30 min before', now)).toMatchObject({ title: 'Gym', start: at(18), end: at(19), remind: 30 })
    expect(parseQuickAdd('gym every weekday 6am', new Date(2027, 0, 1, 9))).toMatchObject({ day: '2027-01-04' })
  })
  it('needs a title', () => expect(parseQuickAdd('tomorrow 6pm', now)).toBeNull())
  it('refuses a date or time that does not exist', () => {
    expect(parseQuickAdd('gym feb 31', now)).toBeNull()
    expect(parseQuickAdd('gym 14pm', now)).toBeNull()
  })
  it('sorts by kind', () => {
    expect(parseQuickAdd('gym 6pm', now)?.kind).toBe('health')
    expect(parseQuickAdd('lumber job sat 9am', now)?.kind).toBe('business')
  })
})

describe('checklist', () => {
  const goals = { kcal: 2000, protein: 150, carbs: 200, fat: 60, sugar: 40, waterMl: 3000 }
  const meal = { id: 'a', name: 'Meal', at: 0, kcal: 1000, protein: 80, carbs: 90, fat: 30, sugar: 5 }
  const done = (log: Parameters<typeof checklist>[0]) => checklist(log, goals).filter((i) => i.done).map((i) => i.id)
  it('has the ten agreed items', () => expect(checklist({ waterMl: 0, food: [], ticks: {} }, goals)).toHaveLength(10))
  it('ticks goals from what was logged, and the rest by hand', () => {
    expect(done({ waterMl: 2999, food: [meal], ticks: {} })).toEqual([])
    expect(done({ waterMl: 3000, food: [meal, meal], ticks: { gym: true, read: false, journal: true } })).toEqual(['kcal', 'protein', 'water', 'gym', 'journal'])
  })
  it('adds up food', () => expect(totals([meal, meal])).toEqual({ kcal: 2000, protein: 160, carbs: 180, fat: 60, sugar: 10 }))
})

it('counts streaks without punishing a day that is not over', () => {
  const days = [false, true, true, false, true]
  expect(streak((n) => !!days[n])).toBe(2)
  expect(streak((n) => n < 3)).toBe(3)
})
it('reads food barcodes however they are printed, and never a misread one', () => {
  expect(barcode('0068100084245')).toBe('0068100084245')
  expect(barcode('0 68100 08424 5')).toBe('0068100084245')
  expect(barcode('68100084246')).toBeNull()
  expect(barcode('0068100084246')).toBeNull()
  expect(barcode('96385074')).toBe('96385074')
  // The short code on small packages, for each way it can be folded up.
  expect(barcode('04252614', true)).toBe('0042100005264')
  expect(barcode('01234565', true)).toBe('0012345000065')
  expect(barcode('01234566', true)).toBeNull()
})
it('works out a portion', () => expect(portion({ kcal: 600, protein: 22, carbs: 20, fat: 50, sugar: 6.7 }, 30)).toEqual({ kcal: 180, protein: 6.6, carbs: 6, fat: 15, sugar: 2 }))

it('writes times and amounts the way people say them', () => {
  expect([clock(0), clock(at(12, 5)), clock(at(25))]).toEqual(['12:00 am', '12:05 pm', '1:00 am'])
  expect([span(90), span(45), span(120)]).toEqual(['1 h 30 min', '45 min', '2 h'])
  expect([litres(1750), litres(3000), litres(2500)]).toEqual(['1.75', '3', '2.5'])
  expect(dayName('2027-01-01', '2026-12-31')).toBe('Tomorrow')
})
