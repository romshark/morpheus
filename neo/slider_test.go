package neo

import (
	"bytes"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestSliderValueText tests that vertical sliders render the value as the
// upgraded header shows it and horizontal ones render none.
func TestSliderValueText(t *testing.T) {
	type (
		slider = SliderOpts[float64]
		rng    = SliderRangeOpts[float64]
	)
	vertical := Set(true)
	for _, tc := range []struct {
		name string
		c    templ.Component
		want string
	}{
		{"horizontal", Slider(slider{Value: Set(5.0)}), ""},
		{"unset value", Slider(slider{Vertical: vertical, Min: Set(-3.0)}), "-3"},
		{"step decimals", Slider(slider{Vertical: vertical, Value: Set(1.0), Step: Set(0.05)}), "1.00"},
		{"clamped", Slider(slider{Vertical: vertical, Value: Set(500.0)}), "100"},
		{"range horizontal", SliderRange(rng{}), ""},
		{"range defaults", SliderRange(rng{Vertical: vertical}), "0-100"},
		{"range decimals", SliderRange(rng{
			Vertical: vertical, Step: Set(0.5), ValueMin: Set(5.0), ValueMax: Set(22.0),
		}), "5.0-22.0"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var b bytes.Buffer
			if err := tc.c.Render(t.Context(), &b); err != nil {
				t.Fatal(err)
			}
			_, after, _ := strings.Cut(b.String(), `data-neo-slider-value-text="`)
			got, _, _ := strings.Cut(after, `"`)
			if got != tc.want {
				t.Errorf("got %q, want %q in %s", got, tc.want, b.String())
			}
		})
	}
}
