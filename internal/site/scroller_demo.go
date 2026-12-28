package site

import (
	_ "embed"

	"github.com/romshark/morpheus/internal/site/examples"
)

func scrollerPlaygroundStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: scrollerDefaultHTML},
		{Label: "Navigation bar", HTML: scrollerNavbarHTML, CSS: scrollerNavbarCSS},
		{Label: "Cards", HTML: scrollerCardsHTML, CSS: scrollerCardsCSS},
		{Label: "Vertical", HTML: scrollerVerticalHTML, CSS: scrollerVerticalCSS},
		{Label: "Customized", HTML: scrollerCustomizedHTML, CSS: scrollerCustomizedCSS},
		{Label: "Snap", HTML: scrollerSnapHTML, CSS: scrollerSnapCSS},
	}
}

//go:embed examples/scroller_default.html
var scrollerDefaultHTML string

var scrollerNavbarHTML = renderExampleHTML(examples.ScrollerNavbar())

//go:embed examples/scroller_navbar.templ
var scrollerNavbarTempl string

//go:embed examples/scroller_navbar.css
var scrollerNavbarCSS string

var scrollerCardsHTML = renderExampleHTML(examples.ScrollerCards())

//go:embed examples/scroller_cards.templ
var scrollerCardsTempl string

//go:embed examples/scroller_cards.css
var scrollerCardsCSS string

var scrollerVerticalHTML = renderExampleHTML(examples.ScrollerVertical())

//go:embed examples/scroller_vertical.templ
var scrollerVerticalTempl string

//go:embed examples/scroller_vertical.css
var scrollerVerticalCSS string

var scrollerCustomizedHTML = renderExampleHTML(examples.ScrollerCustomized())

//go:embed examples/scroller_customized.templ
var scrollerCustomizedTempl string

//go:embed examples/scroller_customized.css
var scrollerCustomizedCSS string

var scrollerSnapHTML = renderExampleHTML(examples.ScrollerSnap())

//go:embed examples/scroller_snap.templ
var scrollerSnapTempl string

//go:embed examples/scroller_snap.css
var scrollerSnapCSS string
