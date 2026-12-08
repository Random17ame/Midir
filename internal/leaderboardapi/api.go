// Package leaderboardapi is the HTTP boundary for the derived index. No scoring is performed here.
package leaderboardapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	db "github.com/Marcentus/Midir/internal/leaderboarddb"
)

const maxBody = 2 << 20 // per-recording upload only
const lease = 15 * time.Minute

// Repository is deliberately narrow, allowing independent HTTP contract tests.
type Repository interface {
	Status(context.Context) (int64, int, error)
	Catalog(context.Context) (db.CatalogSnapshot, error)
	Rank(context.Context, db.Query) (db.Snapshot, error)
	HistoryPage(context.Context, db.Query, int, int) (db.Snapshot, error)
	ReplaceRecording(context.Context, db.Recording, int64) (int64, error)
	DeleteRecording(context.Context, string, int64) (int64, error)
}

// Source is server-owned metadata. Client submissions cannot choose identity,
// date, filesystem path or filename. Missing stable IDs stay missing.
type Source struct {
	SessionID        string  `json:"sessionId"`
	Signature        string  `json:"signature"`
	RecordingStartMs int64   `json:"recordingStartMs"`
	RecordingID      *string `json:"recordingId,omitempty"`
	SessionName      string  `json:"sessionName"`
}
type Sessions interface {
	Inventory(context.Context) ([]Source, error)    // official saved-list order
	Lookup(context.Context, string) (Source, error) // fresh metadata for one saved file
	Absent(context.Context, string) (bool, error)   // true only if verified absent on disk
}

// Guard must return promptly without holding capture locks beyond the check.
// An empty string means allowed; otherwise a human-readable reason.
type Guard func() string

type Workspace interface {
	Repository
	Publish(context.Context, int64, int64, func() bool) (int64, error)
	Close() error
}
type recordingReader interface {
	RecordingSnapshot(context.Context, string, int64) (db.Recording, error)
}
type rangeSnapshot struct {
	token     string
	workspace Workspace
	expires   time.Time
}
type operation struct {
	mode                       string
	workspace                  Workspace
	primaryRevision            int64
	fromMs, throughExclusiveMs *int64
	reusable                   map[string]bool

	token     string
	revision  int64
	expires   time.Time
	pending   map[string]Source
	order     []string
	completed int
}
type API struct {
	mu         sync.Mutex
	repo       Repository
	sessions   Sessions
	guard      Guard
	arcana     map[string]bool
	now        func() time.Time
	op         *operation
	factory    func(context.Context) (Workspace, error)
	historical *rangeSnapshot
}

func New(repo Repository, sessions Sessions, guard Guard, arcanaNames []string) *API {
	a := &API{repo: repo, sessions: sessions, guard: guard, arcana: map[string]bool{}, now: time.Now}
	for _, n := range arcanaNames {
		if n != "" && n != "Mixed" {
			a.arcana[n] = true
		}
	}
	return a
}

