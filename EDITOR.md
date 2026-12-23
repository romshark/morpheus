# `<toki-editor>` requirements

This document is from github.com/romshark/toki, which requires a text editor like CodeMirror, and similar, but much more lightweight and performant, because it puts hundrets of instances of it on a single page.

`<toki-editor>` shows and edits one ICU message in the Toki editor. It replaces the CodeMirror 6 component in `editor/js/wc/toki-editor`.

## Interface

| Name | Kind | Meaning |
|---|---|---|
| `value` | attribute, property | The message text. |
| `readonly` | attribute | Shows the message without editing. |
| `line-numbers` | attribute | `false` hides the line numbers. Absent or `true` shows them. |
| `<neo-code-mark start end>` | children | An error to mark, from `start` to `end`. Its text describes the error. |
| `data-tikid`, `data-locale` | attributes | Passed through in `toki-change`. |
| `toki-change` | event | Bubbles, with `detail` `{value, tikid, locale}`. |

- `toki-change` fires 200 ms after the last edit, and at once on blur while an edit is pending. Before it fires, the editor sets its `value` attribute to the text.
- A new `value` replaces the text, except while an edit is pending.
- The font comes from the inherited custom properties `--font-editor` and `--font-size-editor`.
- The colors come from inherited custom properties `--toki-editor-*`: background, text, gutter, selection, errors and one per token type. The page's themes set them. The editor knows no theme names.

## Datastar

- Everything the editor renders lives in its shadow root, out of the morphs' reach.
- It works with `data-attr:value` and `data-preserve-attr="value"`.
- A morph that reorders messages moves the element. It keeps its text and undo history.

## Editing

- Plain text only: pasting drops formatting, and a line break is `\n`.
- The browser provides the caret, selection, undo and redo, IME composition, the clipboard and find-in-page.
- Tab moves the focus and inserts nothing.
- Long lines wrap, inside a word when nothing else fits.
- A gutter numbers the lines, unless `line-numbers="false"`. A wrapped line has one number, at its first row. Copying leaves the numbers out.
- The editor grows with its text. The page's CSS limits its height and scrolls it.
- Each line takes its direction from its text (`unicode-bidi: plaintext`).
- It is accessible as a multi-line text box, read-only with `readonly`.

## Highlighting

- Token types: keyword (`plural`, `select`, `selectordinal`, `offset`, `number`, `date`, `time` and styles such as `currency`), selector (`one`, `=0`, an option key) and `#`, number, quoted string, argument name and comma. Braces take the text color.
- Quotes and nesting carry over from one line to the next.
- With the caret beside a brace, the brace and its match are highlighted. A brace without a match is marked as an error. Only brace tokens count: a quoted `'{'` is text.
- Non-breaking spaces are marked visibly. The character and the line breaks stay unchanged.
- The light and dark themes set the current Base16 palettes.
- The tokenizer is a pure function from the text to `{start, end, type}` spans, shared with `<toki-icu>`.

## Diagnostics

- The server finds the errors. Toki reports the parser's error at its index and each argument the TIK doesn't give at its placeholders.
- Marks count UTF-16 code units, as in `<neo-code-mark start="12" end="13">Unknown argument</neo-code-mark>`. The server converts its byte indexes.
- The editor underlines each mark with a wavy line. A mark without `end` or with an empty span, such as at an unexpected end of the message, marks the character before it.
- The page keeps the error's text below the editor. The editor sets `aria-invalid` while it marks errors, and the marks' text describes the text box.
- An edit clears the marks. New marks apply only while no edit is pending, like a new `value`.

## Performance

- The component and the tokenizer add at most 10 KB minified to `bundle.js`.
- Read-only, idle and focused editors are the same element. There is no separate static view and no setup on the first press.
- Highlighting never changes the DOM. Highlighting a message of a few KB again on each keystroke fits in a frame.
- An idle editor does no work. A page renders hundreds of them.

## Standards

The editor relies on web standards alone: no library and no browser-specific API.

| Need | Standard |
|---|---|
| The element | [Custom Elements](https://html.spec.whatwg.org/multipage/custom-elements.html) |
| Isolation from morphs | [Shadow DOM](https://dom.spec.whatwg.org/#shadow-trees) |
| Editing | [`contenteditable="plaintext-only"`](https://html.spec.whatwg.org/multipage/interaction.html#attr-contenteditable) |
| Highlighting | [CSS Custom Highlight API](https://drafts.csswg.org/css-highlight-api-1/): `Highlight`, `CSS.highlights`, `::highlight()` |
| Caret position for brace matching | [`Selection.getComposedRanges()`](https://w3c.github.io/selection-api/#dom-selection-getcomposedranges), `selectionchange` |
| Line number positions | [`Range.getBoundingClientRect()`](https://drafts.csswg.org/cssom-view/#dom-range-getboundingclientrect), [Resize Observer](https://drafts.csswg.org/resize-observer/) |
| Colors and fonts | [CSS custom properties](https://drafts.csswg.org/css-variables/) |
| Text direction | [`unicode-bidi: plaintext`](https://drafts.csswg.org/css-writing-modes/#unicode-bidi) |
| Accessibility | [WAI-ARIA `textbox`](https://www.w3.org/TR/wai-aria/#textbox), [`aria-invalid`](https://www.w3.org/TR/wai-aria/#aria-invalid) |

## Platform

- Chrome 137, Safari 17.2 and Firefox 149 or later: the first versions with both custom highlights and composed selection ranges. No fallback for older browsers.
- Highlighted text never has `user-select: none`: Safari then ignores its highlights.
- Bundled into `bundle.js` with esbuild, which keeps it offline.

## `<toki-icu>`

Shows a message inline and read-only, highlighted the same way, without line numbers.

## Out of scope

Autocomplete, search and replace, multiple cursors and folding.

## Open questions

- Spellcheck: on, with `lang` set to the locale, or off? It would also flag ICU keywords.
