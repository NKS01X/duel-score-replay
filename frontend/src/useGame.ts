import { useEffect, useState } from 'react'
import { BUZZER, DELIVERY, END, emptySession, localMatch, playerName, terms } from './duel'
import { useLiveDuel } from './live'
import { restoreSession, saveSession } from './session'

export const versusNames = { you: 'Player 1', guest: 'Player 2' }

export function useGame() {
  const live = useLiveDuel()
  // Finish a practice session saved by the original, browser-only frontend.
  const [local, setLocal] = useState(restoreSession)
  const [now, setNow] = useState(Date.now)
  const legacy = !live.ticket && local.start !== null
  const b = live.board
  const versus = live.ticket?.action === 'versus' || live.ticket?.action === 'join'
  const ready = !legacy && !live.ticket
  const offline = legacy ? local.offlineSince !== null && now < local.offlineSince + 3000 : !!b && !live.connected
  const elapsed = legacy ? Math.max(0, now - local.start!) :
    b?.start ? Math.max(0, b.now - b.start + performance.now() - b.received) : 0
  const visible = legacy && offline ? local.offlineSince! - local.start! : elapsed
  const match = b ?? localMatch(legacy ? local.attempts : [], legacy ? visible : 0)
  const done = legacy ? elapsed >= END && !offline : b?.phase === 'finished'
  const waiting = versus && (!b || b.phase === 'waiting')
  const locked = !!(done || waiting || live.denied || offline || elapsed >= BUZZER ||
    (live.ticket && !live.connected && !live.startingPractice))

  useEffect(() => { saveSession(local) }, [local])
  const ticking = (legacy || b?.phase === 'playing' || b?.phase === 'grace') && !done
  useEffect(() => {
    if (!ticking) return
    const id = window.setInterval(() => setNow(Date.now()), 60)
    return () => window.clearInterval(id)
  }, [ticking])

  function submit(answer: number) {
    if (!legacy) return live.submit(match.question, answer)
    const time = Date.now()
    if (time - local.start! >= BUZZER || offline) return false
    const a = { id: crypto.randomUUID(), player: 'you' as const, answer, question: match.question, at: time - local.start! + DELIVERY }
    setLocal(s => ({ ...s, attempts: [...s.attempts, a] }))
    return true
  }
  function disconnect() {
    if (!legacy) { live.disconnect(); return }
    const time = Date.now()
    setNow(time); setLocal(s => ({ ...s, offlineSince: time }))
  }
  function reset() {
    setLocal(emptySession()); live.reset()
  }
  const invite = live.ticket ? location.origin + location.pathname + '#duel=' + live.ticket.id : ''
  return {
    match, numbers: b?.operands ?? terms(match.question), ready, offline, elapsed, visible, done,
    locked, waiting, invite, versus, supportRoom: live.ticket ?? undefined, seat: b?.seat ?? 0, connected: live.connected,
    error: live.error, denied: live.denied, connecting: !!live.ticket && !b,
    names: versus ? versusNames : playerName, legacy,
    start: () => live.create('practice'), host: () => live.create('versus'), reset, submit, disconnect,
  }
}
