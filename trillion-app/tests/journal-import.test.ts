import { describe, expect, it } from 'vitest'
import { futuresRoot, importCsv, mergeImported, parseCsv, parseMoney, parseStamp, roundTrips, zoneOffset, zonedToUtc } from '../src/journal/imports'
import { cleanTrade, type JournalData } from '../src/journal/model'

const NOW = Date.UTC(2026, 11, 11, 20)

const PERFORMANCE = `symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration
MNQZ6,-2,0,0.25,1001,1002,2,21000.25,21010.25,$40.00,12/10/2026 06:31:05,12/10/2026 06:40:00,8min 55sec
MNQZ6,-2,0,0.25,1003,1004,1,21020.00,21030.00,$20.00,12/10/2026 07:05:00,12/10/2026 07:01:00,4min
MNQZ6,-2,0,0.25,1005,1004,1,21022.00,21030.00,$16.00,12/10/2026 07:06:00,12/10/2026 07:01:00,5min
MESZ6,-2,0,0.25,1007,1008,1,6000.00,5990.00,$(50.00),12/11/2026 06:35:00,12/11/2026 06:36:00,1min
`

const ORDERS = `orderId,Account,Order ID,B/S,Contract,Product,avgPrice,filledQty,Fill Time,Status,Timestamp,Date,Quantity,Type,Limit Price,Stop Price,Filled Qty,Avg Fill Price
501,EVAL123,501, Buy,MNQZ6,MNQ,21000.00,2,12/10/2026 06:31:05, Filled,12/10/2026 06:31:05,12/10/2026,2,Market,,,2,21000.00
502,EVAL123,502, Sell,MNQZ6,MNQ,21010.00,1,12/10/2026 06:35:00, Filled,12/10/2026 06:35:00,12/10/2026,1,Limit,21010.00,,1,21010.00
503,EVAL123,503, Sell,MNQZ6,MNQ,21020.00,1,12/10/2026 06:40:00, Filled,12/10/2026 06:40:00,12/10/2026,1,Limit,21020.00,,1,21020.00
504,EVAL123,504, Buy,MNQZ6,MNQ,,0,, Canceled,12/10/2026 06:45:00,12/10/2026,1,Limit,20900.00,,0,
505,EVAL123,505, Sell,MNQZ6,MNQ,21050.00,1,12/10/2026 07:00:00, Filled,12/10/2026 07:00:00,12/10/2026,1,Market,,,1,21050.00
506,EVAL123,506, Buy,MNQZ6,MNQ,21060.00,1,12/10/2026 07:10:00, Filled,12/10/2026 07:10:00,12/10/2026,1,Stop,,21060.00,1,21060.00
`

const GENERIC = `Date,Symbol,Side,Entry Price,Exit Price,Quantity,Net P&L,Setup,Notes
2026-12-09 09:31,NQ,Long,21000,21010,1,"$200.00","ICC, Sweep","Good trade, patient"
2026-12-09,ES,Short,6000,6005,1,-250,,
not a date,ES,Short,6000,6005,1,-250,,
`

