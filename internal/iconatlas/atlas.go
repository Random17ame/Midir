// Package iconatlas serves standalone native-size PNGs reconstructed from the
// shared Companion atlas. The HTTP URL and fallback loose filesystem are unchanged.
package iconatlas

import (
	"bytes"
	"compress/zlib"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io"
	"io/fs"
	"net/http"
	"path"
	"strings"
	"sync"
	"time"
)

// The original shared payload is kept byte-for-byte unchanged. Go reads the
// JSON wrapper as data; it does not run JavaScript or need a browser decoder.
//
//go:embed atlas/icon-atlas-data.js atlas/aliases.json
var assets embed.FS

type alias struct {
	Key        string `json:"key"`
	FileSHA256 string `json:"fileSHA256"`
}
type page struct {
	Width      int    `json:"width"`
	Height     int    `json:"height"`
	Compressed []byte `json:"rgbaZlib"`
	once       sync.Once
	pixels     []byte
	err        error
}
type icon struct {
	rect   [5]int
	digest string
	once   sync.Once
	png    []byte
	err    error
}
type packed struct {
	Version int               `json:"version"`
	Gutter  int               `json:"gutter"`
	Pages   []*page           `json:"pages"`
	Entries map[string][5]int `json:"entries"`
	Hashes  map[string]string `json:"rgbaSHA256"`
}
type aliasState struct {
	alias
	once     sync.Once
	useAtlas bool
}
type handler struct {
	loose    fs.FS
	fallback http.Handler
	aliases  map[string]*aliasState
	once     sync.Once
	data     *packed
	icons    map[string]*icon
	err      error
	report   func(error)
}

