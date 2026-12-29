import { useState } from 'react'
import { dailyFor, dayScore, daysLeft, HORIZONS, streak, type Goal, type Horizon } from '../journal/goals'
import { dateKey, type JournalData } from '../journal/model'
import { Notice, Seg } from './bits'
import { IconCheck } from './icons'

type Post = (body: unknown) => Promise<void>

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const longDate = (k: string) => new Date(`${k}T12:00:00`).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })

function dueText(by: string, today: string): string {
  const n = daysLeft(by, today)
  if (n === 0) return 'Due today'
  if (n < 0) return `${plural(-n, 'day')} past ${longDate(by)}`
  return `${plural(n, 'day')} left · ${longDate(by)}`
}

/** One goal's form: add or edit. */
function GoalForm({ horizon, initial, onSave, onCancel, onDelete }: { horizon: Horizon; initial?: Goal; onSave: (g: Partial<Goal>) => Promise<void>; onCancel: () => void; onDelete?: () => Promise<void> }) {
  const [text, setText] = useState(initial?.text ?? '')
  const [why, setWhy] = useState(initial?.why ?? '')
  const [by, setBy] = useState(initial?.by ?? '')
  const [repeat, setRepeat] = useState<'every' | 'today'>(initial?.date ? 'today' : 'every')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const today = dateKey(new Date())
  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await f()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  return (
    <form
      className="goalform"
      onSubmit={(e) => {
        e.preventDefault()
        if (!text.trim()) return
        run(() => onSave({ ...initial, horizon, text, why, ...(horizon === 'daily' ? { date: repeat === 'today' ? (initial?.date ?? today) : undefined } : { by: by || undefined }) }))
      }}
    >
      <label className="field">
        {horizon === 'daily' ? 'Daily goal' : 'Goal'}
        <input autoFocus value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder={horizon === 'long' ? 'Get funded on a 50K account' : horizon === 'short' ? 'Ten sessions in a row inside my plan' : 'Run the checklist before every trade'} />
      </label>
      <label className="field">
        Why it matters <span className="faint">(optional)</span>
        <input value={why} maxLength={400} onChange={(e) => setWhy(e.target.value)} placeholder="In your own words" />
      </label>
      {horizon === 'daily' ? (
        <Seg label="How often" value={repeat} onChange={setRepeat} options={[['every', 'Every day'], ['today', 'Today only']]} />
      ) : (
        <label className="field" style={{ maxWidth: 220 }}>
          Target date <span className="faint">(optional)</span>
          <input type="date" value={by} min={today} onChange={(e) => setBy(e.target.value)} />
        </label>
      )}
      {error && <Notice bad>{error}</Notice>}
      <div className="cluster">
        <button className="btn primary small" type="submit" disabled={busy || !text.trim()}>{initial ? 'Save' : 'Add goal'}</button>
        <button className="btn ghost small" type="button" onClick={onCancel} disabled={busy}>Cancel</button>
        {onDelete && <button className="btn ghost small danger" type="button" disabled={busy} onClick={() => confirm('Delete this goal?') && run(onDelete)}>Delete</button>}
      </div>
    </form>
  )
}

