package neo

import (
	"context"
	"io"
	"strings"

	"github.com/a-h/templ"
)

// selectionKey carries the selected values of the enclosing [Select] or
// [Combobox] to its [Option] children through the render context.
type selectionKey struct{}

// selectionScope renders its children with values as the selection.
// A matching [Option] renders aria-selected="true", which the placeholder
// CSS of a select that has not upgraded yet shows in the trigger.
func selectionScope(values []string) templ.Component {
	return templ.ComponentFunc(func(ctx context.Context, w io.Writer) error {
		children := templ.GetChildren(ctx)
		ctx = templ.ClearChildren(ctx)
		set := make(map[string]bool, len(values))
		for _, v := range values {
			set[v] = true
		}
		return children.Render(context.WithValue(ctx, selectionKey{}, set), w)
	})
}

// ariaSelected is the aria-selected value of the option with value under
// the selection in ctx. The element writes the same once it upgrades.
func ariaSelected(ctx context.Context, value string) string {
	if set, _ := ctx.Value(selectionKey{}).(map[string]bool); set[value] {
		return "true"
	}
	return "false"
}

// selectSelection is the selection of a select or a single-value combobox.
// An unset value selects the option with value "", as the element does.
func selectSelection(value Attr[string]) []string {
	return []string{value.Or("")}
}

// comboboxSelection is the selection of a [Combobox]. In Multiple mode the
// value is a comma-separated list, split as parseValues in value-list.ts does.
func comboboxSelection(opts ComboboxOpts) []string {
	if !opts.Multiple.Or(false) {
		return selectSelection(opts.Value)
	}
	var values []string
	for v := range strings.SplitSeq(opts.Value.Or(""), ",") {
		if v = strings.TrimSpace(v); v != "" {
			values = append(values, v)
		}
	}
	return values
}
