package site

import (
	_ "embed"

	"github.com/romshark/morpheus/internal/site/examples"
)

func textDiffPlaygroundStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: textDiffPlaygroundDefaultHTML},
		{Label: "Code diff", HTML: textDiffCodeHTML},
		{Label: "Characters", HTML: textDiffCharactersHTML},
		{Label: "Lazy loading", HTML: textDiffLazyHTML, CSS: textDiffLazyCSS},
		{Label: "Side by side", HTML: textDiffSideBySideHTML, CSS: textDiffSideBySideCSS},
		{Label: "Styling parts", HTML: textDiffStyledHTML, CSS: textDiffStyledCSS},
	}
}

//go:embed examples/textdiff_default.html
var textDiffPlaygroundDefaultHTML string

var textDiffCharactersHTML = renderExampleHTML(examples.TextDiffCharacters())

//go:embed examples/textdiff_characters.templ
var textDiffCharactersTempl string

var textDiffCodeHTML = renderExampleHTML(examples.TextDiffCode())

//go:embed examples/textdiff_code.templ
var textDiffCodeTempl string

var textDiffLazyHTML = renderExampleHTML(examples.TextDiffLazy())

//go:embed examples/textdiff_lazy.templ
var textDiffLazyTempl string

//go:embed examples/textdiff_lazy.css
var textDiffLazyCSS string

var textDiffStyledHTML = renderExampleHTML(examples.TextDiffStyled())

//go:embed examples/textdiff_styled.templ
var textDiffStyledTempl string

//go:embed examples/textdiff_styled.css
var textDiffStyledCSS string

var textDiffSideBySideHTML = renderExampleHTML(examples.TextDiffSideBySide())

//go:embed examples/textdiff_side_by_side.templ
var textDiffSideBySideTempl string

//go:embed examples/textdiff_side_by_side.css
var textDiffSideBySideCSS string

var textDiffLiveHTML = renderExampleHTML(examples.TextDiffLive())

//go:embed examples/textdiff_live.templ
var textDiffLiveTempl string