describe('CSV basics', () => {
  it('parses quotes, doubled quotes, commas and newlines inside quotes', () => {
    expect(parseCsv('﻿a,b,c\r\n1,"x, y","say ""hi"""\n2,"two\nlines",\n\n')).toEqual([
      ['a', 'b', 'c'],
      ['1', 'x, y', 'say "hi"'],
      ['2', 'two\nlines', ''],
    ])
  })

  it('reads money the way brokers print it', () => {
    expect(parseMoney('$1,234.50')).toBe(1234.5)
    expect(parseMoney('$(37.50)')).toBe(-37.5)
    expect(parseMoney('(37.50)')).toBe(-37.5)
    expect(parseMoney('-$37.50')).toBe(-37.5)
    expect(parseMoney('$-37.50')).toBe(-37.5)
    expect(parseMoney('12')).toBe(12)
    expect(parseMoney('')).toBeUndefined()
    expect(parseMoney('n/a')).toBeUndefined()
    expect(parseMoney('12/10/2026')).toBeUndefined()
  })

  it('reads US, ISO and zoned timestamps', () => {
    expect(parseStamp('12/10/2026 06:31:05')).toMatchObject({ date: '2026-12-10', time: '06:31' })
    expect(parseStamp('12/10/2026 1:05:00 PM')).toMatchObject({ date: '2026-12-10', time: '13:05' })
    expect(parseStamp('2026-12-09')).toMatchObject({ date: '2026-12-09', time: undefined })
    // A UTC stamp moves to local time: 02:30 UTC is 19:30 the day before at UTC-7.
    expect(parseStamp('2026-12-10T02:30:00Z', -420)).toMatchObject({ date: '2026-12-09', time: '19:30' })
    expect(parseStamp(Date.UTC(2026, 11, 10, 2, 30), -420)).toMatchObject({ date: '2026-12-09', time: '19:30' })
    expect(parseStamp('13/40/2026')).toBeNull()
  })

  it('strips futures month codes and leaves other symbols alone', () => {
    expect(futuresRoot('MNQZ6')).toBe('MNQ')
    expect(futuresRoot('ESH27')).toBe('ES')
    expect(futuresRoot('6EZ6')).toBe('6E')
    expect(futuresRoot('mesh6')).toBe('MES')
    for (const s of ['NQ', 'XAUUSD', 'US30', 'NAS100', 'BTCUSD', 'SPX500']) expect(futuresRoot(s)).toBe(s)
  })

  it('pairs fills first in, first out, including scaling and reversals', () => {
    const f = (t: number, side: 1 | -1, qty: number, px: number) => ({ key: 'k', t, side, qty, px, ref: String(t) })
    const rts = roundTrips([f(1, 1, 1, 10), f(2, 1, 1, 12), f(3, -1, 3, 15), f(4, 1, 1, 14)])
    expect(rts).toHaveLength(2)
    expect(rts[0]).toMatchObject({ side: 1, qty: 2, entry: 11, exit: 15 })
    expect(rts[1]).toMatchObject({ side: -1, qty: 1, entry: 15, exit: 14 })
  })
})

describe('Tradovate Performance report', () => {
  const r = importCsv(PERFORMANCE, { account: 'Tradovate prop eval', now: NOW, tzOffsetMin: -420 })
  it('is recognised and becomes one trade per position', () => {
    expect(r.kind).toBe('tradovate-performance')
    expect(r.skipped).toBe(0)
    expect(r.trades).toHaveLength(3)
  })
  it('keeps Tradovate P&L, sides, sizes and averages', () => {
    const byId = Object.fromEntries(r.trades.map((t) => [t.id, t]))
    expect(byId['tv-1001']).toMatchObject({ market: 'MNQ', side: 'long', size: 2, entry: 21000.25, exit: 21010.25, pnl: 40, date: '2026-12-10', time: '05:31', account: 'Tradovate prop eval', source: 'tradovate' })
    // Two rows sharing the 07:01 sell fill: one short of 2 contracts, scaled out.
    expect(byId['tv-1004']).toMatchObject({ side: 'short', size: 2, entry: 21030, exit: 21021, pnl: 36, time: '06:01' })
    expect(byId['tv-1007']).toMatchObject({ market: 'MES', pnl: -50, date: '2026-12-11' })
  })
  it('gives the same ids every time, so re-importing does not duplicate', () => {
    expect(importCsv(PERFORMANCE, { now: NOW + 5000, tzOffsetMin: -420 }).trades.map((t) => t.id).sort()).toEqual(r.trades.map((t) => t.id).sort())
  })
})

describe('Tradovate Orders report', () => {
  const r = importCsv(ORDERS, { now: NOW, tzOffsetMin: -420 })
  it('pairs filled orders into trades and skips cancelled ones', () => {
    expect(r.kind).toBe('tradovate-orders')
    expect(r.skipped).toBe(0)
    expect(r.trades).toHaveLength(2)
    expect(r.fileAccount).toBe('EVAL123')
  })
  it('works out P&L from the contract point value', () => {
    const [a, b] = r.trades.sort((x, y) => (x.time ?? '').localeCompare(y.time ?? ''))
    expect(a).toMatchObject({ id: 'tvo-501', market: 'MNQ', side: 'long', size: 2, entry: 21000, exit: 21015, pnl: 60, account: 'Tradovate EVAL123', time: '05:31', exitTime: '05:40' })
    expect(b).toMatchObject({ id: 'tvo-505', side: 'short', pnl: -20, time: '06:00', exitTime: '06:10' })
  })
})

