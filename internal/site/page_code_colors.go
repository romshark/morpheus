package site

import (
	"math"
	"strconv"
	"strings"

	"github.com/romshark/morpheus/neo"
)

// codeColorRow is a row of the /code-colors/ table.
type codeColorRow struct {
	Name, Label string
	// Hint is code of the kind the token colors.
	Hint string
	// Optional marks a token that keeps the text color. It gets a variable
	// in the CSS only once it has its own color.
	Optional bool
}

// codeColorBase rows color the previews and the contrast badges only.
// The codearea takes its background and text color from the theme.
var codeColorBase = []codeColorRow{
	{Name: "background", Label: "Background"},
	{Name: "text", Label: "Text"},
}

// codeColorTokens are in the order of TOKEN_CSS in code-language.ts.
var codeColorTokens = []codeColorRow{
	{Name: "comment", Label: "Comment", Hint: "// note"},
	{Name: "keyword", Label: "Keyword", Hint: "return"},
	{Name: "string", Label: "String", Hint: `"text"`},
	{Name: "number", Label: "Number", Hint: "42"},
	{Name: "constant", Label: "Constant", Hint: "true"},
	{Name: "variable", Label: "Variable", Hint: "count", Optional: true},
	{Name: "function", Label: "Function", Hint: "greet()"},
	{Name: "type", Label: "Type", Hint: "User"},
	{Name: "property", Label: "Property", Hint: "user.name"},
	{Name: "tag", Label: "Tag", Hint: "<div>"},
	{Name: "attribute", Label: "Attribute", Hint: "class="},
	{Name: "operator", Label: "Operator", Hint: "+="},
	{Name: "punctuation", Label: "Punctuation", Hint: "; ,", Optional: true},
	{Name: "bracket", Label: "Bracket", Hint: "( ) { }", Optional: true},
}

// codeColorTheme is a preset of the theme select. Colors holds the light
// and the dark value of each row, and leaves out an optional token that
// keeps the text color.
type codeColorTheme struct {
	Name   string               `json:"name"`
	Label  string               `json:"label"`
	Colors map[string][2]string `json:"colors"`
}

// color is the value of row in the light or the dark preview.
func (t codeColorTheme) color(row string, dark bool) string {
	i := 0
	if dark {
		i = 1
	}
	if c, ok := t.Colors[row]; ok {
		return c[i]
	}
	return t.Colors["text"][i]
}

