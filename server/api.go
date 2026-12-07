package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

var roomID = regexp.MustCompile("^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$")

type service struct {
	*store
	mu       sync.Mutex
	watchers map[string]map[chan struct{}]bool
}

func (s *service) routes(web string) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("PUT /api/rooms/{id}", s.enterRoom)
	mux.HandleFunc("POST /api/rooms/{id}/reports", s.fileReport)
	mux.HandleFunc("POST /api/rooms/{id}/join", s.enterRoom)
	mux.HandleFunc("GET /api/rooms/{id}/socket", s.socket)
	mux.HandleFunc("GET /api/", http.NotFound)
	mux.Handle("GET /", http.FileServer(http.Dir(web)))
	return mux
}

func (s *service) subscribe(id string) (chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	s.mu.Lock()
	if s.watchers[id] == nil {
		s.watchers[id] = make(map[chan struct{}]bool)
	}
	s.watchers[id][ch] = true
	s.mu.Unlock()
	return ch, func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.watchers[id], ch)
		if len(s.watchers[id]) == 0 {
			delete(s.watchers, id)
		}
	}
}
func signal(ch chan struct{}) {
	select {
	case ch <- struct{}{}:
	default:
	}
}
func (s *service) notify(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for ch := range s.watchers[id] {
		signal(ch)
	}
}

func statusFor(err error) int {
	switch {
	case errors.Is(err, errMissing):
		return http.StatusNotFound
	case errors.Is(err, errForbidden):
		return http.StatusForbidden
	case errors.Is(err, errConflict), errors.Is(err, errFull), errors.Is(err, errWaiting):
		return http.StatusConflict
	case errors.Is(err, errAttempt), errors.Is(err, errLimit):
		return http.StatusBadRequest
	default:
		return http.StatusInternalServerError
	}
}

func (s *service) enterRoom(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	id := r.PathValue("id")
	if !roomID.MatchString(id) {
		http.Error(w, "invalid duel link", 400)
		return
	}
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || !roomID.MatchString(token) {
		http.Error(w, "invalid player credential", 401)
		return
	}
	mode := ""
	if r.Method == http.MethodPut {
		var body struct {
			Mode string `json:"mode"`
		}
		d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024))
		d.DisallowUnknownFields()
		if d.Decode(&body) != nil || d.Decode(&struct{}{}) != io.EOF || (body.Mode != "practice" && body.Mode != "versus") {
			http.Error(w, "choose practice or versus", 400)
			return
		}
		mode = body.Mode
	}
	seat, err := s.enter(id, token, mode)
	if err != nil {
		status := statusFor(err)
		if status == 500 {
			log.Print(err)
			http.Error(w, "unable to save duel", status)
		} else {
			http.Error(w, err.Error(), status)
		}
		return
	}
	s.notify(id)
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]int{"seat": seat})
}

type clientFrame struct {
	Type     string   `json:"type"`
	Token    string   `json:"token"`
	ID       string   `json:"id"`
	Question *int     `json:"question"`
	Answer   *float64 `json:"answer"`
}
type problem struct {
	Type    string `json:"type"`
	ID      string `json:"id"`
	Message string `json:"message"`
}

var upgrader = websocket.Upgrader{HandshakeTimeout: 5 * time.Second}

func writeFrame(ws *websocket.Conn, value any) error {
	ws.SetWriteDeadline(time.Now().Add(5 * time.Second))
	return ws.WriteJSON(value)
}

func (s *service) socket(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !roomID.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	ws, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	defer ws.Close()
	ws.SetReadLimit(2048)
	ws.SetReadDeadline(time.Now().Add(5 * time.Second))
	var auth clientFrame
	if ws.ReadJSON(&auth) != nil || auth.Type != "resume" || !roomID.MatchString(auth.Token) {
		ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(1008, "invalid credential"), time.Now().Add(time.Second))
		return
	}

	dirty, unsub := s.subscribe(id)
	defer unsub()
	state, changed, err := s.access(id, auth.Token, nil)
	if err != nil {
		code := 1008
		reason := "duel or credential unavailable"
		if statusFor(err) == 500 {
			code = 1011
			reason = "storage unavailable"
			log.Print(err)
		}
		ws.WriteControl(websocket.CloseMessage, websocket.FormatCloseMessage(code, reason), time.Now().Add(time.Second))
		return
	}
	if changed {
		s.notify(id)
	}
	issues := make(chan problem)
	disconnected := make(chan struct{})
	stop := make(chan struct{})
	defer close(stop)
	ws.SetReadDeadline(time.Now().Add(55 * time.Second))
	ws.SetPongHandler(func(string) error { return ws.SetReadDeadline(time.Now().Add(55 * time.Second)) })
	go func() {
		defer close(disconnected)
		for {
			var req clientFrame
			if ws.ReadJSON(&req) != nil {
				return
			}
			var changed bool
			inputErr := errAttempt
			if req.Type == "answer" && req.Question != nil && req.Answer != nil {
				_, changed, inputErr = s.access(id, auth.Token, &submission{req.ID, *req.Question, *req.Answer})
			}
			if changed {
				s.notify(id)
			}
			if inputErr != nil {
				if statusFor(inputErr) == 500 {
					log.Print(inputErr)
					return
				}
				select {
				case issues <- problem{"error", req.ID, inputErr.Error()}:
				case <-stop:
					return
				}
			} else if !changed {
				signal(dirty)
			} // acknowledge an already-persisted retry
		}
	}()

	ping := time.NewTicker(20 * time.Second)
	defer ping.Stop()
	var alarm *time.Timer
	defer func() {
		if alarm != nil {
			alarm.Stop()
		}
	}()
	for {
		if writeFrame(ws, struct {
			Type  string   `json:"type"`
			State snapshot `json:"state"`
		}{"state", state}) != nil {
			return
		}
		var wake <-chan time.Time
		if next := state.nextWake(state.Now); next != 0 {
			alarm = time.NewTimer(time.Duration(max(int64(0), next-s.now())) * time.Millisecond)
			wake = alarm.C
		}
	wait:
		for {
			select {
			case <-dirty:
				break wait
			case <-wake:
				break wait
			case <-disconnected:
				return
			case p := <-issues:
				if writeFrame(ws, p) != nil {
					return
				}
			case <-ping.C:
				if ws.WriteControl(websocket.PingMessage, nil, time.Now().Add(3*time.Second)) != nil {
					return
				}
			}
		}
		if alarm != nil {
			alarm.Stop()
			alarm = nil
		}
		state, changed, err = s.access(id, auth.Token, nil)
		if err != nil {
			log.Print(err)
			return
		}
		if changed {
			s.notify(id)
		}
	}
}
