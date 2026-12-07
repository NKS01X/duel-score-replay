package servertest

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
)

const roomPath = "/api/rooms/3ca8f606-57da-41a3-8984-2c998553b614"
const host = "3776052e-214e-478c-b32b-86f537b6138f"
const guest = "96c2faca-61d9-4668-b4a1-54e6d70dfd58"

var client = &http.Client{Timeout: 3 * time.Second}

// Each process serves a private temporary directory. The marker verifies that
// the actual child has bound the port before a test sends it room requests.
func startServer(t *testing.T, db string) (roomURL string, stop func()) {
	t.Helper()
	binary := os.Getenv("DUEL_TEST_BINARY")
	if binary == "" {
		t.Fatal("run tests/server.sh to build the server under test")
	}
	web := t.TempDir()
	if err := os.WriteFile(filepath.Join(web, "ready"), []byte(web), 0600); err != nil {
		t.Fatal(err)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := listener.Addr().String()
	if err := listener.Close(); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cmd := exec.CommandContext(ctx, binary, "-addr", addr, "-db", db, "-web", web)
	cmd.Stderr = os.Stderr
	cmd.Env = append(os.Environ(), "GORACE=halt_on_error=1")
	if err := cmd.Start(); err != nil {
		cancel()
		t.Fatal(err)
	}
	done := make(chan struct{})
	go func() {
		_ = cmd.Wait()
		close(done)
	}()
	stop = func() {
		if ctx.Err() != nil {
			return
		}
		select {
		case <-done:
			t.Errorf("server exited unexpectedly: %v", cmd.ProcessState)
		default:
		}
		cancel()
		<-done
	}
	t.Cleanup(stop)

	base := "http://" + addr
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		resp, err := client.Get(base + "/ready")
		if err == nil {
			body, readErr := io.ReadAll(resp.Body)
			resp.Body.Close()
			if readErr == nil && resp.StatusCode == 200 && string(body) == web {
				return base + roomPath, stop
			}
		}
		select {
		case <-done:
			t.Fatalf("server exited during startup: %v", cmd.ProcessState)
		case <-time.After(15 * time.Millisecond):
		}
	}
	t.Fatal("server did not become ready")
	return "", nil
}

type reply struct {
	status int
	seat   int
}

func roomRequest(method, url, token, body string) (reply, error) {
	req, err := http.NewRequest(method, url, strings.NewReader(body))
	if err != nil {
		return reply{}, err
	}
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return reply{}, err
	}
	defer resp.Body.Close()
	r := reply{status: resp.StatusCode, seat: -1}
	if r.status == http.StatusOK {
		var payload struct{ Seat *int }
		if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
			return reply{}, err
		}
		if payload.Seat == nil {
			return reply{}, fmt.Errorf("%s %s returned no seat", method, url)
		}
		r.seat = *payload.Seat
	}
	return r, nil
}

func expectReply(t *testing.T, method, url, token, body string, want reply) {
	t.Helper()
	got, err := roomRequest(method, url, token, body)
	if err != nil || got != want {
		t.Fatalf("%s %s: got %+v, error %v; want %+v", method, url, got, err, want)
	}
}

type receipt struct {
	ID                    string
	Seq, Player, Question int
	At, LateBy            int64
	Answer                float64
	Correct               bool
	Reason                string
	Delta                 int
}
type snapshot struct {
	Seat, Question int
	Start          int64
	Phase          string
	Operands       []int
	Score          []int
	Events         []receipt
}
type frame struct {
	Type, ID, Message string
	State             snapshot
}

func connect(t *testing.T, room, token string) *websocket.Conn {
	t.Helper()
	ws, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(room, "http")+"/socket", nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ws.Close() })
	if err := ws.WriteJSON(map[string]string{"type": "resume", "token": token}); err != nil {
		t.Fatal(err)
	}
	return ws
}

func readFrame(t *testing.T, ws *websocket.Conn, deadline time.Time) frame {
	t.Helper()
	if err := ws.SetReadDeadline(deadline); err != nil {
		t.Fatal(err)
	}
	var f frame
	if err := ws.ReadJSON(&f); err != nil {
		t.Fatal(err)
	}
	return f
}

func stateWithEvents(t *testing.T, ws *websocket.Conn, count int) snapshot {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		f := readFrame(t, ws, deadline)
		if f.Type != "state" {
			t.Fatalf("expected state, got %+v", f)
		}
		if len(f.State.Events) > count {
			t.Fatalf("expected %d events, got %+v", count, f.State.Events)
		}
		if len(f.State.Events) == count {
			return f.State
		}
	}
}

// Keep the wire representation independent of the server's Go structs.
func submit(t *testing.T, ws *websocket.Conn, id string, question, answer int) {
	t.Helper()
	if err := ws.WriteJSON(map[string]any{"type": "answer", "id": id, "question": question, "answer": answer}); err != nil {
		t.Fatal(err)
	}
}
