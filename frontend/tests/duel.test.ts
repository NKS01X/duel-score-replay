import test from 'node:test'
import assert from 'node:assert/strict'
import { BUZZER, END, REPLAY_START, localMatch, sampleMatch, scoreAt, solution, type Attempt } from '../src/duel.ts'

function answer(id: string, at: number, question = 0): Attempt {
  return { id, at, question, player: 'you', answer: solution(question) }
}

test('a retry and a second correct answer to a claimed question earn one point in total', () => {
  const a = answer('one', 200)
  const match = localMatch([a, a, answer('two', 700)], 1000)
  assert.deepEqual(match.events.map(e => e.reason), ['counted', 'claimed'])
  assert.equal(match.score.you, 1)
})

test('the local snapshot catches up after the page misses ticks', () => {
  const before = localMatch([], 58_000)
  const after = localMatch([], END)
  assert.notDeepEqual(before.score, after.score)
  assert.deepEqual(before.events, after.events.slice(0, before.events.length))
  assert.deepEqual(after.score, scoreAt(after.events, END))
})

test('an in-flight answer can score through the last millisecond of grace', () => {
  const { question } = localMatch([], BUZZER)
  for (const at of [BUZZER, BUZZER + 1, END, END + 1]) {
    const event = localMatch([answer('edge', at, question)], at).events.at(-1)!
    assert.equal(event.lateBy, at - BUZZER)
    assert.equal(event.delta, at <= END ? 1 : 0)
  }
})

test('the sample timeline starts with the previous score and ends at the final score', () => {
  const events = sampleMatch()
  assert.deepEqual(scoreAt(events, REPLAY_START), { you: 4, guest: 4 })
  assert.deepEqual(scoreAt(events, BUZZER), { you: 5, guest: 5 })
  assert.deepEqual(scoreAt(events, END), { you: 6, guest: 5 })
  assert.deepEqual(events.slice(-5).map(e => e.reason), ['wrong','counted','claimed','counted','counted'])
  assert.equal(events.at(-1)!.lateBy, 142)
})
