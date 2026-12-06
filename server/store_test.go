package main

import (
	"errors"
	"path/filepath"
	"reflect"
	"sync"
	"testing"
)

func TestResumeDurableRoundAndIdempotentSeats(t *testing.T) {
	path := filepath.Join(t.TempDir(), "duels.db")
	now := start
	clock := func() int64 { return now }
	s, err := openStore(path, clock)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.enter("room", "host", "versus"); err != nil {
		t.Fatal(err)
	}
	if r, _, err := s.access("room", "host", nil); err != nil || r.Phase != "waiting" {
		t.Fatal(r, err)
	}
	now += 500
	for _, key := range []string{"guest", "guest", "host"} {
		if _, err := s.enter("room", key, ""); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.enter("room", "other", ""); !errors.Is(err, errFull) {
		t.Fatal(err)
	}
	if _, _, err := s.access("room", "other", nil); !errors.Is(err, errForbidden) {
		t.Fatal(err)
	}
	now += buzzerMS + 142
	a := submission{"last", 0, 116}
	before, _, err := s.access("room", "guest", &a)
	if err != nil {
		t.Fatal(err)
	}
	if err = s.db.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = openStore(path, clock)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	now += 2000
	after, changed, err := s.access("room", "guest", &a)
	if err != nil || changed || after.Start != before.Start || after.Phase != "finished" || !reflect.DeepEqual(before.Events, after.Events) || after.Events[0].LateBy != 142 {
		t.Fatal(after, err)
	}
}
func TestConcurrentFirstCorrectReceipts(t *testing.T) {
	s, err := openStore(filepath.Join(t.TempDir(), "rooms.db"), func() int64 { return start })
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	if _, err = s.enter("r", "host", "versus"); err != nil {
		t.Fatal(err)
	}
	if _, err = s.enter("r", "guest", ""); err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	for _, key := range []string{"host", "guest"} {
		wg.Add(1)
		go func(key string) {
			defer wg.Done()
			if _, _, err := s.access("r", key, &submission{"same", 0, 116}); err != nil {
				t.Error(err)
			}
		}(key)
	}
	wg.Wait()
	r, _, err := s.access("r", "host", nil)
	if err != nil || len(r.Events) != 2 || r.Question != 1 || r.Events[1].Reason != "claimed" {
		t.Fatal(r, err)
	}
}
