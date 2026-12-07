import { useEffect, useRef, useState } from 'react'
import { BUZZER, END, REPLAY_START, playerName, scoreAt, stamp, terms, verdict, type AnswerEvent, type Player } from './duel'
import { Players } from './Players'

import { DuelSupport } from './DuelSupport'
import type { SupportRoom } from './support'

const position = (time: number) => (100 * (time - REPLAY_START) / (END - REPLAY_START)) + '%'
const color = (event: AnswerEvent) => event.lateBy ? 'late' : event.delta ? 'counted' : 'missed'
const lanes: Player[] = ['you', 'guest']

export function Replay({ events, sample, onBack, names = playerName, label = 'Practice duel', me = 'you', room }: { me?: Player; room?: SupportRoom; names?: Record<Player,string>; label?: string; events: AnswerEvent[]; sample: boolean; onBack: () => void }) {
  const [cursor, setCursor] = useState(END)
  const [playing, setPlaying] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const origin = useRef({ time: 0, cursor: REPLAY_START })
  const windowEvents = events.filter(e => e.at >= REPLAY_START && e.at <= END)
  const lastFive = events.slice(-5).reverse()
  const selected = events.find(e => e.id === selectedId)

  useEffect(() => {
    if (!playing) return
    let frame = 0
    function advance(now: number) {
      const time = Math.min(END, origin.current.cursor + now - origin.current.time)
      setCursor(time)
      if (time >= END) setPlaying(false)
      else frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  function toggle() {
    if (playing) { setPlaying(false); return }
    const start = cursor === END ? REPLAY_START : cursor
    origin.current = { time: performance.now(), cursor: start }
    setSelectedId(null)
    setCursor(start)
    setPlaying(true)
  }
  function select(event: AnswerEvent) {
    setPlaying(false)
    setSelectedId(event.id)
    setCursor(Math.min(END, Math.max(REPLAY_START, event.at)))
  }

  return <main className="replay-shell">
    <button className="back" onClick={onBack}>‹ &nbsp; Back to duel</button>
    <div className="replay-title"><div><p className="eyebrow">{sample ? 'Sample duel' : label}</p><h1>Score replay</h1></div><span className="duration">60s duel</span></div>
    <Players names={names} score={scoreAt(events, cursor)}><span className="at-time">{stamp(cursor)}</span></Players>
    <DuelSupport events={events} me={me} names={names} selected={selected} room={room} />
    <section className="panel">
      <div className="panel-heading"><h2>Last 5 seconds</h2><button className="playback" onClick={toggle}><span aria-hidden="true" className={playing ? 'pause-icon' : 'play-icon'} /> {playing ? 'Pause' : cursor === END ? 'Play replay' : 'Resume'}</button></div>
      <div className="legend"><span className="counted">Counted</span><span className="missed">Missed</span><span className="late">Late</span></div>
      <div className="timeline">
        {lanes.map(player => <div className="lane" key={player}><span>{names[player]}</span><div className="track">
          <div className="grace-zone" style={{ left: position(BUZZER) }} />
          <div className="cursor" style={{ left: position(cursor) }} />
          {windowEvents.filter(e => e.player === player).map(e =>
            <button type="button" key={e.id} aria-label={names[player] + ', ' + stamp(e.at) + ', ' + verdict(e)}
              className={'dot ' + color(e) + (selectedId === e.id ? ' selected' : '') + (e.at > cursor ? ' upcoming' : '')}
              style={{ left: position(e.at) }} onClick={() => select(e)}>{e.lateBy > 0 && <span className="late-tag">+{e.lateBy}ms</span>}</button>)}
        </div></div>)}
        <div className="axis"><span>55s</span><span>60s buzzer</span></div>
      </div>
      <label className="scrub"><span className="sr-only">Replay position</span><input type="range" min={REPLAY_START} max={END} step="1" value={Math.round(cursor)}
        onChange={e => { setPlaying(false); setSelectedId(null); setCursor(Number(e.target.value)) }} /></label>
      <div className="timeline-foot"><span>{windowEvents.length} attempts</span><span>Grace window <b>+300ms</b></span></div>
    </section>
    <section className="panel log-panel">
      <div className="panel-heading"><h2>Last five answers</h2></div>
      {lastFive.length === 0 && <p className="empty">No answers received.</p>}
      <ul className="answers">{lastFive.map(event => <li key={event.id}>
        <button onClick={() => select(event)} className={selectedId === event.id ? 'chosen' : ''} aria-pressed={selectedId === event.id}>
          <span className={'answer-dot ' + color(event)} /><span className="answer-player">{names[event.player]} <b>{event.answer}</b><small>{verdict(event)}{event.lateBy > 0 && ' · +' + event.lateBy + 'ms'}</small></span>
          <span className="answer-time">{stamp(event.at)}</span><strong className={'delta ' + color(event)}>{event.delta ? '+1' : '0'}</strong>
        </button>
      </li>)}</ul>
      {selected && <div className="event-detail" role="status"><strong>{terms(selected.question).join(' + ')} = {terms(selected.question).reduce((a,b) => a + b, 0)}</strong>
        <span>{names[selected.player]} entered {selected.answer} at {stamp(selected.at)}. {verdict(selected)}{selected.lateBy > 0 ? ' (+' + selected.lateBy + 'ms).' : '.'}</span></div>}
    </section>
  </main>
}
