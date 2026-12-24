import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MarketId } from './data/candles'
import type { TabId } from './ui/assistant'
import { DataProvider, useData, useOnline } from './ui/data'
import { ago, fmtPct, fmtUsd, tone } from './ui/format'
import { IconBot, IconCommand, IconJournal, IconMarkets, IconSettings, Mark } from './ui/icons'
import { LockScreen, useAppLock } from './ui/Lock'
import { clearBadge, haptic, isTouch, readLock } from './ui/native'
import { Palette, type PaletteAction } from './ui/Palette'
import { Backtest } from './ui/pages/Backtest'
import { Meme } from './ui/pages/Meme'
import { Bot } from './ui/pages/Bot'
import { Command } from './ui/pages/Command'
import { Intel } from './ui/pages/Intel'
import { Journal, type TradeView } from './ui/pages/Journal'
import { Markets } from './ui/pages/Markets'
import { Settings } from './ui/pages/Settings'
import { Trends } from './ui/pages/Trends'

/** Every screen. 'trades' is the journal; plan, stats and goals live beside it under My trading. */
export type View = TabId | 'plan' | 'stats' | 'goals' | 'meme'
type SectionId = 'home' | 'markets' | 'trading' | 'lab'

const SECTIONS: { id: SectionId; label: string; short?: string; icon: ReactNode; views: [View, string][] }[] = [
  { id: 'home', label: 'Home', icon: <IconCommand />, views: [['command', 'Home']] },
  { id: 'markets', label: 'Markets', icon: <IconMarkets />, views: [['markets', 'Prices'], ['intel', 'News'], ['trends', 'Trends']] },
  { id: 'trading', label: 'My trading', short: 'Trading', icon: <IconJournal />, views: [['trades', 'Journal'], ['plan', 'Plan'], ['stats', 'Stats'], ['goals', 'Goals']] },
  { id: 'lab', label: 'Lab', icon: <IconBot />, views: [['bot', 'Paper bot'], ['meme', 'Meme bot'], ['backtest', 'Backtests']] },
]
const ORDER: View[] = SECTIONS.flatMap((s) => s.views.map(([v]) => v))
const ALL: View[] = [...ORDER, 'settings']
const sectionOf = (v: View): SectionId | null => SECTIONS.find((s) => s.views.some(([x]) => x === v))?.id ?? null
const fromHash = (h: string): View | null => (h === 'check' ? 'plan' : (ALL as string[]).includes(h) ? (h as View) : null)
const TRADE_VIEW: Partial<Record<View, TradeView>> = { trades: 'journal', plan: 'plan', stats: 'stats', goals: 'goals' }

function BotPill() {
  const { bot } = useData()
  const s = bot.data?.state
  if (!s) return <span className="tag">{bot.error ? 'Bot unreachable' : 'Bot…'}</span>
  const stalled = s.lastTickAt > 0 && bot.data!.now - s.lastTickAt > 11 * 60_000
  return (
    <span className={`tag ${stalled ? 'bad' : 'ok'}`}>
      <i className={`dot${stalled ? '' : ' live'}`} />
      <span className="num">{fmtUsd(s.equity, 0)}</span>
      <span className={`num ${tone(s.equity - s.startEquity)}`}>{fmtPct((s.equity / s.startEquity - 1) * 100, 1)}</span>
    </span>
  )
}

/** Elements whose horizontal drags belong to them (charts, tables, segmented controls). */
const OWN_GESTURES = '.chart, .table-wrap, .seg, input, textarea, select, .palette, .cal'

/** The T mark inside a small violet light that breathes with the avatar. */
function LiveMark({ size = 22 }: { size?: number }) {
  return (
    <span className="livemark" aria-hidden="true">
      <Mark size={size} />
    </span>
  )
}

/** The screens inside the current section, as a strip of tabs under the header. */
function SubNav({ tab, go }: { tab: View; go: (v: View) => void }) {
  const sec = SECTIONS.find((s) => s.id === sectionOf(tab))
  if (!sec || sec.views.length < 2) return null
  return (
    <nav className="subnav" aria-label={sec.label}>
      {sec.views.map(([v, label]) => (
        <button key={v} type="button" aria-current={tab === v ? 'page' : undefined} onClick={() => (haptic(6), go(v))}>
          {label}
        </button>
      ))}
    </nav>
  )
}

