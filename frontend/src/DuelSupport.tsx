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
  const [messages, setMessages] = useState<{ from: 'player' | 'bot'; text: string }[]>([])
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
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
  const openedFor = useRef<string | null>(null)
  useEffect(() => {
    if (history.current) history.current.scrollTop = history.current.scrollHeight
  }, [messages.length, step, open])

  function openChat() {
    const selection = selected?.id ?? ''
    if (step === 'chat' && openedFor.current !== selection) {
      openedFor.current = selection
      setTarget((selected ?? events.filter(event => event.player === me).at(-1))?.id ?? '')
    }
    dialog.current?.showModal()
    setOpen(true)
    if (window.matchMedia('(min-width: 601px)').matches) input.current?.focus()
  }
  function ask(raw: string) {
    const text = raw.trim()
    if (!text) return
    setQuestion('')
    const kind = questionKind(text)
    if (kind === 'report') {
      setMessages(previous => [...previous, { from: 'player', text }])
      setStep('draft')
      return
    }
    let reply: string
    if (/^(hi|hello|hey)[!. ]*$/i.test(text)) reply = 'Hi! Which answer would you like to check?'
    else if (kind === 'unknown') reply = 'I can explain why an answer counted, check the buzzer timing, or help you file a complaint.'
    else if (!e && events.some(event => event.player === me)) reply = 'Pick an answer in Replay receipt and I’ll check it.'
    else reply = explainReceipt(events, e, me, kind === 'timing')
    setMessages(previous => [...previous, { from: 'player', text }, { from: 'bot', text: reply }])
    input.current?.focus()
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

  return <>
    <button className="chat-launch" type="button" aria-haspopup="dialog" aria-expanded={open} onClick={openChat}>
      <span className="chat-symbol" aria-hidden="true">÷</span> Ask about this duel
    </button>
    <dialog ref={dialog} className="duel-chat" aria-labelledby="chat-title" onClose={() => setOpen(false)}>
      <div className="chat-frame">
        <header className="chat-head">
          <span className="chat-symbol" aria-hidden="true">÷</span>
          <strong id="chat-title">Duel assistant</strong>
          <button className="chat-close" aria-label="Close chat" onClick={() => dialog.current?.close()}>×</button>
        </header>
        {(step === 'chat' || step === 'draft') && <label className="chat-context">Replay receipt
          <select value={target} onChange={ev => setTarget(ev.target.value)}>
            <option value="">Whole duel</option>
            {events.map(a => <option key={a.id} value={a.id}>{names[a.player]} · {stamp(a.at)} · {a.answer} · {verdict(a)}</option>)}
          </select>
        </label>}
        <div ref={history} className="chat-scroll">
          <div role="log" aria-label="Duel conversation" className="chat-thread">
            <p className="bubble bot">Hi! I can check an answer against this replay. What would you like to know?</p>
            {messages.map((m, i) => <p key={i} className={'bubble ' + m.from}><span className="sr-only">{m.from === 'bot' ? 'Assistant' : 'You'}. </span>{m.text}</p>)}
            {step === 'draft' && <p className="bubble bot">What should support review? You’ll see the details before filing.</p>}
            {step === 'review' && <>
              <p className="bubble player">{note}</p>
              <div className="bubble bot review-card"><strong>Review your complaint</strong>
                <p>{e ? explainReceipt(events, e, me, true) : 'This report covers the whole duel.'}</p>
                <small>{room ? 'Duel ' + room.id : 'Example replay'} · Final score {score.you}–{score.guest}</small>
                {!room && <p>Filing is available for duels played on this server.</p>}
              </div>
            </>}
            {step === 'saved' && <p className="bubble bot" role="status"><strong>{confirmation}</strong><br/>{note}</p>}
          </div>
          {step === 'chat' && <div className="chat-chips">{[...choices, 'File a complaint'].map(q => <button key={q} onClick={() => ask(q)}>{q}</button>)}</div>}
          {error && <p role="alert">{error}</p>}
        </div>
        <footer className="chat-foot">
          {(step === 'chat' || step === 'draft') && <form className="chat-compose" onSubmit={ev => {
            ev.preventDefault()
            if (step === 'chat') ask(question)
            else if (note.trim()) { setError(''); setStep('review') }
          }}>
            <input ref={input} aria-label={step === 'chat' ? 'Message the duel assistant' : 'What should support review?'}
              placeholder={step === 'chat' ? 'Message the duel assistant…' : 'Describe the issue…'}
              maxLength={step === 'chat' ? 300 : 800} value={step === 'chat' ? question : note}
              onChange={ev => step === 'chat' ? setQuestion(ev.target.value) : setNote(ev.target.value)} />
            <button className="chat-send" aria-label={step === 'chat' ? 'Send message' : 'Review complaint'} disabled={!(step === 'chat' ? question : note).trim()}>↑</button>
          </form>}
          {step === 'draft' && <button className="back" onClick={() => setStep('chat')}>Cancel report</button>}
          {step === 'review' && <div className="chat-buttons">
            {room && <button className="primary" disabled={busy} onClick={file}>{busy ? 'Filing…' : 'Confirm and file'}</button>}
            <button className="back" disabled={busy} onClick={() => {setError(''); setStep('draft')}}>Edit complaint</button>
            {!room && <button className="back" onClick={() => setStep('chat')}>Back to chat</button>}
          </div>}
          {step === 'saved' && <button className="back" onClick={() => {
            setMessages(previous => [...previous, { from: 'player', text: note }, { from: 'bot', text: confirmation }])
            setStep('chat'); setNote('')
          }}>Back to chat</button>}
        </footer>
      </div>
    </dialog>
  </>
}
