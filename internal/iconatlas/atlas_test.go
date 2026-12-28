package iconatlas

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"testing/fstest"
	"time"
)

func nativeRGBA(t *testing.T, b []byte) (image.Rectangle, string) {
	t.Helper()
	img, e := png.Decode(bytes.NewReader(b))
	if e != nil {
		t.Fatal(e)
	}
	r := img.Bounds()
	pix := make([]byte, 0, r.Dx()*r.Dy()*4)
	for y := r.Min.Y; y < r.Max.Y; y++ {
		for x := r.Min.X; x < r.Max.X; x++ {
			c := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
			pix = append(pix, c.R, c.G, c.B, c.A)
		}
	}
	return r, fmt.Sprintf("%x", sha256.Sum256(pix))
}
func request(h http.Handler, method, path string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(method, (&url.URL{Path: path}).RequestURI(), nil))
	return w
}
func mustHandler(t *testing.T, loose fs.FS) *handler {
	t.Helper()
	h, ok := NewHandler(loose, func(e error) { t.Error(e) }).(*handler)
	if !ok {
		t.Fatal("atlas handler unavailable")
	}
	return h
}

// Every canonical rectangle is independently decoded from its served PNG,
// including the straight-alpha RGB bytes hidden beneath zero alpha.
func TestAllNativePixels(t *testing.T) {
	h := mustHandler(t, fstest.MapFS{})
	h.load()
	if h.err != nil {
		t.Fatal(h.err)
	}
	for key, ic := range h.icons {
		b, e := h.reconstruct(key)
		if e != nil {
			t.Fatal(e)
		}
		r, sha := nativeRGBA(t, b)
		if r.Dx() != ic.rect[3] || r.Dy() != ic.rect[4] || sha != ic.digest {
			t.Fatalf("PNG mismatch: %s %v %s != %s", key, r, sha, ic.digest)
		}
	}
	for name, a := range h.aliases {
		w := request(h, "GET", "/"+name)
		b, e := h.reconstruct(a.Key)
		if e != nil || w.Code != 200 || w.Header().Get("Content-Type") != "image/png" || !bytes.Equal(w.Body.Bytes(), b) {
			t.Fatalf("packed route failed: %s %d %v", name, w.Code, e)
		}
		if len(b) > 128000 {
			t.Fatalf("export size cap: %s", name)
		}
	}
	t.Logf("verified %d canonical PNGs and %d served aliases without loose originals", len(h.icons), len(h.aliases))
}
func TestPrunedTreeAndFallback(t *testing.T) {
	loose := os.DirFS(filepath.Join("..", "..", "cmd", "dilmeterapi", "static_data", "images"))
	h := mustHandler(t, loose)
	h.load()
	if h.err != nil {
		t.Fatal(h.err)
	}
	for name, a := range h.aliases {
		original, e := fs.ReadFile(loose, name)
		if e != nil && !os.IsNotExist(e) {
			t.Fatal(e)
		}
		w := request(h, "GET", "/"+name)
		if w.Code != 200 {
			t.Fatalf("route failed: %s %d", name, w.Code)
		}
		if e == nil && digest(original) != a.FileSHA256 {
			if a.useAtlas || !bytes.Equal(original, w.Body.Bytes()) {
				t.Fatalf("updated loose asset hidden: %s", name)
			}
			continue
		}
		if !a.useAtlas {
			t.Fatalf("not atlas: %s", name)
		}
		rect, sha := nativeRGBA(t, w.Body.Bytes())
		ic := h.icons[a.Key]
		if rect.Dx() != ic.rect[3] || rect.Dy() != ic.rect[4] || sha != ic.digest {
			t.Fatalf("packed source mismatch: %s", name)
		}
	}
	if dir := os.Getenv("MIDIR_ATLAS_BASELINE_IMAGES"); dir != "" {
		baseline := os.DirFS(dir)
		for name, a := range h.aliases {
			original, e := fs.ReadFile(baseline, name)
			if e != nil {
				t.Fatal(e)
			}
			if digest(original) != a.FileSHA256 {
				t.Fatalf("baseline changed: %s", name)
			}
			b, e := h.reconstruct(a.Key)
			if e != nil {
				t.Fatal(e)
			}
			r1, h1 := nativeRGBA(t, original)
			r2, h2 := nativeRGBA(t, b)
			if r1 != r2 || h1 != h2 {
				t.Fatalf("baseline pixel mismatch: %s", name)
			}
		}
	}
	for _, name := range []string{"Midir.png", "redirect/redoubled.png", "redirect/BashComboMax.png"} {
		original, e := fs.ReadFile(loose, name)
		if e != nil {
			t.Fatal(e)
		}
		w := request(h, "GET", "/"+name)
		if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), original) {
			t.Fatalf("fallback changed: %s", name)
		}
	}
	var aName string
	for n := range h.aliases {
		if !h.aliases[n].useAtlas {
			continue
		}
		aName = n
		break
	}
	head := request(h, "HEAD", "/"+aName)
	if head.Code != 200 || head.Body.Len() != 0 || head.Header().Get("Content-Type") != "image/png" {
		t.Fatal("HEAD failed")
	}
	r := httptest.NewRequest("GET", (&url.URL{Path: "/" + aName}).RequestURI(), nil)
	r.Header.Set("Range", "bytes=0-7")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != 206 || !bytes.Equal(w.Body.Bytes(), []byte{137, 80, 78, 71, 13, 10, 26, 10}) {
		t.Fatal("range failed")
	}
	changed := []byte("regenerated asset")
	alt := mustHandler(t, fstest.MapFS{aName: &fstest.MapFile{Data: changed}})
	w = request(alt, "GET", "/"+aName)
	if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), changed) || alt.aliases[aName].useAtlas {
		t.Fatal("changed loose file did not take precedence")
	}
	if request(h, "GET", "/missing.png").Code != 404 {
		t.Fatal("unknown file did not retain 404")
	}
	// Simulate a restored original and a reconstruction failure.
	restored, err := h.reconstruct(h.aliases[aName].Key)
	if err != nil {
		t.Fatal(err)
	}
	broken := mustHandler(t, fstest.MapFS{aName: &fstest.MapFile{Data: restored}})
	broken.load()
	broken.aliases[aName].once.Do(func() { broken.aliases[aName].useAtlas = true })
	broken.err = fmt.Errorf("test corruption")
	broken.report = nil
	w = request(broken, "GET", "/"+aName)
	if w.Code != 200 || !bytes.Equal(w.Body.Bytes(), restored) {
		t.Fatal("corrupt atlas fallback failed")
	}
}
func TestConcurrentRequests(t *testing.T) {
	h := mustHandler(t, fstest.MapFS{})
	var wg sync.WaitGroup
	names := make([]string, 0, len(h.aliases))
	for n := range h.aliases {
		names = append(names, n)
	}
	for i := 0; i < 32; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			for j := 0; j < 30; j++ {
				n := names[(i+j)%len(names)]
				if w := request(h, "GET", "/"+n); w.Code != 200 {
					t.Errorf("%s: %d", n, w.Code)
				}
			}
		}(i)
	}
	wg.Wait()
}

