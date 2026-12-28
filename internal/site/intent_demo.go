package site

import (
	_ "embed"

	"github.com/romshark/morpheus/internal/site/examples"
)

func intentPlaygroundStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: intentPlaygroundDefaultHTML},
		{Label: "Response times", HTML: intentTimingHTML},
		{Label: "Failed save", HTML: intentFailureHTML},
		{Label: "Pressed on load", HTML: intentPressedHTML},
		{Label: "Heartbeat", HTML: intentBeatHTML},
		{Label: "Effects off", HTML: intentQuietHTML, CSS: intentQuietCSS},
	}
}

//go:embed examples/intent_default.html
var intentPlaygroundDefaultHTML string

var intentTimingHTML = renderExampleHTML(examples.IntentTiming())

//go:embed examples/intent_timing.templ
var intentTimingTempl string

var intentFailureHTML = renderExampleHTML(examples.IntentFailure())

//go:embed examples/intent_failure.templ
var intentFailureTempl string

var intentPressedHTML = renderExampleHTML(examples.IntentPressed())

//go:embed examples/intent_pressed.templ
var intentPressedTempl string

var intentBeatHTML = renderExampleHTML(examples.IntentBeat())

//go:embed examples/intent_beat.templ
var intentBeatTempl string

var intentQuietHTML = renderExampleHTML(examples.IntentQuiet())

//go:embed examples/intent_quiet.templ
var intentQuietTempl string

//go:embed examples/intent_quiet.css
var intentQuietCSS string

var intentServerHTML = renderExampleHTML(examples.IntentServer(false))

//go:embed examples/intent_server.templ
var intentServerTempl string

//go:embed static/sim/intent/like.js
var intentLikeScript string

var intentSaveStatusHTML = renderExampleHTML(examples.IntentSaveStatus())

//go:embed examples/intent_save_status.templ
var intentSaveStatusTempl string

//go:embed static/sim/intent/draft.js
var intentDraftScript string
