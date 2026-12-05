# Duel Score Replay

A React and TypeScript frontend for a 60-second arithmetic duel. Race a scripted opponent, then scrub the last five seconds and inspect which answers changed the score. The Go module contains an empty entry point.

![Practice duel and score replay on a phone](docs/duel-and-replay.webp)

## Run locally

Use Node.js 22.13 or newer.

```sh
cd frontend
npm ci
npm run dev
```

Open the URL printed by Vite. Click the timer or type the first digit to start. Use the keypad or keyboard to enter an answer, then press Enter or the arrow in the answer field. The first correct receipt for each question earns one point. Select **Sample replay** on the opening screen to inspect a completed duel immediately.

## Try the finish

- Open **Practice options** (•••) with about two seconds remaining and select **Simulate 3s disconnect**. The visible board freezes and input locks. The local simulation keeps time and restores the final score when the three seconds elapse. Refreshing the same tab restores the practice session.
- Open **Replay last 5 seconds** after the buzzer. Play or scrub the timeline to see both scores at each instant. Select a dot or one of the last five answers to inspect the equation, receipt time, and scoring decision.
- In the sample replay, the players are tied 5–5 at the buzzer. The final answer arrives 142 ms into the 300 ms grace period and moves the score to 6–5.

## Implementation

The local practice model in `frontend/src/duel.ts` orders attempts by simulated receipt time. A submitted answer has a fixed 140 ms delivery delay. Input closes at 60 seconds and scoring closes at 60.300 seconds. Receipts for previously won questions and repeated submission IDs cannot earn another point. Each browser tab runs its own practice session. Shared multiplayer state and network reconnection are future server work.

The mobile duel follows Matiks’ published arithmetic screen, including the avatar placement, timer, stacked operands, answer field, and keypad. The wordmark and avatar crops come from the public references below. The desktop layout adapts that screen to a wider viewport. The score replay is specific to this project.

- [Official Matiks website and wordmark](https://matiks.com/)
- [Official App Store listing, “Sharp Duels” screenshot](https://apps.apple.com/in/app/matiks-brain-games-puzzles/id6738620563)

## Checks

```sh
cd frontend
npm test
npm run build
```

To compile the empty Go entry point, run `go build ./...` inside `server/` with Go 1.22 or newer.
