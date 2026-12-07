package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	bolt "go.etcd.io/bbolt"
)

type report struct {
	Reference string `json:"reference"`
	Room      string `json:"room"`
	Seat      int    `json:"seat"`
	Created   int64  `json:"created"`
	Note      string `json:"note"`
	Score     [2]int `json:"score"`
	Receipt   *event `json:"receipt,omitempty"`
	Winner    *event `json:"winningReceipt,omitempty"`
}

func (s *service) fileReport(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id := r.PathValue("id")
	if !roomID.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || !roomID.MatchString(token) {
		http.Error(w, "Player credential required.", 401)
		return
	}
	var body struct {
		Seq  int    `json:"seq"`
		Note string `json:"note"`
	}
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8192))
	d.DisallowUnknownFields()
	if d.Decode(&body) != nil || d.Decode(&struct{}{}) != io.EOF {
		http.Error(w, "Invalid report.", 400)
		return
	}
	body.Note = strings.TrimSpace(body.Note)
	if body.Note == "" || utf8.RuneCountInString(body.Note) > 800 {
		http.Error(w, "Enter a description of up to 800 characters.", 400)
		return
	}
	state, changed, err := s.access(id, token, nil)
	if err != nil {
		status := statusFor(err)
		http.Error(w, http.StatusText(status), status)
		return
	}
	if changed {
		s.notify(id)
	}
	if state.Phase != "finished" {
		http.Error(w, "Reports open after the duel finishes.", 409)
		return
	}
	if body.Seq < 0 || body.Seq > len(state.Events) {
		http.Error(w, "Unknown replay receipt.", 400)
		return
	}
	entry := report{Room: id, Seat: state.Seat, Created: state.Now, Note: body.Note, Score: state.Score}
	if body.Seq > 0 {
		e := state.Events[body.Seq-1]
		entry.Receipt = &e
		if e.Reason == "claimed" {
			for i := range state.Events[:body.Seq-1] {
				prior := &state.Events[i]
				if prior.Question == e.Question && prior.Delta == 1 {
					entry.Winner = prior
					break
				}
			}
		}
	}
	// Each player can file once per receipt, plus one whole-duel report (seq 0).
	// The index and the private evidence record commit in the same transaction.
	created := false
	err = s.db.Update(func(tx *bolt.Tx) error {
		index, err := tx.Bucket([]byte(id)).CreateBucketIfNotExists([]byte("reportRefs"))
		if err != nil {
			return err
		}
		key := []byte(fmt.Sprintf("%d/%d", state.Seat, body.Seq))
		queue, err := tx.CreateBucketIfNotExists([]byte("reports"))
		if err != nil {
			return err
		}
		if ref := index.Get(key); ref != nil {
			return json.Unmarshal(queue.Get(ref), &entry)
		}
		n, err := queue.NextSequence()
		if err != nil {
			return err
		}
		entry.Reference = fmt.Sprintf("DSR-%08d", n)
		data, err := json.Marshal(entry)
		if err != nil {
			return err
		}
		if err := queue.Put([]byte(entry.Reference), data); err != nil {
			return err
		}
		created = true
		return index.Put(key, []byte(entry.Reference))
	})
	if err != nil {
		log.Print(err)
		http.Error(w, "Unable to save report.", 500)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	if created {
		w.WriteHeader(http.StatusCreated)
	}
	_ = json.NewEncoder(w).Encode(map[string]string{"reference": entry.Reference, "note": entry.Note})
}

// Read private reports from an offline database or a consistent backup.
func exportReports(path string, out io.Writer) error {
	db, err := bolt.Open(path, 0600, &bolt.Options{ReadOnly: true, Timeout: time.Second})
	if err != nil {
		return err
	}
	defer db.Close()
	return db.View(func(tx *bolt.Tx) error {
		q := tx.Bucket([]byte("reports"))
		if q == nil {
			return nil
		}
		return q.ForEach(func(_, v []byte) error { _, err := fmt.Fprintln(out, string(v)); return err })
	})
}