function Shell() {
  const data = useData()
  const online = useOnline()
  const { locked, lock, unlock } = useAppLock()
  const [tab, setTab] = useState<View>(() => fromHash(location.hash.slice(1)) ?? 'command')
  // Each section remembers the screen you were last on.
  const [lastIn, setLastIn] = useState<Partial<Record<SectionId, View>>>({})
  const [market, setMarket] = useState<MarketId>('GOLD')
  const [palette, setPalette] = useState(false)
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)

  const go = useCallback((t: View, m?: MarketId) => {
    if (m) setMarket(m)
    setTab(t)
    const sec = sectionOf(t)
    if (sec) setLastIn((x) => ({ ...x, [sec]: t }))
    history.replaceState(null, '', `#${t}`)
    window.scrollTo({ top: 0 })
  }, [])
  const goSection = (id: SectionId) => go(lastIn[id] ?? SECTIONS.find((s) => s.id === id)!.views[0][0])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    haptic(12)
    await data.refreshAll().catch(() => {})
    setRefreshing(false)
  }, [data])

  useEffect(() => {
    const onHash = () => {
      const v = fromHash(location.hash.slice(1))
      if (v) setTab(v)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Opening the app clears the unread-alert badge on its icon.
  useEffect(() => {
    clearBadge()
    const vis = () => document.visibilityState === 'visible' && clearBadge()
    document.addEventListener('visibilitychange', vis)
    return () => document.removeEventListener('visibilitychange', vis)
  }, [])

  // Keyboard: Ctrl/Cmd+K for the command menu, number keys to switch screens.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setPalette((v) => !v)
        return
      }
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? '') || (e.target as HTMLElement)?.isContentEditable
      if (typing || e.metaKey || e.ctrlKey || e.altKey || palette || locked) return
      const n = Number(e.key)
      if (n >= 1 && n <= SECTIONS.length) goSection(SECTIONS[n - 1].id)
      else if (n === SECTIONS.length + 1) go('settings')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, palette, locked])

  // Touch: swipe left/right to change screen, pull down at the top to refresh.
  const touch = useRef<{ x: number; y: number; t: number; own: boolean } | null>(null)
  const onTouchStart = (e: React.TouchEvent) => {
    if (!isTouch() || e.touches.length !== 1) return
    const el = e.target as HTMLElement
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), own: !!el.closest(OWN_GESTURES) }
  }
  const onTouchMove = (e: React.TouchEvent) => {
    const s = touch.current
    if (!s) return
    const dy = e.touches[0].clientY - s.y
    const dx = e.touches[0].clientX - s.x
    if (window.scrollY <= 0 && dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.5) setPull(Math.min(90, dy * 0.5))
  }
  const onTouchEnd = (e: React.TouchEvent) => {
    const s = touch.current
    touch.current = null
    if (!s) return
    if (pull >= 60) refresh()
    setPull(0)
    if (s.own) return
    const dx = e.changedTouches[0].clientX - s.x
    const dy = e.changedTouches[0].clientY - s.y
    if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - s.t < 600) {
      const i = ORDER.indexOf(tab)
      if (i < 0) return
      const next = ORDER[(i + (dx < 0 ? 1 : -1) + ORDER.length) % ORDER.length]
      haptic(8)
      go(next)
    }
  }

  const ask = useCallback(
    (q: string) => {
      if (tab === 'command') window.dispatchEvent(new CustomEvent('trillion:ask', { detail: q }))
      else {
        sessionStorage.setItem('trillion.ask', q)
        go('command')
      }
    },
    [tab, go],
  )

  const actions = useMemo<PaletteAction[]>(
    () => [
      ...SECTIONS.flatMap((sec, i) => sec.views.map(([v, label]) => ({ id: `go-${v}`, label: sec.views.length > 1 ? `${sec.label}: ${label}` : label, hint: `${sec.label} · ${i + 1}`, keywords: `go open screen tab ${sec.label}`, run: () => go(v) }))),
      { id: 'go-settings', label: 'Settings', hint: `Screen · ${SECTIONS.length + 1}`, keywords: 'install lock alerts preferences', run: () => go('settings') },
      ...(['GOLD', 'BTC', 'OIL', 'SP500', 'NAS100'] as MarketId[]).map((m) => ({ id: `chart-${m}`, label: `Chart: ${{ GOLD: 'Gold', BTC: 'Bitcoin', OIL: 'Crude oil', SP500: 'S&P 500', NAS100: 'Nasdaq 100' }[m]}`, hint: 'Markets', keywords: 'price chart', run: () => go('markets', m) })),
      { id: 'add-trade', label: 'Log a trade', hint: 'My trading', keywords: 'journal add new trade', run: () => go('trades') },
      { id: 'check', label: 'Before a trade: checklist', hint: 'My trading', keywords: 'plan checklist pre-trade discipline rules revenge', run: () => { location.hash = 'check' } },
      { id: 'goals-today', label: "Today's goals", hint: 'My trading', keywords: 'goals daily long term short term tick', run: () => go('goals') },
      { id: 'refresh', label: 'Refresh all data', hint: 'Prices, news, bot', keywords: 'reload update', run: refresh },
      ...(readLock() ? [{ id: 'lock', label: 'Lock Trillion now', hint: 'App lock', keywords: 'face id touch id hello', run: lock }] : []),
      { id: 'brief', label: 'Market brief', hint: 'Ask Trillion', keywords: 'voice summary', run: () => ask('Market brief') },
      { id: 'bot-status', label: 'How is the bot doing?', hint: 'Ask Trillion', keywords: 'voice pnl equity', run: () => ask('How is the bot doing?') },
      { id: 'next-event', label: 'Next news event', hint: 'Ask Trillion', keywords: 'voice calendar cpi fomc', run: () => ask('Next news event') },
    ],
    [go, refresh, lock, ask],
  )

  const oldest = Math.min(...[data.bot.at, data.intel.at].filter(Boolean))

  return (
    <div className="shell">
      <nav className="rail" aria-label="Trillion programs">
        <div className="brand"><LiveMark />TRILLION</div>
        {SECTIONS.map((sec) => {
          const here = sectionOf(tab) === sec.id
          return (
            <div key={sec.id} className={`nav-group${here ? ' here' : ''}`}>
              <button type="button" className="nav-btn" aria-current={here ? 'page' : undefined} onClick={() => (haptic(6), goSection(sec.id))}>
                {sec.icon}
                <span className="nav-long">{sec.label}</span>
                <span className="nav-short">{sec.short ?? sec.label}</span>
              </button>
              {here && sec.views.length > 1 && (
                <div className="nav-sub">
                  {sec.views.map(([v, label]) => (
                    <button key={v} type="button" aria-current={tab === v ? 'page' : undefined} onClick={() => go(v)}>{label}</button>
                  ))}
                </div>
              )}
            </div>
          )
        })}
        <button type="button" className="nav-btn rail-only" aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go('settings')}>
          <IconSettings />
          <span className="nav-long">Settings</span>
        </button>
        <div className="rail-foot">
          <button type="button" className="kbd-hint" onClick={() => setPalette(true)}>
            <span>Search or ask</span>
            <span className="kbd">⌘K</span>
          </button>
          <BotPill />
          <p className="tiny faint" style={{ marginTop: 10 }}>Paper trading only. Not financial advice.</p>
        </div>
      </nav>
      <div onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onTouchEnd}>
        <header className="topbar">
          <div className="brand"><LiveMark size={20} />TRILLION</div>
          <div className="cluster" style={{ gap: 8 }}>
            <BotPill />
            <button type="button" className="icon-btn" aria-label="Settings" aria-current={tab === 'settings' ? 'page' : undefined} onClick={() => go('settings')}>
              <IconSettings size={20} />
            </button>
          </div>
        </header>
        {(pull > 0 || refreshing) && (
          <div className="pull" style={{ height: refreshing ? 44 : pull }} aria-live="polite">
            <span className={`pull-spin${refreshing || pull >= 60 ? ' on' : ''}`} />
            <span className="tiny muted">{refreshing ? 'Refreshing…' : pull >= 60 ? 'Release to refresh' : 'Pull to refresh'}</span>
          </div>
        )}
        {!online && (
          <div className="offline" role="status">
            You are offline. {Number.isFinite(oldest) ? `Showing data saved ${ago(oldest)}.` : 'Live data will load when you reconnect.'}
          </div>
        )}
        <main className="main">
          <SubNav tab={tab} go={go} />
          <div className="screen" key={TRADE_VIEW[tab] ? 'trading' : tab}>
            {tab === 'command' && <Command go={go} />}
            {tab === 'markets' && <Markets market={market} setMarket={setMarket} />}
            {tab === 'intel' && <Intel />}
            {tab === 'trends' && <Trends />}
            {tab === 'bot' && <Bot />}
            {tab === 'meme' && <Meme />}
            {tab === 'backtest' && <Backtest />}
            {TRADE_VIEW[tab] && <Journal view={TRADE_VIEW[tab]!} setView={(v) => go(v === 'journal' ? 'trades' : v)} />}
            {tab === 'settings' && <Settings />}
          </div>
        </main>
      </div>
      <Palette open={palette} onClose={() => setPalette(false)} actions={actions} onAsk={ask} />
      {locked && <LockScreen onUnlock={unlock} />}
    </div>
  )
}

export default function App() {
  return (
    <DataProvider>
      <Shell />
    </DataProvider>
  )
}
