package site

import (
	"os"
	"regexp"
	"slices"
	"testing"
)

// TestCodeColorDefaults tests that the first /code-colors/ theme is the
// light-dark() values of neo-codearea.global.css, and that it leaves the
// optional tokens to the text color, as the CSS does.
func TestCodeColorDefaults(t *testing.T) {
	b, err := os.ReadFile("../../web/lib/neo-codearea/neo-codearea.global.css")
	if err != nil {
		t.Fatal(err)
	}
	re := regexp.MustCompile(`--neo-code-([a-z]+): light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\);`)
	css := map[string][2]string{}
	for _, m := range re.FindAllStringSubmatch(string(b), -1) {
		css[m[1]] = [2]string{m[2], m[3]}
	}
	theme := codeColorThemes[0]
	for _, c := range codeColorTokens {
		want, inCSS := css[c.Name]
		got, inTheme := theme.Colors[c.Name]
		delete(css, c.Name)
		switch {
		case c.Optional && (inCSS || inTheme):
			t.Errorf("%s: optional, but the CSS sets %v and the theme %v", c.Name, want, got)
		case !c.Optional && got != want:
			t.Errorf("%s: %v, want %v", c.Name, got, want)
		}
	}
	for name := range css {
		t.Errorf("--neo-code-%s: no row", name)
	}
}

// TestCodeColorThemes tests that every theme sets each row but the optional
// ones as 2 lowercase #rrggbb colors, and nothing else.
func TestCodeColorThemes(t *testing.T) {
	hex := regexp.MustCompile(`^#[0-9a-f]{6}$`)
	rows := slices.Concat(codeColorBase, codeColorTokens)
	names := map[string]bool{"custom": true}
	for _, theme := range codeColorThemes {
		if names[theme.Name] {
			t.Errorf("theme %q: name taken", theme.Name)
		}
		names[theme.Name] = true
		for _, r := range rows {
			if _, ok := theme.Colors[r.Name]; !ok && !r.Optional {
				t.Errorf("%s: no %s", theme.Name, r.Name)
			}
		}
		for name, c := range theme.Colors {
			if !slices.ContainsFunc(rows, func(r codeColorRow) bool { return r.Name == name }) {
				t.Errorf("%s: unknown row %s", theme.Name, name)
			}
			for _, v := range c {
				if !hex.MatchString(v) {
					t.Errorf("%s: %s: %q is no lowercase #rrggbb", theme.Name, name, v)
				}
			}
		}
	}
}
