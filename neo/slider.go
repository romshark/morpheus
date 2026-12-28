package neo

import (
	"context"
	"io"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/a-h/templ"
)

// SliderMark describes one anchor mark on a [Slider]'s rail.
// Value is the numeric position. Label is the optional caption beneath
// the rail (empty draws just the dot). Marks outside [Min, Max] are skipped.
type SliderMark struct {
	Value float64
	Label string
}

// SliderOpts numeric defaults match the JS host (Min=0, Max=100,
// Step=1, Value=Min). Set a numeric field when an explicit zero needs to
// override the default (e.g. Set(0) on Min emits the attribute with "0"
// verbatim for clarity / Datastar binding).
type SliderOpts[N Number] struct {
	Min, Max, Step, Value Attr[N]

	Label Attr[string]
	Unit  Attr[string]

	// HideValue suppresses the editable readout.
	HideValue Attr[bool]
	// HideTooltip suppresses the value bubble above the thumb.
	HideTooltip Attr[bool]
	Vertical    Attr[bool]
	// StaticMarks makes marks decorative (no click-to-snap).
	StaticMarks Attr[bool]
	// MarksOnly constrains navigation to land on a mark value.
	MarksOnly Attr[bool]
	Disabled  Attr[bool]

	// Easing is the transition shorthand for thumb/fill animation
	// between commits.
	Easing    Attr[string]
	Marks     []SliderMark
	AriaLabel Attr[string]
}

// valueText returns the shown value, or "" for a horizontal slider. The CSS
// sizes a vertical one to it before upgrade.
func (o SliderOpts[N]) valueText(childMarks []SliderMark) string {
	if !o.Vertical.Or(false) {
		return ""
	}
	lo, hi := sliderBounds(o.Min, o.Max)
	marks := slices.Concat(o.Marks, childMarks)
	if o.StaticMarks.Or(false) && !o.MarksOnly.Or(false) {
		marks = nil
	}
	return formatSliderValue(o.Value, o.Step, lo, lo, hi, marks)
}

var sliderMarkAttr = regexp.MustCompile(`\sdata-neo-slider-mark="([^"]*)"`)

// withChildMarks renders host with the marks among its children. The shown value of
// a vertical slider depends on them, but its attribute comes before them in the HTML.
func withChildMarks(vertical bool, host func(marks []SliderMark) templ.Component) templ.Component {
	return templ.ComponentFunc(func(ctx context.Context, w io.Writer) error {
		if !vertical {
			return host(nil).Render(ctx, w)
		}
		var children strings.Builder
		if err := templ.GetChildren(ctx).Render(templ.ClearChildren(ctx), &children); err != nil {
			return err
		}
		var marks []SliderMark
		for _, m := range sliderMarkAttr.FindAllStringSubmatch(children.String(), -1) {
			if v, err := strconv.ParseFloat(m[1], 64); err == nil {
				marks = append(marks, SliderMark{Value: v})
			}
		}
		return host(marks).Render(templ.WithChildren(ctx, templ.Raw(children.String())), w)
	})
}

// sliderBounds mirrors the min and max getters of the JS hosts.
func sliderBounds[N Number](lo, hi Attr[N]) (float64, float64) {
	l, h := parsedNumber(lo.Or(0)), parsedNumber(hi.Or(100))
	if h <= l {
		h = l + 1
	}
	return l, h
}

// formatSliderValue clamps v, or dflt when unset, to [lo, hi] and renders it
// with the decimals of the grid lo + k*step. At hi or at a mark, which can lie between
// 2 grid points, it keeps the value's own. It mirrors formatValue of the JS hosts.
func formatSliderValue[N Number](v, step Attr[N], dflt, lo, hi float64, marks []SliderMark) string {
	f := dflt
	if v.IsSet() {
		f = parsedNumber(v.Or(0))
	}
	// The hosts use a step of 1 for one that isn't positive, which has no decimals.
	digits := max(decimalDigits(lo), decimalDigits(max(parsedNumber(step.Or(1)), 0)))
	f = min(max(f, lo), hi)
	if f == hi || slices.ContainsFunc(marks, func(m SliderMark) bool { return m.Value == f }) {
		digits = max(digits, decimalDigits(f))
	}
	return strconv.FormatFloat(f, 'f', digits, 64)
}

// parsedNumber returns n as the JS hosts parse it from its attribute. A plain
// conversion of a float32 adds digits (0.1 becomes 0.10000000149011612).
func parsedNumber[N Number](n N) float64 {
	f, _ := strconv.ParseFloat(formatNumber(n), 64)
	return f
}

// formatNumber renders n in its shortest string form, minimum-precision
// 'g' for floats and base 10 for integers. Matches the JS `String(num)`
// pretty-print used in min/max/value attrs.
func formatNumber[N Number](n N) string {
	switch v := any(n).(type) {
	case float64:
		return strconv.FormatFloat(v, 'g', -1, 64)
	case float32:
		return strconv.FormatFloat(float64(v), 'g', -1, 32)
	case uint, uint8, uint16, uint32, uint64:
		return strconv.FormatUint(uint64(n), 10)
	default: // signed integers
		return strconv.FormatInt(int64(n), 10)
	}
}

// decimalDigits returns the number of decimal digits in f, mirroring the JS helper
// of the same name. 15 significant digits drop the FP debris of a computed value.
func decimalDigits(f float64) int {
	f, _ = strconv.ParseFloat(strconv.FormatFloat(f, 'g', 15, 64), 64)
	_, frac, _ := strings.Cut(strconv.FormatFloat(f, 'f', -1, 64), ".")
	return len(frac)
}

// formatPct renders a percentage trimmed to its minimum representation.
func formatPct(p float64) string {
	return strconv.FormatFloat(p, 'f', -1, 64) + "%"
}
