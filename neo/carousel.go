package neo

import (
	"maps"
	"strings"

	"github.com/a-h/templ"
)

// carouselRenderAttrs mirrors spacing into --_neo-carousel-spacing, which
// the kit's neo-carousel:not(:defined) rule applies until upgrade. The
// element sets the gap from the attribute only once its script runs.
func carouselRenderAttrs(spacing Attr[CSSUnit], attrs templ.Attributes) templ.Attributes {
	value := strings.TrimSpace(spacing.Or(""))
	if value == "" {
		return attrs
	}
	out := make(templ.Attributes, len(attrs)+1)
	maps.Copy(out, attrs)
	decl := "--_neo-carousel-spacing:" + value + ";"
	if style, ok := attrString(attrs["style"]); ok {
		out["style"] = appendCSS(style, decl)
	} else {
		out["style"] = decl
	}
	return out
}
