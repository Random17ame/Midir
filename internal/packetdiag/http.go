package packetdiag

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"path/filepath"
	"strconv"
	"strings"
)

// Wrap must be outside any proxy-address rewriting middleware. Raw capture
// controls and downloads are available only on this machine.
func Wrap(next http.Handler, rec *Recorder, port int, metadata func() (map[string]any,error)) http.Handler {
	const prefix="/api/packet-diagnostics/"
	return http.HandlerFunc(func(w http.ResponseWriter,r *http.Request){
		if !strings.HasPrefix(r.URL.Path,prefix) {next.ServeHTTP(w,r);return}
		w.Header().Set("Cache-Control","no-store")
		w.Header().Set("X-Content-Type-Options","nosniff")
		if !localRequest(r,port) {
			http.Error(w,"Packet diagnostics are available only from the local Midir browser.",http.StatusForbidden);return
		}
		path:=strings.TrimPrefix(r.URL.Path,prefix)
		if r.Method==http.MethodPost && r.Header.Get("X-Midir-Diagnostics")!="1" {
			http.Error(w,"Missing diagnostics request header",http.StatusForbidden);return
		}
		switch {
		case path=="status" && r.Method==http.MethodGet:
		case path=="start" && r.Method==http.MethodPost:
			meta,err:=metadata()
			if err==nil {err=rec.Start(meta)}
			if err!=nil {http.Error(w,err.Error(),http.StatusConflict);return}
		case path=="stop" && r.Method==http.MethodPost:
			rec.Stop()
		case path=="mark" && r.Method==http.MethodPost:
			if !rec.Enabled() { http.Error(w,"No active diagnostic capture",http.StatusConflict);return }
			rec.Record("marker",func()map[string]any{return map[string]any{"label":"controlled attack test"}})
		case path=="download" && r.Method==http.MethodGet:
			f,err:=rec.OpenLatest();if err!=nil{http.Error(w,err.Error(),http.StatusConflict);return};defer f.Close()
			stat,err:=f.Stat();if err!=nil{http.Error(w,err.Error(),http.StatusInternalServerError);return}
			w.Header().Set("Content-Type","application/x-ndjson")
			w.Header().Set("Content-Disposition",fmt.Sprintf("attachment; filename=%q",filepath.Base(f.Name())))
			http.ServeContent(w,r,stat.Name(),stat.ModTime(),f);return
		default:
			http.NotFound(w,r);return
		}
		w.Header().Set("Content-Type","application/json")
		_ = json.NewEncoder(w).Encode(rec.Status())
	})
}
func localRequest(r *http.Request,port int) bool {
	peer,_,err:=net.SplitHostPort(r.RemoteAddr)
	if err!=nil || !net.ParseIP(peer).IsLoopback(){return false}
	host,p,err:=net.SplitHostPort(r.Host)
	if err!=nil || p!=strconv.Itoa(port) || (host!="localhost" && !net.ParseIP(host).IsLoopback()){return false}
	if o:=r.Header.Get("Origin");o!="" && o!="http://"+r.Host{return false}
	if site:=r.Header.Get("Sec-Fetch-Site");site!="" && site!="same-origin" && site!="none"{return false}
	return true
}
