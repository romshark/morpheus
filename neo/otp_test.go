package neo

import (
	"html"
	"regexp"
	"slices"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestOTPAttrs tests that the options render as the attributes <neo-otp>
// reads and that a caller attribute is passed through.
func TestOTPAttrs(t *testing.T) {
	out := renderComponent(t, OTPAttrs(OTPOpts{
		Name:        Set("code"),
		Value:       Set(""),
		Mask:        Set("###-###"),
		Placeholder: Set("0"),
		Conceal:     Set(true),
		Autosubmit:  Set(false),
		Size:        Set("sm"),
	}, templ.Attributes{"autocomplete": "off"}))
	for _, want := range []string{
		`name="code"`, `value=""`, `mask="###-###"`, `placeholder="0"`,
		` conceal`, `autosubmit="false"`, `size="sm"`, `autocomplete="off"`,
	} {
		if !strings.Contains(out, want) {
			t.Errorf("want %s, got %q", want, out)
		}
	}
}

// TestOTPPreview tests the [data-neo-otp-preview] children of each mask: ""
// for a box, else the separator, with the default mask for none and for a
// mask without slots.
func TestOTPPreview(t *testing.T) {
	re := regexp.MustCompile(`<span data-neo-otp-preview="([^"]*)" aria-hidden="true"></span>`)
	for _, tc := range []struct {
		name  string
		opts  OTPOpts
		attrs templ.Attributes
		want  []string
	}{
		{"unset", OTPOpts{}, nil, []string{"", "", "", "", "", ""}},
		{"separator", OTPOpts{Mask: Set("##-## #")}, nil, []string{"", "", "-", "", "", " ", ""}},
		{"escape", OTPOpts{Mask: Set(`#\##\`)}, nil, []string{"", "#", "", `\`}},
		{"no slots", OTPOpts{Mask: Set("--")}, nil, []string{"", "", "", "", "", ""}},
		{"attrs override", OTPOpts{Mask: Set("####")}, templ.Attributes{"mask": "UU"}, []string{"", ""}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			out := renderComponent(t, OTPAttrs(tc.opts, tc.attrs))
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
