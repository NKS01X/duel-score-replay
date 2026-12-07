import { useEffect, useRef, useState } from 'react'
import { scoreAt, stamp, verdict, type AnswerEvent, type Player } from './duel'
import { explainReceipt, questionKind, type SupportRoom } from './support'

type Props = {
  events: AnswerEvent[]; me: Player; selected?: AnswerEvent
  names: Record<Player,string>; room?: SupportRoom
}

export function DuelSupport({ events, me, selected, names, room }: Props) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const [turns, setTurns] = useState<{ question: string; reply: string }[]>([])
  const [question, setQuestion] = useState('')
  const [step, setStep] = useState<'chat'|'draft'|'review'|'saved'>('chat')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const e = events.find(event => event.id === target)
  const score = scoreAt(events, Infinity)
  const choices = ['Why didn’t my answer count?', 'Did I miss the buzzer?']
  const history = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight
  }, [turns.length, step, open])

  function toggle() {
    if (!open && step === 'chat') setTarget((selected ?? events.filter(event => event.player === me).at(-1))?.id ?? '')
    setOpen(!open)
  }
  function ask(raw: string) {
    const text = raw.trim()
    if (!text) return
    setQuestion('')
    const kind = questionKind(text)
    if (kind === 'report') { setStep('draft'); return }
    const reply = kind === 'unknown' ? 'I can explain a scoring decision or check its buzzer timing. You can also file a complaint.' :
      !e && events.some(event => event.player === me) ? 'Choose an answer above to check its receipt.' :
      explainReceipt(events, e, me, kind === 'timing')
    setTurns(previous => [...previous, { question: text, reply }])
  }
  async function file() {
    if (!room || busy) return
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/rooms/' + room.id + '/reports', {
        method: 'POST', headers: { Authorization: 'Bearer ' + room.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ seq: e ? Number(e.id) : 0, note: note.trim() }),
      })
      if (!res.ok) throw new Error(res.status >= 500 ? 'Unable to confirm filing. You can retry.' : (await res.text()).trim())
      const saved = await res.json()
      setConfirmation((res.status === 201 ? 'Report filed' : 'Report already on file') + ' · ' + saved.reference)
      setNote(saved.note); setStep('saved')
    } catch (err) {
      setError(err instanceof TypeError ? 'Connection interrupted. Retry to confirm filing.' : err instanceof Error ? err.message : 'Unable to confirm filing.')
    } finally { setBusy(false) }
  }

  return <section className="panel support">
    <button type="button" className="support-toggle" aria-expanded={open} aria-controls="duel-help" onClick={toggle}>
      Ask about this duel <span aria-hidden="true">{open ? '−' : '+'}</span>
    </button>
    {open && <div id="duel-help" className="support-body">
      {(step === 'chat' || step === 'draft') && <label>Replay receipt
        <select value={target} onChange={ev => setTarget(ev.target.value)}>
          <option value="">Whole duel</option>
          {events.map(a => <option key={a.id} value={a.id}>{names[a.player]} · {stamp(a.at)} · {a.answer} · {verdict(a)}</option>)}
        </select>
      </label>}
      {step === 'chat' && <>
        <div ref={history} className="support-history" role="log" aria-label="Duel conversation">{turns.map((turn, i) => <div key={i}><strong>{turn.question}</strong><p>{turn.reply}</p></div>)}</div>
        <div className="support-actions">{choices.map(q => <button key={q} onClick={() => ask(q)}>{q}</button>)}</div>
        <form onSubmit={ev => { ev.preventDefault(); ask(question) }}><label>Ask a scoring question
          <input value={question} maxLength={300} onChange={ev => setQuestion(ev.target.value)} /></label><button disabled={!question.trim()}>Ask</button></form>
        <button className="back" onClick={() => setStep('draft')}>File a complaint</button>
      </>}
      {step === 'draft' && <form onSubmit={ev => { ev.preventDefault(); setStep('review'); setError('') }}>
        <label>What should support review?<textarea value={note} maxLength={800} rows={3} onChange={ev => setNote(ev.target.value)} /></label>
        <div className="support-actions"><button disabled={!note.trim()}>Review complaint</button><button type="button" onClick={() => setStep('chat')}>Back to chat</button></div>
      </form>}
      {step === 'review' && <div className="support-review"><h3>Review your complaint</h3>
        <p>{note}</p><small>{room ? 'Duel ' + room.id : 'Example replay'} · Final score {score.you}–{score.guest}</small>
        <p>{e ? explainReceipt(events, e, me, true) : 'Includes the duel ID and final score.'}</p>
        {room ? <button className="primary" disabled={busy} onClick={file}>{busy ? 'Filing…' : 'Confirm and file'}</button> : <p>Filing is available for duels played on this server.</p>}
        <button className="back" disabled={busy} onClick={() => setStep('draft')}>Edit complaint</button>
        {error && <p role="alert">{error}</p>}
      </div>}
      {step === 'saved' && <div role="status"><strong>{confirmation}</strong><p>{note}</p><button className="back" onClick={() => { setStep('chat'); setNote('') }}>Back to chat</button></div>}
    </div>}
  </section>
}
