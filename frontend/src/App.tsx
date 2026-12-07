import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { BUZZER, sampleMatch, verdict } from './duel'
import { useGame } from './useGame'
import { Players } from './Players'
import { Replay } from './Replay'

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'Backspace']
const sample = sampleMatch()

export function App() {
  const game = useGame()
  const { match, ready, offline, elapsed, done, locked } = game
  const [copied, setCopied] = useState(false)
  const [view, setView] = useState<'duel' | 'sample' | 'replay'>('duel')
  const [draft, setDraft] = useState({ question: 0, value: '' })
  const [options, setOptions] = useState(false)
  const optionsRef = useRef<HTMLDetailsElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const value = draft.question === match.question ? draft.value : ''
  const remaining = Math.ceil(Math.max(0, BUZZER - elapsed) / 1000)
  const timer = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
  const lastEvent = match.events.at(-1)
  const feedback = lastEvent && game.visible - lastEvent.at < 1450 ? lastEvent : null

  useEffect(() => {
    if (!options) return
    function dismiss(e: PointerEvent) {
      if (!optionsRef.current?.contains(e.target as Node)) setOptions(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOptions(false)
        optionsRef.current?.querySelector('summary')?.focus()
      }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', escape) }
  }, [options])

  function edit(next: string) {
    if (locked || !/^\d{0,7}(\.\d{0,3})?$/.test(next)) return
    if (ready && next) game.start()
    setDraft({ question: match.question, value: next })
  }
  function submit() {
    if (locked || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return
    if (game.submit(Number(value))) setDraft({ question: match.question, value: '' })
  }
  function press(key: string) {
    edit(key === 'Backspace' ? value.slice(0, -1) : value + key)
  }
  useLayoutEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (view !== 'duel' || locked || options || e.metaKey || e.ctrlKey || e.altKey || e.target === field.current) return
      if (keys.includes(e.key)) { e.preventDefault(); press(e.key) }
      if (e.key === 'Enter' && !(e.target instanceof HTMLElement && e.target.closest('button,summary'))) {
        e.preventDefault()
        if (ready) game.start()
        else submit()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function reset() {
    setDraft({ question: 0, value: '' })
    game.reset()
    setCopied(false); setView('duel'); setOptions(false)
  }
  function openReplay(sampleReplay: boolean) {
    setView(sampleReplay ? 'sample' : 'replay')
    setOptions(false)
    window.scrollTo(0, 0)
  }

  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(game.invite)
      setCopied(true)
    } catch {
      document.querySelector<HTMLInputElement>('[aria-label="Invite link"]')?.select()
    }
  }

  const myScore = game.seat === 0 ? match.score.you : match.score.guest
  const theirScore = game.seat === 0 ? match.score.guest : match.score.you
  const label = game.versus ? 'Two-player duel' : 'Practice duel'

  return <div className={'app ' + (view === 'duel' ? 'in-duel' : 'in-replay')}>
    <header className="topbar"><div className="topbar-inner">
      <div className="brand"><img src="/matiks.png" alt="Matiks" /><span className="brand-divider" /><span>{label}{game.versus && game.connected && ' · P' + (game.seat + 1)}</span></div>
      <nav aria-label="Practice controls">
        {view === 'duel' && (ready || done) && <button className="replay-link" onClick={() => openReplay(ready)}><span aria-hidden="true">↻</span>{ready ? 'Sample replay' : 'Score replay'}</button>}
        {view === 'duel' && <details className="options" ref={optionsRef} open={options} onToggle={e => setOptions(e.currentTarget.open)}>
          <summary aria-label="Practice options" title="Practice options">•••</summary>
          <div className="menu"><strong>{game.legacy ? 'Local practice' : label}</strong><p>{game.versus ? 'Both players see the same questions and replay.' : 'Play a 60-second duel against a scripted opponent.'} Use Enter or the answer arrow to submit.</p>
            {ready && <button onClick={() => { game.host(); setOptions(false) }}>Invite a player</button>}
            <button disabled={ready || done || offline || locked} onClick={() => { game.disconnect(); setOptions(false) }}>Simulate 3s disconnect</button>
          </div>
        </details>}
      </nav>
    </div></header>
    {view !== 'duel' ? <Replay key={view} room={view === 'sample' ? undefined : game.supportRoom} me={view !== 'sample' && game.seat === 1 ? 'guest' : 'you'} names={view === 'sample' ? undefined : game.names} label={label} sample={view === 'sample'} events={view === 'sample' ? sample : match.events} onBack={() => setView('duel')} /> :
      <main className="arena" aria-label={label}>
        <h1 className="sr-only">60-second {label.toLowerCase()}</h1>
        <Players score={match.score} names={game.names}>
          {ready ? <button className="timer ready" onClick={() => { game.start(); field.current?.focus() }} aria-label="Start 60-second duel"><i className="watch" /> {timer}<span className="start-hint">Start duel</span></button> :
            <span className={'timer ' + (remaining <= 5 ? 'closing' : '')}><i className="watch" /> {timer}</span>}
        </Players>
        {game.denied || (game.connecting && game.error) ? <section className="result">
          <p role="status">{game.error}</p><button className="back" onClick={reset}>Back to duel</button>
        </section> : game.waiting ? <section className="result lobby">
          <h2>{game.connected ? 'Waiting for a player' : 'Joining duel…'}</h2>
          {game.connected && <><p>Open this link in a second browser to start the clock.</p>
            <input aria-label="Invite link" readOnly value={game.invite} onFocus={e => e.target.select()} />
            <button className="primary" onClick={copyInvite}>{copied ? 'Link copied' : 'Copy invite link'}</button>
          </>}
          <button className="back" onClick={reset}>Leave room</button>
        </section> : done ? <section className="result">
          <div><p className="eyebrow">Time’s up</p><h2>{myScore > theirScore ? 'You win' : myScore === theirScore ? 'It’s a draw' : game.versus ? 'Opponent wins' : 'Guest wins'}</h2>
          <p className="result-score">{match.score.you} <span>–</span> {match.score.guest}</p></div>
          <button className="primary" onClick={() => openReplay(false)}>Replay last 5 seconds <span aria-hidden="true">↗</span></button>
          <button className="back" onClick={reset}>Play again</button>
        </section> : <>
          <div className="board">
            <div className="grid" aria-hidden="true" />
            <div className="equation" key={match.question} aria-label={game.numbers.join(' plus ')}>
              {game.numbers.map((n, i) => <div key={i} aria-hidden="true">{i > 0 && <span>+</span>}{n}</div>)}
            </div>
            <div className="feedback" role="status">{offline ? 'Disconnected · reconnecting…' : game.error || game.connecting ? (game.error || 'Connecting…') : elapsed >= BUZZER ? 'Buzzer · finalizing score…' : feedback ?
              <span className={feedback.delta ? 'counted' : 'missed'}>{game.names[feedback.player]} · {verdict(feedback)}{feedback.delta ? ' +1' : ''}</span> : ''}</div>
          </div>
          <form className="answer-form" onSubmit={e => { e.preventDefault(); submit() }}>
            <label htmlFor="answer">Type out your answer</label>
            <div className="entry"><input ref={field} id="answer" inputMode="none" type="text" autoComplete="off" spellCheck={false} placeholder="Enter Answer"
              value={value} disabled={locked} onChange={e => edit(e.target.value)} />
              {value && <button className="enter" aria-label="Submit answer" disabled={locked} title="Submit answer (Enter)">↵</button>}
            </div>
          </form>
          <div className="keypad" aria-label="Number pad">{keys.map(key =>
            <button type="button" key={key} onMouseDown={e => e.preventDefault()} onClick={() => press(key)} disabled={locked} aria-label={key === 'Backspace' ? 'Delete last digit' : key}>
              {key === 'Backspace' ? <span className="erase" aria-hidden="true">×</span> : key}
            </button>)}</div>
        </>}
      </main>}
  </div>
}
