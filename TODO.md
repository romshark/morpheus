# TODO

## BUGS

- Unsure: landing: different color from background (fixed, but there's still these weird trails from the glow effect of the matrix rain - ghosting)
- Focus of links is not accent color
- Alert: OS `prefers-contrast: more` (`neo-alert.css:108`, specificity 0,0,1) loses to the variant border colors (`neo-alert.css:40-62`, 0,1,1), which leaves a variant alert with its tinted border. The `:root[data-pref-contrast-more]` toggle (`neo-alert.css:115`, 0,2,1) pins every alert's border to the accent.
- Bundle: `TestBuildAll` (`internal/bundle/bundle_test.go:26`) fails at HEAD `a996cc5`. The Go build and `web/build.ts` give `min/bundle.js` the same size (506770 bytes) but swap minified names (`x` and `A` in 5 places). esbuild is v0.28.2 in both. Unconfirmed cause: the Node build bundles each component's `index.ts` re-export, which `flatten` (`internal/bundle/version.go:222`) drops, and the shifted source indices break ties between symbols with equal use counts. Adding modules flips it: it also failed with only `neo-codearea` added, and passes with `neo-codearea` and `neo-textdiff`.
- Input group: a disabled `<neo-select>` or `<neo-combobox>` child doesn't fade the group. `#syncDisabled` (`neo-input-group.ts`) reads only `INPUT_SELECTOR` (`neo-textinput`, `input`), although the group's CSS header lists select and combobox as inner controls. The select fades its own trigger to 0.55, so mirroring it to the host also needs that inner fade dropped, or the trigger ends at 0.3.
- Form-associated elements: `disabled="false"` disables the field. The platform disables a form-associated custom element for any `disabled` attribute and calls `formDisabledCallback(true)`, which sets the inner field's `disabled` (`neo-textinput.ts:1212`, `neo-textarea.ts:214`, `neo-otp.ts:266`). `Disabled: neo.Set(false)` renders `disabled="false"` through `Attr.Attrs` in `neo/textinput.go:204`, `neo/textarea.go:60` and `neo/otp.templ:45`. `neo/codearea.templ:86` renders nothing for false. Fix: render the attribute only when true, as codearea does.
- Text input: in a full mask, typing over a selection overwrites only the typed slots, and the next blur fires no `neo-textinput-change` in Chrome 159, Firefox 162 and WebKit 26.5. On `/text-input/`, `mask="#### #### #### ####"` holding 1234 1234 1234 1234, select all, type 9, Tab: the field shows 9234 1234 1234 1234 and no change fires. Chrome and Firefox report it at the next blur after a later edit, WebKit not at all. The mask writes the field's value from script, which the browsers don't count as a user edit. `/code-colors/` reverts an invalid hex on `focusout` because of it (`web/site/code-colors.ts`).
- Input group: a `<neo-popover>`-wrapped `<neo-button>` misses the `> :is(button, neo-button, neo-toggle)` addon rules. `/debug-neo-textdiff/` passes the addon tokens through the popover in page CSS.
- Avatars: `neo-avatars:not(:defined)[collapse-at="1"]:has(> :nth-child(2 of :not(template)))::after` (`neo-avatar.css:151`) makes inserts quadratic in WebKit 26.5, on any page that loads it. Appending 2000 plain `<div>`s takes 327 ms with the full `morpheus.css`, 2 ms without its 45 `:has()` rules, and 343 ms with this rule alone.
- Codearea: WebKit 26.5 renders a keystroke slower the more highlight ranges are registered, ranges in view about 3 times as much as ranges far from it. A keystroke in 100 lines of JavaScript (714 ranges) takes 54 ms, 18 ms without a language, of which codearea's JS is 3 ms. A bare contenteditable with 493 `StaticRange`s takes 37 ms, 16 ms without them. Windowing texts under `WINDOW_MIN_LINES` (`neo-codearea.ts:73`) would cut the 100-line case to 31-43 ms (252-336 ranges), but not a text that fits the view.
- Codearea: printed line numbers keep their screen positions. `#onBeforePrint` measures them before the print layout exists. Paper narrower than the editor wraps more lines, and from the first of them each number sits beside the wrong row. In Chrome 159, a full-width editor with 12 lines printed to Letter leaves its last 4 lines unnumbered.
- Codearea: with `wrap="off"`, the sticky line numbers (`neo-codearea.css`, `z-index: 1`, opaque) paint over an inset focus ring, `outline-offset` below 0, on their side and edge. Chrome, WebKit 26.5 and Firefox 162 all paint an element's outline before its positioned descendants, also with `isolation: isolate` on the host or the frame. The kit's own ring sits outside and is unaffected. The site draws its ring on an overlay of the code's box (`style.css`).
- Popover: `#firstTabbable` (`neo-popover.ts:626`) skips every slotted control, because `offsetParent` is null under the shadow panel. On open, WebKit leaves focus on the trigger. A `<span data-neo-popover-trigger>` gets `role="button"` and `tabindex="0"` (`neo-popover.ts:342-345`) but opens on neither `Enter` nor `Space`, in Chromium and WebKit. `neo-lightbox.ts` handles both (`tabStops`, `#onTriggerKeyDown`).
Carousel doc page:
  - live example and simple example "No touch": buttons are not vertically centered.
  - example "Card deck": broken incorrect styles.
  - examples "Autoplay + loop", "Custom navigation styling", "100 slides" and "Custom easing" - preview resizable are too short in height by default.
- Slider, slider range, progress: a vertical placeholder reserves a 6em header (`_placeholders.css:148`). The upgraded header is as wide as the label plus the formatted value, which grows `<neo-slider vertical label="Volume" value="65" unit="%">` from 96px to 104.4px and the range "Range 5 - 22°C" from 96px to 131.5px. CSS can't read the formatted value (`formatNumber`, `neo-slider.ts:1183`).
- Sidebar: before upgrade the overlay decision is a fixed 50rem media or container query (`neo-sidebar.css:227`, `:270`), which CSS can't take from `overlay-breakpoint`. A sidebar with another breakpoint switches between overlay and in-flow on upgrade. On /tree/ "File explorer in a sidebar" (`24rem`) grows from 188.8px to 349px high, and on /sidebar/ the mixed-breakpoints example (`30rem`) narrows its main column from 524px to 268px.
- Avatars: WebKit sizes `<neo-avatars>` (`neo-avatar.css:66`, `width: fit-content`) wider than its avatars, before and after upgrade. The first group on /avatars/ is 526px in WebKit and 180px in Chrome.
- Scroller: with the bundle defined before the parser reaches the scroller (classic `<script>` in `<head>`, or `async`), the current item never scrolls into view. The first `#sync` that finds it (`neo-scroller.ts:274`) runs with 5 of 12 children parsed and a max scroll of 0, scrolls to 0 and sets `#positioned`. Later children don't re-reveal because the current item is unchanged. Reproduces in Chromium and WebKit. `type="module"` (README, `site.templ:44`) is unaffected.
- Text input: a masked field is 12rem (`--neo-input-min-width`) before upgrade and fits its mask after, which resizes it on upgrade. On /text-input/ the phone field narrows from 12rem to 147px and the date field from 12rem to 126px. CSS can't measure the mask's text. `neo.TextInput` could render a hidden sizer child, as it renders `[data-neo-textinput-preview]` chips.
- Matrix dark theme: `--muted` `#0a3018` (`theme-matrix.css:139`) is 1.39:1 on `--page-bg` `#000a04`. All muted text on the site fails WCAG 1.4.3 (4.5:1).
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
