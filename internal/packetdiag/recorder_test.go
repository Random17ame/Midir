package packetdiag

import (
	"bufio"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestRecorderLifecycle(t *testing.T) {
	r := New(t.TempDir())
	called := false
	r.Record("disabled", func() map[string]any { called = true; return nil })
	if called || r.Enabled() { t.Fatal("disabled recorder evaluated payload") }
	if err := r.Start(map[string]any{"filter":"game"}); err != nil {t.Fatal(err)}
	if err := r.Start(nil); err == nil {t.Fatal("duplicate start succeeded")}
	r.Count("filtered_network_packets")
	r.Opcode(0x7926)
	r.Record("frame",func()map[string]any{return map[string]any{"raw_base64":[]byte{1,2,3}}})
	if _,err:=r.OpenLatest();err==nil{t.Fatal("active capture served")}
	r.Stop()
	s:=r.Status()
	if s.Active || s.Counts["frame"]!=1 || s.Opcodes["0x7926"]!=1 || s.Reason!="stopped by user"{t.Fatalf("bad status %+v",s)}
	f,err:=r.OpenLatest();if err!=nil{t.Fatal(err)};defer f.Close()
	scan:=bufio.NewScanner(f)
	var kinds []string
	for scan.Scan(){
		var row struct{Kind string `json:"kind"`;Data map[string]any `json:"data"`}
		if err:=json.Unmarshal(scan.Bytes(),&row);err!=nil{t.Fatal(err)}
		kinds=append(kinds,row.Kind)
		if row.Kind=="frame" && row.Data["raw_base64"]!="AQID"{t.Fatalf("raw bytes changed: %v",row)}
	}
	if err:=scan.Err();err!=nil{t.Fatal(err)}
	if strings.Join(kinds,",")!="start,frame,summary"{t.Fatalf("unexpected records %v",kinds)}
	s.Counts["frame"]=3
	if r.Status().Counts["frame"]!=1{t.Fatal("shared count map")}
	if err:=r.Start(nil);err!=nil{t.Fatal(err)}
	r.Stop()
	if r.Status().File==s.File{t.Fatal("overwrote earlier capture")}
	if _,err:=os.Stat(f.Name());err!=nil{t.Fatal(err)}
}

func TestRecorderLimitAndTimer(t *testing.T){
	r:=New(t.TempDir())
	r.limit=footerReserve+512
	if err:=r.Start(nil);err!=nil{t.Fatal(err)}
	r.Record("large",func()map[string]any{return map[string]any{"raw":strings.Repeat("x",1024)}})
	if r.Enabled() || r.Status().Reason!="size limit" || r.Status().Bytes>r.limit{t.Fatalf("limit not enforced %+v",r.Status())}
	r.limit=MaxBytes
	r.duration=20*time.Millisecond
	if err:=r.Start(nil);err!=nil{t.Fatal(err)}
	deadline:=time.Now().Add(2*time.Second)
	for r.Enabled() && time.Now().Before(deadline){time.Sleep(5*time.Millisecond)}
	if r.Status().Reason!="time limit"{t.Fatalf("timer did not stop capture: %+v",r.Status())}
}

func TestLocalOnlyControlsAndDownload(t *testing.T){
	rec:=New(t.TempDir())
	h:=Wrap(http.NotFoundHandler(),rec,8030,func()(map[string]any,error){return nil,nil})
	req:=func(method,path,peer,host,origin,header string)*httptest.ResponseRecorder{
		r:=httptest.NewRequest(method,"http://"+host+"/api/packet-diagnostics/"+path,nil)
		r.RemoteAddr=peer;r.Host=host
		r.Header.Set("Origin",origin)
		r.Header.Set("X-Midir-Diagnostics",header)
		r.Header.Set("X-Forwarded-For","127.0.0.1")
		w:=httptest.NewRecorder();h.ServeHTTP(w,r);return w
	}
	for _,tt:=range []struct{peer,host,origin,header string}{
		{"192.168.1.20:3456","localhost:8030","","1"},
		{"127.0.0.1:3456","evil.test:8030","","1"},
		{"127.0.0.1:3456","localhost:8030","https://evil.test","1"},
		{"127.0.0.1:3456","localhost:8030","",""},
	}{
		if w:=req("POST","start",tt.peer,tt.host,tt.origin,tt.header);w.Code!=403{t.Fatalf("unauthorized start: %d",w.Code)}
	}
	local:=func(method,path string)*httptest.ResponseRecorder{return req(method,path,"127.0.0.1:3456","localhost:8030","","1")}
	if w:=local("POST","start");w.Code!=200{t.Fatalf("start: %d %s",w.Code,w.Body.String())}
	if w:=local("GET","download");w.Code!=409{t.Fatalf("active download: %d",w.Code)}
	if w:=local("POST","mark");w.Code!=200{t.Fatalf("mark: %d",w.Code)}
	if w:=local("POST","stop");w.Code!=200{t.Fatalf("stop: %d",w.Code)}
	if w:=local("GET","download");w.Code!=200 || !strings.Contains(w.Body.String(),`"kind":"marker"`){t.Fatalf("download: %d %s",w.Code,w.Body.String())}
	if w:=req("GET","download","192.168.1.20:3456","localhost:8030","","");w.Code!=403{t.Fatal("LAN download allowed")}
}
