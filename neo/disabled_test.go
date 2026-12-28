package neo

import (
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestFormAssociatedDisabled tests that the wrappers of form-associated
// elements render disabled only for true.
func TestFormAssociatedDisabled(t *testing.T) {
	for _, tc := range []struct {
		name   string
		render func(disabled Attr[bool]) templ.Component
	}{
		{"textinput", func(d Attr[bool]) templ.Component { return TextInput(TextInputOpts{Disabled: d}) }},
		{"textarea", func(d Attr[bool]) templ.Component { return Textarea(TextareaOpts{Disabled: d}) }},
		{"otp", func(d Attr[bool]) templ.Component { return OTP(OTPOpts{Disabled: d}) }},
		{"select", func(d Attr[bool]) templ.Component { return Select(SelectOpts{Disabled: d}) }},
		{"combobox", func(d Attr[bool]) templ.Component { return Combobox(ComboboxOpts{Disabled: d}) }},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, d := range []Attr[bool]{{}, Set(false)} {
				if out := renderComponent(t, tc.render(d)); strings.Contains(out, "disabled") {
					t.Errorf("want no disabled for %+v, got %q", d, out)
				}
			}
			if out := renderComponent(t, tc.render(Set(true))); !strings.Contains(out, " disabled") {
				t.Errorf("want disabled for true, got %q", out)
			}
		})
	}
}
