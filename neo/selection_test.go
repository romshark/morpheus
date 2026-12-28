package neo

import (
	"context"
	"fmt"
	"io"
	"regexp"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// with renders c with children as its children.
func with(c templ.Component, children ...templ.Component) templ.Component {
	return templ.ComponentFunc(func(ctx context.Context, w io.Writer) error {
		kids := templ.ComponentFunc(func(ctx context.Context, w io.Writer) error {
			for _, k := range children {
				if err := k.Render(ctx, w); err != nil {
					return err
				}
			}
			return nil
		})
		return c.Render(templ.WithChildren(ctx, kids), w)
	})
}

func option(value string) templ.Component {
	return Option(OptionOpts{Value: Set(value)})
}

var optionTag = regexp.MustCompile(`<neo-option [^>]*?aria-selected="(true|false)" value="([^"]*)"`)

// selected lists the values of the options c renders with aria-selected="true".
func selected(t *testing.T, c templ.Component) string {
	t.Helper()
	var b strings.Builder
	if err := c.Render(context.Background(), &b); err != nil {
		t.Fatalf("render: %v", err)
	}
	var values []string
	for _, m := range optionTag.FindAllStringSubmatch(b.String(), -1) {
		if m[1] == "true" {
			values = append(values, m[2])
		}
	}
	return fmt.Sprintf("%q", values)
}

// TestSelectionMarksOptions tests that [Select] and [Combobox] mark the
// options matching their value aria-selected="true", in groups and inline
// datalists too, and that an option outside both stays unselected.
func TestSelectionMarksOptions(t *testing.T) {
	for _, tc := range []struct {
		name string
		c    templ.Component
		want string
	}{
		{"select value",
			with(Select(SelectOpts{Value: Set("de")}), option("en"), option("de")),
			`["de"]`},
		{"select unset value selects the empty option",
			with(Select(SelectOpts{}), with(SelectEmpty()), option("de")),
			`[""]`},
		{"select unset value without empty option",
			with(Select(SelectOpts{}), option("en"), option("de")),
			`[]`},
		{"select optgroup and datalist",
			with(Select(SelectOpts{Value: Set("fr")}),
				with(Datalist(DatalistOpts{}),
					with(OptGroup(OptGroupOpts{Label: Set("Europe")}), option("de"), option("fr")))),
			`["fr"]`},
		{"combobox value",
			with(Combobox(ComboboxOpts{Value: Set("b")}), option("a"), option("b")),
			`["b"]`},
		{"combobox multiple",
			with(Combobox(ComboboxOpts{Multiple: Set(true), Value: Set("a, c")}), option("a"), option("b"), option("c")),
			`["a" "c"]`},
		{"combobox multiple=false",
			with(Combobox(ComboboxOpts{Multiple: Set(false), Value: Set("a,c")}), option("a"), option("a,c")),
			`["a,c"]`},
		{"no control",
			with(Datalist(DatalistOpts{ID: Set("langs")}), option(""), option("de")),
			`[]`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := selected(t, tc.c); got != tc.want {
				t.Errorf("want %s selected, got %s", tc.want, got)
			}
		})
	}
}
