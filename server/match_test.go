package main

import "testing"

const start = int64(100_000)

func TestReceiptOrderAndRetry(t *testing.T) {
	r := newRound("versus", start)
	a := submission{"1", 0, 116}
	for _, player := range []int{0, 1, 0} {
		if err := r.submit(player, a, start+20); err != nil {
			t.Fatal(err)
		}
	}
	if r.Score != [2]int{1, 0} || len(r.Events) != 2 || r.Events[1].Reason != "claimed" || !r.Events[1].Correct {
		t.Fatal(r.Events)
	}
	if r.submit(0, submission{"1", 0, 5}, start+40) != errConflict {
		t.Fatal("conflicting retry")
	}
}
func TestGraceBoundary(t *testing.T) {
	for _, at := range []int64{buzzerMS - 1, buzzerMS, buzzerMS + 142, endMS, endMS + 1} {
		r := newRound("versus", start)
		if err := r.submit(1, submission{"last", 0, 116}, start+at); err != nil {
			t.Fatal(err)
		}
		e := r.Events[0]
		if (e.Delta == 1) != (at <= endMS) || e.LateBy != max(int64(0), at-buzzerMS) {
			t.Fatal(e)
		}
		if (r.phase(start+at) == "finished") != (at > endMS) {
			t.Fatal(at)
		}
	}
}
func TestBotCatchesUpAfterDisconnect(t *testing.T) {
	r := newRound("practice", start)
	r.advance(start + 58_000)
	if r.Score[1] != 7 {
		t.Fatal(r.Score)
	}
	r.advance(start + 61_000)
	r.advance(start + 65_000)
	if r.Score[1] != 8 || len(r.Events) != len(botTimes) || r.Events[10].At != 59_500 {
		t.Fatal(r.Events)
	}
}
func TestWaitingAndWrongAnswers(t *testing.T) {
	r := newRound("versus", 0)
	if r.submit(0, submission{"a", 0, 0}, start) != errWaiting {
		t.Fatal("waiting room accepted input")
	}
	r.Start = start
	if err := r.submit(0, submission{"a", 0, 15}, start); err != nil || r.Events[0].Reason != "wrong" || r.Question != 0 {
		t.Fatal(r.Events, err)
	}
}
