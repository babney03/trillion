/** Does a five-field schedule (UTC, as the jobs already use) fall on this minute? */
export function cronMatches(expr: string, t: Date): boolean {
  const f = expr.trim().split(/\s+/)
  if (f.length !== 5) throw new Error(`Bad schedule: ${expr}`)
  const [min, hour, dom, mon, dow] = f
  const day = field(dom, t.getUTCDate(), 1, 31)
  const week = field(dow, t.getUTCDay(), 0, 7) || (t.getUTCDay() === 0 && field(dow, 7, 0, 7))
  // The usual cron rule: when both day fields are set, either one is enough.
  const days = dom !== '*' && dow !== '*' ? day || week : day && week
  return field(min, t.getUTCMinutes(), 0, 59) && field(hour, t.getUTCHours(), 0, 23) && field(mon, t.getUTCMonth() + 1, 1, 12) && days
}

function field(spec: string, v: number, lo: number, hi: number): boolean {
  return spec.split(',').some((part) => {
    const m = /^(?:\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part)
    if (!m) throw new Error(`Bad schedule field: ${spec}`)
    const step = m[3] ? Number(m[3]) : 1
    const from = m[1] ? Number(m[1]) : lo
    const to = m[2] ? Number(m[2]) : m[1] && !m[3] ? from : hi
    if (!step || from < lo || to > hi || from > to) throw new Error(`Bad schedule field: ${spec}`)
    return v >= from && v <= to && (v - from) % step === 0
  })
}