// codeColorThemes start with the defaults of neo-codearea.global.css, which
// are GitHub Light Default and Dark Default with their editor colors.
var codeColorThemes = []codeColorTheme{
	{"github", "GitHub", map[string][2]string{
		"background": {"#ffffff", "#0d1117"},
		"text":       {"#1f2328", "#f0f6fc"},
		"comment":    {"#59636e", "#9198a1"},
		"keyword":    {"#cf222e", "#ff7b72"},
		"string":     {"#0a3069", "#a5d6ff"},
		"number":     {"#0550ae", "#79c0ff"},
		"constant":   {"#0550ae", "#79c0ff"},
		"function":   {"#6639ba", "#d2a8ff"},
		"type":       {"#953800", "#ffa657"},
		"property":   {"#0550ae", "#79c0ff"},
		"tag":        {"#0550ae", "#7ee787"},
		"attribute":  {"#0550ae", "#79c0ff"},
		"operator":   {"#cf222e", "#ff7b72"},
	}},
	{"one", "Atom One", map[string][2]string{
		"background": {"#fafafa", "#282c34"},
		"text":       {"#383a42", "#abb2bf"},
		"comment":    {"#a0a1a7", "#5c6370"},
		"keyword":    {"#a626a4", "#c678dd"},
		"string":     {"#50a14f", "#98c379"},
		"number":     {"#986801", "#d19a66"},
		"constant":   {"#986801", "#d19a66"},
		"variable":   {"#e45649", "#e06c75"},
		"function":   {"#4078f2", "#61afef"},
		"type":       {"#c18401", "#e5c07b"},
		"property":   {"#e45649", "#e06c75"},
		"tag":        {"#e45649", "#e06c75"},
		"attribute":  {"#986801", "#d19a66"},
		"operator":   {"#0184bc", "#56b6c2"},
	}},
	{"solarized", "Solarized", map[string][2]string{
		"background": {"#fdf6e3", "#002b36"},
		"text":       {"#657b83", "#839496"},
		"comment":    {"#93a1a1", "#586e75"},
		"keyword":    {"#859900", "#859900"},
		"string":     {"#2aa198", "#2aa198"},
		"number":     {"#d33682", "#d33682"},
		"constant":   {"#cb4b16", "#cb4b16"},
		"function":   {"#268bd2", "#268bd2"},
		"type":       {"#b58900", "#b58900"},
		"property":   {"#6c71c4", "#6c71c4"},
		"tag":        {"#268bd2", "#268bd2"},
		"attribute":  {"#b58900", "#b58900"},
		"operator":   {"#859900", "#859900"},
	}},
	{"gruvbox", "Gruvbox", map[string][2]string{
		"background": {"#fbf1c7", "#282828"},
		"text":       {"#3c3836", "#ebdbb2"},
		"comment":    {"#928374", "#928374"},
		"keyword":    {"#9d0006", "#fb4934"},
		"string":     {"#79740e", "#b8bb26"},
		"number":     {"#8f3f71", "#d3869b"},
		"constant":   {"#8f3f71", "#d3869b"},
		"function":   {"#427b58", "#8ec07c"},
		"type":       {"#b57614", "#fabd2f"},
		"property":   {"#076678", "#83a598"},
		"tag":        {"#076678", "#83a598"},
		"attribute":  {"#b57614", "#fabd2f"},
		"operator":   {"#af3a03", "#fe8019"},
	}},
	{"catppuccin", "Catppuccin", map[string][2]string{
		"background":  {"#eff1f5", "#1e1e2e"},
		"text":        {"#4c4f69", "#cdd6f4"},
		"comment":     {"#7c7f93", "#9399b2"},
		"keyword":     {"#8839ef", "#cba6f7"},
		"string":      {"#40a02b", "#a6e3a1"},
		"number":      {"#fe640b", "#fab387"},
		"constant":    {"#fe640b", "#fab387"},
		"function":    {"#1e66f5", "#89b4fa"},
		"type":        {"#df8e1d", "#f9e2af"},
		"property":    {"#7287fd", "#b4befe"},
		"tag":         {"#1e66f5", "#89b4fa"},
		"attribute":   {"#df8e1d", "#f9e2af"},
		"operator":    {"#04a5e5", "#89dceb"},
		"punctuation": {"#7c7f93", "#9399b2"},
		"bracket":     {"#7c7f93", "#9399b2"},
	}},
	{"tokyo-night", "Tokyo Night", map[string][2]string{
		"background": {"#e1e2e7", "#1a1b26"},
		"text":       {"#3760bf", "#c0caf5"},
		"comment":    {"#848cb5", "#565f89"},
		"keyword":    {"#9854f1", "#bb9af7"},
		"string":     {"#587539", "#9ece6a"},
		"number":     {"#b15c00", "#ff9e64"},
		"constant":   {"#b15c00", "#ff9e64"},
		"function":   {"#2e7de9", "#7aa2f7"},
		"type":       {"#188092", "#2ac3de"},
		"property":   {"#387068", "#73daca"},
		"tag":        {"#f52a65", "#f7768e"},
		"attribute":  {"#9854f1", "#bb9af7"},
		"operator":   {"#006a83", "#89ddff"},
	}},
}

// codeColorsData is the page's JSON for code-colors.ts.
type codeColorsData struct {
	Samples []codeColorSample `json:"samples"`
	Themes  []codeColorTheme  `json:"themes"`
}

// codeColorsCSS is the CSS of the first theme. code-colors.ts writes the
// same format on every change.
func codeColorsCSS() string {
	t := codeColorThemes[0]
	var b strings.Builder
	b.WriteString(":root {\n")
	for _, c := range codeColorTokens {
		if _, ok := t.Colors[c.Name]; !ok {
			continue
		}
		light, dark := t.color(c.Name, false), t.color(c.Name, true)
		v := light
		if dark != light {
			v = "light-dark(" + light + ", " + dark + ")"
		}
		b.WriteString("\t--neo-code-" + c.Name + ": " + v + ";\n")
	}
	b.WriteString("}\n")
	return b.String()
}

// codeColorsPreviewStyle sets the colors of the first theme in 1 preview.
func codeColorsPreviewStyle(dark bool) string {
	t := codeColorThemes[0]
	scheme := "light"
	if dark {
		scheme = "dark"
	}
	s := "color-scheme: " + scheme +
		"; --neo-textarea-bg: " + t.color("background", dark) +
		"; --neo-textarea-color: " + t.color("text", dark)
	for _, c := range codeColorTokens {
		if _, ok := t.Colors[c.Name]; ok {
			s += "; --neo-code-" + c.Name + ": " + t.color(c.Name, dark)
		}
	}
	return s
}

