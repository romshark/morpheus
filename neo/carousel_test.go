package neo

import (
	"context"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestCarouselSpacingStyle tests that spacing is mirrored into
// --_neo-carousel-spacing and appended to a caller style.
func TestCarouselSpacingStyle(t *testing.T) {
	for _, tc := range []struct {
		name  string
		opts  CarouselOpts
		attrs templ.Attributes
		want  string
	}{
		{"unset", CarouselOpts{}, nil, `<neo-carousel></neo-carousel>`},
		{"spacing", CarouselOpts{Spacing: Set("0.75rem")}, nil,
			`<neo-carousel spacing="0.75rem" style="--_neo-carousel-spacing:0.75rem;"></neo-carousel>`},
		{"caller style", CarouselOpts{Spacing: Set("2px")}, templ.Attributes{"style": "color:red"},
			`<neo-carousel spacing="2px" style="color:red;--_neo-carousel-spacing:2px;"></neo-carousel>`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var b strings.Builder
			if err := CarouselAttrs(tc.opts, tc.attrs).Render(context.Background(), &b); err != nil {
				t.Fatalf("render: %v", err)
			}
			if got := b.String(); got != tc.want {
				t.Errorf("want %s, got %s", tc.want, got)
			}
		})
	}
}
