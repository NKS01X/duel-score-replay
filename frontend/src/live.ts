import { useEffect, useRef, useState } from 'react'
import { type AnswerEvent, type Score } from './duel'

type Mode = 'practice' | 'versus'
type Ticket = { id: string; token: string; action: Mode | 'join' }
type Pending = { id: string; answer: number; question: number }
type WireEvent = Omit<AnswerEvent, 'player'> & { player: number; seq: number }
type WireState = {
  start: number; now: number; mode: Mode; seat: number; phase: 'waiting' | 'playing' | 'grace' | 'finished'
  score: [number, number]; question: number; operands: number[]; events: WireEvent[]
}
type Board = Omit<WireState, 'score' | 'events'> & { score: Score; events: AnswerEvent[]; received: number }
const ticketKey = 'duel-score-replay.room.v1'
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  // getRandomValues also works for a second device on an HTTP LAN address.
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-')
}
function read<T>(key: string): T | null {
  try { return JSON.parse(sessionStorage.getItem(key) ?? 'null') } catch { return null }
}
function write(key: string, value: unknown) {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, JSON.stringify(value))
  } catch { /* The current connection also holds its ticket and outbox in memory. */ }
}
function initialTicket(): Ticket | null {
  const saved = read<Ticket>(ticketKey)
  const valid = saved && uuid.test(saved.id) && uuid.test(saved.token) && ['join','practice','versus'].includes(saved.action)
  const invite = new URLSearchParams(window.location.hash.slice(1)).get('duel')
  if (invite && uuid.test(invite) && !(valid && saved.id === invite && saved.action === 'join'))
    return { id: invite, token: newId(), action: 'join' }
  return valid ? saved : null
}
function boxKey(ticket: Ticket) { return ticketKey + '.' + ticket.id + '.' + ticket.token }

export function useLiveDuel() {
  const [ticket, setTicket] = useState(initialTicket)
  const [board, setBoard] = useState<Board | null>(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')
  const [denied, setDenied] = useState(false)
  const freshPractice = useRef(false)
  const ws = useRef<WebSocket | null>(null)
  const pending = useRef<Pending[]>([])
  const interrupt = useRef<() => void>(() => {})

  useEffect(() => {
    if (!ticket) return
    const active = ticket
    const outbox = boxKey(active)
    const path = '/api/rooms/' + active.id
    write(ticketKey, active)
    // The invite contains only the room ID. Refresh now resumes this tab's seat.
    if (new URLSearchParams(location.hash.slice(1)).has('duel'))
      history.replaceState(null, '', location.pathname + location.search)
    pending.current = read<Pending[]>(outbox) ?? []
    let stopped = false
    let fatal = false
    let retry = 250
    let pauseUntil = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    let socket: WebSocket | null = null
    const abort = new AbortController()
    function retryLater() {
      if (stopped || fatal) return
      clearTimeout(timer)
      timer = setTimeout(connect, Math.max(retry, pauseUntil - Date.now()))
      retry = Math.min(retry * 2, 4000)
    }
    async function connect() {
      if (stopped || fatal) return
      try {
        const join = active.action === 'join'
        const response = await fetch(path + (join ? '/join' : ''), {
          method: join ? 'POST' : 'PUT', signal: abort.signal,
          headers: { Authorization: 'Bearer ' + active.token, 'Content-Type': 'application/json' },
          body: join ? undefined : JSON.stringify({ mode: active.action }),
        })
        if (stopped) return
        if (!response.ok) {
          if (response.status >= 400 && response.status < 500) {
            const reason = (await response.text()).trim()
            if (!stopped) { fatal = true; setDenied(true); setError(reason || 'Duel unavailable') }
            return
          }
          throw new Error('Duel server unavailable')
        }
        socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + path + '/socket')
        const channel = socket
        let resumed = false
        channel.onopen = () => channel.send(JSON.stringify({ type: 'resume', token: active.token }))
        channel.onmessage = e => {
          if (stopped || channel !== socket || channel.readyState !== WebSocket.OPEN) return
          const message = JSON.parse(e.data)
          if (message.type === 'error') {
            pending.current = pending.current.filter(a => a.id !== message.id)
            write(outbox, pending.current); setError(message.message); return
          }
          if (message.type !== 'state') return
          const s = message.state as WireState
          const acknowledged = new Set(s.events.filter(e => e.player === s.seat).map(e => e.id))
          pending.current = pending.current.filter(a => !acknowledged.has(a.id))
          write(outbox, pending.current)
          setBoard({ ...s, received: performance.now(), score: { you: s.score[0], guest: s.score[1] },
            events: s.events.map(e => ({ ...e, id: String(e.seq), player: e.player === 0 ? 'you' : 'guest' })) })
          freshPractice.current = false
          setConnected(true); setError(''); retry = 250
          if (!resumed) {
            resumed = true; ws.current = channel
            for (const a of pending.current) channel.send(JSON.stringify({ type: 'answer', ...a }))
          }
        }
        channel.onclose = event => {
          if (stopped) return
          ws.current = null; setConnected(false)
          if (event.code === 1008) { fatal = true; setDenied(true); setError(event.reason); return }
          setError('Reconnecting to the duel server…'); retryLater()
        }
      } catch {
        if (!stopped) { setConnected(false); setError('Connecting to the duel server…'); retryLater() }
      }
    }
    interrupt.current = () => {
      pauseUntil = Date.now() + 3000
      ws.current = null; setConnected(false); socket?.close()
    }
    const offline = () => { ws.current = null; setConnected(false); socket?.close() }
    window.addEventListener('offline', offline)
    void connect()
    return () => {
      stopped = true; abort.abort(); clearTimeout(timer)
      window.removeEventListener('offline', offline)
      interrupt.current = () => {}; ws.current = null; socket?.close()
    }
  }, [ticket])

  function create(mode: Mode) {
    if (ticket) return
    const next = { id: newId(), token: newId(), action: mode }
    freshPractice.current = mode === 'practice'
    write(ticketKey, next); setTicket(next); setBoard(null); setError(''); setDenied(false)
  }
  function submit(question: number, answer: number) {
    if (!ticket || (!freshPractice.current && ws.current?.readyState !== WebSocket.OPEN)) return false
    const a = { id: newId(), question, answer }
    pending.current.push(a); write(boxKey(ticket), pending.current)
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify({ type: 'answer', ...a }))
    return true
  }
  function reset() {
    if (ticket) write(boxKey(ticket), null)
    write(ticketKey, null); setTicket(null); setBoard(null); setError(''); setDenied(false); setConnected(false)
  }
  return { ticket, board, connected, error, denied, startingPractice: freshPractice.current, create, submit, reset, disconnect: () => interrupt.current() }
}
