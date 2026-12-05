import type { ReactNode } from 'react'
import type { Player, Score } from './duel'

function PlayerCard({ who, points }: { who: Player; points: number }) {
  const you = who === 'you'
  return <div className={'player ' + who}>
    <div className="player-id">
      <img className="avatar" src={you ? '/you.webp' : '/guest.webp'} alt="" />
      <div className="player-info">
        <strong>{you ? 'You' : 'guest503…'}</strong>
        <span>{you ? '1459' : '1487'}</span>
      </div>
    </div>
    <output className="points" aria-label={you ? 'Your score' : 'Opponent score'}>{points}</output>
  </div>
}

export function Players({ score, children }: { score: Score; children: ReactNode }) {
  return <div className="players" aria-label="Scoreboard">
    <PlayerCard who="you" points={score.you} />
    <div className="middle">{children}</div>
    <PlayerCard who="guest" points={score.guest} />
  </div>
}
