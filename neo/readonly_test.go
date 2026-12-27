package neo

import (
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestFormAssociatedReadonly tests that the wrappers of form-associated
// elements render readonly only for true.
func TestFormAssociatedReadonly(t *testing.T) {
	for _, tc := range []struct {
		name   string
		render func(readonly Attr[bool]) templ.Component
	}{
		{"textinput", func(r Attr[bool]) templ.Component { return TextInput(TextInputOpts{Readonly: r}) }},
		{"textarea", func(r Attr[bool]) templ.Component { return Textarea(TextareaOpts{Readonly: r}) }},
		{"otp", func(r Attr[bool]) templ.Component { return OTP(OTPOpts{Readonly: r}) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, r := range []Attr[bool]{{}, Set(false)} {
				if out := renderComponent(t, tc.render(r)); strings.Contains(out, "readonly") {
					t.Errorf("want no readonly for %+v, got %q", r, out)
				}
			}
			if out := renderComponent(t, tc.render(Set(true))); !strings.Contains(out, " readonly") {
				t.Errorf("want readonly for true, got %q", out)
			}
		})
	}
}
