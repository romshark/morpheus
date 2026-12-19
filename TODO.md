# TODO

## BUGS

- Unsure: landing: different color from background (fixed, but there's still these weird trails from the glow effect of the matrix rain - ghosting)
- Focus of links is not accent color
- Alert: OS `prefers-contrast: more` (`neo-alert.css:108`, specificity 0,0,1) loses to the variant border colors (`neo-alert.css:40-62`, 0,1,1), which leaves a variant alert with its tinted border. The `:root[data-pref-contrast-more]` toggle (`neo-alert.css:115`, 0,2,1) pins every alert's border to the accent.
- Popover: `#firstTabbable` (`neo-popover.ts:626`) skips every slotted control, because `offsetParent` is null under the shadow panel. On open, WebKit leaves focus on the trigger. A `<span data-neo-popover-trigger>` gets `role="button"` and `tabindex="0"` (`neo-popover.ts:342-345`) but opens on neither `Enter` nor `Space`, in Chromium and WebKit. `neo-lightbox.ts` handles both (`tabStops`, `#onTriggerKeyDown`).
Carousel doc page:
  - live example and simple example "No touch": buttons are not vertically centered.
  - example "Card deck": broken incorrect styles.
  - examples "Autoplay + loop", "Custom navigation styling", "100 slides" and "Custom easing" - preview resizable are too short in height by default.
- Slider, slider range, progress: a vertical placeholder reserves a 6em header (`_placeholders.css:148`). The upgraded header is as wide as the label plus the formatted value, which grows `<neo-slider vertical label="Volume" value="65" unit="%">` from 96px to 104.4px and the range "Range 5 - 22°C" from 96px to 131.5px. CSS can't read the formatted value (`formatNumber`, `neo-slider.ts:1183`).
- Sidebar: before upgrade the overlay decision is a fixed 50rem media or container query (`neo-sidebar.css:227`, `:270`), which CSS can't take from `overlay-breakpoint`. A sidebar with another breakpoint switches between overlay and in-flow on upgrade. On /tree/ "File explorer in a sidebar" (`24rem`) grows from 188.8px to 349px high, and on /sidebar/ the mixed-breakpoints example (`30rem`) narrows its main column from 524px to 268px.
- Avatars: WebKit sizes `<neo-avatars>` (`neo-avatar.css:66`, `width: fit-content`) wider than its avatars, before and after upgrade. The first group on /avatars/ is 526px in WebKit and 180px in Chrome.
- Breadcrumb: a breadcrumb that collapses grows 1.6px on upgrade, from 22.4px to 24px at 16px text. The generated overflow menu is 1.5em high (`neo-breadcrumb.css:72`) and the text row 1.2em, and only the script measures which crumbs collapse. A host `min-height: 1.5em` would hold the row at 24px whether collapsed or not, which also stops the jump on resize.
- Carousel: `#applySpacing` and `#clampPerView` (`neo-carousel.ts:1089`, `:1102`) write `--neo-carousel-spacing` and `--neo-carousel-per-view` into the host `style`. A morph strips them. Per-instance values belong in the shadow `:host` rule (`attachHostStyle`).

Carousel:

- Active status set on carousel and on slides, e.g. check landing page example.

# Nice to have

- NavGroup: Grid diagonal navigation (nice to have? I'm not sure this would be good).
- Landing: sign up example: different bar color respectively to the password strength (e.g. Excellent green, below Sufficient red)
- Icon for a11y reduced motion: replace with a better one, e.g. like in Apple OS
- Landing: sign up example: input group email domain selection: smaller dropdown with - adjusted to content?
- Styling: page background: more grayish for light and maybe black for dark
- Tooltip arrows, pointing to source element
- Doc-page caveat alerts (verified gaps, same pattern as the tooltip/tabs alerts; reuse `.demo-callout` + `@neo.AlertAttrs`):
  - Clipcopy (warning): copy needs a secure context (HTTPS/localhost) - `neo-clipcopy.ts:31` gates on `window.isSecureContext`, insecure-context `execCommand` fallback can fail -> fires `neo-clipcopy-error`. page_clipcopy doesn't mention it.
  - Resizable (warning): not resizable via keyboard; pointer-drag only (no keydown handling), small touch targets - a11y gap, page says nothing.
  - Carousel (info, medium): scroll animation / autoplay smoothing suppressed under prefers-reduced-motion (`neo-carousel.ts:115`); page only mentions it in 1 prop description.
- Carousel, with multiple per view, e.g. 3. When the second last is active and scroll transition is over, then it's not possible to activate/go to the last slide. The validator is only checking available scroll, but not the selected slides.
- how to access notifications via keyboard nav?
- Resizable: keyboard interaction, currently not possible
- button & link size attribute
- add button variant icon: equal padding, square shaped
- neo-layout doesn't currently console-warn on invalid attribute values like `<neo-layout gap="2rem">` because it's a CSS-only component; maybe we can have a `morpheus-debug.js` which adds a bit to the bundle size but provides additional feedback on correctness?

## Investigate:

- Maybe `func AsyncPlaceholder() templ.Attributes` shouldn't be an attribute generator.
