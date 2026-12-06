import type { ReactNode } from 'react'
import { playerName, type Player, type Score } from './duel'

function PlayerCard({ who, points, name }: { who: Player; points: number; name: string }) {
  const you = who === 'you'
  const practice = name === playerName[who]
  return <div className={'player ' + who}>
    <div className="player-id">
      <img className="avatar" src={you ? '/you.webp' : '/guest.webp'} alt="" />
      <div className="player-info">
        <strong>{name === 'guest503' ? 'guest503…' : name}</strong>
        {practice && <span>{you ? '1459' : '1487'}</span>}
      </div>
    </div>
    <output className="points" aria-label={practice ? (you ? 'Your score' : 'Opponent score') : name + ' score'}>{points}</output>
  </div>
}

export function Players({ score, children, names = playerName }: { score: Score; children: ReactNode; names?: Record<Player,string> }) {
  return <div className="players" aria-label="Scoreboard">
    <PlayerCard name={names.you} who="you" points={score.you} />
    <div className="middle">{children}</div>
    <PlayerCard name={names.guest} who="guest" points={score.guest} />
  </div>
}
