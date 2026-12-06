package main

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

func TestTwoSocketsResumeSameReplayAfterBuzzer(t *testing.T) {
	const id = "98ef849c-fecd-42bb-be48-64744ced776a"
	const host = "ffffffff-aaaa-4aaa-bbbb-000000000000"
	const guest = "ffffffff-aaaa-4aaa-bbbb-111111111111"
	var now atomic.Int64
	now.Store(start)
	s, err := openStore(filepath.Join(t.TempDir(), "duels.db"), now.Load)
	if err != nil {
		t.Fatal(err)
	}
	defer s.db.Close()
	api := service{store: s, watchers: make(map[string]map[chan struct{}]bool)}
	server := httptest.NewServer(api.routes(t.TempDir()))
	defer server.Close()
	url := server.URL + "/api/rooms/" + id
	enter := func(method, path, token, body string, want int) {
		t.Helper()
		req, err := http.NewRequest(method, url+path, strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Authorization", "Bearer "+token)
		resp, err := server.Client().Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer resp.Body.Close()
		if resp.StatusCode != want {
			t.Fatalf("enter status %d, want %d", resp.StatusCode, want)
		}
	}
	connect := func(token string) *websocket.Conn {
		t.Helper()
		ws, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(url, "http")+"/socket", nil)
		if err != nil {
			t.Fatal(err)
		}
		if err := ws.WriteJSON(map[string]string{"type": "resume", "token": token}); err != nil {
			t.Fatal(err)
		}
		return ws
	}
	type view struct {
		Seat   int
		Phase  string
		Events []event
		Score  [2]int
	}
	read := func(ws *websocket.Conn, phase string, n int) view {
		t.Helper()
		ws.SetReadDeadline(time.Now().Add(3 * time.Second))
		for {
			var body struct {
				Type  string
				State view
			}
			if err := ws.ReadJSON(&body); err != nil {
				t.Fatal(err)
			}
			if body.Type == "state" && body.State.Phase == phase && len(body.State.Events) == n {
				return body.State
			}
		}
	}
	enter("PUT", "", host, `{"mode":"versus"}`, 200)
	h := connect(host)
	read(h, "waiting", 0)
	enter("POST", "/join", guest, "", 200)
	g := connect(guest)
	defer g.Close()
	read(h, "playing", 0)
	read(g, "playing", 0)
	now.Store(start + 58_000)
	h.Close()
	now.Store(start + 59_000)
	answer := map[string]any{"type": "answer", "id": "winner", "question": 0, "answer": 116, "at": 1, "player": 0}
	if err := g.WriteJSON(answer); err != nil {
		t.Fatal(err)
	}
	v := read(g, "playing", 1)
	if v.Events[0].At != 59_000 || v.Events[0].Player != 1 {
		t.Fatal("untrusted receipt", v)
	}
	now.Store(start + 61_000)
	h = connect(host)
	defer h.Close()
	final := read(h, "finished", 1)
	if err := g.WriteJSON(answer); err != nil {
		t.Fatal(err)
	}
	other := read(g, "finished", 1)
	if final.Seat != 0 || other.Seat != 1 || final.Score != [2]int{0, 1} || other.Score != final.Score || !reflect.DeepEqual(final.Events, other.Events) {
		t.Fatal(final, other)
	}
}
