package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/net/websocket"
)

func dial(t *testing.T, base, id, name string) *websocket.Conn {
	t.Helper()
	ws, err := websocket.Dial(strings.Replace(base, "http", "ws", 1)+"/?peer="+id+"&name="+name, "", "http://localhost/")
	if err != nil {
		t.Fatal(err)
	}
	return ws
}

// next returns the next non-topology frame, or nil after the timeout.
func next(t *testing.T, ws *websocket.Conn, wait time.Duration) map[string]any {
	t.Helper()
	deadline := time.Now().Add(wait)
	for {
		ws.SetReadDeadline(deadline)
		var m map[string]any
		if err := websocket.JSON.Receive(ws, &m); err != nil {
			return nil
		}
		if m["sys"] == nil {
			return m
		}
	}
}

// Frames only travel between declared neighbours: Lan reaches Bao, never Chi directly.
func TestOnlyNeighboursHearEachOther(t *testing.T) {
	h := &hub{peers: map[string]*peer{}, links: parseLinks("Lan-Bao,Bao-Chi")}
	wsSrv := websocket.Server{Handler: h.serveWS, Handshake: func(*websocket.Config, *http.Request) error { return nil }}
	srv := httptest.NewServer(wsSrv)
	defer srv.Close()
	lan, bao, chi := dial(t, srv.URL, "l", "Lan"), dial(t, srv.URL, "b", "Bao"), dial(t, srv.URL, "c", "Chi")
	defer lan.Close()
	defer bao.Close()
	defer chi.Close()
	time.Sleep(100 * time.Millisecond)

	body := json.RawMessage(`{"t":"packet","id":"abcdefghij"}`)
	if err := websocket.JSON.Send(lan, map[string]any{"body": body}); err != nil {
		t.Fatal(err)
	}
	got := next(t, bao, time.Second)
	if got == nil || got["from"] != "l" || got["fromName"] != "Lan" {
		t.Fatalf("Bao should hear Lan's broadcast, got %v", got)
	}
	if m := next(t, chi, 300*time.Millisecond); m != nil {
		t.Fatalf("Chi is out of Lan's range but received %v", m)
	}
	// Addressed frames to a non-neighbour are dropped too.
	_ = websocket.JSON.Send(lan, map[string]any{"to": "c", "body": body})
	if m := next(t, chi, 300*time.Millisecond); m != nil {
		t.Fatalf("addressed frame crossed out of range: %v", m)
	}
	// Bao relays onward to Chi.
	_ = websocket.JSON.Send(bao, map[string]any{"to": "c", "body": body})
	if m := next(t, chi, time.Second); m == nil || m["from"] != "b" {
		t.Fatalf("Chi should hear Bao, got %v", m)
	}
}
