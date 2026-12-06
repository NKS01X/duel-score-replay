package main

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sync"
	"time"

	bolt "go.etcd.io/bbolt"
)

var (
	errMissing   = errors.New("duel not found")
	errForbidden = errors.New("invalid player credential")
	errFull      = errors.New("both seats are occupied")
)

type roomInfo struct {
	Mode  string
	Start int64
	Seats [2]string // SHA-256 digests of the high-entropy player credentials
}

type snapshot struct {
	*round
	Seat     int    `json:"seat"`
	Now      int64  `json:"now"`
	Phase    string `json:"phase"`
	Operands [3]int `json:"operands"`
}

type store struct {
	db   *bolt.DB
	now  func() int64
	mu   sync.Mutex
	tail map[string]chan struct{}
}

func openStore(path string, now func() int64) (*store, error) {
	db, err := bolt.Open(path, 0600, &bolt.Options{Timeout: time.Second})
	if err != nil {
		return nil, err
	}
	return &store{db: db, now: now, tail: make(map[string]chan struct{})}, nil
}

// Reserve the receipt timestamp and sequence before waiting for any disk I/O.
// Operations on different rooms can prepare their transactions independently.
func (s *store) admit(room string) (int64, func()) {
	s.mu.Lock()
	now := s.now()
	prev := s.tail[room]
	next := make(chan struct{})
	s.tail[room] = next
	s.mu.Unlock()
	if prev != nil {
		<-prev
	}
	return now, func() {
		s.mu.Lock()
		if s.tail[room] == next {
			delete(s.tail, room)
		}
		close(next)
		s.mu.Unlock()
	}
}

func digest(token string) string {
	h := sha256.Sum256([]byte(token))
	return hex.EncodeToString(h[:])
}

func seatFor(info roomInfo, key string) int {
	for i, d := range info.Seats {
		if d == key {
			return i
		}
	}
	return -1
}

// A nonempty mode creates a room. An empty mode claims the guest seat.
// Repeating either request with the same credential recovers the original seat.
func (s *store) enter(id, token, mode string) (int, error) {
	now, release := s.admit(id)
	defer release()
	key := digest(token)
	seat := 0
	err := s.db.Update(func(tx *bolt.Tx) error {
		b := tx.Bucket([]byte(id))
		var info roomInfo
		if b == nil {
			if mode == "" {
				return errMissing
			}
			var err error
			b, err = tx.CreateBucket([]byte(id))
			if err != nil {
				return err
			}
			if _, err = b.CreateBucket([]byte("events")); err != nil {
				return err
			}
			info = roomInfo{Mode: mode, Seats: [2]string{key, ""}}
			if mode == "practice" {
				info.Start = now
			}
		} else {
			if err := json.Unmarshal(b.Get([]byte("room")), &info); err != nil {
				return err
			}
			if existing := seatFor(info, key); existing >= 0 {
				if mode != "" && (existing != 0 || info.Mode != mode) {
					return errConflict
				}
				seat = existing
				return nil
			}
			if mode != "" {
				return errForbidden
			}
			if info.Mode != "versus" || info.Seats[1] != "" {
				return errFull
			}
			seat = 1
			info.Seats[1] = key
			info.Start = now
		}
		data, err := json.Marshal(info)
		if err != nil {
			return err
		}
		return b.Put([]byte("room"), data)
	})
	return seat, err
}

// Restore the projection, catch up the bot and append only newly received events.
// Input errors still allow already-due bot events to commit.
func (s *store) access(id, token string, answer *submission) (snapshot, bool, error) {
	now, release := s.admit(id)
	defer release()
	var snap snapshot
	err := s.db.View(func(tx *bolt.Tx) error {
		b := tx.Bucket([]byte(id))
		if b == nil {
			return errMissing
		}
		var info roomInfo
		if err := json.Unmarshal(b.Get([]byte("room")), &info); err != nil {
			return err
		}
		snap.Seat = seatFor(info, digest(token))
		if snap.Seat < 0 {
			return errForbidden
		}
		snap.round = newRound(info.Mode, info.Start)
		return b.Bucket([]byte("events")).ForEach(func(_, v []byte) error {
			var e event
			if err := json.Unmarshal(v, &e); err != nil {
				return err
			}
			snap.apply(e)
			return nil
		})
	})
	if err != nil {
		return snapshot{}, false, err
	}
	before := len(snap.Events)
	snap.advance(now)
	var inputErr error
	if answer != nil {
		inputErr = snap.submit(snap.Seat, *answer, now)
	}
	changed := before < len(snap.Events)
	if changed {
		err = s.db.Update(func(tx *bolt.Tx) error {
			log := tx.Bucket([]byte(id)).Bucket([]byte("events"))
			for _, e := range snap.Events[before:] {
				data, err := json.Marshal(e)
				if err != nil {
					return err
				}
				var k [8]byte
				binary.BigEndian.PutUint64(k[:], uint64(e.Seq))
				if err := log.Put(k[:], data); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return snapshot{}, false, err
		}
	}
	snap.Now = now
	snap.Phase = snap.phase(now)
	snap.Operands = operands(snap.Question)
	return snap, changed, inputErr
}
