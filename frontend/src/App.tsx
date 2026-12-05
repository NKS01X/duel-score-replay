import { useEffect, useRef, useState } from 'react'
import { BUZZER, DELIVERY, END, emptySession, localMatch, playerName, sampleMatch, terms, verdict } from './duel'
import { restoreSession, saveSession } from './session'
import { Players } from './Players'
import { Replay } from './Replay'

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'Backspace']
const sample = sampleMatch()
const DISCONNECT_MS = 3000

export function App() {
  const [session, setSession] = useState(restoreSession)
  const [now, setNow] = useState(Date.now)
  const [view, setView] = useState<'duel' | 'sample' | 'replay'>('duel')
  const [draft, setDraft] = useState({ question: 0, value: '' })
  const [options, setOptions] = useState(false)
  const optionsRef = useRef<HTMLDetailsElement>(null)
  const field = useRef<HTMLInputElement>(null)
  const elapsed = session.start === null ? 0 : Math.max(0, now - session.start)
  const offline = session.offlineSince !== null && now < session.offlineSince + DISCONNECT_MS
  const visibleTime = offline ? Math.min(elapsed, session.offlineSince! - session.start!) : elapsed
  const match = localMatch(session.attempts, visibleTime)
  const done = session.start !== null && elapsed >= END && !offline
  const locked = elapsed >= BUZZER || offline
  const ready = session.start === null
  const value = draft.question === match.question ? draft.value : ''
  const remaining = Math.ceil(Math.max(0, BUZZER - elapsed) / 1000)
  const timer = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
  const lastEvent = match.events.at(-1)
  const feedback = lastEvent && visibleTime - lastEvent.at < 1450 ? lastEvent : null

  useEffect(() => { saveSession(session) }, [session])
  useEffect(() => {
    if (session.start === null) return
    const end = Math.max(session.start + END, (session.offlineSince ?? 0) + DISCONNECT_MS)
    function tick() {
      const time = Date.now()
      setNow(time)
      if (time >= end) window.clearInterval(id)
    }
    const id = window.setInterval(tick, 60)
    tick()
    return () => window.clearInterval(id)
  }, [session.start, session.offlineSince])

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

  function start() {
    const time = Date.now()
    setNow(time)
    setSession(old => old.start === null ? { ...old, start: time } : old)
  }
  function edit(next: string) {
    if (locked || !/^\d{0,7}(\.\d{0,3})?$/.test(next)) return
    if (ready && next) start()
    setDraft({ question: match.question, value: next })
  }
  function submit() {
    const time = Date.now()
    if (session.start === null || offline || time - session.start >= BUZZER || !/^\d+(\.\d*)?$|^\.\d+$/.test(value)) return
    const attempt = { id: crypto.randomUUID(), player: 'you' as const, answer: Number(value),
      question: match.question, at: time - session.start + DELIVERY }
    setSession(old => ({ ...old, attempts: [...old.attempts, attempt] }))
    setDraft({ question: match.question, value: '' })
  }
  function press(key: string) {
    edit(key === 'Backspace' ? value.slice(0, -1) : value + key)
  }
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (view !== 'duel' || locked || options || e.metaKey || e.ctrlKey || e.altKey || e.target === field.current) return
      if (keys.includes(e.key)) { e.preventDefault(); press(e.key) }
      if (e.key === 'Enter' && !(e.target instanceof HTMLElement && e.target.closest('button,summary'))) {
        e.preventDefault()
        if (ready) start()
        else submit()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function disconnect() {
    const time = Date.now()
    setNow(time)
    setSession(old => ({ ...old, offlineSince: time }))
    setOptions(false)
  }
  function reset() {
    setDraft({ question: 0, value: '' })
    setNow(Date.now())
    setSession(emptySession())
    setView('duel')
    setOptions(false)
  }
  function openReplay(sampleReplay: boolean) {
    setView(sampleReplay ? 'sample' : 'replay')
    setOptions(false)
    window.scrollTo(0, 0)
  }

  return <div className={'app ' + (view === 'duel' ? 'in-duel' : 'in-replay')}>
    <header className="topbar"><div className="topbar-inner">
      <div className="brand"><img src="/matiks.png" alt="Matiks" /><span className="brand-divider" /><span>Practice duel</span></div>
      <nav aria-label="Practice controls">
        {view === 'duel' && (ready || done) && <button className="replay-link" onClick={() => openReplay(ready)}><span aria-hidden="true">↻</span>{ready ? 'Sample replay' : 'Score replay'}</button>}
        {view === 'duel' && <details className="options" ref={optionsRef} open={options} onToggle={e => setOptions(e.currentTarget.open)}>
          <summary aria-label="Practice options" title="Practice options">•••</summary>
          <div className="menu"><strong>Local practice</strong><p>Play a 60-second duel against a scripted opponent. Use Enter or the answer arrow to submit.</p>
            <button disabled={ready || done || offline || locked} onClick={disconnect}>Simulate 3s disconnect</button>
          </div>
        </details>}
      </nav>
    </div></header>
    {view !== 'duel' ? <Replay key={view} sample={view === 'sample'} events={view === 'sample' ? sample : match.events} onBack={() => setView('duel')} /> :
      <main className="arena" aria-label="Arithmetic practice duel">
        <h1 className="sr-only">60-second practice duel</h1>
        <Players score={match.score}>
          {ready ? <button className="timer ready" onClick={() => { start(); field.current?.focus() }} aria-label="Start 60-second duel"><i className="watch" /> {timer}<span className="start-hint">Start duel</span></button> :
            <span className={'timer ' + (remaining <= 5 ? 'closing' : '')}><i className="watch" /> {timer}</span>}
        </Players>
        {done ? <section className="result">
          <div><p className="eyebrow">Time’s up</p><h2>{match.score.you > match.score.guest ? 'You win' : match.score.you === match.score.guest ? 'It’s a draw' : 'Guest wins'}</h2>
          <p className="result-score">{match.score.you} <span>–</span> {match.score.guest}</p></div>
          <button className="primary" onClick={() => openReplay(false)}>Replay last 5 seconds <span aria-hidden="true">↗</span></button>
          <button className="back" onClick={reset}>Play again</button>
        </section> : <>
          <div className="board">
            <div className="grid" aria-hidden="true" />
            <div className="equation" key={match.question} aria-label={terms(match.question).join(' plus ')}>
              {terms(match.question).map((n, i) => <div key={i} aria-hidden="true">{i > 0 && <span>+</span>}{n}</div>)}
            </div>
            <div className="feedback" role="status">{offline ? 'Disconnected · reconnecting…' : elapsed >= BUZZER ? 'Buzzer · finalizing score…' : feedback ?
              <span className={feedback.delta ? 'counted' : 'missed'}>{playerName[feedback.player]} · {verdict(feedback)}{feedback.delta ? ' +1' : ''}</span> : ''}</div>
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
