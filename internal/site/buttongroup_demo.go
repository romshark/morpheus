package site

import (
	_ "embed"

	"github.com/romshark/morpheus/internal/site/examples"
)

func buttongroupPlaygroundStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: buttongroupPlaygroundDefaultHTML},
		{Label: "Horizontal", HTML: buttongroupHorizontalHTML},
		{Label: "Vertical", HTML: buttongroupVerticalHTML},
		{Label: "Customization", HTML: buttongroupCustomizationHTML, CSS: buttongroupCustomizationCSS},
	}
}

//go:embed examples/buttongroup_default.html
var buttongroupPlaygroundDefaultHTML string

var buttongroupHorizontalHTML = renderExampleHTML(examples.ButtongroupHorizontal())

//go:embed examples/buttongroup_horizontal.templ
var buttongroupHorizontalTempl string

var buttongroupVerticalHTML = renderExampleHTML(examples.ButtongroupVertical())

//go:embed examples/buttongroup_vertical.templ
var buttongroupVerticalTempl string

var buttongroupCustomizationHTML = renderExampleHTML(examples.ButtongroupCustomization())

//go:embed examples/buttongroup_customization.templ
var buttongroupCustomizationTempl string

//go:embed examples/buttongroup_customization.css
var buttongroupCustomizationCSS string
