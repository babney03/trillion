/** Food barcodes as 13 digits, whichever way they were printed. Null when the check digit is wrong. */
export function barcode(text: string, short = false): string | null {
  let s = text.replace(/\D/g, '')
  if (short && (s.length === 8 || s.length === 7 || s.length === 6)) s = expand(s) ?? s
  if (s.length === 12) s = `0${s}`
  if (s.length === 14 && s[0] === '0') s = s.slice(1)
  if (s.length !== 13 && s.length !== 8) return null
  const d = [...s].map(Number)
  const check = d.pop()!
  const sum = d.reverse().reduce((n, x, i) => n + x * (i % 2 ? 1 : 3), 0)
  return (10 - (sum % 10)) % 10 === check ? s : null
}

/** The short UPC-E code on small packages stands for a full 12-digit one. */
function expand(s: string): string | null {
  if (s.length === 6) s = `0${s}`
  const [sys, a, b, c, d, e, f] = s
  const body = '012'.includes(f) ? `${a}${b}${f}0000${c}${d}${e}` : f === '3' ? `${a}${b}${c}00000${d}${e}` : f === '4' ? `${a}${b}${c}${d}00000${e}` : `${a}${b}${c}${d}${e}0000${f}`
  const d11 = [...`${sys}${body}`].map(Number)
  const check = (10 - (d11.reduce((n, x, i) => n + x * (i % 2 ? 1 : 3), 0) % 10)) % 10
  return s.length === 8 && Number(s[7]) !== check ? null : `${sys}${body}${check}`
}