/** Progress on a long or short term goal: an engraved scale you tap to set. */
function Scale({ value, onSet, label }: { value: number; onSet: (v: number) => void; label: string }) {
  return (
    <div className="scale" role="group" aria-label={`${label}: ${value}% done`}>
      <div className="scale-track">
        <i style={{ transform: `scaleX(${value / 100})` }} />
      </div>
      <div className="scale-ticks">
        {[0, 25, 50, 75, 100].map((v) => (
          <button key={v} type="button" aria-pressed={value >= v && v > 0} aria-label={`${v}% done`} onClick={() => onSet(v)}>
            <span className="num">{v}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function Horizonal({ horizon, goals, post }: { horizon: 'long' | 'short'; goals: Goal[]; post: Post }) {
  const meta = HORIZONS.find((h) => h.id === horizon)!
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [showDone, setShowDone] = useState(false)
  const today = dateKey(new Date())
  const open = goals.filter((g) => g.horizon === horizon && !g.doneAt).sort((a, b) => (a.by ?? '9999').localeCompare(b.by ?? '9999') || a.createdAt - b.createdAt)
  const done = goals.filter((g) => g.horizon === horizon && g.doneAt).sort((a, b) => b.doneAt! - a.doneAt!)
  const save = (g: Partial<Goal>) => post({ action: 'saveGoal', goal: g }).then(() => setEditing(null))
  return (
    <section className="section goalcol reveal" aria-label={meta.label}>
      <div className="section-head">
        <div>
          <h2>{meta.label}</h2>
          <p className="small muted">{meta.hint}</p>
        </div>
        {editing !== 'new' && <button className="btn small" type="button" onClick={() => setEditing('new')}>Add</button>}
      </div>
      {editing === 'new' && <GoalForm horizon={horizon} onSave={save} onCancel={() => setEditing(null)} />}
      {open.length === 0 && editing !== 'new' && <p className="small muted goal-empty">No {meta.label.toLowerCase()} goals yet. {horizon === 'long' ? 'Where do you want to be a year from now?' : 'What would make this month a good one?'}</p>}
      <ol className="goals">
        {open.map((g) =>
          editing === g.id ? (
            <li key={g.id}><GoalForm horizon={horizon} initial={g} onSave={save} onCancel={() => setEditing(null)} onDelete={() => post({ action: 'deleteGoal', id: g.id }).then(() => setEditing(null))} /></li>
          ) : (
            <li key={g.id} className="goal">
              <div className="goal-main">
                <strong>{g.text}</strong>
                {g.why && <p className="small muted">{g.why}</p>}
                {g.by && <p className={`tiny ${daysLeft(g.by, today) < 0 ? 'down' : 'faint'}`}>{dueText(g.by, today)}</p>}
              </div>
              <Scale value={g.progress ?? 0} label={g.text} onSet={(v) => post({ action: 'saveGoal', goal: { ...g, progress: v } })} />
              <div className="cluster goal-actions">
                <button className="btn small" type="button" onClick={() => post({ action: 'saveGoal', goal: { ...g, progress: 100, doneAt: Date.now() } })}><IconCheck size={16} />Mark achieved</button>
                <button className="btn small ghost" type="button" onClick={() => setEditing(g.id)}>Edit</button>
              </div>
            </li>
          ),
        )}
      </ol>
      {done.length > 0 && (
        <details className="more" open={showDone} onToggle={(e) => setShowDone((e.target as HTMLDetailsElement).open)}>
          <summary className="small muted">{plural(done.length, 'goal')} achieved</summary>
          <ul className="goals done">
            {done.map((g) => (
              <li key={g.id} className="goal">
                <div className="goal-main">
                  <strong>{g.text}</strong>
                  <p className="tiny faint">Achieved {new Date(g.doneAt!).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })}</p>
                </div>
                <div className="cluster goal-actions">
                  <button className="btn small ghost" type="button" onClick={() => post({ action: 'saveGoal', goal: { ...g, doneAt: undefined } })}>Reopen</button>
                  <button className="btn small ghost danger" type="button" onClick={() => confirm('Delete this goal?') && post({ action: 'deleteGoal', id: g.id })}>Delete</button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

/** Today's daily goals with tick boxes. Used on Goals and on Home. */
export function DailyGoals({ data, post, compact = false }: { data: Pick<JournalData, 'goals' | 'goalTicks'>; post: Post; compact?: boolean }) {
  const today = dateKey(new Date())
  const goals = data.goals ?? []
  const ticks = data.goalTicks ?? {}
  const list = dailyFor(goals, today)
  const set = new Set(ticks[today] ?? [])
  const score = dayScore(goals, ticks, today)
  const run = streak(goals, ticks, today)
  const [pending, setPending] = useState<Record<string, boolean>>({})
  const [editing, setEditing] = useState<string | 'new' | null>(null)
  const [error, setError] = useState('')
  const flip = async (g: Goal) => {
    const next = !(pending[g.id] ?? set.has(g.id))
    setPending((p) => ({ ...p, [g.id]: next }))
    setError('')
    try {
      await post({ action: 'tickGoal', date: today, id: g.id, done: next })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setPending((p) => {
      const { [g.id]: _, ...rest } = p
      return rest
    })
  }
  const save = (g: Partial<Goal>) => post({ action: 'saveGoal', goal: g }).then(() => setEditing(null))
  const all = score.total > 0 && score.done === score.total
  return (
    <section className={`section daily${all ? ' all' : ''}${compact ? '' : ' reveal'}`} aria-label="Today's goals">
      <div className="section-head">
        <div>
          <h2>{compact ? "Today's goals" : 'Daily'}</h2>
          <p className="small muted">
            {score.total ? `${score.done} of ${score.total} done today` : 'What you do every trading day.'}
            {run > 0 && <> · <span className="streak"><span className="num">{run}</span> {run === 1 ? 'day' : 'days'} in a row</span></>}
          </p>
        </div>
        {!compact && editing !== 'new' && <button className="btn small" type="button" onClick={() => setEditing('new')}>Add</button>}
      </div>
      {editing === 'new' && <GoalForm horizon="daily" onSave={save} onCancel={() => setEditing(null)} />}
      {list.length > 0 && (
        <ul className="ticks">
          {list.map((g) =>
            editing === g.id ? (
              <li key={g.id}><GoalForm horizon="daily" initial={g} onSave={save} onCancel={() => setEditing(null)} onDelete={() => post({ action: 'deleteGoal', id: g.id }).then(() => setEditing(null))} /></li>
            ) : (
              <li key={g.id} className="tickrow">
                <label className={`tick${(pending[g.id] ?? set.has(g.id)) ? ' on' : ''}`}>
                  <input type="checkbox" checked={pending[g.id] ?? set.has(g.id)} onChange={() => flip(g)} />
                  <span className="tick-box" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7" /></svg></span>
                  <span className="tick-text">
                    {g.text}
                    {g.date && <span className="tiny faint"> · today only</span>}
                  </span>
                </label>
                {!compact && <button className="btn small ghost" type="button" onClick={() => setEditing(g.id)}>Edit</button>}
              </li>
            ),
          )}
        </ul>
      )}
      {list.length === 0 && editing !== 'new' && <p className="small muted goal-empty">{compact ? 'No daily goals yet. Add them under My trading, Goals.' : 'No daily goals yet. Try: run the checklist before every trade, stop after two losses, write one line in the journal.'}</p>}
      {all && <p className="small daily-done">Every goal done today.</p>}
      {error && <Notice bad>{error}</Notice>}
    </section>
  )
}

export function Goals({ data, post }: { data: JournalData; post: Post }) {
  const goals = data.goals ?? []
  return (
    <div className="goalsview">
      <DailyGoals data={data} post={post} />
      <div className="goalcols">
        <Horizonal horizon="short" goals={goals} post={post} />
        <Horizonal horizon="long" goals={goals} post={post} />
      </div>
    </div>
  )
}
