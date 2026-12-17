package site

import (
	_ "embed"

	"github.com/romshark/morpheus/internal/site/examples"
)

func listPlaygroundStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: listDefaultHTML},
		{Label: "Table", HTML: listTableHTML, CSS: listTableCSS},
		{Label: "Check box toggle", HTML: listCheckHTML, CSS: listCheckCSS},
	}
}

func listMorphStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: listMorphDefaultHTML, CSS: listMorphCSS},
		{Label: "Add messages", HTML: listMorphAddedHTML, CSS: listMorphCSS},
		{Label: "Remove messages", HTML: listMorphRemovedHTML, CSS: listMorphCSS},
		{Label: "Disable messages", HTML: listMorphDisabledHTML, CSS: listMorphCSS},
	}
}

//go:embed examples/list_default.html
var listDefaultHTML string

//go:embed examples/list_morph_default.html
var listMorphDefaultHTML string

//go:embed examples/list_morph_added.html
var listMorphAddedHTML string

//go:embed examples/list_morph_removed.html
var listMorphRemovedHTML string

//go:embed examples/list_morph_disabled.html
var listMorphDisabledHTML string

//go:embed examples/list_morph.css
var listMorphCSS string

var listTableHTML = renderExampleHTML(examples.ListTable())

//go:embed examples/list_table.templ
var listTableTempl string

//go:embed examples/list_table.css
var listTableCSS string

var listCheckHTML = renderExampleHTML(examples.ListCheck())

//go:embed examples/list_check.templ
var listCheckTempl string

//go:embed examples/list_check.css
var listCheckCSS string
