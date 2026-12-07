import { useEffect, useMemo, useRef, useState } from 'react'
import { BUZZER, END, playerName, scoreAt, stamp, terms, verdict, type AnswerEvent, type Player } from './duel'
import { Players } from './Players'
import { DuelSupport } from './DuelSupport'
import type { SupportRoom } from './support'

const color = (event: AnswerEvent) => event.lateBy ? 'late' : event.delta ? 'counted' : 'missed'
const lanes: Player[] = ['you', 'guest']

export function Replay({ events, sample, onBack, names = playerName, label = 'Practice duel', me = 'you', room }: { me?: Player; room?: SupportRoom; names?: Record<Player,string>; label?: string; events: AnswerEvent[]; sample: boolean; onBack: () => void }) {
  const end = Math.max(END, events.at(-1)?.at ?? 0)
  const position = (time: number) => (100 * time / end) + '%'
  const [seek, setCursor] = useState<number | null>(null)
  const cursor = seek ?? end
  const [playing, setPlaying] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const origin = useRef({ time: 0, cursor: 0 })
  const newestFirst = useMemo(() => [...events].reverse(), [events])
  const selected = events.find(e => e.id === selectedId)

  useEffect(() => {
    if (!playing) return
    let frame = 0
    function advance(now: number) {
      const time = Math.min(end, origin.current.cursor + now - origin.current.time)
      setCursor(time >= end ? null : time)
      if (time >= end) setPlaying(false)
      else frame = requestAnimationFrame(advance)
    }
    frame = requestAnimationFrame(advance)
    return () => cancelAnimationFrame(frame)
  }, [playing, end])

  function toggle() {
    if (playing) { setPlaying(false); return }
    const start = cursor === end ? 0 : cursor
    origin.current = { time: performance.now(), cursor: start }
    setSelectedId(null)
    setCursor(start)
    setPlaying(true)
  }
  function select(event: AnswerEvent) {
    setPlaying(false)
    setSelectedId(event.id)
    setCursor(event.at)
  }

  return <main className="replay-shell">
    <button className="back" onClick={onBack}>‹ &nbsp; Back to duel</button>
    <div className="replay-title"><div><p className="eyebrow">{sample ? 'Sample duel' : label}</p><h1>Score replay</h1></div><span className="duration">60s duel</span></div>
    <Players names={names} score={scoreAt(events, cursor)}><span className="at-time">{stamp(cursor)}</span></Players>
    <DuelSupport events={events} me={me} names={names} selected={selected} room={room} />
    <section className="panel">
      <div className="panel-heading"><h2>Duel timeline</h2><button className="playback" onClick={toggle}><span aria-hidden="true" className={playing ? 'pause-icon' : 'play-icon'} /> {playing ? 'Pause' : cursor === end ? 'Play replay' : 'Resume'}</button></div>
      <div className="legend"><span className="counted">Counted</span><span className="missed">Missed</span><span className="late">Late</span></div>
      <div className="timeline">
        {lanes.map(player => <div className="lane" key={player}><span>{names[player]}</span><div className="track">
          <div className="grace-zone" style={{ left: position(BUZZER), width: position(END - BUZZER) }} />
          <div className="cursor" style={{ left: position(cursor) }} />
          {events.filter(e => e.player === player).map(e =>
            <button type="button" key={e.id} aria-label={names[player] + ', ' + stamp(e.at) + ', ' + verdict(e)}
              className={'dot ' + color(e) + (selectedId === e.id ? ' selected' : '') + (e.at > cursor ? ' upcoming' : '')}
              style={{ left: position(e.at) }} onClick={() => select(e)}>{e.lateBy > 0 && <span className="late-tag">+{e.lateBy}ms</span>}</button>)}
        </div></div>)}
        <div className="axis"><span>0s</span><span>{stamp(end)}</span></div>
      </div>
      <label className="scrub"><span className="sr-only">Replay position</span><input type="range" min={0} max={end} step="1" value={Math.round(cursor)}
        onChange={e => { setPlaying(false); setSelectedId(null); setCursor(Number(e.target.value)) }} /></label>
      <div className="timeline-foot"><span>{events.length} {events.length === 1 ? 'attempt' : 'attempts'}</span><span>60s buzzer · Grace <b>+300ms</b></span></div>
    </section>
    <section className="panel log-panel">
      <div className="panel-heading"><h2>All answers</h2></div>
      {newestFirst.length === 0 && <p className="empty">No answers received.</p>}
      <ul className="answers">{newestFirst.map(event => <li key={event.id}>
        <button onClick={() => select(event)} className={selectedId === event.id ? 'chosen' : ''} aria-pressed={selectedId === event.id}>
          <span className={'answer-dot ' + color(event)} /><span className="answer-player">{names[event.player]} <b>{event.answer}</b><small>{verdict(event)}{event.lateBy > 0 && ' · +' + event.lateBy + 'ms'}</small></span>
          <span className="answer-time">{stamp(event.at)}</span><strong className={'delta ' + color(event)}>{event.delta ? '+1' : '0'}</strong>
        </button>
        {selectedId === event.id && <div className="event-detail" role="status"><strong>{terms(event.question).join(' + ')} = {terms(event.question).reduce((a,b) => a + b, 0)}</strong>
        <span>{names[event.player]} entered {event.answer} at {stamp(event.at)}. {verdict(event)}{event.lateBy > 0 ? ' (+' + event.lateBy + 'ms).' : '.'}</span></div>}
      </li>)}</ul>
    </section>
  </main>
}
