package neo

import (
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestSidebarBreakpointStyle tests that OverlayBreakpoint is mirrored into
// --_neo-sidebar-breakpoint and appended to a caller style.
func TestSidebarBreakpointStyle(t *testing.T) {
	for _, tc := range []struct {
		name  string
		opts  SidebarOpts
		attrs templ.Attributes
		want  string
	}{
		{"unset", SidebarOpts{}, nil, `<neo-sidebar></neo-sidebar>`},
		{"length", SidebarOpts{OverlayBreakpoint: Set("30rem")}, nil,
			`<neo-sidebar overlay-breakpoint="30rem" style="--_neo-sidebar-breakpoint:30rem;"></neo-sidebar>`},
		{"bare number", SidebarOpts{OverlayBreakpoint: Set("600")}, nil,
			`<neo-sidebar overlay-breakpoint="600" style="--_neo-sidebar-breakpoint:600px;"></neo-sidebar>`},
		{"caller style", SidebarOpts{OverlayBreakpoint: Set("30rem")}, templ.Attributes{"style": "color:red"},
			`<neo-sidebar overlay-breakpoint="30rem" style="color:red;--_neo-sidebar-breakpoint:30rem;"></neo-sidebar>`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var b strings.Builder
			if err := SidebarAttrs(tc.opts, tc.attrs).Render(t.Context(), &b); err != nil {
				t.Fatal(err)
			}
			if b.String() != tc.want {
				t.Errorf("got %s, want %s", b.String(), tc.want)
			}
		})
	}
}
