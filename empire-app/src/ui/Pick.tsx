/** A few choices side by side, one of them on. */
export function Pick<T extends string | number>({ label, options, value, set }: { label: string; options: [T, string][]; value: T; set: (v: T) => void }) {
  return (
    <div className="pick" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button type="button" key={v} role="radio" aria-checked={v === value} onClick={() => set(v)}>{text}</button>
      ))}
    </div>
  )
}
