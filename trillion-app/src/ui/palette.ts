/** Pure matching for the command menu, kept separate so it can be tested. */
export interface PaletteItem {
  id: string
  label: string
  hint?: string
  keywords?: string
}

/** Every word typed must appear in the label, hint or keywords; earlier matches rank higher. */
export function matchItems<T extends PaletteItem>(items: T[], query: string): T[] {
  const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
  if (!words.length) return items
  return items
    .map((it) => {
      const hay = `${it.label} ${it.hint ?? ''} ${it.keywords ?? ''}`.toLowerCase()
      if (!words.every((w) => hay.includes(w))) return null
      const pos = it.label.toLowerCase().indexOf(words[0])
      return { it, score: pos < 0 ? 100 : pos }
    })
    .filter((x): x is { it: T; score: number } => !!x)
    .sort((a, b) => a.score - b.score)
    .map((x) => x.it)
}
