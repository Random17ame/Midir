package sessionsdb

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
)

// Synthetic benchmark of the header/inventory path. Memory-backed store is
// deliberate: this isolates avoided header I/O/decoding; not an app startup
// or actual-driver throughput benchmark.
func BenchmarkCatalogReconcile(b *testing.B) {
	ctx := context.Background()
	dir := b.TempDir()
	for i := 0; i < 40; i++ {
		id := fmt.Sprintf("session-%03d.ndjson", i)
		if err := os.WriteFile(filepath.Join(dir, id), []byte(fixtureHeader("Fixture", 1790000000+int64(i))), 0600); err != nil {
			b.Fatal(err)
		}
	}
	b.Run("cold-40", func(b *testing.B) {
		b.ReportAllocs()
		for i := 0; i < b.N; i++ {
			lib := newLibrary(dir, newMemoryStore())
			_, stats, err := lib.Reconcile(ctx, allowed)
			if err != nil || stats.Decoded != 40 {
				b.Fatal(stats, err)
			}
		}
	})
	b.Run("warm-40", func(b *testing.B) {
		lib := newLibrary(dir, newMemoryStore())
		if _, _, err := lib.Reconcile(ctx, allowed); err != nil {
			b.Fatal(err)
		}
		b.ReportAllocs()
		b.ResetTimer()
		for i := 0; i < b.N; i++ {
			_, stats, err := lib.Reconcile(ctx, allowed)
			if err != nil || stats.Reused != 40 || stats.Decoded != 0 {
				b.Fatal(stats, err)
			}
		}
	})
}
