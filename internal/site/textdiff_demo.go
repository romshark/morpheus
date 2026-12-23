package site

import (
	_ "embed"

	"github.com/romshark/morpheus/internal/site/examples"
)

func textDiffPlaygroundStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: textDiffPlaygroundDefaultHTML},
		{Label: "Characters", HTML: textDiffCharactersHTML},
		{Label: "Lines", HTML: textDiffLinesHTML},
		{Label: "Line numbers", HTML: textDiffLineNumbersHTML},
		{Label: "Lazy loading", HTML: textDiffLazyHTML, CSS: textDiffLazyCSS},
		{Label: "Styling parts", HTML: textDiffStyledHTML, CSS: textDiffStyledCSS},
		{Label: "One side", HTML: textDiffOneSideHTML, CSS: textDiffOneSideCSS},
		{Label: "Ignoring whitespace", HTML: textDiffIgnoreWhitespaceHTML, CSS: textDiffIgnoreWhitespaceCSS},
		{Label: "Side by side", HTML: textDiffSideBySideHTML, CSS: textDiffSideBySideCSS},
		{Label: "Unchanged texts", HTML: textDiffUnchangedHTML, CSS: textDiffUnchangedCSS},
	}
}

func textDiffMorphStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Revision 2", HTML: textDiffMorph1HTML},
		{Label: "Revision 3", HTML: textDiffMorph2HTML},
		{Label: "Revision 4", HTML: textDiffMorph3HTML},
	}
}

//go:embed examples/textdiff_default.html
var textDiffPlaygroundDefaultHTML string

var textDiffCharactersHTML = renderExampleHTML(examples.TextDiffCharacters())

//go:embed examples/textdiff_characters.templ
var textDiffCharactersTempl string

var textDiffLinesHTML = renderExampleHTML(examples.TextDiffLines())

//go:embed examples/textdiff_lines.templ
var textDiffLinesTempl string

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

var textDiffOneSideHTML = renderExampleHTML(examples.TextDiffOneSide())

//go:embed examples/textdiff_one_side.templ
var textDiffOneSideTempl string

//go:embed examples/textdiff_one_side.css
var textDiffOneSideCSS string

var textDiffIgnoreWhitespaceHTML = renderExampleHTML(examples.TextDiffIgnoreWhitespace())

//go:embed examples/textdiff_ignore_whitespace.templ
var textDiffIgnoreWhitespaceTempl string

//go:embed examples/textdiff_ignore_whitespace.css
var textDiffIgnoreWhitespaceCSS string

var textDiffSideBySideHTML = renderExampleHTML(examples.TextDiffSideBySide())

//go:embed examples/textdiff_side_by_side.templ
var textDiffSideBySideTempl string

//go:embed examples/textdiff_side_by_side.css
var textDiffSideBySideCSS string

var textDiffLineNumbersHTML = renderExampleHTML(examples.TextDiffLineNumbers())

//go:embed examples/textdiff_line_numbers.templ
var textDiffLineNumbersTempl string

var textDiffUnchangedHTML = renderExampleHTML(examples.TextDiffUnchanged())

//go:embed examples/textdiff_unchanged.templ
var textDiffUnchangedTempl string

//go:embed examples/textdiff_unchanged.css
var textDiffUnchangedCSS string

//go:embed examples/textdiff_morph_1.html
var textDiffMorph1HTML string

//go:embed examples/textdiff_morph_2.html
var textDiffMorph2HTML string

//go:embed examples/textdiff_morph_3.html
var textDiffMorph3HTML string

var textDiffLiveHTML = renderExampleHTML(examples.TextDiffLive())

//go:embed examples/textdiff_live.templ
var textDiffLiveTempl string
