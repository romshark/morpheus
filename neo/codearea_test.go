package neo

import (
	"context"
	"io"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

// TestCodeareaAttrs tests that set options render as attributes, unset ones
// render nothing, and [CodeMark] children render inside the element.
func TestCodeareaAttrs(t *testing.T) {
	mark := templ.ComponentFunc(func(ctx context.Context, w io.Writer) error {
		text := templ.ComponentFunc(func(_ context.Context, w io.Writer) error {
			_, err := io.WriteString(w, "Unknown argument")
			return err
		})
		return CodeMark(CodeMarkOpts{Start: Set(4), End: Set(8)}).Render(templ.WithChildren(ctx, text), w)
	})
	for _, tc := range []struct {
		name     string
		opts     CodeareaOpts
		children templ.Component
		want     string
	}{
		{"unset", CodeareaOpts{}, nil,
			`<neo-codearea id="c"></neo-codearea>`},
		{"set", CodeareaOpts{
			Name:        Set("message"),
			Value:       Set("Hi {nmae}\n\"there\""),
			Language:    Set("icu"),
			Readonly:    Set(true),
			LineNumbers: Set(false),
			Wrap:        Set(CodeareaWrapOff),
			Tab:         Set(CodeareaTabIndent),
			Indent:      Set(CodeareaIndentSpaces(4)),
			Spellcheck:  Set(true),
		}, nil, "<neo-codearea name=\"message\" value=\"Hi {nmae}\n&#34;there&#34;\" language=\"icu\"" +
			` readonly line-numbers="false" wrap="off" tab="indent" indent="4" spellcheck id="c"></neo-codearea>`},
		{"disabled", CodeareaOpts{Disabled: Set(true)}, nil,
			`<neo-codearea disabled id="c"></neo-codearea>`},
		{"disabled false renders nothing", CodeareaOpts{Disabled: Set(false)}, nil,
			`<neo-codearea id="c"></neo-codearea>`},
		{"mark", CodeareaOpts{Value: Set("Hi {nmae}")}, mark,
			`<neo-codearea value="Hi {nmae}" id="c"><neo-code-mark start="4" end="8">Unknown argument</neo-code-mark></neo-codearea>`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var b strings.Builder
			ctx := context.Background()
			if tc.children != nil {
				ctx = templ.WithChildren(ctx, tc.children)
			}
			if err := CodeareaAttrs(tc.opts, templ.Attributes{"id": "c"}).Render(ctx, &b); err != nil {
				t.Fatalf("render: %v", err)
			}
			if got := b.String(); got != tc.want {
				t.Errorf("want %s, got %s", tc.want, got)
			}
		})
	}
}
