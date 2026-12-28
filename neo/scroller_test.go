package neo

import (
	"context"
	"io"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestScrollerAttrs tests that set options and extra attributes render on the
// host, unset options render nothing, and the children pass through.
func TestScrollerAttrs(t *testing.T) {
	items := templ.ComponentFunc(func(ctx context.Context, w io.Writer) error {
		_, err := io.WriteString(w, `<a href="/tags">Tags</a>`)
		return err
	})
	ctx := templ.WithChildren(context.Background(), items)
	for _, tc := range []struct {
		name  string
		opts  ScrollerOpts
		attrs templ.Attributes
		want  string
	}{
		{"bare", ScrollerOpts{}, nil, `<neo-scroller><a href="/tags">Tags</a></neo-scroller>`},
		{"vertical", ScrollerOpts{Orientation: Set(AxisVertical)}, templ.Attributes{"class": "nav"},
			`<neo-scroller orientation="vertical" class="nav"><a href="/tags">Tags</a></neo-scroller>`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var b strings.Builder
			if err := ScrollerAttrs(tc.opts, tc.attrs).Render(ctx, &b); err != nil {
				t.Fatalf("render: %v", err)
			}
			if got := b.String(); got != tc.want {
				t.Errorf("want %s, got %s", tc.want, got)
			}
		})
	}
}