// NewHandler is mounted after stripping /images/. A changed/restored loose
// file takes precedence, so game-data regeneration cannot hide a new icon
// behind an old alias. Only unmatched and updated images need loose files.
func NewHandler(loose fs.FS, report func(error)) http.Handler {
	h := &handler{loose: loose, fallback: http.FileServer(http.FS(loose)), report: report}
	raw, err := assets.ReadFile("atlas/aliases.json")
	var aliases map[string]alias
	if err == nil {
		err = json.Unmarshal(raw, &aliases)
	}
	if err != nil {
		h.log(fmt.Errorf("icon alias manifest: %w", err))
		return h.fallback
	}
	h.aliases = make(map[string]*aliasState, len(aliases))
	for name, a := range aliases {
		if !fs.ValidPath(name) || !strings.EqualFold(path.Ext(name), ".png") || !validHash(a.FileSHA256) || a.Key == "" {
			h.log(fmt.Errorf("invalid icon alias %q", name))
			return h.fallback
		}
		h.aliases[name] = &aliasState{alias: a}
	}
	return h
}
func validHash(s string) bool { b, e := hex.DecodeString(s); return e == nil && len(b) == sha256.Size }
func digest(b []byte) string  { return fmt.Sprintf("%x", sha256.Sum256(b)) }
func (h *handler) log(err error) {
	if h.report != nil {
		h.report(err)
	}
}
func (h *handler) load() {
	h.once.Do(func() {
		raw, err := assets.ReadFile("atlas/icon-atlas-data.js")
		if err != nil {
			h.err = err
			return
		}
		_, payload, ok := bytes.Cut(raw, []byte("window.MIDIR_ICON_ATLAS_DATA="))
		payload = bytes.TrimSpace(payload)
		if !ok || len(payload) == 0 || payload[len(payload)-1] != ';' {
			h.err = fmt.Errorf("invalid atlas wrapper")
			return
		}
		var d packed
		if err = json.Unmarshal(payload[:len(payload)-1], &d); err != nil {
			h.err = err
			return
		}
		if d.Version != 1 || d.Gutter != 4 || len(d.Pages) != 6 || len(d.Entries) != 1085 || len(d.Hashes) != len(d.Entries) {
			h.err = fmt.Errorf("unexpected shared atlas layout")
			return
		}
		for _, p := range d.Pages {
			if p == nil || p.Width <= 0 || p.Height <= 0 || p.Width > 4096 || p.Height > 4096 || len(p.Compressed) == 0 {
				h.err = fmt.Errorf("invalid atlas page")
				return
			}
		}
		icons := make(map[string]*icon, len(d.Entries))
		for key, r := range d.Entries {
			i, x, y, w, height := r[0], r[1], r[2], r[3], r[4]
			if i < 0 || i >= len(d.Pages) || w <= 0 || height <= 0 || x < d.Gutter || y < d.Gutter || x > d.Pages[i].Width || y > d.Pages[i].Height || w > d.Pages[i].Width-x-d.Gutter || height > d.Pages[i].Height-y-d.Gutter || !validHash(d.Hashes[key]) {
				h.err = fmt.Errorf("invalid atlas entry %q", key)
				return
			}
			icons[key] = &icon{rect: r, digest: d.Hashes[key]}
		}
		for name, a := range h.aliases {
			if icons[a.Key] == nil {
				h.err = fmt.Errorf("missing atlas entry for %q", name)
				return
			}
		}
		h.data = &d
		h.icons = icons
	})
}
func (p *page) inflate() {
	p.once.Do(func() {
		r, err := zlib.NewReader(bytes.NewReader(p.Compressed))
		if err != nil {
			p.err = err
			return
		}
		defer r.Close()
		expected := p.Width * p.Height * 4
		b, err := io.ReadAll(io.LimitReader(r, int64(expected)+1))
		if err != nil {
			p.err = err
			return
		}
		if len(b) != expected {
			p.err = fmt.Errorf("atlas page length %d != %d", len(b), expected)
			return
		}
		p.pixels = b
	})
}
func (h *handler) reconstruct(key string) ([]byte, error) {
	h.load()
	if h.err != nil {
		return nil, h.err
	}
	ic := h.icons[key]
	if ic == nil {
		return nil, fmt.Errorf("unknown atlas key %q", key)
	}
	ic.once.Do(func() {
		r := ic.rect
		p := h.data.Pages[r[0]]
		p.inflate()
		if p.err != nil {
			ic.err = p.err
			return
		}
		x, y, w, height := r[1], r[2], r[3], r[4]
		img := image.NewNRGBA(image.Rect(0, 0, w, height))
		for row := 0; row < height; row++ {
			start := ((y+row)*p.Width + x) * 4
			copy(img.Pix[row*img.Stride:row*img.Stride+w*4], p.pixels[start:start+w*4])
		}
		if digest(img.Pix) != ic.digest {
			ic.err = fmt.Errorf("atlas RGBA hash mismatch for %q", key)
			return
		}
		var b bytes.Buffer
		enc := png.Encoder{CompressionLevel: png.BestSpeed}
		if err := enc.Encode(&b, img); err != nil {
			ic.err = err
			return
		}
		ic.png = b.Bytes()
	})
	return ic.png, ic.err
}
func (h *handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	name := strings.TrimPrefix(r.URL.Path, "/")
	a := h.aliases[name]
	if a == nil || (r.Method != http.MethodGet && r.Method != http.MethodHead) {
		h.fallback.ServeHTTP(w, r)
		return
	}
	a.once.Do(func() {
		// Embedded files are immutable for the lifetime of this handler. Refuse
		// to replace regenerated images even when their filename still matches.
		b, err := fs.ReadFile(h.loose, name)
		a.useAtlas = (err == nil && digest(b) == a.FileSHA256) || (err != nil && errors.Is(err, fs.ErrNotExist))
	})
	if !a.useAtlas {
		h.fallback.ServeHTTP(w, r)
		return
	}
	b, err := h.reconstruct(a.Key)
	if err != nil {
		h.log(fmt.Errorf("reconstruct %s: %w", name, err))
		h.fallback.ServeHTTP(w, r)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	http.ServeContent(w, r, path.Base(name), time.Time{}, bytes.NewReader(b))
}
