package leaderboardapi

import (
	"net/http"
	"strings"
)

// AccessPolicy allows explicitly configured Host authorities, including ports.
// The existing app serves LAN clients without authentication; this policy adds
// a same-origin browser boundary, NOT authentication or internet-safe exposure.
// Callers must choose trusted authorities from server configuration, never Host.
func AccessPolicy(next http.Handler, scheme string, authorities []string) http.Handler {
	allowed := map[string]bool{}
	for _, host := range authorities {
		if host != "" {
			allowed[strings.ToLower(host)] = true
		}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		host := strings.ToLower(r.Host)
		if (scheme != "http" && scheme != "https") || !allowed[host] {
			fail(w, 403, "host_denied", "Leaderboard host is not allowed.")
			return
		}
		origins := r.Header.Values("Origin")
		origin := ""
		if len(origins) == 1 {
			origin = origins[0]
		}
		if len(origins) > 1 || (len(origins) == 1 && !strings.EqualFold(origin, scheme+"://"+host)) {
			fail(w, 403, "origin_denied", "Leaderboard requests must use the same origin.")
			return
		}
		if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
			fail(w, 403, "origin_denied", "Cross-origin leaderboard request denied.")
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead && origin == "" {
			fail(w, 403, "origin_required", "Leaderboard mutations require an explicit same-origin request.")
			return
		}
		next.ServeHTTP(w, r)
	})
}