// codeColorContrast is the WCAG 2.2 contrast ratio of 2 #rrggbb colors.
func codeColorContrast(a, b string) float64 {
	la, lb := codeColorLuminance(a), codeColorLuminance(b)
	return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
}

func codeColorLuminance(hex string) float64 {
	n, _ := strconv.ParseUint(hex[1:], 16, 32)
	ch := func(shift uint) float64 {
		c := float64(n>>shift&0xff) / 255
		if c <= 0.04045 {
			return c / 12.92
		}
		return math.Pow((c+0.055)/1.055, 2.4)
	}
	return 0.2126*ch(16) + 0.7152*ch(8) + 0.0722*ch(0)
}

// codeColorBadge is the text of a contrast badge, as code-colors.ts
// writes it.
func codeColorBadge(fg, bg string) string {
	return strconv.FormatFloat(codeColorContrast(fg, bg), 'f', 1, 64) + ":1"
}

// codeColorsField is the hex field's value. An optional token's is empty,
// which shows [codeColorsPlaceholder].
func codeColorsField(c codeColorRow, v string) string {
	if c.Optional {
		return ""
	}
	return v
}

func codeColorsPlaceholder(c codeColorRow) neo.Attr[string] {
	if c.Optional {
		return neo.Set("text color")
	}
	return neo.Attr[string]{}
}

// codeColorsDisabled disables an optional token's field. It renders no
// disabled="false", which disables a form-associated element.
func codeColorsDisabled(c codeColorRow) neo.Attr[bool] {
	if c.Optional {
		return neo.Set(true)
	}
	return neo.Attr[bool]{}
}

// codeColorsBadgeVariant flags a contrast under the WCAG AA minimum for
// body text.
func codeColorsBadgeVariant(fg, bg string) neo.Attr[neo.BadgeVariant] {
	if codeColorContrast(fg, bg) < 4.5 {
		return neo.Set(neo.BadgeVariantDanger)
	}
	return neo.Attr[neo.BadgeVariant]{}
}

// codeColorSample is a preview text. Language names its min/lang script.
// Before is an earlier version of Value, which the diff preview compares.
type codeColorSample struct {
	Language string `json:"language"`
	Label    string `json:"label"`
	Value    string `json:"value"`
	Before   string `json:"before"`
}

// codeColorSampleOf makes Before from value by replacing each edits[i]
// with edits[i+1].
func codeColorSampleOf(language, label, value string, edits ...string) codeColorSample {
	before := value
	for i := 0; i < len(edits); i += 2 {
		if strings.Count(before, edits[i]) != 1 {
			panic(language + " sample: " + strconv.Quote(edits[i]) + " is not there once")
		}
		before = strings.Replace(before, edits[i], edits[i+1], 1)
	}
	return codeColorSample{Language: language, Label: label, Value: value, Before: before}
}

// codeColorSample0 is the sample the previews show first.
func codeColorSample0() codeColorSample {
	for _, s := range codeColorSamples {
		if s.Language == "typescript" {
			return s
		}
	}
	panic("no typescript sample")
}

const codeColorFence = "```"

