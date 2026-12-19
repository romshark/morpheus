package neo

import (
	"html"
	"regexp"
	"slices"
	"testing"

	"github.com/a-h/templ"
)

// TestTextInputChipsPreview tests that a chips field renders 1
// [data-neo-textinput-preview] child per chip of its value, parsed as
// <neo-textinput> parses it, and none without chips or a value.
func TestTextInputChipsPreview(t *testing.T) {
	re := regexp.MustCompile(`<span data-neo-textinput-preview="([^"]*)" aria-hidden="true"></span>`)
	for _, tc := range []struct {
		name  string
		opts  TextInputOpts
		attrs templ.Attributes
		want  []string
	}{
		{"chips", TextInputOpts{Chips: Set(","), Value: Set(" red, green,,red ,a&b")}, nil, []string{"red", "green", "a&b"}},
		{"multi-char separator", TextInputOpts{Chips: Set(" | "), Value: Set("a | b")}, nil, []string{"a", "b"}},
		{"no chips", TextInputOpts{Value: Set("red,green")}, nil, nil},
		{"empty separator", TextInputOpts{Chips: Set(""), Value: Set("red,green")}, nil, nil},
		{"no value", TextInputOpts{Chips: Set(",")}, nil, nil},
		{"attrs override", TextInputOpts{Chips: Set(",")}, templ.Attributes{"value": "x,y"}, []string{"x", "y"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := renderComponent(t, TextInputAttrs(tc.opts, tc.attrs))
			var got []string
			for _, m := range re.FindAllStringSubmatch(out, -1) {
				got = append(got, html.UnescapeString(m[1]))
			}
			if !slices.Equal(got, tc.want) {
				t.Errorf("got %q, want %q in %s", got, tc.want, out)
			}
		})
	}
}
