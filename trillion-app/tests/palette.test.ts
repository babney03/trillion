import { describe, expect, it } from 'vitest'
import { matchItems } from '../src/ui/palette'

const items = [
  { id: 'a', label: 'Markets', hint: 'Screen · 2', keywords: 'go open screen tab' },
  { id: 'b', label: 'Chart: Gold', hint: 'Markets', keywords: 'price chart' },
  { id: 'c', label: 'Log a trade', hint: 'My trading', keywords: 'journal add new trade' },
  { id: 'd', label: 'Lock Trillion now', hint: 'App lock', keywords: 'face id touch id hello' },
]

describe('command menu matching', () => {
  it('returns everything for an empty query', () => expect(matchItems(items, '  ')).toHaveLength(4))
  it('needs every word, searching label, hint and keywords', () => {
    expect(matchItems(items, 'gold').map((x) => x.id)).toEqual(['b'])
    expect(matchItems(items, 'journal').map((x) => x.id)).toEqual(['c'])
    expect(matchItems(items, 'face id').map((x) => x.id)).toEqual(['d'])
    expect(matchItems(items, 'gold journal')).toEqual([])
  })
  it('ranks label matches first', () => expect(matchItems(items, 'mark').map((x) => x.id)).toEqual(['a', 'b']))
})
