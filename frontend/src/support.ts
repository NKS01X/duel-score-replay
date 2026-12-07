import { BUZZER, GRACE, solution, stamp, type AnswerEvent, type Player } from './duel'

export type SupportRoom = { id: string; token: string }

export function explainReceipt(events: AnswerEvent[], e: AnswerEvent | undefined, me: Player, timing: boolean) {
  if (!e) return 'There is no recorded submission for you in this duel. I can only check answers that reached the server.'
  const owner = e.player === me ? 'Your answer' : 'The other player’s answer'
  const when = e.lateBy > 0 ? e.lateBy + ' ms after the buzzer' :
    e.at === BUZZER ? 'at the buzzer' : (BUZZER - e.at) + ' ms before the buzzer'
  const receipt = owner + ' of ' + e.answer + ' arrived at ' + stamp(e.at) + (timing || e.lateBy ? ', ' + when : '') + '. '
  switch (e.reason) {
    case 'counted': return receipt + (e.lateBy ? 'It fell within the ' + GRACE + ' ms grace period and earned one point.' : 'It was the first correct answer and earned one point.')
    case 'wrong': return receipt + 'The correct answer was ' + solution(e.question) + ', so it earned zero points.'
    case 'expired': return receipt + 'The ' + GRACE + ' ms grace period had closed, so it earned zero points.'
    case 'claimed': {
      const winner = events.find(a => a.question === e.question && a.delta === 1)
      if (!winner) return receipt + 'This question had already been won.'
      const who = winner.player === me ? 'Your' : 'The other player’s'
      const gap = e.at - winner.at
      return receipt + who + ' correct answer was recorded ' + (gap ? gap + ' ms earlier' : 'first in the same millisecond') + ', so this submission earned zero points.'
    }
  }
}

export function questionKind(text: string) {
  const q = text.toLowerCase()
  if (/\b(report|complain|complaint|dispute)\b/.test(q)) return 'report'
  if (/\b(buzzer|late|early|time|timing|grace|deadline)\b/.test(q)) return 'timing'
  if (/\b(count|counted|score|point|points|correct|wrong|missed|faster|won|win)\b/.test(q)) return 'score'
  return 'unknown'
}
