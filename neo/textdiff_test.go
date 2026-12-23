package neo

import (
	"context"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestTextDiffAttrs tests that set options render as attributes, unset ones
// render nothing, and line breaks and quotes in the texts survive escaping.
func TestTextDiffAttrs(t *testing.T) {
	for _, tc := range []struct {
		name string
		opts TextDiffOpts
		want string
	}{
		{"unset", TextDiffOpts{},
			`<neo-textdiff id="d"></neo-textdiff>`},
		{"set", TextDiffOpts{
			Before:      Set("port: 8080\nhost: \"localhost\""),
			After:       Set(""),
			Granularity: Set(TextDiffGranularityLine),
			Loading:     Set(TextDiffLoadingLazy),
			Language:    Set("yaml"),
			LineNumbers: Set(true),
		}, "<neo-textdiff before=\"port: 8080\nhost: &#34;localhost&#34;\" after=\"\" granularity=\"line\"" +
			` loading="lazy" language="yaml" line-numbers id="d"></neo-textdiff>`},
		{"line numbers off", TextDiffOpts{LineNumbers: Set(false)},
			`<neo-textdiff line-numbers="false" id="d"></neo-textdiff>`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var b strings.Builder
			err := TextDiffAttrs(tc.opts, templ.Attributes{"id": "d"}).Render(context.Background(), &b)
			if err != nil {
				t.Fatalf("render: %v", err)
			}
			if got := b.String(); got != tc.want {
				t.Errorf("want %s, got %s", tc.want, got)
			}
		})
	}
}
