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

// TestTextInputMaskText tests that a masked field renders its mask's widest
// text, and that a field which doesn't fit a mask renders none.
func TestTextInputMaskText(t *testing.T) {
	re := regexp.MustCompile(` data-neo-textinput-mask-text="([^"]*)"`)
	for _, tc := range []struct {
		name  string
		opts  TextInputOpts
		attrs templ.Attributes
		want  string
	}{
		{"digits", TextInputOpts{Mask: Set("(###) ###-####")}, nil, "(000) 000-0000"},
		{"letters", TextInputOpts{Mask: Set("UlAaX*")}, nil, "WmWmWW"},
		{"escapes", TextInputOpts{Mask: Set(`#\##\`)}, nil, `0#0\`},
		{"prefix", TextInputOpts{Mask: Set("##"), Prefix: Set("+1 ")}, nil, "+1 00"},
		{"attrs override", TextInputOpts{Mask: Set("##")}, templ.Attributes{"mask": "U"}, "W"},
		{"no mask", TextInputOpts{Placeholder: Set("Name")}, nil, ""},
		{"number format", TextInputOpts{Mask: Set("##"), Format: Set(TextInputFormatNumber)}, nil, ""},
		{"chips", TextInputOpts{Mask: Set("##"), Chips: Set(",")}, nil, ""},
		{"stepper", TextInputOpts{Mask: Set("##:##"), Stepper: Set(true)}, nil, "00:00"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := renderComponent(t, TextInputAttrs(tc.opts, tc.attrs))
			var got string
			if m := re.FindStringSubmatch(out); m != nil {
				got = html.UnescapeString(m[1])
			}
			if got != tc.want {
				t.Errorf("got %q, want %q in %s", got, tc.want, out)
			}
		})
	}
}
