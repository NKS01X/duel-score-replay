import { emptySession, type Attempt, type Session } from './duel'

const key = 'duel-score-replay.practice.v1'

function isAttempt(value: unknown): value is Attempt {
  if (!value || typeof value !== 'object') return false
  const a = value as Partial<Attempt>
  return typeof a.id === 'string' && a.player === 'you' && Number.isFinite(a.at)
    && Number.isInteger(a.question) && Number.isFinite(a.answer)
}

export function restoreSession(): Session {
  try {
    const data = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (data && (data.start === null || Number.isFinite(data.start))
      && (data.offlineSince === null || Number.isFinite(data.offlineSince))
      && Array.isArray(data.attempts) && data.attempts.every(isAttempt)) return data
  } catch { /* Practice still works when browser storage is unavailable. */ }
  return emptySession()
}

export function saveSession(session: Session) {
  try { sessionStorage.setItem(key, JSON.stringify(session)) } catch { /* In-memory session. */ }
}
