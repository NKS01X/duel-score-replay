package main

import (
	"errors"
	"math"
	"strconv"
)

const (
	buzzerMS    = 60_000
	graceMS     = 300
	endMS       = buzzerMS + graceMS
	maxAttempts = 512 // per seat, per 60-second match
)

var (
	errWaiting  = errors.New("waiting for the other player")
	errAttempt  = errors.New("invalid answer submission")
	errConflict = errors.New("submission ID already used for another answer")
	errLimit    = errors.New("attempt limit reached for this duel")
)

type submission struct {
	ID       string  `json:"id"`
	Question int     `json:"question"`
	Answer   float64 `json:"answer"`
}

type event struct {
	submission
	Seq     int    `json:"seq"`
	Player  int    `json:"player"`
	At      int64  `json:"at"`
	Correct bool   `json:"correct"`
	Reason  string `json:"reason"`
	Delta   int    `json:"delta"`
	LateBy  int64  `json:"lateBy"`
}

type round struct {
	Mode     string  `json:"mode"`
	Start    int64   `json:"start"` // Unix milliseconds, zero until a second player joins
	Question int     `json:"question"`
	Score    [2]int  `json:"score"`
	Events   []event `json:"events"`
	seen     [2]map[string]int
	botStep  int
}

func newRound(mode string, start int64) *round {
	return &round{Mode: mode, Start: start, Events: []event{}, seen: [2]map[string]int{{}, {}}}
}

func operands(q int) [3]int {
	if q == 0 {
		return [3]int{30, 42, 44}
	}
	return [3]int{12 + (q*17)%71, 10 + (q*23)%67, 11 + (q*11)%53}
}

func solution(q int) float64 {
	n := operands(q)
	return float64(n[0] + n[1] + n[2])
}

func (r *round) apply(e event) {
	r.Events = append(r.Events, e)
	r.seen[e.Player][e.ID] = len(r.Events) - 1
	r.Score[e.Player] += e.Delta
	r.Question += e.Delta
	if r.Mode == "practice" && e.Player == 1 {
		r.botStep++
	}
}

// Receipts use the server clock. For equal timestamps, sequence order wins.
func (r *round) submit(player int, s submission, now int64) error {
	if r.Start == 0 {
		return errWaiting
	}
	if player < 0 || player > 1 || len(s.ID) == 0 || len(s.ID) > 80 || s.Question < 0 || s.Question > r.Question || math.IsNaN(s.Answer) || math.IsInf(s.Answer, 0) {
		return errAttempt
	}
	if i, ok := r.seen[player][s.ID]; ok {
		if r.Events[i].submission != s {
			return errConflict
		}
		return nil
	}
	if len(r.seen[player]) >= maxAttempts {
		return errLimit
	}
	at := max(int64(0), now-r.Start)
	if n := len(r.Events); n > 0 {
		at = max(at, r.Events[n-1].At)
	}
	e := event{submission: s, Seq: len(r.Events) + 1, Player: player, At: at, LateBy: max(int64(0), at-buzzerMS), Correct: s.Answer == solution(s.Question)}
	switch {
	case at > endMS:
		e.Reason = "expired"
	case s.Question != r.Question:
		e.Reason = "claimed"
	case !e.Correct:
		e.Reason = "wrong"
	default:
		e.Reason = "counted"
		e.Delta = 1
	}
	r.apply(e)
	return nil
}

var botTimes = [...]int64{6500, 11100, 17400, 23600, 30200, 35800, 41450, 47900, 53700, 56500, 59500}

func (r *round) advance(now int64) {
	if r.Mode != "practice" {
		return
	}
	for r.botStep < len(botTimes) && r.Start+botTimes[r.botStep] <= now {
		step := r.botStep
		answer := solution(r.Question)
		if step%4 == 1 {
			answer -= 2
		}
		// The bot owns the second seat in practice. Its schedule has 11 unique IDs.
		_ = r.submit(1, submission{"bot-" + strconv.Itoa(step), r.Question, answer}, r.Start+botTimes[step])
	}
}

func (r *round) phase(now int64) string {
	switch {
	case r.Start == 0:
		return "waiting"
	case now < r.Start+buzzerMS:
		return "playing"
	case now <= r.Start+endMS:
		return "grace"
	default:
		return "finished"
	}
}

func (r *round) nextWake(now int64) int64 {
	if r.Start == 0 {
		return 0
	}
	if r.Mode == "practice" && r.botStep < len(botTimes) {
		return r.Start + botTimes[r.botStep]
	}
	if now < r.Start+buzzerMS {
		return r.Start + buzzerMS
	}
	if now <= r.Start+endMS {
		return r.Start + endMS + 1
	}
	return 0
}
