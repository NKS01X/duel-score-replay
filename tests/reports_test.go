package servertest

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func sendReport(t *testing.T, room, token, body string, status int) (reference, note string) {
	t.Helper()
	req, err := http.NewRequest("POST", room+"/reports", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+token)
	response, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	data, err := io.ReadAll(response.Body)
	if err != nil || response.StatusCode != status {
		t.Fatalf("report: HTTP %d, %s, %v", response.StatusCode, data, err)
	}
	if status >= 400 {
		return "", ""
	}
	var saved struct{ Reference, Note string }
	if err := json.Unmarshal(data, &saved); err != nil || saved.Reference == "" {
		t.Fatalf("invalid confirmation %s", data)
	}
	return saved.Reference, saved.Note
}

func TestPrivateReportUsesPersistedReplay(t *testing.T) {
	t.Parallel()
	db := filepath.Join(t.TempDir(), "reports.db")
	room, stop := startServer(t, db)
	expectReply(t, "PUT", room, host, `{"mode":"versus"}`, reply{200, 0})
	expectReply(t, "POST", room+"/join", guest, "", reply{200, 1})
	h := connect(t, room, host)
	g := connect(t, room, guest)
	initial := stateWithEvents(t, h, 0)
	answer := sum(initial.Operands)
	submit(t, h, "leader", 0, answer)
	stateWithEvents(t, g, 1)
	submit(t, g, "runner-up", 0, answer)
	stateWithEvents(t, h, 2)
	const draft = `{"seq":2,"note":"Please check the order."}`
	sendReport(t, room, guest, draft, 409)
	sendReport(t, room, "", draft, 401)
	sendReport(t, room, "d7937cf2-93de-4907-823c-102f1ff32361", draft, 403)
	sendReport(t, room, guest, `{"note":" "}`, 400)
	deadline := time.Now().Add(67 * time.Second)
	for readFrame(t, h, deadline).State.Phase != "finished" {
	}
	sendReport(t, room, guest, `{"seq":3,"note":"unknown receipt"}`, 400)
	ref, _ := sendReport(t, room, guest, draft, 201)
	stop()
	out, err := exec.Command(os.Getenv("DUEL_TEST_BINARY"), "-export-reports", "-db", db).Output()
	if err != nil {
		t.Fatal(err)
	}
	var stored struct {
		Reference, Room, Note   string
		Seat                    int
		Score                   []int
		Receipt, WinningReceipt receipt
	}
	if err := json.Unmarshal(out, &stored); err != nil {
		t.Fatal(err)
	}
	if stored.Reference != ref || stored.Room != strings.TrimPrefix(roomPath, "/api/rooms/") || stored.Seat != 1 || stored.Receipt.Reason != "claimed" || stored.Receipt.Seq != 2 || stored.WinningReceipt.Seq != 1 || stored.Note != "Please check the order." {
		t.Fatalf("wrong ticket evidence: %+v", stored)
	}
	room, _ = startServer(t, db)
	again, note := sendReport(t, room, guest, `{"seq":2,"note":"another submission"}`, 200)
	if again != ref || note != stored.Note {
		t.Fatal("duplicate changed saved report")
	}
	other, _ := sendReport(t, room, host, draft, 201)
	if other == ref {
		t.Fatal("other seat received private report")
	}
}
