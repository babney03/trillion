import { createECDH, webcrypto } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { merge, stamp } from '../src/data/merge'
import { occursOn, upcoming } from '../src/data/repeat'
import type { CalEvent, Rec } from '../src/data/types'
import { derToRaw } from '../worker/auth'
import { b64u, unb64u } from '../worker/env'
import { toProduct } from '../worker/food'
import { toIcs } from '../worker/ics'
import { encrypt, publicKey, vapid } from '../worker/push'
import { clockFix, due, localNow } from '../worker/remind'

const ev = (x: Partial<CalEvent> = {}): CalEvent => ({ id: 'e1', day: '2027-01-04', title: 'Gym', start: 1080, end: 1140, kind: 'health', remind: 15, ...x })

describe('repeats', () => {
  const days = (e: CalEvent, from: string, n: number) => upcoming([e], from, n).map((x) => x.day.slice(5))
  it('daily, weekdays, weekly', () => {
    expect(days(ev({ repeat: 'day' }), '2027-01-02', 4)).toEqual(['01-04', '01-05'])
    expect(days(ev({ repeat: 'weekday' }), '2027-01-07', 5)).toEqual(['01-07', '01-08', '01-11'])
    expect(days(ev({ repeat: 'week' }), '2027-01-01', 20)).toEqual(['01-04', '01-11', '01-18'])
  })
  it('monthly on the 31st uses the last day of short months', () => {
    expect(days(ev({ day: '2027-01-31', repeat: 'month' }), '2027-02-01', 90)).toEqual(['02-28', '03-31', '04-30'])
  })
  it('stops, and leaves out single days', () => {
    const e = ev({ repeat: 'day', until: '2027-01-07', skip: ['2027-01-05'] })
    expect(days(e, '2027-01-01', 20)).toEqual(['01-04', '01-06', '01-07'])
    expect(occursOn(ev({ repeat: 'day', skip: ['2027-01-04'] }), '2027-01-04')).toBe(false)
  })
})

describe('reminders', () => {
  const at = (day: string, min: number) => ({ day, min })
  it('go out once the warning time is reached, with one key per event and day', () => {
    expect(due([ev()], at('2027-01-04', 1064))).toEqual([])
    const a = due([ev()], at('2027-01-04', 1065)), b = due([ev()], at('2027-01-04', 1070))
    expect(a[0].message).toMatchObject({ title: 'Gym', body: 'At 6:00 pm, in 15 min' })
    expect(a[0].key).toBe(b[0].key)
  })
  it('do not bring up old news', () => {
    expect(due([ev()], at('2027-01-04', 1090))).toEqual([])
    expect(due([ev({ remind: 0 })], at('2027-01-04', 1083))[0].message.body).toBe('At 6:00 pm, now')
    expect(due([ev({ remind: 0 })], at('2027-01-04', 1087))).toEqual([])
    expect(due([ev({ remind: null })], at('2027-01-04', 1065))).toEqual([])
  })
  it('work across midnight, a day ahead, and for all-day events', () => {
    expect(due([ev({ day: '2027-01-05', start: 5, end: 60 })], at('2027-01-04', 1430))[0].message.body).toBe('Tomorrow at 12:05 am, in 15 min')
    expect(due([ev({ day: '2027-01-05', remind: 1440 })], at('2027-01-04', 1080))[0].message.body).toBe('Tomorrow at 6:00 pm')
    expect(due([ev({ day: '2027-01-11', remind: 10080 })], at('2027-01-04', 1080))).toHaveLength(1)
    expect(due([ev({ start: undefined, end: undefined, remind: 0 })], at('2027-01-04', 540))[0].message.body).toBe('Today')
  })
  it('reads the clock in the owner’s time zone', () => {
    expect(localNow(Date.UTC(2027, 0, 1, 1, 30), 'America/Toronto')).toEqual({ day: '2026-12-31', min: 1230 })
    expect(localNow(Date.UTC(2027, 6, 1, 7, 0), 'America/Edmonton')).toEqual({ day: '2027-07-01', min: 60 })
  })
})

it('trusts the phone when the server’s clock rules are out of date', () => {
  const now = Date.UTC(2027, 0, 1, 1, 30)
  expect(clockFix(now, 'America/Toronto', '2026-12-31 1230')).toBe(0)
  expect(clockFix(now, 'America/Toronto', '2026-12-31 1291')).toBe(60)
  expect(clockFix(Date.UTC(2027, 0, 1, 4, 30), 'America/Toronto', '2027-01-01 30')).toBe(60)
  // A phone set to a wrong time is not a zone change.
  expect(clockFix(now, 'America/Toronto', '2026-12-31 1257')).toBe(0)
  expect(clockFix(now, 'America/Toronto', 'nonsense')).toBe(0)
})