// Same columns, in the same order, as a real Tradovate Orders export (made-up account, ids and prices).
const REAL_ORDERS = `orderId,Account,Order ID,B/S,Contract,Product,Product Description,avgPrice,filledQty,Fill Time,lastCommandId,Status,_priceFormat,_priceFormatType,_tickSize,spreadDefinitionId,Version ID,Timestamp,Date,Quantity,Text,Type,Limit Price,Stop Price,decimalLimit,decimalStop,Filled Qty,Avg Fill Price,decimalFillAvg,Venue,Notional Value,Currency
900001,EVAL0001,900001, Buy,ESH7,ES,E-Mini S&P 500,6050.25,2,07/15/2026 09:30:12,900001, Filled,-2,0,0.25,,900001,07/15/2026 09:30:12,7/15/26,2,multibracket, Market,,,,,2,6050.25,6050.25,,"605,025.00",USD
900003,EVAL0001,900003, Sell,ESH7,ES,E-Mini S&P 500,,,,900005, Canceled,-2,0,0.25,,900005,07/15/2026 09:30:12,7/15/26,2,multibracket, Limit,6070.00,,6070.00,,,,,,,USD
900004,EVAL0001,900004, Sell,ESH7,ES,E-Mini S&P 500,6045.00,2,07/15/2026 09:41:55,900006, Filled,-2,0,0.25,,900006,07/15/2026 09:30:12,7/15/26,2,multibracket, Stop,,6045.00,,6045.00,2,6045.00,6045,,"604,500.00",USD
900010,EVAL0001,900010, Sell,NQZ6,NQ,E-Mini NASDAQ 100,21500.50,1,12/03/2026 08:31:05,900010, Filled,-2,0,0.25,,900010,12/03/2026 08:31:05,12/3/26,1,multibracket, Market,,,,,1,21500.50,21500.5,,"430,010.00",USD
900011,EVAL0001,900011, Buy,NQZ6,NQ,E-Mini NASDAQ 100,21480.00,1,12/03/2026 08:33:00,900012, Filled,-2,0,0.25,,900012,12/03/2026 08:31:05,12/3/26,1,multibracket, Limit,21480.25,,21480.25,,1,21480.00,21480,,"429,600.00",USD
900013,EVAL0001,900013, Buy,NQZ6,NQ,E-Mini NASDAQ 100,,,,900014, Canceled,-2,0,0.25,,900014,12/03/2026 08:31:05,12/3/26,1,multibracket, Stop,,21510.50,,21510.50,,,,,,USD

`

describe('a real-format Tradovate Orders export', () => {
  const r = importCsv(REAL_ORDERS, { account: 'Tradovate prop eval', now: NOW, tzOffsetMin: -420 })
  const sorted = () => [...r.trades].sort((a, b) => a.date.localeCompare(b.date))
  it('reads every trade, takes stop and target from the bracket, and gets the R right', () => {
    expect(r.kind).toBe('tradovate-orders')
    expect(r.skipped).toBe(0)
    expect(r.trades).toHaveLength(2)
    const [es, nq] = sorted()
    // Stopped out: long 2 ES, stop 6045, target 6070, -5.25 points x 2 x $50.
    expect(es).toMatchObject({ market: 'ES', side: 'long', size: 2, entry: 6050.25, exit: 6045, stop: 6045, target: 6070, pnl: -525 })
    // Target hit (with a better fill than the limit): short 1 NQ, stop 21510.50, target 21480.25.
    expect(nq).toMatchObject({ market: 'NQ', side: 'short', size: 1, entry: 21500.5, exit: 21480, stop: 21510.5, target: 21480.25, pnl: 410 })
  })
  it("moves Tradovate's Chicago times to yours, summer and winter", () => {
    const [es, nq] = sorted()
    // 9:30 am Chicago in July (UTC-5) is 14:30 UTC, 7:30 am at UTC-7.
    expect(es).toMatchObject({ date: '2026-07-15', time: '07:30' })
    // 8:31 am Chicago in December (UTC-6) is 14:31 UTC, 7:31 am at UTC-7.
    expect(nq).toMatchObject({ date: '2026-12-03', time: '07:31' })
  })
  it('converts with a zone whose offset changes over the year', () => {
    expect(zoneOffset('America/Chicago', Date.UTC(2026, 0, 15))).toBe(-360)
    expect(zoneOffset('America/Chicago', Date.UTC(2026, 6, 15))).toBe(-300)
    expect(zonedToUtc(Date.UTC(2026, 11, 3, 8, 31), 'America/Chicago')).toBe(Date.UTC(2026, 11, 3, 14, 31))
    // The 5 pm Chicago Sunday open is 23:00 UTC: 4 pm Sunday at UTC-7, 3 pm at UTC-8.
    expect(parseStamp('12/06/2026 17:00:00', -420, 'America/Chicago')).toMatchObject({ date: '2026-12-06', time: '16:00' })
    expect(parseStamp('12/06/2026 17:00:00', () => -480, 'America/Chicago')).toMatchObject({ time: '15:00' })
  })
})

