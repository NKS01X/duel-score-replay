package servertest

import (
	"path/filepath"
	"slices"
	"testing"
	"time"
)

func TestRejectedCreateLeavesRoomUnclaimed(t *testing.T) {
	t.Parallel()
	room, _ := startServer(t, filepath.Join(t.TempDir(), "duels.db"))
	for _, tc := range []struct {
		name, token, body string
		status            int
	}{
		{"missing credential", "", `{"mode":"versus"}`, 401},
		{"unsupported mode", host, `{"mode":"solo"}`, 400},
		{"trailing JSON", host, `{"mode":"practice"} {}`, 400},
	} {
		t.Run(tc.name, func(t *testing.T) {
			expectReply(t, "PUT", room, tc.token, tc.body, reply{tc.status, -1})
			expectReply(t, "POST", room+"/join", guest, "", reply{404, -1})
		})
	}
	expectReply(t, "PUT", room, host, `{"mode":"versus"}`, reply{200, 0})
	expectReply(t, "PUT", room, host, `{"mode":"practice"}`, reply{409, -1})
	expectReply(t, "POST", room+"/join", guest, "", reply{200, 1})
}

func TestConcurrentJoinsAwardOneGuestSeat(t *testing.T) {
	t.Parallel()
	room, _ := startServer(t, filepath.Join(t.TempDir(), "duels.db"))
	expectReply(t, "PUT", room, host, `{"mode":"versus"}`, reply{200, 0})
	tokens := []string{guest, "7cd17812-e054-4fcd-93aa-42b1824d996a"}
	type result struct {
		token    string
		response reply
		err      error
	}
	results := make(chan result, len(tokens))
	gate := make(chan struct{})
	for _, token := range tokens {
		go func(token string) {
			<-gate
			r, err := roomRequest("POST", room+"/join", token, "")
			results <- result{token, r, err}
		}(token)
	}
	close(gate)
	winners := 0
	for range tokens {
		got := <-results
		if got.err != nil {
			t.Fatal(got.err)
		}
		switch got.response {
		case reply{200, 1}:
			winners++
		case reply{409, -1}:
		default:
			t.Fatalf("unexpected join response %+v", got.response)
		}
		// A retry by either contestant must preserve the outcome of the race.
		expectReply(t, "POST", room+"/join", got.token, "", got.response)
	}
	if winners != 1 {
		t.Fatalf("guest seats awarded: got %d, want 1", winners)
	}
	expectReply(t, "PUT", room, host, `{"mode":"versus"}`, reply{200, 0})
}

// A committed answer must be recognizable after both the connection and the
// process disappear. Resubmitting it also exercises the lost-acknowledgment path.
func TestRestartPreservesReplayAndRetryIdentity(t *testing.T) {
	t.Parallel()
	db := filepath.Join(t.TempDir(), "duels.db")
	room, stop := startServer(t, db)
	expectReply(t, "PUT", room, host, `{"mode":"versus"}`, reply{200, 0})
	expectReply(t, "POST", room+"/join", guest, "", reply{200, 1})
	h := connect(t, room, host)
	g := connect(t, room, guest)
	initial := stateWithEvents(t, h, 0)
	stateWithEvents(t, g, 0)
	if initial.Phase != "playing" || initial.Start <= 0 || initial.Question != 0 || len(initial.Operands) == 0 {
		t.Fatalf("unexpected start: %+v", initial)
	}
	answer := sum(initial.Operands)
	submit(t, h, "first", 0, answer-1)
	first := stateWithEvents(t, g, 1).Events[0]
	if first.Seq != 1 || first.Player != 0 || first.Answer != float64(answer-1) || first.Reason != "wrong" || first.Delta != 0 {
		t.Fatalf("wrong-answer receipt: %+v", first)
	}
	submit(t, g, "first", 0, answer) // Both seats may independently use this ID.
	before := stateWithEvents(t, h, 2)
	second := before.Events[1]
	if second.ID != "first" || second.Seq != 2 || second.Player != 1 || second.Reason != "counted" || !second.Correct || second.Delta != 1 || second.At < first.At || !slices.Equal(before.Score, []int{0, 1}) {
		t.Fatalf("scoring before restart: %+v", before)
	}
	stop()

	room, _ = startServer(t, db)
	for seat, token := range []string{host, guest} {
		conn := connect(t, room, token)
		restored := stateWithEvents(t, conn, 2)
		if restored.Seat != seat || restored.Start != before.Start || restored.Question != before.Question || !slices.Equal(restored.Score, before.Score) || !slices.Equal(restored.Events, before.Events) {
			t.Fatalf("seat %d restored a different duel: %+v", seat, restored)
		}
		if token == guest {
			g = conn
		} else {
			h = conn
		}
	}
	submit(t, g, "first", 0, answer)
	retried := stateWithEvents(t, g, 2)
	if !slices.Equal(retried.Events, before.Events) || !slices.Equal(retried.Score, before.Score) {
		t.Fatalf("retry changed persisted result: %+v", retried)
	}

	submit(t, g, "first", 0, answer+1)
	rejection := readFrame(t, g, time.Now().Add(3*time.Second))
	if rejection.Type != "error" || rejection.ID != "first" || rejection.Message == "" {
		t.Fatalf("expected ID conflict, got %+v", rejection)
	}
	submit(t, g, "next", 1, sum(retried.Operands))
	after := stateWithEvents(t, h, 3)
	if after.Events[2].ID != "next" || after.Events[2].Seq != 3 || !slices.Equal(after.Events[:2], before.Events) || !slices.Equal(after.Score, []int{0, 2}) {
		t.Fatalf("next answer after conflict: %+v", after)
	}
}

func TestPracticePushesBotReceiptToIdlePlayer(t *testing.T) {
	t.Parallel()
	room, _ := startServer(t, filepath.Join(t.TempDir(), "duels.db"))
	expectReply(t, "PUT", room, host, `{"mode":"practice"}`, reply{200, 0})
	expectReply(t, "POST", room+"/join", guest, "", reply{409, -1})
	ws := connect(t, room, host)
	stateWithEvents(t, ws, 0)
	state := stateWithEvents(t, ws, 1)
	e := state.Events[0]
	if state.Seat != 0 || e.Player != 1 || e.Question != 0 || !e.Correct || e.Delta != 1 || e.At <= 0 || state.Question != 1 || !slices.Equal(state.Score, []int{0, 1}) {
		t.Fatalf("idle player's first bot update: %+v", state)
	}
}

func sum(operands []int) int {
	total := 0
	for _, n := range operands {
		total += n
	}
	return total
}