describe('notifications', () => {
  it('can be read by the phone they are for, and only it', async () => {
    const phone = createECDH('prime256v1')
    const pub = phone.generateKeys()
    const auth = webcrypto.getRandomValues(new Uint8Array(16))
    const body = Buffer.from(await encrypt({ endpoint: 'https://push.test/1', p256dh: b64u(pub), auth: b64u(auth) }, 'Gym at 6 – déjà vu'))
    // The phone's side of RFC 8291.
    const salt = body.subarray(0, 16), server = body.subarray(21, 86), text = body.subarray(86)
    const kdf = async (s: Uint8Array, k: Uint8Array, info: Buffer, n: number) =>
      new Uint8Array(await webcrypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info }, await webcrypto.subtle.importKey('raw', k, 'HKDF', false, ['deriveBits']), n * 8))
    const ikm = await kdf(auth, phone.computeSecret(server), Buffer.concat([Buffer.from('WebPush: info\0'), pub, server]), 32)
    const key = await webcrypto.subtle.importKey('raw', await kdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt'])
    const plain = new Uint8Array(await webcrypto.subtle.decrypt({ name: 'AES-GCM', iv: await kdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12) }, key, text))
    expect(plain.at(-1)).toBe(2)
    expect(new TextDecoder().decode(plain.slice(0, -1))).toBe('Gym at 6 – déjà vu')
  })
  it('are signed by this app', async () => {
    const k = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const jwk = (await webcrypto.subtle.exportKey('jwk', k.privateKey)) as JsonWebKey
    const [, t, pub] = /^vapid t=(.+), k=(.+)$/.exec(await vapid(jwk, 'https://push.test/abc', 'https://app.test', 1_800_000_000_000))!
    const [h, c, s] = t.split('.')
    expect(JSON.parse(Buffer.from(c, 'base64url').toString())).toEqual({ aud: 'https://push.test', exp: 1_800_043_200, sub: 'https://app.test' })
    expect(pub).toBe(publicKey(jwk))
    expect(await webcrypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k.publicKey, unb64u(s), Buffer.from(`${h}.${c}`))).toBe(true)
  })
  it('reads a signature whose numbers are short or padded', () => {
    const raw = derToRaw(new Uint8Array([0x30, 0x26, 2, 0x21, 0, ...Array(32).fill(0xff), 2, 1, 7]))
    expect([raw[0], raw[31], raw[32], raw[63]]).toEqual([0xff, 0xff, 0, 7])
  })
})

describe('packaged food', () => {
  it('reads an entry per 100 g with its serving', () => {
    const p = toProduct('0068100084245', { product_name: 'Peanut butter', brands: 'Kraft, Other', serving_size: '15 g', serving_quantity: '15', nutriments: { 'energy-kcal_100g': 600, proteins_100g: 23.33, carbohydrates_100g: 20, fat_100g: 50, sugars_100g: 6.66 } })
    expect(p).toEqual({ code: '0068100084245', name: 'Peanut butter', brand: 'Kraft', per100: { kcal: 600, protein: 23.3, carbs: 20, fat: 50, sugar: 6.7 }, serving: 15, servingText: '15 g' })
  })
  it('works out calories from kilojoules, and refuses entries without any', () => {
    expect(toProduct('1', { product_name: 'Bar', nutriments: { energy_100g: 2092 } })?.per100.kcal).toBe(500)
    expect(toProduct('1', { product_name: 'Bar', nutriments: {} })).toBeNull()
    expect(toProduct('1', { nutriments: { 'energy-kcal_100g': 10 } })).toBeNull()
  })
})

it('writes a calendar feed', () => {
  const ics = toIcs([
    { ...ev({ title: 'Quote; deck, fence', repeat: 'week', until: '2027-02-01', skip: ['2027-01-11'] }), updatedAt: 0 },
    { ...ev({ id: 'e2', day: '2027-01-31', start: undefined, end: undefined, repeat: 'month' }), updatedAt: 0 },
    { ...ev({ id: 'e3', start: 1380, end: 1500, title: 'é'.repeat(60) }), updatedAt: 0 },
  ])
  for (const s of ['SUMMARY:Quote\\; deck\\, fence', 'DTSTART:20270104T180000', 'RRULE:FREQ=WEEKLY;UNTIL=20270201T235959', 'EXDATE:20270111T180000', 'DTSTART;VALUE=DATE:20270131', 'BYMONTHDAY=28,29,30,31;BYSETPOS=-1', 'DTEND:20270105T010000']) expect(ics).toContain(s)
  expect(Math.max(...ics.split('\r\n').map((l) => Buffer.byteLength(l)))).toBeLessThanOrEqual(75)
  expect(ics.replace(/\r\n /g, '')).toContain(`SUMMARY:${'é'.repeat(60)}`)
})

describe('two devices', () => {
  const rec = (updatedAt: number, n: number): Rec => ({ id: 'a', kind: 'water', day: '2027-01-04', data: { n }, updatedAt })
  it('keep the newest edit', () => {
    expect(merge({ ...rec(5, 1), dirty: true }, rec(4, 2)).data.n).toBe(1)
    expect(merge({ ...rec(5, 1), dirty: true }, rec(6, 2)).data.n).toBe(2)
    expect(merge(rec(5, 1), rec(5, 2)).data.n).toBe(2)
  })
  it('an edit always counts as later than what it changes', () => expect(stamp(rec(100, 1), 50)).toBe(101))
})