describe('other CSV files', () => {
  it('matches columns by name', () => {
    const r = importCsv(GENERIC, { account: 'Liquid', now: NOW })
    expect(r.kind).toBe('generic')
    expect(r.trades).toHaveLength(2)
    expect(r.skipped).toBe(1)
    expect(r.trades[0]).toMatchObject({ market: 'NQ', side: 'long', entry: 21000, exit: 21010, pnl: 200, tags: ['ICC', 'Sweep'], notes: 'Good trade, patient', time: '09:31', account: 'Liquid', source: 'csv' })
    expect(r.trades[1]).toMatchObject({ market: 'ES', side: 'short', pnl: -250 })
    expect(importCsv(GENERIC, { account: 'Liquid', now: NOW + 1 }).trades[0].id).toBe(r.trades[0].id)
  })
  it('says plainly when it does not recognise a file', () => {
    const r = importCsv('foo,bar\n1,2\n', { now: NOW })
    expect(r.kind).toBeNull()
    expect(r.trades).toHaveLength(0)
    expect(r.problems[0]).toMatch(/did not recognise/)
    expect(importCsv('', { now: NOW }).problems[0]).toMatch(/no rows/)
  })
})

describe('merging imports into the journal', () => {
  const typed = cleanTrade({ id: 'typed-1', date: '2026-12-10', market: 'XAUUSD', side: 'long', tags: ['ICC'], pnl: 100 }, NOW)!
  const imported = importCsv(PERFORMANCE, { account: 'Tradovate prop eval', now: NOW }).trades
  it('adds new trades and leaves typed-in ones alone', () => {
    const r = mergeImported({ trades: [typed], days: {} }, imported, NOW)
    expect(r).toMatchObject({ added: 3, updated: 0, unchanged: 0 })
    expect(r.data.trades[0]).toEqual(typed)
  })
  it('refreshes broker numbers but keeps your tags, notes and stop', () => {
    const first = mergeImported({ trades: [], days: {} }, imported, NOW).data
    const mine: JournalData = {
      ...first,
      trades: first.trades.map((t) => (t.id === 'tv-1001' ? { ...t, tags: ['ICC', 'Order flow'], notes: 'Waited for the CSD', stop: 20990, levelSwept: 'Asia low' } : t)),
    }
    const again = mergeImported(mine, imported, NOW + 1000)
    expect(again).toMatchObject({ added: 0, updated: 0, unchanged: 3 })
    const corrected = imported.map((t) => (t.id === 'tv-1001' ? { ...t, pnl: 38.5, stop: 20000 } : t))
    const r = mergeImported(mine, corrected, NOW + 2000)
    expect(r).toMatchObject({ added: 0, updated: 1, unchanged: 2 })
    const t = r.data.trades.find((x) => x.id === 'tv-1001')!
    expect(t).toMatchObject({ pnl: 38.5, tags: ['ICC', 'Order flow'], notes: 'Waited for the CSD', stop: 20990, levelSwept: 'Asia low', updatedAt: NOW + 2000 })
  })
  it('stops at 5,000 trades', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ ...typed, id: `typed-${i}` }))
    expect(mergeImported({ trades: many, days: {} }, imported, NOW)).toMatchObject({ added: 0, full: 3 })
  })
})
