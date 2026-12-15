import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { MarketId } from './data/candles'
import type { TabId } from './ui/assistant'
import { DataProvider, useData, useOnline } from './ui/data'
import { ago, fmtPct, fmtUsd, tone } from './ui/format'
import { IconBacktest, IconBot, IconCommand, IconIntel, IconJournal, IconMarkets, IconSettings, IconTrends, Mark } from './ui/icons'
import { LockScreen, useAppLock } from './ui/Lock'
import { clearBadge, haptic, isTouch, readLock } from './ui/native'
import { Palette, type PaletteAction } from './ui/Palette'
import { Backtest } from './ui/pages/Backtest'
import { Bot } from './ui/pages/Bot'
import { Command } from './ui/pages/Command'
import { Intel } from './ui/pages/Intel'
import { Journal } from './ui/pages/Journal'
import { Markets } from './ui/pages/Markets'
import { Settings } from './ui/pages/Settings'
import { Trends } from './ui/pages/Trends'

const TABS: { id: TabId; label: string; short?: string; icon: ReactNode }[] = [
  { id: 'command', label: 'Command', short: 'Home', icon: <IconCommand /> },
  { id: 'markets', label: 'Markets', icon: <IconMarkets /> },
  { id: 'intel', label: 'Intel', icon: <IconIntel /> },
  { id: 'trends', label: 'Trends', icon: <IconTrends /> },
  { id: 'bot', label: 'Bot', icon: <IconBot /> },
  { id: 'trades', label: 'My trades', short: 'Trades', icon: <IconJournal /> },
  { id: 'backtest', label: 'Backtest', short: 'Tests', icon: <IconBacktest /> },
]
const ALL: TabId[] = [...TABS.map((t) => t.id), 'settings']
const isTab = (x: string): x is TabId => (ALL as string[]).includes(x)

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

function Shell() {
  const data = useData()
  const online = useOnline()
  const { locked, lock, unlock } = useAppLock()
  const [tab, setTab] = useState<TabId>(() => {
    const h = location.hash.slice(1)
    return h === 'check' || h === 'stats' ? 'trades' : isTab(h) ? h : 'command'
  })
  const [market, setMarket] = useState<MarketId>('GOLD')
  const [palette, setPalette] = useState(false)
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)

  const go = useCallback((t: TabId, m?: MarketId) => {
    if (m) setMarket(m)
    setTab(t)
    history.replaceState(null, '', `#${t}`)
    window.scrollTo({ top: 0 })
  }, [])

  const refresh = useCallback(async () => {
    setRefreshing(true)
    haptic(12)
    await data.refreshAll().catch(() => {})
    setRefreshing(false)
  }, [data])

  useEffect(() => {
    const onHash = () => {
      const h = location.hash.slice(1)
      if (h === 'check' || h === 'stats') setTab('trades')
      else if (isTab(h)) setTab(h)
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
      if (n >= 1 && n <= ALL.length) go(ALL[n - 1])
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
      const order = TABS.map((t) => t.id)
      const i = order.indexOf(tab)
      if (i < 0) return
      const next = order[(i + (dx < 0 ? 1 : -1) + order.length) % order.length]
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
      ...TABS.map((t, i) => ({ id: `go-${t.id}`, label: t.label, hint: `Screen · ${i + 1}`, keywords: 'go open screen tab', run: () => go(t.id) })),
      { id: 'go-settings', label: 'Settings', hint: `Screen · ${ALL.length}`, keywords: 'install lock alerts preferences', run: () => go('settings') },
      ...(['GOLD', 'BTC', 'OIL', 'SP500', 'NAS100'] as MarketId[]).map((m) => ({ id: `chart-${m}`, label: `Chart: ${{ GOLD: 'Gold', BTC: 'Bitcoin', OIL: 'Crude oil', SP500: 'S&P 500', NAS100: 'Nasdaq 100' }[m]}`, hint: 'Markets', keywords: 'price chart', run: () => go('markets', m) })),
      { id: 'add-trade', label: 'Log a trade', hint: 'My trades', keywords: 'journal add new trade', run: () => go('trades') },
      { id: 'check', label: 'Before a trade: checklist', hint: 'My trades', keywords: 'plan checklist pre-trade discipline rules revenge', run: () => { location.hash = 'check' } },
      { id: 'stats', label: 'My trading stats', hint: 'My trades', keywords: 'stats patterns time of day weekday revenge extra trades plan pace', run: () => { location.hash = 'stats' } },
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
        <div className="brand"><Mark />TRILLION</div>
        {TABS.map((t) => (
          <button key={t.id} type="button" className="nav-btn" aria-current={tab === t.id ? 'page' : undefined} onClick={() => (haptic(6), go(t.id))}>
            {t.icon}
            <span className="nav-long">{t.label}</span>
            <span className="nav-short">{t.short ?? t.label}</span>
          </button>
        ))}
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
          <div className="brand"><Mark size={20} />TRILLION</div>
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
          <div className="screen" key={tab}>
            {tab === 'command' && <Command go={go} />}
            {tab === 'markets' && <Markets market={market} setMarket={setMarket} />}
            {tab === 'intel' && <Intel />}
            {tab === 'trends' && <Trends />}
            {tab === 'bot' && <Bot />}
            {tab === 'backtest' && <Backtest />}
            {tab === 'trades' && <Journal />}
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
