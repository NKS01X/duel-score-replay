# Duel Score Replay

A 60-second arithmetic duel with a React frontend and a Go WebSocket server. Play against the scripted opponent or invite a second player. Both seats share the server clock, questions, score, and answer history.

![Practice duel and score replay on a phone](docs/duel-and-replay.webp)

## Run locally

Use Go 1.22 or newer and Node.js 22.13 or newer. From the repository root, build the frontend and start the server.

```sh
(cd frontend && npm ci && npm run build)
cd server
go run .
```

Open [localhost:8090](http://localhost:8090). For frontend development, keep Go running on port 8090 and run `npm run dev` inside `frontend/` in a second terminal. Vite proxies HTTP and WebSocket requests under `/api/` to Go.

## Play and replay

- **Practice.** Click the timer or type the first digit. Submit with Enter or the arrow in the answer field. The server runs the scripted opponent, including while the tab is disconnected.
- **Two players.** Select **Practice options (•••) → Invite a player** and open the invite link in a second tab or browser. Joining the second seat starts the clock. Both screens list Player 1 first and Player 2 second, and the header identifies your seat.
- **Reconnect demo.** With two seconds remaining, select **Simulate 3s disconnect** in one tab. Submit a correct answer from the other tab before the buzzer. After the first tab reconnects, open **Replay full duel** in both. The scores, timestamps and complete answer histories should match.
- **Sample replay.** On the opening screen, select **Sample replay** to inspect a fixture immediately. The players are tied 5–5 at the buzzer, then a correct answer arrives 142 ms into grace and wins the duel.

## Ask about a duel

The replay lists every answer from both players, newest first. Select any answer to inspect its equation, scoring decision and receipt time, or scrub the timeline from the start of the duel.

Open **Ask about this duel** to chat about a receipt. Type a question or tap a suggested prompt to check why an answer counted or whether it arrived before the buzzer. Replies use the recorded decision and server timing. The sample replay includes a race lost by 130 ms and a winning answer received 142 ms into grace.

After a server-backed duel, **File a complaint** lets the player write a note, review the evidence and confirm filing. The server privately stores the note, duel, seat, score, selected receipt and, for a lost race, the winning receipt. Retrying a filing for the same seat and receipt returns its existing reference. Sample and legacy replays support explanations and a complaint preview.

An operator with database access can export the queue as JSON lines from a consistent backup or the stopped server’s database. From `server/`, run `go run . -export-reports -db /path/to/duels.db`.

**Pitch:** Players can resolve a scoring question or file a report directly from the replay. The current assistant runs on deterministic rules with zero model fees. A future retrieval-augmented assistant could answer broader questions by citing Matiks’ approved rules and help articles.

## Scoring and recovery

The first correct receipt for the current question earns one point. The server timestamps valid submissions at admission to the room and assigns a sequence number for ordering. Input closes in the UI at 60 seconds. The server scores eligible receipts through 60.300 seconds inclusive. Later receipts appear as expired with zero points. The log also records wrong answers and answers to questions the opponent already won.

On reconnect the server sends the authoritative snapshot and ordered event log. The browser uses a per-tab seat credential and retries unacknowledged submissions with their original IDs. A retry can earn at most one point. Previously saved browser-only practice sessions can finish using their original scoring rules.

Room seats and events persist in a bbolt file, `server/duels.db` with the commands above. Restarting the server with the same file preserves rooms, start times and replays. The file belongs to one server process. Use `-db`, `-addr` and `-web` to select the database, listening address and built frontend directory.

## Checks

```sh
./tests/server.sh
(cd server && go vet ./...)
(cd frontend && npm test && npm run build)
```

The server test script runs the Go package tests and starts isolated server processes with temporary databases for the HTTP and WebSocket tests. It checks competing seat claims, duplicate answers, grace boundaries, reconnects across the buzzer, and replay recovery after a process restart.

## Visual reference

The mobile duel follows Matiks’ published arithmetic screen, including the avatars, timer, stacked operands, answer field and keypad. The desktop layout adapts the match to a wider viewport. The score replay is specific to this project. [Matiks website and wordmark](https://matiks.com/) · [App Store “Sharp Duels” screenshot](https://apps.apple.com/in/app/matiks-brain-games-puzzles/id6738620563)