// Configure before serving; the running app has not mounted these routes.
func (a *API) EnableWorkspaces(factory func(context.Context) (Workspace, error)) { a.factory = factory }
func (a *API) discardOperation() {
	if a.op != nil && a.op.workspace != nil {
		_ = a.op.workspace.Close()
	}
	a.op = nil
}
func (a *API) discardRange() {
	if a.historical != nil {
		_ = a.historical.workspace.Close()
		a.historical = nil
	}
}
func (a *API) Close() { a.mu.Lock(); defer a.mu.Unlock(); a.discardOperation(); a.discardRange() }
func (a *API) Handler() http.Handler {
	m := http.NewServeMux()
	m.HandleFunc("GET /status", a.status)
	m.HandleFunc("GET /rankings", a.rankings)
	m.HandleFunc("GET /catalog", a.catalog)
	m.HandleFunc("GET /history", a.history)
	m.HandleFunc("POST /updates", a.begin)
	m.HandleFunc("PUT /updates/{operation}/recordings/{sessionID}", a.submit)
	m.HandleFunc("POST /updates/{operation}/finish", a.finish)
	m.HandleFunc("DELETE /updates/{operation}", a.cancel)
	m.HandleFunc("DELETE /ranges/{rangeID}", a.deleteRange)
	return m
}
func reply(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, code, message string) {
	reply(w, status, map[string]string{"code": code, "message": message})
}
func bad(w http.ResponseWriter, message string) { fail(w, 400, "invalid_request", message) }
func storage(w http.ResponseWriter, err error) {
	if errors.Is(err, db.ErrRevision) {
		fail(w, 409, "revision_conflict", "Leaderboard changed; refresh and resume.")
		return
	}
	fail(w, 503, "storage_unavailable", "Leaderboard storage is unavailable; saved sessions are unchanged.")
}
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	media, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if err != nil || media != "application/json" {
		bad(w, "Expected application/json.")
		return false
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxBody)
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		bad(w, "Invalid or oversized JSON request.")
		return false
	}
	if d.Decode(new(any)) != io.EOF {
		bad(w, "Expected exactly one JSON object.")
		return false
	}
	return true
}
func (a *API) expire() {
	if a.op != nil && !a.now().Before(a.op.expires) {
		a.discardOperation()
	}
	if a.historical != nil && !a.now().Before(a.historical.expires) {
		a.discardRange()
	}
}
func (a *API) blocked() string {
	if a.guard == nil {
		return "Live session state is unavailable."
	}
	return a.guard()
}
func (a *API) checkGuard(w http.ResponseWriter) bool {
	if reason := a.blocked(); reason != "" {
		a.discardOperation()
		fail(w, 409, "live_session", reason)
		return false
	}
	return true
}
func (a *API) status(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.expire()
	rev, n, err := a.repo.Status(r.Context())
	if err != nil {
		storage(w, err)
		return
	}
	liveReason := a.blocked()
	reason := liveReason
	if reason == "" && a.op != nil {
		reason = "A leaderboard update is already in progress."
	}
	reply(w, 200, map[string]any{"storageAvailable": true, "recoveryAvailable": false, "schemaVersion": db.SchemaVersion, "scoringVersion": db.ScoringVersion, "revision": rev, "indexedRecordings": n, "updateAllowed": reason == "", "reason": reason, "liveSessionReason": liveReason})
}
func validID(s string) bool {
	return s != "" && len(s) <= 255 && strings.HasSuffix(s, ".ndjson") && !strings.EqualFold(s, "live-session.ndjson") && !strings.ContainsAny(s, "/\\:\x00")
}
func (a *API) scope(w http.ResponseWriter, r *http.Request) (db.Query, bool) {
	v := r.URL.Query()
	q := db.Query{Arcana: v.Get("arcana"), Category: v.Get("category"), PlayerKey: v.Get("playerKey")}
	if (q.Arcana != "Mixed" && !a.arcana[q.Arcana]) || (q.Category != "with-time-shift" && q.Category != "without-time-shift") {
		bad(w, "Unknown Arcana or board.")
		return q, false
	}
	for _, b := range []struct {
		k string
		p **int64
	}{{"fromMs", &q.FromMs}, {"throughExclusiveMs", &q.ThroughExclusiveMs}} {
		if text := v.Get(b.k); text != "" {
			n, e := strconv.ParseInt(text, 10, 64)
			if e != nil || n < 0 || n > 9007199254740991 {
				bad(w, "Invalid date bound.")
				return q, false
			}
			*b.p = &n
		}
	}
	if q.FromMs != nil && q.ThroughExclusiveMs != nil && *q.FromMs >= *q.ThroughExclusiveMs {
		bad(w, "Invalid date range.")
		return q, false
	}
	return q, true
}
func (a *API) rankings(w http.ResponseWriter, r *http.Request) {
	q, ok := a.scope(w, r)
	if !ok {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	repo, scope, ok := a.queryRepository(w, r, q)
	if !ok {
		return
	}
	var rev int64
	results := map[string][]db.Result{}
	for i, n := range []int64{10000, 30000, 60000} {
		q.DurationMs = n
		s, e := repo.Rank(r.Context(), q)
		if e != nil {
			storage(w, e)
			return
		}
		if i > 0 && s.Revision != rev {
			storage(w, db.ErrRevision)
			return
		}
		rev = s.Revision
		results[strconv.FormatInt(n/1000, 10)] = s.Results
	}
	// Date-filtered results represent only persisted index, not a complete range refresh.
	reply(w, 200, map[string]any{"revision": rev, "windows": results, "scope": scope})
}

// Catalog returns only signatures (no winners) for export freshness checks.
// A revision ties the catalog to the displayed ranking snapshot.
func (a *API) catalog(w http.ResponseWriter, r *http.Request) {
	expected, err := strconv.ParseInt(r.URL.Query().Get("revision"), 10, 64)
	if err != nil || expected < 0 {
		bad(w, "Expected catalog revision.")
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	repo, _, ok := a.queryRepository(w, r, db.Query{})
	if !ok {
		return
	}
	cat, err := repo.Catalog(r.Context())
	if err != nil {
		storage(w, err)
		return
	}
	if cat.Revision != expected {
		storage(w, db.ErrRevision)
		return
	}
	if cat.Entries == nil {
		cat.Entries = []db.CatalogEntry{}
	}
	reply(w, 200, cat)
}
func (a *API) history(w http.ResponseWriter, r *http.Request) {
	q, ok := a.scope(w, r)
	if !ok {
		return
	}
	v := r.URL.Query()
	duration, e := strconv.ParseInt(v.Get("durationMs"), 10, 64)
	if e != nil || (duration != 10000 && duration != 30000 && duration != 60000) || strings.TrimSpace(q.PlayerKey) == "" || len(q.PlayerKey) > 512 {
		bad(w, "Invalid duration or character key.")
		return
	}
	q.DurationMs = duration
	limit, offset := 50, 0
	for _, p := range []struct {
		k string
		n *int
	}{{"limit", &limit}, {"offset", &offset}} {
		if text := v.Get(p.k); text != "" {
			n, e := strconv.Atoi(text)
			if e != nil {
				bad(w, "Invalid page.")
				return
			}
			*p.n = n
		}
	}
	if limit < 1 || limit > 100 || offset < 0 || offset > 10000000 {
		bad(w, "Invalid page.")
		return
	}
	var expected *int64
	if text := v.Get("revision"); text != "" {
		n, e := strconv.ParseInt(text, 10, 64)
		if e != nil || n < 0 {
			bad(w, "Invalid revision.")
			return
		}
		expected = &n
	}
	if offset > 0 && expected == nil {
		bad(w, "Continuation requires revision.")
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	repo, scope, ok := a.queryRepository(w, r, q)
	if !ok {
		return
	}
	s, e := repo.HistoryPage(r.Context(), q, limit+1, offset)
	if e != nil {
		storage(w, e)
		return
	}
	if expected != nil && s.Revision != *expected {
		storage(w, db.ErrRevision)
		return
	}
	var next *int
	if len(s.Results) > limit {
		s.Results = s.Results[:limit]
		n := offset + limit
		next = &n
	}
	reply(w, 200, map[string]any{"revision": s.Revision, "results": s.Results, "nextOffset": next, "scope": scope})
}

// A completed range is a separate read-only generation. The opaque token,
// not a client-supplied filename, selects it. No date re-filtering is allowed.
func (a *API) queryRepository(w http.ResponseWriter, r *http.Request, q db.Query) (Repository, string, bool) {
	a.expire()
	token := r.URL.Query().Get("range")
	if token == "" {
		return a.repo, "persisted-index", true
	}
	if q.FromMs != nil || q.ThroughExclusiveMs != nil {
		bad(w, "Range workspace already has fixed dates.")
		return nil, "", false
	}
	if a.historical == nil || a.historical.token != token {
		fail(w, 409, "range_expired", "Historical search expired; search again.")
		return nil, "", false
	}
	a.historical.expires = a.now().Add(lease)
	return a.historical.workspace, "historical-workspace", true
}
func (a *API) deleteRange(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.expire()
	if a.historical == nil || a.historical.token != r.PathValue("rangeID") {
		fail(w, 409, "range_expired", "Historical search expired.")
		return
	}
	a.discardRange()
	reply(w, 200, map[string]bool{"closed": true})
}
func inRange(s Source, from, to *int64) bool {
	if from == nil && to == nil {
		return true
	}
	return s.RecordingStartMs > 0 && (from == nil || s.RecordingStartMs >= *from) && (to == nil || s.RecordingStartMs < *to)
}
func validBounds(from, to *int64) bool {
	for _, b := range []*int64{from, to} {
		if b != nil && (*b < 0 || *b > 9007199254740991) {
			return false
		}
	}
	return from == nil || to == nil || *from < *to
}
func (a *API) begin(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Mode               string   `json:"mode"`
		RescanRange        bool     `json:"rescanRange"`
		RescanRecordings   []string `json:"rescanRecordings"`
		ScoringVersion     int      `json:"scoringVersion"`
		Revision           *int64   `json:"revision"`
		FromMs             *int64   `json:"fromMs"`
		ThroughExclusiveMs *int64   `json:"throughExclusiveMs"`
	}
	if !decode(w, r, &body) {
		return
	}
	if (body.Mode != "update" && body.Mode != "rebuild" && body.Mode != "import" && body.Mode != "range") || (body.Mode != "update" && a.factory == nil) || body.ScoringVersion != db.ScoringVersion || body.Revision == nil || !validBounds(body.FromMs, body.ThroughExclusiveMs) || (body.Mode != "range" && (body.FromMs != nil || body.ThroughExclusiveMs != nil)) || (body.Mode == "range" && body.FromMs == nil && body.ThroughExclusiveMs == nil) || (body.RescanRange && body.Mode != "range") {
		bad(w, "Expected supported v7 operation, revision and valid range bounds.")
		return
	}
	forced := map[string]bool{}
	if len(body.RescanRecordings) > 24 || (len(body.RescanRecordings) > 0 && body.Mode != "update") {
		bad(w, "Invalid targeted rescan scope.")
		return
	}
	for _, id := range body.RescanRecordings {
		if !validID(id) || forced[id] {
			bad(w, "Invalid targeted rescan recording.")
			return
		}
		forced[id] = true
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	a.expire()
	if !a.checkGuard(w) {
		return
	}
	if a.op != nil {
		fail(w, 409, "operation_busy", "Another update is in progress.")
		return
	}
	ctx := r.Context()
	cat, e := a.repo.Catalog(ctx)
	if e != nil {
		storage(w, e)
		return
	}
	if cat.Revision != *body.Revision {
		storage(w, db.ErrRevision)
		return
	}
	if body.Mode == "import" && (cat.Revision != 0 || len(cat.Entries) != 0) {
		fail(w, 409, "import_not_empty", "An authoritative leaderboard already exists.")
		return
	}
	inventory, e := a.sessions.Inventory(ctx)
	if e != nil {
		fail(w, 503, "inventory_unavailable", "Saved recording inventory unavailable.")
		return
	}
	if !a.checkGuard(w) {
		return
	}
	known := map[string]string{}
	for _, entry := range cat.Entries {
		known[entry.SessionID] = entry.Signature
	}
	pending := map[string]Source{}
	reusable := map[string]bool{}
	plan := []Source{}
	seen := map[string]bool{}
	for _, s := range inventory {
		if !validID(s.SessionID) || seen[s.SessionID] || s.Signature == "" {
			fail(w, 503, "invalid_inventory", "Saved recording inventory is inconsistent.")
			return
		}
		seen[s.SessionID] = true
		if inRange(s, body.FromMs, body.ThroughExclusiveMs) && (body.Mode != "update" || known[s.SessionID] != s.Signature || forced[s.SessionID]) {
			if body.Mode == "range" && !body.RescanRange && known[s.SessionID] == s.Signature {
				reusable[s.SessionID] = true
			}
			pending[s.SessionID] = s
			plan = append(plan, s)
		}
	}
	var token [24]byte
	if _, e = rand.Read(token[:]); e != nil {
		storage(w, e)
		return
	}
	order := make([]string, 0, len(plan))
	for _, source := range plan {
		order = append(order, source.SessionID)
	}
	var workspace Workspace
	rev := cat.Revision
	if body.Mode != "update" {
		workspace, e = a.factory(ctx)
		if e != nil {
			storage(w, e)
			return
		}
		rev = 0
		if !a.checkGuard(w) {
			_ = workspace.Close()
			return
		}
	}
	a.op = &operation{mode: body.Mode, workspace: workspace, primaryRevision: cat.Revision, fromMs: body.FromMs, throughExclusiveMs: body.ThroughExclusiveMs, reusable: reusable, order: order, token: hex.EncodeToString(token[:]), revision: rev, expires: a.now().Add(lease), pending: pending}
	reply(w, 201, map[string]any{"operation": a.op.token, "revision": a.op.revision, "recordings": plan, "reusable": reusable, "mode": body.Mode, "expiresAt": a.op.expires})
}
func (a *API) operation(w http.ResponseWriter, r *http.Request) *operation {
	a.expire()
	if a.op == nil || a.op.token != r.PathValue("operation") {
		fail(w, 409, "operation_expired", "Update expired or no longer active.")
		return nil
	}
	return a.op
}
func (a *API) submit(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Revision       *int64      `json:"revision"`
		ScoringVersion int         `json:"scoringVersion"`
		Signature      string      `json:"signature"`
		Records        []db.Record `json:"records"`
		Reuse          bool        `json:"reuse"`
	}
	if !decode(w, r, &body) {
		return
	}
	id := r.PathValue("sessionID")
	if !validID(id) || body.Revision == nil || body.ScoringVersion != db.ScoringVersion || (body.Records == nil && !body.Reuse) || (body.Records != nil && body.Reuse) {
		bad(w, "Invalid recording submission.")
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	op := a.operation(w, r)
	if op == nil || !a.checkGuard(w) {
		return
	}
	if *body.Revision != op.revision {
		storage(w, db.ErrRevision)
		return
	}
	planned, ok := op.pending[id]
	if !ok || planned.Signature != body.Signature {
		fail(w, 409, "signature_conflict", "Recording was not planned or signature changed.")
		return
	}
	if op.mode != "import" && (len(op.order) == 0 || op.order[0] != id) {
		fail(w, 409, "recording_order", "Submit recordings in the planned order to preserve tie-breaking.")
		return
	}
	ctx := r.Context()
	current, e := a.sessions.Lookup(ctx, id)
	if e != nil || current.SessionID != id || current.Signature != planned.Signature || current.RecordingStartMs != planned.RecordingStartMs {
		fail(w, 409, "signature_conflict", "Saved recording changed; start a fresh update.")
		return
	}
	if body.Reuse {
		reader, ok := a.repo.(recordingReader)
		if !ok || op.mode != "range" || !op.reusable[id] {
			bad(w, "No reusable recording for this range.")
			return
		}
		if !a.checkGuard(w) {
			return
		}
		saved, e := reader.RecordingSnapshot(ctx, id, op.primaryRevision)
		if e != nil {
			storage(w, e)
			return
		}
		if saved.Signature != current.Signature || saved.RecordingStartMs != current.RecordingStartMs {
			fail(w, 409, "signature_conflict", "Indexed recording changed.")
			return
		}
		body.Records = saved.Records
	}
	for i := range body.Records {
		b := &body.Records[i]
		if b.SessionID != id || !a.arcana[b.ArcanaName] || len(b.PlayerName) > 512 || len(b.PlayerKey) > 512 || (b.PlayerID != nil && len(*b.PlayerID) > 128) {
			bad(w, "Invalid record identity or Arcana.")
			return
		}
		b.SessionName = current.SessionName
	}
	record := db.Recording{SessionID: id, Signature: current.Signature, RecordingStartMs: current.RecordingStartMs, RecordingID: current.RecordingID, SessionName: current.SessionName, Records: body.Records}
	if e = db.ValidateRecording(record); e != nil {
		bad(w, e.Error())
		return
	}
	if !a.checkGuard(w) {
		return
	}
	repo := a.repo
	if op.workspace != nil {
		repo = op.workspace
	}
	rev, e := repo.ReplaceRecording(ctx, record, op.revision)
	if e != nil {
		storage(w, e)
		return
	}
	op.revision = rev
	delete(op.pending, id)
	if op.mode != "import" {
		op.order = op.order[1:]
	}
	op.completed++
	op.expires = a.now().Add(lease)
	reply(w, 200, map[string]any{"revision": rev, "remaining": len(op.pending), "completed": op.completed})
}
func (a *API) finish(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Revision *int64 `json:"revision"`
	}
	if !decode(w, r, &body) {
		return
	}
	if body.Revision == nil {
		bad(w, "Expected revision.")
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	op := a.operation(w, r)
	if op == nil || !a.checkGuard(w) {
		return
	}
	if *body.Revision != op.revision {
		storage(w, db.ErrRevision)
		return
	}
	ctx := r.Context()
	if op.workspace != nil {
		a.finishWorkspace(w, r, op)
		return
	}
	cat, e := a.repo.Catalog(ctx)
	if e != nil {
		storage(w, e)
		return
	}
	if cat.Revision != op.revision {
		storage(w, db.ErrRevision)
		return
	}
	// Only prune verified missing filenames. An unreadable file is not a deletion.
	removed := 0
	for _, entry := range cat.Entries {
		if !a.checkGuard(w) {
			return
		}
		absent, e := a.sessions.Absent(ctx, entry.SessionID)
		if e != nil {
			fail(w, 503, "inventory_unavailable", "Could not verify saved recording presence.")
			return
		}
		if !absent {
			continue
		}
		if !a.checkGuard(w) {
			return
		}
		rev, e := a.repo.DeleteRecording(ctx, entry.SessionID, op.revision)
		if e != nil {
			storage(w, e)
			return
		}
		op.revision = rev
		removed++
	}
	// A fresh inventory also detects files added or changed during the operation.
	inventory, e := a.sessions.Inventory(ctx)
	if e != nil {
		fail(w, 503, "inventory_unavailable", "Could not verify completed update.")
		return
	}
	cat, e = a.repo.Catalog(ctx)
	if e != nil {
		storage(w, e)
		return
	}
	if cat.Revision != op.revision {
		storage(w, db.ErrRevision)
		return
	}
	indexed := map[string]string{}
	for _, v := range cat.Entries {
		indexed[v.SessionID] = v.Signature
	}
	remaining := 0
	seen := map[string]bool{}
	for _, s := range inventory {
		seen[s.SessionID] = true
		if indexed[s.SessionID] != s.Signature {
			remaining++
		}
	}
	for id := range indexed {
		if !seen[id] {
			remaining++
		}
	}
	a.op = nil
	reply(w, 200, map[string]any{"revision": op.revision, "completed": op.completed, "removed": removed, "remaining": remaining, "complete": remaining == 0})
}
func (a *API) cancel(w http.ResponseWriter, r *http.Request) {
	a.mu.Lock()
	defer a.mu.Unlock()
	op := a.operation(w, r)
	if op == nil {
		return
	}
	a.discardOperation()
	reply(w, 200, map[string]any{"revision": op.revision, "completed": op.completed})
}

// Finish only a complete, currently matching workspace. No partial results
// become a primary generation or exportable historical search.
func (a *API) finishWorkspace(w http.ResponseWriter, r *http.Request, op *operation) {
	ctx := r.Context()
	if len(op.pending) != 0 {
		fail(w, 409, "incomplete_workspace", "Finish all planned recordings first.")
		return
	}
	inventory, e := a.sessions.Inventory(ctx)
	if e != nil {
		fail(w, 503, "inventory_unavailable", "Could not verify completed workspace.")
		return
	}
	if !a.checkGuard(w) {
		return
	}
	cat, e := op.workspace.Catalog(ctx)
	if e != nil {
		storage(w, e)
		return
	}
	if cat.Revision != op.revision {
		storage(w, db.ErrRevision)
		return
	}
	known := map[string]string{}
	for _, v := range cat.Entries {
		known[v.SessionID] = v.Signature
	}
	seen := map[string]bool{}
	remaining := 0
	for _, s := range inventory {
		if !validID(s.SessionID) || seen[s.SessionID] || s.Signature == "" {
			fail(w, 503, "invalid_inventory", "Saved recording inventory is inconsistent.")
			return
		}
		seen[s.SessionID] = true
		if !inRange(s, op.fromMs, op.throughExclusiveMs) {
			continue
		}
		if known[s.SessionID] != s.Signature {
			remaining++
		}
		delete(known, s.SessionID)
	}
	remaining += len(known)
	if remaining != 0 {
		a.discardOperation()
		reply(w, 200, map[string]any{"complete": false, "remaining": remaining, "revision": op.primaryRevision})
		return
	}
	if !a.checkGuard(w) {
		return
	}
	if op.mode == "range" {
		a.discardRange()
		a.historical = &rangeSnapshot{token: op.token, workspace: op.workspace, expires: a.now().Add(lease)}
		a.op = nil
		reply(w, 200, map[string]any{"complete": true, "remaining": 0, "revision": op.revision, "range": op.token})
		return
	}
	rev, e := op.workspace.Publish(ctx, op.primaryRevision, op.revision, func() bool { return a.blocked() == "" })
	if errors.Is(e, db.ErrPublicationInterrupted) {
		a.discardOperation()
		fail(w, 409, "live_session", "Live session changed; save or clear before updating leaderboards.")
		return
	}
	if e != nil {
		storage(w, e)
		return
	}
	a.discardOperation()
	reply(w, 200, map[string]any{"complete": true, "remaining": 0, "revision": rev, "completed": op.completed})
}
