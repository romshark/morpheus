package site

import (
	_ "embed"

	"github.com/a-h/templ"
	"github.com/romshark/morpheus/internal/site/examples"
)

func lightboxPlaygroundStates() []PlaygroundState {
	return []PlaygroundState{
		{Label: "Default", HTML: lightboxDefaultHTML, CSS: lightboxDefaultCSS},
		{Label: "Transition", HTML: lightboxTransitionHTML, CSS: lightboxTransitionCSS},
		{Label: "Arbitrary content", HTML: lightboxContentHTML, CSS: lightboxContentCSS},
		{Label: "Scoped to a container", HTML: lightboxContainerHTML, CSS: lightboxContainerCSS},
		{Label: "Hover to open", HTML: lightboxHoverHTML, CSS: lightboxHoverCSS},
		{Label: "Image gallery", HTML: lightboxGalleryHTML, CSS: lightboxGalleryCSS},
	}
}

var lightboxDefaultHTML = renderExampleHTML(examples.LightboxDefault())

//go:embed examples/lightbox_default.templ
var lightboxDefaultTempl string

//go:embed examples/lightbox_default.css
var lightboxDefaultCSS string

var lightboxTransitionHTML = renderExampleHTML(examples.LightboxTransition())

//go:embed examples/lightbox_transition.templ
var lightboxTransitionTempl string

//go:embed examples/lightbox_transition.css
var lightboxTransitionCSS string

var lightboxContentHTML = renderExampleHTML(examples.LightboxContent())

//go:embed examples/lightbox_content.templ
var lightboxContentTempl string

//go:embed examples/lightbox_content.css
var lightboxContentCSS string

var lightboxContainerHTML = renderExampleHTML(examples.LightboxContainer())

//go:embed examples/lightbox_container.templ
var lightboxContainerTempl string

//go:embed examples/lightbox_container.css
var lightboxContainerCSS string

var lightboxHoverHTML = renderExampleHTML(examples.LightboxHover())

//go:embed examples/lightbox_hover.templ
var lightboxHoverTempl string

//go:embed examples/lightbox_hover.css
var lightboxHoverCSS string

var lightboxGalleryHTML = renderExampleHTML(examples.LightboxGallery())

//go:embed examples/lightbox_gallery.templ
var lightboxGalleryTempl string

//go:embed examples/lightbox_gallery.css
var lightboxGalleryCSS string

var lightboxDoc = ComponentDoc{
	Attributes: []DocAttribute{
		{Name: "open", Type: "boolean", Default: "false", Reflected: true, Observed: true,
			Description: templ.Raw("Whether the dialog is open.")},
		{Name: "contained", Type: "boolean", Default: "false", Observed: true,
			Description: templ.Raw("Shows the overlay inside the host's box instead of on the top layer. The dialog is then not modal. Tab can leave it, the page scrolls, and <neo-kbd>Esc</neo-kbd> closes it only while focus is inside.")},
		{Name: "hover", Type: "boolean", Default: "false",
			Description: templ.Raw("A mouse resting on a trigger opens a preview that is not modal, which closes once the pointer leaves the trigger and the surface. A click opens the dialog modal, which is also the touch and keyboard path.")},
		{Name: "hover-open-delay", Type: "integer (ms)", Default: "100",
			Description: templ.Raw("How long the pointer rests on a trigger before <code>hover</code> opens the preview.")},
		{Name: "hover-close-delay", Type: "integer (ms)", Default: "200",
			Description: templ.Raw("How long after the pointer leaves the trigger and the surface <code>hover</code> closes the preview.")},
		{Name: "dismissible", Type: "boolean", Default: "true", Observed: true,
			Description: templ.Raw("Set <code>false</code> to ignore backdrop presses and <neo-kbd>Esc</neo-kbd>. Close controls still work.")},
		{Name: "transition", Type: `"zoom" | "fade" | "none"`, Default: `"zoom"`,
			Description: templ.Raw("How the surface enters and leaves. <code>zoom</code> grows it out of the trigger that opened it and shrinks it back on close, <code>fade</code> fades and scales it in place, and <code>none</code> shows it at once. The backdrop fades in every mode. Reduced motion makes each mode instant.")},
		{Name: "aria-label", Type: "string", Observed: true,
			Description: templ.Raw("Names the dialog when the content has no <a href=\"#slots-data-neo-lightbox-title\"><code>[data-neo-lightbox-title]</code></a>.")},
	},
	Slots: []DocSlot{
		{Name: "[data-neo-lightbox-trigger]",
			Description: templ.Raw("Opens the dialog on click, <neo-kbd>Enter</neo-kbd> or <neo-kbd>Space</neo-kbd>. All triggers open the same content. Gets <code>role=\"button\"</code> and <code>tabindex=\"0\"</code> unless it has its own.")},
		{Name: "[data-neo-lightbox-content]",
			Description: templ.Raw("The dialog content, shown in the <a href=\"#parts-surface\"><code>surface</code></a>. Opening moves focus to its first focusable element, or to the surface when it has none, and closing returns focus to the trigger.")},
		{Name: "[data-neo-lightbox-close]",
			Description: templ.Raw("Any element in the content that closes the dialog on click.")},
		{Name: "[data-neo-lightbox-title]",
			Description: templ.Raw("Names the dialog through <code>aria-labelledby</code>.")},
	},
	Events: []DocEvent{
		{Name: "neo-lightbox-open", Detail: "{ trigger }", Bubbles: true,
			Description: templ.Raw("Fires when the dialog opens. <code>trigger</code> is the trigger that opened it, or the first trigger when <code>open</code> did.")},
		{Name: "neo-lightbox-close", Bubbles: true,
			Description: templ.Raw("Fires when the dialog closes.")},
	},
	Parts: []DocPart{
		{Name: "backdrop", Description: templ.Raw("The dimmed layer behind the surface.")},
		{Name: "surface", Description: templ.Raw("The dialog box. It has no background or padding and light text, fits inside the overlay and scrolls larger content. Style a panel here rather than on the content, because the scroll clips the content's shadow.")},
	},
	CSSProps: []DocCSSProp{
		{Name: "--neo-lightbox-overlay-blur", Default: "0px",
			Description: templ.Raw("Blur of the page behind the backdrop.")},
		{Name: "--neo-lightbox-screen-offset", Default: "1rem",
			Description: templ.Raw("Gap between the surface and the edges of the overlay.")},
		{Name: "--neo-lightbox-enter-duration", Default: "calc(200ms * var(--neo-duration-scale, 1))",
			Description: templ.Raw("Duration of the transitions.")},
		{Name: "--neo-lightbox-enter-scale", Default: "0.94",
			Description: templ.Raw("Start scale of the <code>fade</code> transition.")},
		{Name: "--neo-lightbox-z-index", Default: "50",
			Description: templ.Raw("Stacking order of the overlay with <code>contained</code>.")},
	},
}
