package neo

import (
	"bytes"
	"context"
	"io"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// withChildren renders c with children, as a templ call with a block does.
func withChildren(c templ.Component, children ...templ.Component) templ.Component {
	return templ.ComponentFunc(func(ctx context.Context, w io.Writer) error {
		return c.Render(templ.WithChildren(ctx, templ.Join(children...)), w)
	})
}

// TestSliderChildren tests that both sliders render their children once.
func TestSliderChildren(t *testing.T) {
	for _, vertical := range []bool{false, true} {
		for _, c := range []templ.Component{
			Slider(SliderOpts[int]{Vertical: Set(vertical), Marks: []SliderMark{{Value: 1}}}),
			SliderRange(SliderRangeOpts[int]{Vertical: Set(vertical)}),
		} {
			var b bytes.Buffer
			if err := withChildren(c, SliderMarkAt(5), templ.Raw("<i>a &amp; b</i>")).Render(t.Context(), &b); err != nil {
				t.Fatal(err)
			}
			for _, want := range []string{`<span data-neo-slider-mark="5"></span>`, "<i>a &amp; b</i>"} {
				if n := strings.Count(b.String(), want); n != 1 {
					t.Errorf("vertical=%v: got %d of %s, want 1 in %s", vertical, n, want, b.String())
				}
			}
		}
	}
}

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
		{"min decimals", Slider(slider{Vertical: vertical, Min: Set(0.5), Max: Set(5.5), Value: Set(2.5)}), "2.5"},
		{"negative min decimals", Slider(slider{Vertical: vertical, Min: Set(-0.5)}), "-0.5"},
		{"computed min", Slider(slider{Vertical: vertical, Min: Set(0.30000000000000004), Step: Set(0.1)}), "0.3"},
		{"float32", Slider(SliderOpts[float32]{Vertical: vertical, Min: Set[float32](0.1), Step: Set[float32](0.1)}), "0.1"},
		{"negative step", Slider(slider{Vertical: vertical, Value: Set(5.0), Step: Set(-0.5)}), "5"},
		{"clamped", Slider(slider{Vertical: vertical, Value: Set(500.0)}), "100"},
		{"max decimals", Slider(slider{Vertical: vertical, Max: Set(5.5), Value: Set(5.5)}), "5.5"},
		{"below max decimals", Slider(slider{Vertical: vertical, Max: Set(5.5), Value: Set(5.0)}), "5"},
		{"computed max", Slider(slider{Vertical: vertical, Max: Set(3.3000000000000003), Value: Set(9.0)}), "3.3"},
		{"mark decimals", Slider(slider{Vertical: vertical, Value: Set(2.5), Marks: []SliderMark{{Value: 2.5}}}), "2.5"},
		{"static mark", Slider(slider{
			Vertical: vertical, Value: Set(2.25), Marks: []SliderMark{{Value: 2.25}}, StaticMarks: Set(true),
		}), "2"},
		{"static mark with marks only", Slider(slider{
			Vertical: vertical, Value: Set(2.25), Marks: []SliderMark{{Value: 2.25}},
			StaticMarks: Set(true), MarksOnly: Set(true),
		}), "2.25"},
		{"off grid", Slider(slider{Vertical: vertical, Value: Set(33.3333)}), "33"},
		{"range horizontal", SliderRange(rng{}), ""},
		{"range defaults", SliderRange(rng{Vertical: vertical}), "0-100"},
		{"range decimals", SliderRange(rng{
			Vertical: vertical, Step: Set(0.5), ValueMin: Set(5.0), ValueMax: Set(22.0),
		}), "5.0-22.0"},
		{"range min decimals", SliderRange(rng{
			Vertical: vertical, Min: Set(0.5), Max: Set(5.5), ValueMin: Set(1.5),
		}), "1.5-5.5"},
		{"range max decimals", SliderRange(rng{Vertical: vertical, Max: Set(5.5), ValueMin: Set(1.0)}), "1-5.5"},
		{"child mark", withChildren(Slider(slider{Vertical: vertical, Value: Set(2.5)}), SliderMarkAt(2.5)), "2.5"},
		{"range mark", withChildren(SliderRange(rng{
			Vertical: vertical, Max: Set(5.0), ValueMin: Set(1.25), ValueMax: Set(2.5),
		}), SliderMarkAt(1.25), SliderMarkAt(2.5)), "1.25-2.5"},
		{"range off mark", withChildren(SliderRange(rng{
			Vertical: vertical, Max: Set(5.0), ValueMin: Set(1.0), ValueMax: Set(3.25),
		}), SliderMarkAt(2.5)), "1-3"},
		{"range static mark", withChildren(SliderRange(rng{
			Vertical: vertical, Max: Set(5.0), ValueMin: Set(1.0), ValueMax: Set(2.25), StaticMarks: Set(true),
		}), SliderMarkAt(2.25)), "1-2"},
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