// codeColorSamples cover every token type between them.
var codeColorSamples = []codeColorSample{
	codeColorSampleOf("css", "CSS", `/* A card that lifts on hover. */
@import url("theme.css");

.card[data-variant="raised"] {
	padding: 1rem 1.5rem;
	border: 1px solid #d0d7de;
	transition: transform 150ms ease-out;
}

.card:hover {
	transform: translateY(-2px) !important;
}

@media (width < 40rem) {
	.card { padding: calc(var(--gap) * 2); }
}`,
		"\ttransition: transform 150ms ease-out;\n", "",
		"translateY(-2px) !important", "translateY(-1px)",
	),
	codeColorSampleOf("go", "Go", `// Package cache keeps recent results in memory.
package cache

import "time"

type Entry struct {
	Value   string
	Expires time.Time
}

// New returns an empty cache.
func New() *Cache {
	return &Cache{entries: make(map[string]Entry)}
}

// Get returns the entry for key, or false once it has expired.
func (c *Cache) Get(key string) (Entry, bool) {
	e, ok := c.entries[key]
	if !ok || time.Now().After(e.Expires) {
		return Entry{}, false
	}
	c.hits += 1
	return e, true
}`,
		"\tc.hits += 1\n", "",
		"if !ok || time.Now().After(e.Expires) {", "if !ok {",
	),
	codeColorSampleOf("html", "HTML", `<!-- A sign-in form. -->
<form action="/login" method="post">
	<label for="email">Email</label>
	<input id="email" name="email" type="email" required>
	<button type="submit">Sign in</button>
</form>
<style>
	form { display: grid; gap: 0.5rem; }
</style>
<script type="module">
	const form = document.querySelector("form");
	form.addEventListener("submit", () => console.log(42));
</script>`,
		`type="email" required>`, `type="text">`,
		"Sign in", "Log in",
	),
	codeColorSampleOf("json", "JSON", `{
	"name": "shop-web",
	"version": "1.4.0",
	"private": true,
	"port": 8443,
	"proxy": null,
	"origins": ["https://shop.example.com"],
	"build": { "minify": true, "target": "es2022" }
}`,
		`"version": "1.4.0"`, `"version": "1.3.2"`,
		"\t\"proxy\": null,\n", "",
	),
	codeColorSampleOf("markdown", "Markdown", `# Release notes

Version **1.4** adds a *dark* theme and [new docs](https://example.com/docs).

- Faster startup
- A `+"`--verbose`"+` flag

> Upgrading from 1.3 needs no changes.

`+codeColorFence+`go
fmt.Println("Hello, 1.4")
`+codeColorFence,
		"- A `--verbose` flag\n", "",
		"Hello, 1.4", "Hello, 1.3",
	),
	codeColorSampleOf("python", "Python", `# Counts the words in a file.
from collections import Counter


class WordCounter:
    def __init__(self, path: str, limit: int = 10):
        self.path = path
        self.limit = limit

    def top(self) -> list[tuple[str, int]]:
        with open(self.path) as f:
            words = f.read().lower().split()
        return Counter(words).most_common(self.limit)


if __name__ == "__main__":
    print(WordCounter("notes.txt").top(), None)`,
		"limit: int = 10", "limit: int = 5",
		".lower().split()", ".split()",
	),
	codeColorSampleOf("sql", "SQL", `-- The top customers by revenue this year.
SELECT c.name, SUM(o.total) AS revenue
FROM customers AS c
JOIN orders AS o ON o.customer_id = c.id
WHERE o.created_at >= '2026-01-01'
	AND o.status <> 'cancelled'
	AND o.refunded IS NOT TRUE
GROUP BY c.name
HAVING SUM(o.total) > 1000
ORDER BY revenue DESC
LIMIT 10;`,
		"\tAND o.refunded IS NOT TRUE\n", "",
		"LIMIT 10;", "LIMIT 5;",
	),
	codeColorSampleOf("templ", "templ", `// UserCard shows a user, with a badge for admins.
templ UserCard(user User, compact bool) {
	<article class="user-card" data-id={ user.ID }>
		<h2>{ user.Name }</h2>
		if !compact {
			<p>Joined in { strconv.Itoa(user.Year) }</p>
		}
		if user.Admin {
			@neo.Badge(neo.BadgeOpts{}) {
				Admin
			}
		}
	</article>
}`,
		"Joined in { strconv.Itoa(user.Year) }", "Joined { user.Joined }",
		"\t\tif user.Admin {\n\t\t\t@neo.Badge(neo.BadgeOpts{}) {\n\t\t\t\tAdmin\n\t\t\t}\n\t\t}\n", "",
	),
	codeColorSampleOf("typescript", "TypeScript", `// Fetches a user and greets them.
import { fetchJSON } from "./http";

interface User {
	id: number;
	name: string;
	admin?: boolean;
}

export async function greet(id: number): Promise<string> {
	const user: User = await fetchJSON("/users/" + id);
	if (user.admin === true) return "Welcome back";
	let visits = 0;
	visits += 1;
	return "Hello, " + user.name + "!";
}`,
		"\tadmin?: boolean;\n", "",
		"\tif (user.admin === true) return \"Welcome back\";\n", "",
		`"Hello, " + user.name + "!"`, `"Hello " + user.name`,
	),
	codeColorSampleOf("yaml", "YAML", `# Deploys the web service.
service:
  name: web
  replicas: 3
  public: true
  image: "ghcr.io/example/web:1.4.0"
  env:
    - name: LOG_LEVEL
      value: debug
  limits: { cpu: 0.5, memory: 512Mi }`,
		"replicas: 3", "replicas: 2",
		"memory: 512Mi", "memory: 256Mi",
	),
}
