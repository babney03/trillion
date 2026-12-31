import { Fragment, type ReactNode } from 'react'
import type { VaultStatus } from '../vault/notes'
import { Skeleton } from './bits'
import { usePoll, type Poll } from './data'
import { ago } from './format'

interface VaultView {
  connected: boolean
  status: VaultStatus | null
  agenda: string | null
  sessions: { name: string; text: string }[]
  studies?: { name: string; text: string }[]
}

export const useVault = () => usePoll<VaultView>(() => fetch('/api/vault').then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))), 5 * 60_000, true, 'vault')

/** Bold, links and [[wiki links]] inside one line. Text stays text: nothing is injected as HTML. */
function inline(s: string): ReactNode[] {
  const out: ReactNode[] = []
  const re = /\*\*([^*]+)\*\*|\[\[([^\]|]+)(?:\\?\|([^\]]+))?\]\]|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|`([^`]+)`/g
  let last = 0
  let m: RegExpExecArray | null
  while ((m = re.exec(s))) {
    if (m.index > last) out.push(s.slice(last, m.index))
    if (m[1]) out.push(<strong key={m.index}>{m[1]}</strong>)
    else if (m[2]) out.push(<span key={m.index} className="wikilink">{m[3] ?? m[2].split('/').pop()}</span>)
    else if (m[4]) out.push(<a key={m.index} href={m[5]} target="_blank" rel="noreferrer noopener">{m[4]}</a>)
    else if (m[6]) out.push(<code key={m.index}>{m[6]}</code>)
    last = re.lastIndex
  }
  if (last < s.length) out.push(s.slice(last))
  return out
}

/** A small markdown reader for the agents' notes: headings, lists, tables, code blocks, paragraphs. */
export function Md({ text }: { text: string }) {
  const lines = text.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n')
  const blocks: ReactNode[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    if (!l.trim()) continue
    if (l.startsWith('```')) {
      const body: string[] = []
      while (++i < lines.length && !lines[i].startsWith('```')) body.push(lines[i])
      blocks.push(<pre key={i} className="md-pre">{body.join('\n')}</pre>)
    } else if (/^#{1,4} /.test(l)) {
      const level = l.match(/^#+/)![0].length
      blocks.push(level <= 1 ? <h3 key={i} className="md-h1">{inline(l.slice(level + 1))}</h3> : <h4 key={i} className="md-h">{inline(l.slice(level + 1))}</h4>)
    } else if (l.startsWith('|')) {
      const rows: string[][] = []
      for (; i < lines.length && lines[i].startsWith('|'); i++) {
        if (/^\|\s*-/.test(lines[i])) continue
        rows.push(lines[i].replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|')))
      }
      i--
      blocks.push(
        <div key={i} className="table-wrap md-table">
          <table>
            <thead><tr>{rows[0]?.map((c, k) => <th key={k}>{inline(c)}</th>)}</tr></thead>
            <tbody>{rows.slice(1).map((r, k) => <tr key={k}>{r.map((c, n) => <td key={n} className="small">{inline(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      )
    } else if (/^\s*([-*]|\d+\.) /.test(l)) {
      const items: string[] = []
      const ordered = /^\s*\d+\. /.test(l)
      for (; i < lines.length && /^\s*([-*]|\d+\.) /.test(lines[i]); i++) items.push(lines[i].replace(/^\s*([-*]|\d+\.) /, ''))
      i--
      const List = ordered ? 'ol' : 'ul'
      blocks.push(<List key={i} className="md-list">{items.map((x, k) => <li key={k}>{inline(x)}</li>)}</List>)
    } else {
      blocks.push(<p key={i}>{inline(l)}</p>)
    }
  }
  return <div className="md prose small">{blocks.map((b, k) => <Fragment key={k}>{b}</Fragment>)}</div>
}

/** What each live strategy's study bot has found in its own winning and losing trades. */
export function StudiesPanel({ vault }: { vault: Poll<VaultView> }) {
  const studies = vault.data?.studies ?? []
  if (!studies.length) return null
  return (
    <section className="section">
      <div className="section-head"><h2>Strategy studies</h2><span className="small muted">One study bot per live strategy.</span></div>
      <div className="panel panel-body" style={{ display: 'grid', gap: 6 }}>
        {studies.map((s) => (
          <details key={s.name} className="md-session">
            <summary>{s.name}</summary>
            <Md text={s.text} />
          </details>
        ))}
      </div>
    </section>
  )
}

/** What the research and backtest agents are doing, read from the same notes Obsidian receives. */
export function ResearchPanel({ vault: v }: { vault: Poll<VaultView> }) {
  if (!v.data) return v.error ? <div className="panel panel-body small muted">Research notes are not reachable right now.</div> : <Skeleton rows={3} />
  const { agenda, sessions, status, connected } = v.data
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div className="panel panel-body">
        {agenda ? <Md text={agenda} /> : <p className="small muted">The agents have not written an agenda yet. The first research session starts at 2:36 pm Pacific.</p>}
      </div>
      {sessions.length > 0 && (
        <div className="panel panel-body" style={{ display: 'grid', gap: 6 }}>
          <span className="tiny faint">Latest sessions (newest first)</span>
          {sessions.map((s) => (
            <details key={s.name} className="md-session">
              <summary>{s.name}</summary>
              <Md text={s.text} />
            </details>
          ))}
        </div>
      )}
      <p className="tiny faint">
        Obsidian: {connected ? (status?.ok ? `in sync${status.lastPushAt ? `, last update sent ${ago(status.lastPushAt)}` : ''}` : status?.msg ?? 'waiting for the first sync') : 'not connected yet; everything is kept and sent once it is (Settings → Obsidian brain).'}
      </p>
    </div>
  )
}
