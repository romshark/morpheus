package datastar

import (
	"context"
	"strings"
	"testing"
)

// TestIntentButtonAttrs tests that the button renders its saved state, binds
// aria-busy to its own request as "true" or "false", and names the busy
// signal from an id that isn't a JS identifier.
func TestIntentButtonAttrs(t *testing.T) {
	var b strings.Builder
	err := IntentButton(IntentButtonOpts{
		ID: "like-42", URL: "/posts/42/like", Pressed: true,
	}).Render(context.Background(), &b)
	if err != nil {
		t.Fatalf("render: %v", err)
	}
	got := b.String()
	for _, want := range []string{
		`id="like-42"`,
		`aria-pressed="true"`,
		`data-indicator="_like_42_busy"`,
		`data-attr:aria-busy="$_like_42_busy ? &#39;true&#39; : &#39;false&#39;"`,
		`data-on:click="@post(&#34;/posts/42/like&#34;)"`,
	} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %s in %s", want, got)
		}
	}
}
