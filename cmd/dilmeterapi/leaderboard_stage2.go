package main

// SQLite adapter. The capture guard is cooperative and never holds capture locks across storage operations.

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strconv"

	"github.com/Marcentus/Midir/internal/databaselayout"
	"github.com/Marcentus/Midir/internal/leaderboardapi"
	"github.com/go-chi/chi/v5"
)

func leaderboardUpdateReason(pub *eventPublisher, sm *SessionManager) string {
	if pub == nil || pub.aggregator == nil || sm == nil {
		return "Live session state is unavailable."
	}
	// Try-lock in existing save lock order, never wait behind packet processing.
	// No capture lock survives this lightweight check.
	if !sm.mu.TryRLock() {
		return "Wait for the live session operation to finish."
	}
	defer sm.mu.RUnlock()
	if sm.currentSession == nil || sm.currentSession.ID != liveSessionFilename {
		return "Wait for the live session to be ready."
	}
	a := pub.aggregator
	if !a.mu.TryRLock() {
		return "Wait for the live session operation to finish."
	}
	defer a.mu.RUnlock()
	if a.encounterStartTime != 0 || a.combatRecordingActiveLocked() {
		return "Save or clear the current live session before updating leaderboards."
	}
	return ""
}

// The caller owns the lifecycle. Only explicit local interface authorities are accepted.
func newLeaderboardHandler(pub *eventPublisher, sm *SessionManager, dataDirectory string, allowedAuthorities []string) (*leaderboardapi.Lifecycle, http.Handler, error) {
	if sm == nil {
		return nil, nil, errors.New("session manager unavailable")
	}
	raw, err := staticData.ReadFile("static_data/talents.json")
	if err != nil {
		return nil, nil, err
	}
	var registry struct {
		Arcanas map[string]ArcanaInfo `json:"arcanas"`
	}
	if err = json.Unmarshal(raw, &registry); err != nil {
		return nil, nil, err
	}
	names := []string{}
	for _, arcana := range registry.Arcanas {
		names = append(names, arcana.Name)
	}
	directory, err := databaselayout.Resolve(dataDirectory, databaselayout.Leaderboards)
	if err != nil {
		return nil, nil, err
	}
	lifecycle, err := leaderboardapi.NewLifecycle(directory, leaderboardapi.FileSessions{Directory: sm.logDirectory}, func() string { return leaderboardUpdateReason(pub, sm) }, names)
	if err != nil {
		return nil, nil, err
	}
	handler := leaderboardapi.AccessPolicy(http.StripPrefix("/api/leaderboards", lifecycle), "http", allowedAuthorities)
	return lifecycle, handler, nil
}

// Enumerate addresses assigned to this machine, not addresses supplied by HTTP clients.
// Localhost and loopback remain usable even if interface enumeration fails.
func leaderboardAuthorities(listenPort int) []string {
	p := strconv.Itoa(listenPort)
	names := []string{"localhost", "127.0.0.1", "::1"}
	if addresses, err := net.InterfaceAddrs(); err == nil {
		for _, address := range addresses {
			ip, _, err := net.ParseCIDR(address.String())
			if err == nil && !ip.IsUnspecified() && !ip.IsMulticast() && !ip.IsLinkLocalUnicast() {
				names = append(names, ip.String())
			}
		}
	}
	authorities := make([]string, 0, len(names))
	for _, name := range names {
		authorities = append(authorities, net.JoinHostPort(name, p))
	}
	return authorities
}

// Mount the same production path used by startWebServer, with failure isolation.
func mountLeaderboardRoutes(router chi.Router, pub *eventPublisher, sm *SessionManager, directory string, authorities []string) *leaderboardapi.Lifecycle {
	lifecycle, handler, err := newLeaderboardHandler(pub, sm, directory, authorities)
	if err != nil {
		logger.Printf("Leaderboard API unavailable: %v", err)
		router.Mount("/api/leaderboards", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			w.WriteHeader(http.StatusServiceUnavailable)
			_, _ = w.Write([]byte(`{"code":"storage_unavailable","message":"Leaderboard storage is unavailable."}`))
		}))
		return nil
	}
	router.Mount("/api/leaderboards", handler)
	return lifecycle
}
