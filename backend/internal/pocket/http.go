package pocket

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"html/template"
	"net/http"
	"regexp"
	"strings"

	"redpocket/backend/internal/relay"
)

//go:embed landing.html
var landingHTML string

var landing = template.Must(template.New("p").Funcs(template.FuncMap{"initial": func(s string) string {
	for _, r := range s {
		return strings.ToUpper(string(r))
	}
	return "?"
}}).Parse(landingHTML))

var idRe = regexp.MustCompile(`^[1-9A-HJ-NP-Za-km-z]{32,44}$`)

func sha256Hex(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:])
}

func write(w http.ResponseWriter, status int, body any) {
	w.Header().Set("content-type", "application/json")
	w.Header().Set("cache-control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func fail(w http.ResponseWriter, err error) {
	var e Err
	if errors.As(err, &e) {
		write(w, e.Status, map[string]string{"error": e.Msg})
		return
	}
	write(w, http.StatusInternalServerError, map[string]string{"error": "internal error"})
}

func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	r.Body = http.MaxBytesReader(w, r.Body, 16<<10)
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		write(w, http.StatusBadRequest, map[string]string{"error": "bad json"})
		return false
	}
	return true
}

func pocketID(w http.ResponseWriter, r *http.Request) (string, bool) {
	id := r.PathValue("id")
	if !idRe.MatchString(id) {
		write(w, http.StatusBadRequest, map[string]string{"error": "bad pocket id"})
		return "", false
	}
	return id, true
}

// Routes mounts the invite-link API and the landing page.
//
//	POST /api/pocket                      host registers (signed by the pocket key)
//	GET  /api/pocket/{id}                 public view: host name, value, slots left (no claimant names or wallets)
//	POST /api/pocket/{id}/claim           joiner asks for a slot (rate-limited per device and IP)
//	GET  /api/pocket/{id}/claim/{wallet}  joiner polls: queued | paid (+ signature) | refused
//	POST /api/pocket/{id}/host            host polls queued claims and reports payouts (signed)
//	GET  /p/{id}                          landing page for people without the app
func Routes(mux *http.ServeMux, s *Store) {
	mux.HandleFunc("POST /api/pocket", func(w http.ResponseWriter, r *http.Request) {
		var q RegisterReq
		if !decode(w, r, &q) {
			return
		}
		if !idRe.MatchString(q.ID) {
			write(w, http.StatusBadRequest, map[string]string{"error": "bad pocket id"})
			return
		}
		p, err := s.Register(relay.ClientIP(r), q)
		if err != nil {
			fail(w, err)
			return
		}
		write(w, http.StatusOK, p)
	})
	mux.HandleFunc("GET /api/pocket/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, ok := pocketID(w, r)
		if !ok {
			return
		}
		p, err := s.Get(id)
		if err != nil {
			fail(w, err)
			return
		}
		write(w, http.StatusOK, p)
	})
	mux.HandleFunc("POST /api/pocket/{id}/claim", func(w http.ResponseWriter, r *http.Request) {
		id, ok := pocketID(w, r)
		if !ok {
			return
		}
		var q ClaimReq
		if !decode(w, r, &q) {
			return
		}
		if q.Device == "" {
			q.Device = r.Header.Get("X-Device")
		}
		c, err := s.Claim(relay.ClientIP(r), id, q)
		if err != nil {
			fail(w, err)
			return
		}
		write(w, http.StatusOK, c)
	})
	mux.HandleFunc("GET /api/pocket/{id}/claim/{wallet}", func(w http.ResponseWriter, r *http.Request) {
		id, ok := pocketID(w, r)
		if !ok {
			return
		}
		c, err := s.ClaimStatus(id, r.PathValue("wallet"))
		if err != nil {
			fail(w, err)
			return
		}
		write(w, http.StatusOK, c)
	})
	mux.HandleFunc("POST /api/pocket/{id}/host", func(w http.ResponseWriter, r *http.Request) {
		id, ok := pocketID(w, r)
		if !ok {
			return
		}
		var q HostReq
		if !decode(w, r, &q) {
			return
		}
		resp, err := s.Host(id, q)
		if err != nil {
			fail(w, err)
			return
		}
		write(w, http.StatusOK, resp)
	})
	mux.HandleFunc("GET /p/{id}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if !idRe.MatchString(id) {
			http.NotFound(w, r)
			return
		}
		var pub *Public
		if p, err := s.Get(id); err == nil {
			pub = p
		}
		w.Header().Set("content-type", "text/html; charset=utf-8")
		w.Header().Set("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'")
		_ = landing.Execute(w, map[string]any{"ID": id, "P": pub})
	})
}
