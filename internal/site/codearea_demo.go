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

type codeareaLanguage struct {
	Names []string
	File  string
	Size  string   // min+gzip
	Loads []string // The files it imports, directly or not.
}

// codeareaLanguages lists the files of min/lang/ except lezer.js.
var codeareaLanguages = []codeareaLanguage{
	{[]string{"bash"}, "bash.js", "2.1 KB", nil},
	{[]string{"cpp"}, "cpp.js", "33 KB", []string{"lezer.js"}},
	{[]string{"css"}, "css.js", "8.1 KB", []string{"lezer.js"}},
	{[]string{"dotenv"}, "dotenv.js", "0.8 KB", nil},
	{[]string{"go"}, "go.js", "11 KB", []string{"lezer.js"}},
	{[]string{"html"}, "html.js", "6.4 KB", []string{"lezer.js", "css.js", "javascript.js"}},
	{[]string{"icu"}, "icu.js", "0.8 KB", nil},
	{[]string{"java"}, "java.js", "20 KB", []string{"lezer.js"}},
	{[]string{"javascript", "jsx"}, "javascript.js", "30 KB", []string{"lezer.js"}},
	{[]string{"json"}, "json.js", "0.4 KB", nil},
	{[]string{"markdown"}, "markdown.js", "12 KB", []string{"lezer.js"}},
	{[]string{"php"}, "php.js", "28 KB", []string{"lezer.js", "html.js", "css.js", "javascript.js"}},
	{[]string{"python"}, "python.js", "16 KB", []string{"lezer.js"}},
	{[]string{"rust"}, "rust.js", "29 KB", []string{"lezer.js"}},
	{[]string{"sass", "scss"}, "sass.js", "9.8 KB", []string{"lezer.js"}},
	{[]string{"sql"}, "sql.js", "1.8 KB", nil},
	{[]string{"templ"}, "templ.js", "2.5 KB", []string{"lezer.js", "go.js", "css.js", "javascript.js"}},
	{[]string{"toml"}, "toml.js", "0.9 KB", nil},
	{[]string{"typescript", "tsx"}, "typescript.js", "0.3 KB", []string{"lezer.js", "javascript.js"}},
	{[]string{"xml"}, "xml.js", "3.8 KB", []string{"lezer.js"}},
	{[]string{"yaml"}, "yaml.js", "5.2 KB", []string{"lezer.js"}},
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
	// dist/index.js of the npm package lezer-elixir
	import { parser } from "/static/lezer-elixir.js";

	customElements.whenDefined("neo-codearea").then((Codearea) => {
		Codearea.defineLanguage("elixir", lezerLanguage(parser));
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
