package neo

import (
	"context"
	"io"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestListAttrs tests that set options and extra attributes render on the
// host, unset options render nothing, and the children pass through.
func TestListAttrs(t *testing.T) {
	items := templ.ComponentFunc(func(ctx context.Context, w io.Writer) error {
		_, err := io.WriteString(w, `<div data-neo-list-item="email">Email</div>`)
		return err
	})
	ctx := templ.WithChildren(context.Background(), items)
	for _, tc := range []struct {
		name  string
		opts  ListOpts
		attrs templ.Attributes
		want  string
	}{
		{"bare", ListOpts{}, nil,
			`<neo-list><div data-neo-list-item="email">Email</div></neo-list>`},
		{"all", ListOpts{
			Value:       Set("email,sms"),
			Multiple:    Set(true),
			Selectable:  Set(false),
			Disabled:    Set(false),
			Orientation: Set(OrientationGrid),
			Wrap:        Set(true),
			AriaLabel:   Set("Channels"),
		}, templ.Attributes{"class": "channels"},
			`<neo-list value="email,sms" multiple selectable="false" disabled="false" orientation="grid" wrap aria-label="Channels" class="channels">` +
				`<div data-neo-list-item="email">Email</div></neo-list>`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var b strings.Builder
			if err := ListAttrs(tc.opts, tc.attrs).Render(ctx, &b); err != nil {
				t.Fatalf("render: %v", err)
			}
			if got := b.String(); got != tc.want {
				t.Errorf("want %s, got %s", tc.want, got)
			}
		})
	}
}
