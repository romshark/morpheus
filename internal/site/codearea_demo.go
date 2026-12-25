package site

import (
	_ "embed"

	"github.com/romshark/morpheus/internal/site/examples"
)

// codeareaLanguageScript returns the tag that loads json.js from jsDelivr,
// pinned to the release the site was built from.
func codeareaLanguageScript(version string) string {
	return `<script type="module" src="https://cdn.jsdelivr.net/gh/romshark/morpheus@` +
		version + `/min/lang/json.js"></script>`
}

// codeareaPlaygroundStates leaves out Defining a language, whose script
// defines the language again on every patch.
func codeareaPlaygroundStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: codeareaPlaygroundDefaultHTML},
		{Label: "Syntax highlighting", HTML: codeareaHighlightingHTML},
		{Label: "Error marks", HTML: codeareaMarksHTML},
		{Label: "Line numbers", HTML: codeareaLineNumbersHTML},
		{Label: "No wrapping", HTML: codeareaNoWrapHTML},
		{Label: "Tab key", HTML: codeareaTabHTML},
		{Label: "Read-only", HTML: codeareaReadonlyHTML},
		{Label: "Token colors", HTML: codeareaColorsHTML, CSS: codeareaColorsCSS},
	}
}

func codeareaMorphStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Wrong type", HTML: codeareaMorph1HTML},
		{Label: "Out of range", HTML: codeareaMorph2HTML},
		{Label: "Valid", HTML: codeareaMorph3HTML},
	}
}

const codeareaLezerSnippet = `<script type="importmap">
	{
		"imports": {
			"@lezer/common": "/static/min/lang/lezer.js",
			"@lezer/highlight": "/static/min/lang/lezer.js",
			"@lezer/lr": "/static/min/lang/lezer.js"
		}
	}
</script>
<script type="module">
	import { lezerLanguage } from "/static/min/lang/lezer.js";
	// dist/index.js of the npm package @lezer/python
	import { parser } from "/static/lezer-python.js";

	customElements.whenDefined("neo-codearea").then((Codearea) => {
		Codearea.defineLanguage("python", lezerLanguage(parser));
	});
</script>`

//go:embed examples/codearea_default.html
var codeareaPlaygroundDefaultHTML string

var codeareaHighlightingHTML = renderExampleHTML(examples.CodeareaHighlighting())

//go:embed examples/codearea_highlighting.templ
var codeareaHighlightingTempl string

var codeareaLanguageHTML = renderExampleHTML(examples.CodeareaLanguage())

//go:embed examples/codearea_language.templ
var codeareaLanguageTempl string

var codeareaMarksHTML = renderExampleHTML(examples.CodeareaMarks())

//go:embed examples/codearea_marks.templ
var codeareaMarksTempl string

var codeareaLineNumbersHTML = renderExampleHTML(examples.CodeareaLineNumbers())

//go:embed examples/codearea_line_numbers.templ
var codeareaLineNumbersTempl string

var codeareaNoWrapHTML = renderExampleHTML(examples.CodeareaNoWrap())

//go:embed examples/codearea_no_wrap.templ
var codeareaNoWrapTempl string

var codeareaTabHTML = renderExampleHTML(examples.CodeareaTab())

//go:embed examples/codearea_tab.templ
var codeareaTabTempl string

var codeareaReadonlyHTML = renderExampleHTML(examples.CodeareaReadonly())

//go:embed examples/codearea_readonly.templ
var codeareaReadonlyTempl string

var codeareaColorsHTML = renderExampleHTML(examples.CodeareaColors())

//go:embed examples/codearea_colors.templ
var codeareaColorsTempl string

//go:embed examples/codearea_colors.css
var codeareaColorsCSS string

//go:embed examples/codearea_morph_1.html
var codeareaMorph1HTML string

//go:embed examples/codearea_morph_2.html
var codeareaMorph2HTML string

//go:embed examples/codearea_morph_3.html
var codeareaMorph3HTML string
