export const BUZZER = 60_000
export const GRACE = 300
export const END = BUZZER + GRACE
export const REPLAY_START = BUZZER - 5_000
// Fixed delivery time makes the buzzer edge reproducible in local practice.
export const DELIVERY = 140

export type Player = 'you' | 'guest'
export type Score = Record<Player, number>
export type Attempt = {
  id: string
  player: Player
  question: number
  answer: number
  at: number // elapsed milliseconds at receipt
}
export type AnswerEvent = Attempt & {
  reason: 'counted' | 'wrong' | 'claimed' | 'expired'
  delta: 0 | 1
  lateBy: number
}
export type Session = {
  start: number | null
  attempts: Attempt[]
  offlineSince: number | null
}

export function emptySession(): Session {
  return { start: null, attempts: [], offlineSince: null }
}

export function terms(question: number): number[] {
  if (question === 0) return [30, 42, 44]
  return [12 + (question * 17) % 71, 10 + (question * 23) % 67, 11 + (question * 11) % 53]
}

export function solution(question: number) {
  return terms(question).reduce((a, b) => a + b, 0)
}

function decide(attempt: Attempt, active: number): AnswerEvent {
  let reason: AnswerEvent['reason'] = 'counted'
  if (attempt.at > END) reason = 'expired'
  else if (attempt.question !== active) reason = 'claimed'
  else if (attempt.answer !== solution(active)) reason = 'wrong'
  return { ...attempt, reason, delta: reason === 'counted' ? 1 : 0, lateBy: Math.max(0, attempt.at - BUZZER) }
}

export function scoreAt(events: AnswerEvent[], cursor: number): Score {
  const score = { you: 0, guest: 0 }
  for (const event of events) {
    if (event.at > cursor) break
    score[event.player] += event.delta
  }
  return score
}

const botTimes = [6500, 11100, 17400, 23600, 30200, 35800, 41450, 47900, 53700, 56500, 59500]

export function localMatch(attempts: Attempt[], elapsed: number) {
  // One deterministic ordering also handles suspended tabs waking after the buzzer.
  const schedule = [
    ...botTimes.map((at, index) => ({ at, bot: index, attempt: null as Attempt | null })),
    ...attempts.map(attempt => ({ at: attempt.at, bot: -1, attempt })),
  ].sort((a, b) => a.at - b.at)
  const events: AnswerEvent[] = []
  const seen = new Set<string>()
  let question = 0
  for (const item of schedule) {
    if (item.at > elapsed) break
    const attempt = item.attempt ?? {
      id: 'bot-' + item.bot, at: item.at, player: 'guest' as const, question,
      answer: solution(question) + (item.bot % 4 === 1 ? -2 : 0),
    }
    if (seen.has(attempt.id)) continue
    seen.add(attempt.id)
    const event = decide(attempt, question)
    events.push(event)
    question += event.delta
  }
  return { question, events, score: scoreAt(events, elapsed) }
}

export function sampleMatch(): AnswerEvent[] {
  // A completed fixture with a wrong answer, a lost race, and an in-flight answer.
  const entries: [number, Player, number, number][] = [
    [6000, 'you', 0, 116], [11800, 'guest', 1, solution(1)],
    [17460, 'you', 2, solution(2)], [24300, 'guest', 3, solution(3)],
    [30500, 'you', 4, solution(4)], [36150, 'guest', 5, solution(5)],
    [42250, 'you', 6, solution(6)], [49100, 'guest', 7, solution(7)],
    [55620, 'guest', 8, solution(8) - 2], [56840, 'you', 8, solution(8)],
    [56970, 'guest', 8, solution(8)], [58820, 'guest', 9, solution(9)],
    [60142, 'you', 10, solution(10)],
  ]
  let active = 0
  return entries.map(([at, player, question, answer], i) => {
    const event = decide({ id: 'sample-' + i, player, question, answer, at }, active)
    active += event.delta
    return event
  })
}

export function verdict(event: AnswerEvent) {
  switch (event.reason) {
    case 'counted': return event.lateBy ? 'Counted in grace' : 'Counted'
    case 'wrong': return 'Wrong answer'
    case 'claimed': return 'Question already won'
    case 'expired': return 'After grace window'
  }
}

export const playerName = { you: 'You', guest: 'guest503' }
export function stamp(ms: number) {
  return (ms / 1000).toFixed(3) + 's'
}
