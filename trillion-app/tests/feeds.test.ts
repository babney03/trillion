import { describe, expect, it } from 'vitest'
import { parseTable } from '../netlify/lib/feeds'
import { ipoRows } from '../netlify/lib/intel'

const row = (cells: string[], el = 'td') => `<tr class="x">${cells.map((c) => `<${el} class="y">${c}</${el}>`).join('')}</tr>`
const table = (head: string[], ...rows: string[][]) => `<p>x</p><table class="a"><tr><td>menu</td></tr></table><table class="b"><thead>${row(head, 'th')}</thead><tbody>${rows.map((r) => row(r)).join('')}</tbody></table>`
const NOW = Date.UTC(2026, 11, 25)

const upcoming = table(
  ['Company', 'Symbol proposed', 'Lead Managers', 'Shares (Millions)', 'Price Low', 'Price High', 'Est. $ Volume', 'Expected to Trade', 'SCOOP Rating', 'Rating Change'],
  ['<a href="#">Acme &amp; Sons</a>', 'ACME', 'X', '7.5', '14.00', '16.00', '$ 112.5 mil', '1/8/2027 Friday', 'S/O', 'S/O'],
  ['Done Corp', 'DONE', 'X', '5.0', '10.00', '10.00', '$ 50.0 mil', '12/18/2026 Priced', 'S/O', 'S/O'],
)
const priced = table(
  ['Company', 'Symbol', 'Industry', 'Offer Date', 'Shares (millions)', 'Offer Price'],
  ['Done Corp', 'DONE', 'Tech', '12/18/2026', '5.0', '$10.00'],
  ['Old Corp', 'OLD', 'Tech', '6/1/2026', '5.0', '$10.00'],
  ['Giant Inc', 'BIG', 'Tech', '12/10/2026', '980.0', '$83.00'],
)
const filed = table(
  ['File Date', 'Company', 'Symbol', 'Managers', 'Shares<br>(millions)', 'Price<br>Low', 'Price<br>High', 'Est $ Vol<br>(millions)', 'Expected<br>To Trade', 'SCOOPRating'],
  ['2026-12-24', 'Range Co', 'RNG', 'TBA', '6.00', '$10.00', '$12.00', '$66.00', 'TBA', 'S/O'],
  ['2026-12-23', 'New Trust', 'NEWT', 'TBA', '0.00', '', '', 'N/A', 'TBA', 'S/O'],
  ['2026-10-01', 'Stale Filing', 'STAL', 'TBA', '1.00', '$5.00', '$5.00', '$5.00', 'TBA', 'S/O'],
)

describe('IPO calendar', () => {
  it('finds the right table by its header', () => {
    expect(parseTable(upcoming, 'expectedtotrade')).toHaveLength(2)
    expect(parseTable('<p>changed page</p>', 'expectedtotrade')).toEqual([])
  })

  it('sorts listings into upcoming, priced and filed, and drops old ones', () => {
    expect(ipoRows(upcoming, priced, filed, NOW)).toEqual([
      { symbol: 'ACME', company: 'Acme & Sons', price: '14.00 to 16.00', shares: '7.5M', value: '$112.5M', date: '1/8/2027 Friday', status: 'upcoming' },
      { symbol: 'DONE', company: 'Done Corp', price: '10.00', shares: '5M', value: '$50M', date: '12/18/2026', status: 'priced' },
      { symbol: 'BIG', company: 'Giant Inc', price: '83.00', shares: '980M', value: '$81.3B', date: '12/10/2026', status: 'priced' },
      { symbol: 'RNG', company: 'Range Co', price: '10.00 to 12.00', shares: '6M', value: '$66M', date: '12/24/2026', status: 'filed' },
      { symbol: 'NEWT', company: 'New Trust', price: '', shares: '', value: '', date: '12/23/2026', status: 'filed' },
    ])
  })
})