// Browser harness mounts exactly the same handler as production. An empty
// loose FS exercises the packed path without deleting any source assets.
// Run only when the harness requests an address file and stop file.
func TestAtlasBrowserServer(t *testing.T) {
	addr := os.Getenv("MIDIR_ATLAS_TEST_ADDR")
	if addr == "" {
		t.Skip("browser harness only")
	}
	loose := os.DirFS(filepath.Join("..", "..", "cmd", "dilmeterapi", "static_data", "images"))
	mux := http.NewServeMux()
	mux.Handle("/images/", http.StripPrefix("/images/", NewHandler(loose, func(e error) { t.Error(e) })))
	mux.Handle("/packed/", http.StripPrefix("/packed/", NewHandler(fstest.MapFS{}, func(e error) { t.Error(e) })))
	baseline := loose
	if dir := os.Getenv("MIDIR_ATLAS_BASELINE_IMAGES"); dir != "" {
		baseline = os.DirFS(dir)
	}
	mux.Handle("/baseline/", http.StripPrefix("/baseline/", http.FileServer(http.FS(baseline))))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		fmt.Fprint(w, "<!doctype html><html><body></body></html>")
	})
	s := httptest.NewServer(mux)
	defer s.Close()
	if e := os.WriteFile(addr, []byte(s.URL), 0600); e != nil {
		t.Fatal(e)
	}
	// A stop file avoids relying on interrupt delivery on Windows.
	for i := 0; i < 1800; i++ {
		if _, e := os.Stat(addr + ".stop"); e == nil {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("browser harness timeout")
}
