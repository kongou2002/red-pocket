// meshsim: SIMULATED RADIO for emulator demos. This is NOT Bluetooth or Nearby. It is a WebSocket hub on the host
// that only forwards frames between phones you declare as neighbours, so multi-hop relaying can be filmed with
// emulators whose internet is really off (airplane mode). Phones reach it through `adb reverse tcp:8791 tcp:8791`.
//
//	meshsim -links "Lan-Bao,Bao-Chi"   # line topology by peer name
//	meshsim                            # everyone hears everyone
//
// Status page: http://localhost:8791/   Change topology live: http://localhost:8791/links?set=Lan-Chi
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"golang.org/x/net/websocket"
)

type peer struct {
	id, name string
	ws       *websocket.Conn
	wmu      sync.Mutex
}

func (p *peer) send(v any) {
	p.wmu.Lock()
	defer p.wmu.Unlock()
	_ = websocket.JSON.Send(p.ws, v)
}

type hub struct {
	mu    sync.Mutex
	peers map[string]*peer
	links [][2]string
	log   []string
}

func parseLinks(spec string) [][2]string {
	var out [][2]string
	for _, s := range strings.Split(spec, ",") {
		a, b, ok := strings.Cut(strings.TrimSpace(s), "-")
		if ok {
			out = append(out, [2]string{strings.ToLower(strings.TrimSpace(a)), strings.ToLower(strings.TrimSpace(b))})
		}
	}
	return out
}

func (h *hub) linked(a, b *peer) bool {
	if a.id == b.id {
		return false
	}
	if len(h.links) == 0 {
		return true
	}
	x, y := strings.ToLower(a.name), strings.ToLower(b.name)
	for _, l := range h.links {
		if (l[0] == x && l[1] == y) || (l[0] == y && l[1] == x) {
			return true
		}
	}
	return false
}

type nb struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// neighbours must be called with h.mu held.
func (h *hub) neighbours(me *peer) []nb {
	out := []nb{}
	for _, p := range h.peers {
		if h.linked(me, p) {
			out = append(out, nb{p.id, p.name})
		}
	}
	return out
}

func (h *hub) broadcastTopology() {
	h.mu.Lock()
	type msg struct {
		p *peer
		v any
	}
	var msgs []msg
	for _, p := range h.peers {
		msgs = append(msgs, msg{p, map[string]any{"sys": "neighbours", "peers": h.neighbours(p)}})
	}
	h.mu.Unlock()
	for _, m := range msgs {
		m.p.send(m.v)
	}
}

func (h *hub) note(format string, a ...any) {
	line := time.Now().UTC().Format("15:04:05") + " " + fmt.Sprintf(format, a...)
	h.mu.Lock()
	h.log = append([]string{line}, h.log...)
	if len(h.log) > 200 {
		h.log = h.log[:200]
	}
	h.mu.Unlock()
	log.Print(line)
}

func (h *hub) serveWS(ws *websocket.Conn) {
	q := ws.Request().URL.Query()
	id := q.Get("peer")
	if id == "" {
		ws.Close()
		return
	}
	name := q.Get("name")
	if name == "" {
		name = id
	}
	me := &peer{id: id, name: name, ws: ws}
	h.mu.Lock()
	if old := h.peers[id]; old != nil {
		old.ws.Close()
	}
	h.peers[id] = me
	h.mu.Unlock()
	h.note("%s joined", name)
	h.broadcastTopology()
	defer func() {
		h.mu.Lock()
		cur := h.peers[id] == me
		if cur {
			delete(h.peers, id)
		}
		h.mu.Unlock()
		if cur {
			h.note("%s left", name)
			h.broadcastTopology()
		}
	}()
	for {
		var frame struct {
			To   string          `json:"to"`
			Body json.RawMessage `json:"body"`
		}
		if err := websocket.JSON.Receive(ws, &frame); err != nil {
			if err.Error() == "EOF" || strings.Contains(err.Error(), "closed") {
				return
			}
			continue // not JSON: ignore the frame
		}
		var meta struct {
			T  string `json:"t"`
			ID any    `json:"id"`
		}
		_ = json.Unmarshal(frame.Body, &meta)
		h.mu.Lock()
		var targets []*peer
		if frame.To != "" {
			if p := h.peers[frame.To]; p != nil && h.linked(me, p) { // out of "radio range" otherwise
				targets = append(targets, p)
			}
		} else {
			for _, p := range h.peers {
				if h.linked(me, p) {
					targets = append(targets, p)
				}
			}
		}
		h.mu.Unlock()
		for _, p := range targets {
			p.send(map[string]any{"from": id, "fromName": name, "body": frame.Body})
			short := ""
			if s, ok := meta.ID.(string); ok {
				short = " " + s[:min(8, len(s))]
			}
			h.note("%s -> %s: %s%s", name, p.name, meta.T, short)
		}
	}
}

func (h *hub) status(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/links") && r.URL.Query().Has("set") {
		spec := r.URL.Query().Get("set")
		h.mu.Lock()
		h.links = parseLinks(spec)
		h.mu.Unlock()
		h.broadcastTopology()
		if spec == "" {
			spec = "everyone"
		}
		h.note("topology set to %q", spec)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	topo := "everyone hears everyone"
	if len(h.links) > 0 {
		var parts []string
		for _, l := range h.links {
			parts = append(parts, l[0]+" <-> "+l[1])
		}
		topo = strings.Join(parts, ", ")
	}
	var names []string
	for _, p := range h.peers {
		names = append(names, p.name)
	}
	w.Header().Set("content-type", "text/plain; charset=utf-8")
	fmt.Fprintf(w, "RED POCKET SIMULATED RADIO (not real Bluetooth/Nearby)\nTopology: %s\nPeers: %s\n\n%s\n", topo, strings.Join(names, ", "), strings.Join(h.log, "\n"))
}

func main() {
	linksFlag := flag.String("links", os.Getenv("MESH_LINKS"), `neighbour pairs by peer name, e.g. "Lan-Bao,Bao-Chi" (empty: everyone)`)
	port := flag.String("port", envOr("MESH_PORT", "8791"), "listen port")
	flag.Parse()
	h := &hub{peers: map[string]*peer{}, links: parseLinks(*linksFlag)}
	// Phones send no Origin header, so accept any handshake. This hub is for local demos only.
	wsSrv := websocket.Server{Handler: h.serveWS, Handshake: func(*websocket.Config, *http.Request) error { return nil }}
	http.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
			wsSrv.ServeHTTP(w, r)
			return
		}
		h.status(w, r)
	})
	log.Printf("Simulated radio hub on ws://localhost:%s (status: http://localhost:%s/)", *port, *port)
	log.Fatal(http.ListenAndServe(":"+*port, nil))
}

func envOr(k, d string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return d
}
