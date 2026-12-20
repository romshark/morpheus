package neo

import (
	"bytes"
	"context"
	"maps"
	"os"
	"regexp"
	"strings"
	"testing"

	"github.com/a-h/templ"
)

func TestDetectPlatform(t *testing.T) {
	cases := map[string]Platform{
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)": PlatformMacOS,
		"Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)":        PlatformIOS,
		"Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)":   PlatformIOS,
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64)":       PlatformWindows,
		"Mozilla/5.0 (X11; Linux x86_64)":                 PlatformLinux,
		"Mozilla/5.0 (Linux; Android 14)":                 PlatformAndroid,
		"Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)":        PlatformChromeOS,
		"Notes/1.0 CFNetwork/1410.0.3 Darwin/22.6.0":      PlatformOther,
		"": PlatformOther,
	}
	for ua, want := range cases {
		if got := DetectPlatform(ua); got != want {
			t.Errorf("DetectPlatform(%q) = %q, want %q", ua, got, want)
		}
	}
}

// TestFormatKeyMatchesClient tests that formatKey matches
// web/lib/platform.ts. The SSR pre-render then equals what the browser
// renders (no flash on reconcile).
func TestFormatKeyMatchesClient(t *testing.T) {
	cases := []struct {
		key  string
		p    Platform
		want string
	}{
		{"mod", PlatformMacOS, "⌘"},
		{"mod", PlatformWindows, "Ctrl"},
		{"mod", PlatformLinux, "Ctrl"},
		{"shift", PlatformMacOS, "⇧"},
		{"shift", PlatformWindows, "Shift"},
		{"alt", PlatformMacOS, "⌥"},
		{"enter", PlatformMacOS, "↩"},
		{"enter", PlatformWindows, "Enter"},
		{"del", PlatformWindows, "Delete"},
		{"escape", PlatformWindows, "Esc"},
		{"k", PlatformMacOS, "K"},
		{"k", PlatformWindows, "K"},
	}
	for _, c := range cases {
		if got := formatKey(c.key, c.p); got != c.want {
			t.Errorf("formatKey(%q, %q) = %q, want %q", c.key, c.p, got, c.want)
		}
	}
}

// TestKeyLabelsMatchClient tests that the key and modifier tables equal
// the ones in web/lib/platform.ts. A <neo-kbd> pre-rendered on the server
// then shows the label the client renders after upgrade.
func TestKeyLabelsMatchClient(t *testing.T) {
	src, err := os.ReadFile("../web/lib/platform.ts")
	if err != nil {
		t.Fatal(err)
	}
	// An entry is `key: "value",` or `" ": "value",`; comment lines don't match.
	entry := regexp.MustCompile(`(?m)^\s*(?:"([^"]*)"|([a-z]+)):\s*"([^"]*)",`)
	tables := map[string]map[string]string{
		"KEY_ALIASES":           keyAliases,
		"KEY_GLYPHS_APPLE":      keyGlyphsApple,
		"KEY_LABELS_OTHER":      keyLabelsOther,
		"MODIFIER_GLYPHS_APPLE": modifierGlyphsApple,
		"MODIFIER_LABELS_OTHER": modifierLabelsOther,
	}
	for name, want := range tables {
		body := regexp.MustCompile(`(?s)const ` + name + `: Record<string, string> = \{(.*?)\n\};`).FindSubmatch(src)
		if body == nil {
			t.Errorf("platform.ts has no %s", name)
			continue
		}
		got := map[string]string{}
		for _, e := range entry.FindAllSubmatch(body[1], -1) {
			got[string(e[1])+string(e[2])] = string(e[3])
		}
		if !maps.Equal(got, want) {
			t.Errorf("%s: platform.ts has %v, Go has %v", name, got, want)
		}
	}
}

// TestPlatformShown tests that platforms set true are an OR, false
// excludes one, and with none set true every platform not excluded shows.
func TestPlatformShown(t *testing.T) {
	cases := []struct {
		cmds map[Platform]bool
		p    Platform
		want bool
	}{
		{nil, PlatformWindows, true},
		{nil, PlatformOther, true},
		{map[Platform]bool{PlatformMacOS: true, PlatformLinux: true}, PlatformLinux, true},
		{map[Platform]bool{PlatformMacOS: true, PlatformLinux: true}, PlatformWindows, false},
		{map[Platform]bool{PlatformMacOS: true}, PlatformOther, false},
		{map[Platform]bool{PlatformWindows: false}, PlatformWindows, false},
		{map[Platform]bool{PlatformWindows: false}, PlatformAndroid, true},
		{map[Platform]bool{PlatformWindows: false}, PlatformOther, true},
		{map[Platform]bool{PlatformMacOS: true, PlatformWindows: false}, PlatformWindows, false},
	}
	for _, c := range cases {
		if got := platformShown(c.cmds, c.p); got != c.want {
			t.Errorf("platformShown(%v, %q) = %v, want %v", c.cmds, c.p, got, c.want)
		}
	}
}

func renderComponent(t *testing.T, c templ.Component) string {
	t.Helper()
	var b bytes.Buffer
	if err := c.Render(context.Background(), &b); err != nil {
		t.Fatalf("render: %v", err)
	}
	return b.String()
}

func TestKbdServerPrerender(t *testing.T) {
	out := renderComponent(t, Kbd(KbdOpts{Key: Set("mod"), UserAgent: Set("Mozilla/5.0 (Windows NT 10.0)")}))
	if !strings.Contains(out, "Ctrl") {
		t.Errorf("kbd SSR want Ctrl glyph pre-rendered, got %q", out)
	}
}

// TestKbdNeutralLabel tests that without a User-Agent a label that is the
// same on every platform renders, and a platform-specific one does not.
func TestKbdNeutralLabel(t *testing.T) {
	for _, tc := range []struct{ key, want string }{
		{"i", `<neo-kbd key="i">I</neo-kbd>`},
		{"up", `<neo-kbd key="up">↑</neo-kbd>`},
		{"space", `<neo-kbd key="space">Space</neo-kbd>`},
		{"mod", `<neo-kbd key="mod"></neo-kbd>`},
		{"enter", `<neo-kbd key="enter"></neo-kbd>`},
	} {
		if got := renderComponent(t, Kbd(KbdOpts{Key: Set(tc.key)})); got != tc.want {
			t.Errorf("key %q: want %s, got %s", tc.key, tc.want, got)
		}
	}
}

func TestIfPlatformServerPrerender(t *testing.T) {
	opts := IfPlatformOpts{MacOS: Set(true), IOS: Set(true), Windows: Set(false)}
	opts.UserAgent = Set("Mozilla/5.0 (Macintosh)")
	match := renderComponent(t, IfPlatform(opts))
	if !strings.Contains(match, "display:contents") {
		t.Errorf("matching branch should be pre-shown, got %q", match)
	}
	for _, want := range []string{" macos", " ios", `windows="false"`} {
		if !strings.Contains(match, want) {
			t.Errorf("want %s, got %q", want, match)
		}
	}
	opts.UserAgent = Set("Mozilla/5.0 (Windows NT 10.0)")
	if miss := renderComponent(t, IfPlatform(opts)); strings.Contains(miss, "display:contents") {
		t.Errorf("non-matching branch should stay hidden, got %q", miss)
	}
}
