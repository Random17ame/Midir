package leaderboardapi

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestAccessPolicy(t *testing.T) {
	h := AccessPolicy(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }), "http", []string{"127.0.0.1:8080", "192.168.1.9:8080"})
	for _, c := range []struct {
		method, host, origin, site string
		want                       int
	}{
		{"GET", "127.0.0.1:8080", "", "", 204}, {"POST", "192.168.1.9:8080", "http://192.168.1.9:8080", "same-origin", 204}, {"POST", "127.0.0.1:8080", "", "", 403}, {"GET", "attacker.example:8080", "", "", 403}, {"GET", "127.0.0.1:8080", "http://attacker.example", "cross-site", 403}, {"POST", "127.0.0.1:8080", "null", "", 403}, {"POST", "127.0.0.1:8080", "http://192.168.1.9:8080", "same-site", 403}, {"GET", "127.0.0.1:8080", "", "cross-site", 403},
	} {
		r := httptest.NewRequest(c.method, "http://"+c.host+"/status", nil)
		if c.origin != "" {
			r.Header.Set("Origin", c.origin)
		}
		if c.site != "" {
			r.Header.Set("Sec-Fetch-Site", c.site)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != c.want {
			t.Fatal(c, w.Code, w.Body.String())
		}
	}
}
