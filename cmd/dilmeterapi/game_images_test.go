package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"image/color"
	"image/png"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
)

// Verify the actual embedded filesystem, chi mount and prefix used by the
// compiled application (rather than the isolated test fixture server).
func TestIconAtlasRuntimeRoute(t *testing.T) {
	h, e := gameImagesHandler()
	if e != nil {
		t.Fatal(e)
	}
	r := chi.NewRouter()
	r.Handle("/images/*", h)
	packed := map[string]struct {
		width, height int
		hash          string
	}{
		"skills/gui_icon_skill_000_2_0.png":          {40, 40, "afe7f89fe92c8e279558b673a037b007e20a91a896ee4daa6f40426deafae5ab"},
		"conditions/GUI_condition_change03_10_1.png": {16, 16, "244e71dfd9f1020a17b93c600794256ced3e9a2935e9e18f87cfe11e96098db2"},
		"redirect/Flare.png":                         {80, 80, "8387a05912bbe97a9b4167589e422f944ae07841f24fe6dcb3d157d2c7532eaf"},
	}
	for name, expected := range packed {
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/images/"+name, nil))
		if w.Code != 200 || w.Header().Get("Content-Type") != "image/png" {
			t.Fatalf("route %s: %d", name, w.Code)
		}
		img, e := png.Decode(bytes.NewReader(w.Body.Bytes()))
		if e != nil {
			t.Fatal(e)
		}
		b := img.Bounds()
		if b.Dx() != expected.width || b.Dy() != expected.height {
			t.Fatalf("%s dimensions changed", name)
		}
		hash := sha256.New()
		for y := b.Min.Y; y < b.Max.Y; y++ {
			for x := b.Min.X; x < b.Max.X; x++ {
				c := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
				hash.Write([]byte{c.R, c.G, c.B, c.A})
			}
		}
		if fmt.Sprintf("%x", hash.Sum(nil)) != expected.hash {
			t.Fatalf("%s pixels changed", name)
		}
	}
	for _, name := range []string{"redirect/redoubled.png", "redirect/BashComboMax.png", "Midir.png"} {
		original, e := staticData.ReadFile("static_data/images/" + name)
		if e != nil {
			t.Fatal(e)
		}
		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest("GET", "/images/"+name, nil))
		if w.Code != 200 || !bytes.Equal(original, w.Body.Bytes()) {
			t.Fatalf("loose asset changed: %s", name)
		}
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest("GET", "/images/missing.png", nil))
	if w.Code != 404 {
		t.Fatal("missing path did not retain 404")
	}
}
