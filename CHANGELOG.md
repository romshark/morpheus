# Changelog

This file records the notable changes of each release in the format of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The release workflow publishes the section of a version as its GitHub release notes. The changelog starts after v0.1.0, the first release.

## [Unreleased]

### Added

#### Components

- Add the `group` attribute to `<neo-sortable>`. Hosts with the same group name exchange items by pointer and keyboard.
- Add `commit="server"` to `<neo-sortable>`. It holds a dropped item at its new position across patches until `commitDrop(id)` or `rollbackDrop(id)` is called. `heldDrops` lists the held ids.
- Add the host ids to the `<neo-sortable>` events: `list` on `neo-sortable-start`, `fromList` and `toList` on `neo-sortable-move` and `neo-sortable-end`.

#### Templ wrappers

- Add `SortableOpts.Group` and `SortableOpts.Commit` with the `neo.CommitMode` type.

### Changed

#### Components

- Replace the `tolerate-reorder` attribute of `<neo-sortable>` with `morph-tolerance`, which takes `reorder`, `content` or `all`. Migrate `tolerate-reorder` to `morph-tolerance="reorder"`.
- Fire the `<neo-sortable>` events on the moved item instead of the host. They still bubble to the host, but `event.target` is now the item.
- Scale the `<neo-sortable>` reorder glide with `--neo-duration-scale`.

#### Templ wrappers

- Replace `SortableOpts.TolerateReorder` with `SortableOpts.MorphTolerance`. Migrate `TolerateReorder: neo.Set(true)` to `MorphTolerance: neo.Set(neo.MorphToleranceReorder)`.

### Removed

#### Components

- Remove the `easing` attribute of `<neo-sortable>`. Set `--neo-easing` and `--neo-sortable-move-duration` on the host instead, and `--neo-sortable-dock-duration` for a dropped item settling into its slot. For `easing=""`, set both durations to `0s`.

#### Templ wrappers

- Remove `SortableOpts.Easing`. Set the CSS properties named above instead.

### Fixed

#### Components

- Stop the `<neo-sortable>` reorder glide under `prefers-reduced-motion: reduce`. It ran at full duration.
- Keep Enter, Space and the arrow keys for a control or `data-neo-sortable-nodrag` region inside a `<neo-sortable>` item without a handle. A space typed into such a field picked up the item.

## [0.11.1] - 2026-12-28

### Changed

#### Components

- Size a masked `<neo-textinput>` to the widest value its mask takes, or its placeholder if that is wider, instead of the 12rem `--neo-input-min-width`. A card number mask was cut off, and a short mask left empty space. A `width` on the element still wins.
- Mark visible `<neo-carousel>` slides with `:state(full)` and `:state(partial)` instead of `data-neo-carousel-slide-visibility`, which a morph removed. Migration: replace `[data-neo-carousel-slide-visibility="full"]` with `:state(full)`, and `"partial"` with `:state(partial)`.
- Read the text direction from `dir` alone. A page that sets only the CSS `direction: rtl` gets left-to-right slider positions and arrow keys. Migration: set `dir="rtl"`.
- Mark the selected options of `<neo-select>` and `<neo-combobox>` with a check mark instead of an accent fill, which also hid the hover of a selected row. The active suggestion of `<neo-textinput>` gets the softer hover fill. Migration: to keep the fill, set `--neo-select-option-selected-bg: var(--accent)` and `--neo-select-option-selected-color: var(--accent-fg)`, which are now unset. If you set `padding` on `neo-option`, leave room for the mark at the end.
- Highlight the focused option of `<neo-select>` and `<neo-combobox>` like a hovered one, and move focus to the option under the mouse. After opening with the mouse, nothing showed where the arrow keys continue.

### Fixed

#### Components

- Focus the first control of a `<neo-popover>` on open in Safari, where focus stayed on the trigger. This now includes controls inside kit elements, such as `<neo-textinput>`, in all browsers. A popover without controls takes the focus itself.
- Open a `<neo-popover>` with `Enter` and `Space` on a trigger that is no button, such as a `<span>`.
- Size a masked `<neo-textinput>` with `data-neo-textinput-mask-text` to its mask before upgrade. The field changed width on upgrade. `neo.TextInput` renders the attribute.
- Size a vertical `<neo-slider>`, `<neo-slider-range>` and `<neo-progress>` to its header before upgrade. They changed width on upgrade.
- Follow `overlay-breakpoint` of `<neo-sidebar>` before upgrade. Every sidebar switched to the overlay at 50rem, which moved the page on upgrade. Safari needs `neo.Sidebar` for this.
- Style a `<neo-input-group>` button wrapped in a `<neo-popover>` or `<neo-tooltip>` as an addon.
- Fade a `<neo-input-group>` evenly once all its controls are disabled, including `<neo-select>` and `<neo-combobox>`.
- Draw the kit's focus ring on `<neo-breadcrumb>` links and its overflow menu. They used a text-colored ring, which forced colors mode removes.
- Replace the whole selection when typing over it to the end of a masked `<neo-textinput>`.
- Keep a `<neo-textinput>` and `<neo-textarea>` in a `<fieldset disabled>` disabled when their own `disabled` is removed, or when a script builds the fieldset before inserting it. Also disable the chip remove buttons there.
- Wrap the text of a `<neo-textarea>` again when `auto-resize-width` is removed. Long lines stayed on 1 line.
- Keep the choice in a `<neo-select>`, `<neo-combobox>` and `<neo-color-field>` through a morph without `value`. It was lost. A script that removes `value` to clear the choice now sets `el.value = null` or `value=""` instead.
- Keep the options of a `<neo-select>`, `<neo-combobox>` and `<neo-textinput>` with `list` through a morph. All of them were lost.
- Keep a `<neo-revealable>` revealed through a morph that leaves its content unchanged. It hid the content again.
- Open a `<neo-popover>`, `<neo-dialog>`, `<neo-drawer>`, `<neo-lightbox>` and `<neo-contextmenu>` whose children arrive after the element, as when a morph wraps an existing button in it. The button did nothing, or disappeared.
- Stop the page from freezing when a morph removes the trigger of a `<neo-popover>`, `<neo-dialog>`, `<neo-lightbox>` or `<neo-contextmenu>`, or the content of a `<neo-popover>`, `<neo-dialog>`, `<neo-drawer>` or `<neo-lightbox>`.
- Stop a `<neo-popover>`, `<neo-dialog>` and `<neo-drawer>` without a trigger from taking the trigger of one nested in its content, which froze the page.
- Open a `<neo-dialog>` and `<neo-contextmenu>` with a trigger in a wrapper that a morph replaces. It did nothing.
- Keep the open popover of a `<neo-breadcrumb>` with 1 hidden link open through a morph and a resize of its container. It closed.
- Keep a `<neo-contextmenu>` at the pointer after a morph of the whole page. It opened in the top left corner from then on.
- Remove old content when a morph of the whole page removes a `<neo-contextmenu>` that was opened before. Elements added after the opening could stay.
- Open a `<neo-contextmenu>` inside an element with `dir="rtl"` to the left of the pointer. Only `dir` on the page counted.
- Keep focus, the text selection and the scroll position in an open `<neo-dialog>` and `<neo-drawer>` through a morph. Focus jumped to the first button while the user was typing.
- Keep a `<neo-dialog>` and `<neo-drawer>` open through a morph when the server renders `open`. It disappeared.
- Close a `<neo-dialog>` and `<neo-drawer>` when 1 server response patches the page and closes it. The page stayed blocked.
- Close a `<neo-dialog>` and `<neo-drawer>` when a script calls `close()` or `requestClose()` on the `<dialog>` right after a morph. The call was ignored.
- Stop an open `<neo-dialog>` and `<neo-drawer>` from fading in again in Safari and Firefox when a morph adds a `<neo-avatars>`, `<neo-collapsible>` or `<neo-scroller>` to it.
- Keep a `<neo-dialog>` and `<neo-drawer>` working when a script moves it in the page. The trigger no longer opened it, and an open one was no longer modal.
- Stop an open `<neo-dialog>` and `<neo-drawer>` from fading in again when a script moves it, and restore its async placeholder when it moves while closing.
- Keep a `<neo-dialog>` and `<neo-drawer>` closable after `hide()` and `show()` in a row, or `open` set to `false` and `true`. It stayed open and blocked the page until a reload.
- Return focus to the trigger of a `<neo-dialog>` and `<neo-drawer>` when a morph replaced it while open. Focus was lost.
- Block the page behind a `<neo-dialog>` and `<neo-drawer>` that has `open` in the markup on the inner `<dialog>` too.
- Keep a `<neo-menu>` in a `<neo-dialog>` and `<neo-drawer>` open, and its focus in place, through a morph. It closed, and focus went to the first control of the dialog. This includes the menu of a `<neo-contextmenu>`.
- Keep an open `<neo-submenu>` open and in place, and focus on the same row, through a morph. It closed, or jumped to the corner of the window if it had an `id`, and focus went to the first row of the menu. Rows without a `value` keep the focus too.
- Show lists, popovers, menus and tooltips in full inside a `<neo-dialog>` and `<neo-drawer>`. They were cut off at its edge, and a `<neo-popover>` in a small dialog closed right after opening in Chrome.
- Keep the custom `+N` content of a `<neo-avatars>` through a morph and when an avatar is added. It disappeared or went back to the default circle. A `<template data-neo-avatars-overflow>` as the first child no longer shifts the row before upgrade.
- Keep the popover of a custom `+N` in `<neo-avatars>` open, and its focus in place, through a morph, also in a `<neo-dialog>` and `<neo-drawer>`.
- Stop the open popover of a custom `+N` in `<neo-avatars>` from fading in again through a morph or when the row changes its width. This affected Safari, and all browsers if the row is too narrow for its avatars.
- Update the `aria-label` of the `+N` in `<neo-avatars>` when the count changes. Screen readers announced the first count.
- Show the `text` of a `<neo-tooltip>` that a morph or script adds later, and drop the tooltip when `text` is removed. A changed `text` no longer overwrites `[data-neo-tooltip-content]`.
- Name `<neo-textinput>`, `<neo-textarea>`, `<neo-select>`, `<neo-combobox>`, `<neo-slider>` and `<neo-slider-range>` from `aria-labelledby` and a `<label>`, and `<neo-rating>` from a wrapping `<label>`. Screen readers announced them without a name.
- Describe `<neo-textinput>` and `<neo-textarea>` with the text of their `aria-describedby`, including a `<neo-tooltip>`. It was lost.
- Announce the value of a named `<neo-select>` and `<neo-combobox>`. An `aria-label` replaced it.
- Name a `<neo-checkbox>`, `<neo-switch>` and `<neo-radio-group>` from label text after it when a blocking script loads the bundle, and leave out `aria-hidden` text.
- Fire `change` 1 time per committed `<neo-textinput>` edit. Reformatted fields could skip it or send it 2 times.
- Block the form while a `<neo-textinput>` or `<neo-textarea>` is invalid, as native fields do. An empty `required` field, a `pattern` mismatch or an invalid `type="email"` was submitted. `novalidate` on the form turns validation off.
- Keep the `spacing` and the clamped `per-view` of a `<neo-carousel>` through a morph. A `--neo-carousel-spacing` set on the element in page CSS now wins over `spacing`.
- Keep the disabled prev and next buttons, the ARIA attributes and the track's `tabindex` of a `<neo-carousel>` through a morph. Previous was enabled on the first slide until the next scroll.
- Fire a `<neo-menuitem>` `shortcut` 1 time per press, and no longer after the item is removed. It fired 2 times.
- Suppress a `<neo-menuitem>` `shortcut` while typing in a kit field such as `<neo-textinput>`, as in a native `<input>`. The key was lost, and `Mod+V` blocked paste. A focused checkbox or other non-text `<input>` no longer suppresses it, and a `<select>` now does.
- Support `-` and `+` as the key of a `<neo-menuitem>` `shortcut`, as in `Ctrl+-`. It never fired, and the hint left out the key.
- Follow a runtime change of `disabled` on the rows of a `<neo-menu>` and `<neo-submenu>` with the arrow keys. They skipped enabled rows, visited disabled ones, and stopped working when the focused row was disabled.
- Continue a `<neo-keys>` sequence when a modifier is pressed for the next step. `g,shift+i` never fired, and `ctrl+k,ctrl+s` needed Ctrl held throughout.
- Act 1 time while Space or Enter is held on `<neo-button>`, `<neo-checkbox>`, `<neo-switch>`, `<neo-toggle>`, `<neo-tree-item>`, `<neo-sortable>`, the `<neo-carousel>` pause and the rows of menus, `<neo-select>` and `<neo-combobox>`. Every key repeat acted again, which selected the first row of a menu right after it opened.
- Drop the button role, the default name and the tab stop of a `<neo-revealable>` once it is revealed. Screen readers announced the content as "Spoiler, hidden content", and its links were inside a button.
- Reset the copied state of a `<neo-clipcopy>` that is moved in the page right after a copy. It showed "Copied" until the next copy.
- Keep the custom handle icon and the dragged size of a `<neo-resizable>` that is moved in the page. Both went back to their defaults.
- Keep the custom handle icon of a `<neo-resizable>` when `handles` drops its direction and lists it again. The default grip replaced it.
- Show the custom handle icon of a `<neo-resizable>` when a blocking or `async` script loads the bundle, or when a script adds the icon later. The default grip stayed.
- Keep the custom prev and next content of a `<neo-pagination>` that is moved in the page. It went back to the default chevrons.
- Restore the initial `value` of a `<neo-otp>` on a form reset. The reset cleared it. This also works when a script resets the form, or sets another value, before it adds the element to the page.
- Restore the entered value of a `<neo-textinput>`, `<neo-textarea>`, `<neo-select>` or `<neo-combobox>` when the user goes back in history. It showed the initial value, and with a blocking script the form submitted the entered one. As in native fields, passwords and `autocomplete="off"` are not restored.
- Restore the code of a `<neo-otp>` with an initial `value` when the user goes back in history in Chrome and Firefox. A code with `conceal` or `autocomplete="off"` is no longer restored.
- Restore all fields in forms when the user goes back in history in Chrome and Firefox and a deferred script loads the bundle. Some showed their initial value, and in Chrome an unnamed native field could get the value of another form.
- Keep the initial `value` of a `<neo-otp>` in Chrome and Firefox when a blocking script loads the bundle and another attribute, such as `aria-label`, precedes `value`. The field ended up empty.
- Keep the `value` that a script sets on a `<neo-textinput>`, `<neo-textarea>` or `<neo-otp>` before adding it to the page. It was lost.
- Keep the entered text of a `<neo-textinput>` or `<neo-textarea>` that is moved in the page. It went back to the `value` attribute.
- Restore the initial `value` of a `<neo-select>` or `<neo-combobox>` on a form reset after it is moved in the page. The reset kept the user's choice.
- Ignore a release over a `<neo-rating>` whose press was elsewhere. It set the value if an earlier press on the rating was released outside.
- Keep `pressed` on the toggles of a `<neo-toggle-group>` without `value` when a blocking or `async` script loads the bundle. They ended up unpressed.
- Keep `pressed` on toggles that a script or morph adds to an empty `<neo-toggle-group>` without `value`. They ended up unpressed.
- Follow the decimals of `min` in `<neo-slider>` and `<neo-slider-range>`, and stop at `max`. With `min="0.5" max="5.5" step="1"`, 2.5 showed as 3 and the last step went to 6.
- Scroll the current item of a `<neo-scroller>` into view when a blocking or `async` script loads the bundle.
- Clear custom states such as `:state(dragging)` reliably in Safari. They could stay set after garbage collection.
- Keep `<neo-carousel>` autoplay running in Firefox. It stopped for good after a garbage collection. Menus ignored a new `screen-offset`, `min-fit-height` or `min-fit-width` for the same reason, and other elements such as `<neo-popover>` and `<neo-sidebar>` could stop updating their styles.
- Follow reduced motion in the `easing` of `<neo-progress>`. The fill kept animating.
- Redraw a `<neo-progress>` mark whose text or value changes in place, as in a morph. Adding or removing a mark also cleared the highlight of the reached ones.
- Follow a changed or removed `label` of `<neo-progress>` in its `aria-label`. Screen readers announced the old label until the next value change, and a removed one for good.
- Move the tab stop and the focus of `<neo-tree>` to an item that collapses over them. Tab skipped the tree, focus dropped to the page, and Safari could hang.
- Indent the children of a `<neo-tree-item>` at the right in a right-to-left context. An indent set with `padding-left` on `::part(children)` needs `padding-inline-start` there.
- Follow a `disabled` of `<neo-tab>` that changes at runtime. A re-enabled tab ignored clicks. Tab also skipped a `<neo-tabs>` whose selected tab is disabled, and Enter selected a disabled tab.
- Set `aria-orientation` on a `<neo-tablist>` inside a wrapper, restore its role after a morph, and stack its tabs when `<neo-tabs>` is vertical. Only a direct child got them.
- Ignore the tabs of a nested `<neo-tabs>` in the outer one. A click on an inner tab hid every outer panel, and arrow keys moved between the two.
- Enable a `<neo-option>` again when its `disabled` or `aria-disabled` is removed, also in a `<neo-datalist>`. It stayed disabled in `<neo-select>`, `<neo-combobox>` and `<neo-textinput>`.
- Keep focus in another field when `open` is set on a `<neo-select>` or `<neo-combobox>`, or when options arrive in a panel opened by `hover`. An option took it. The arrow keys, `Enter` and `Space` on the trigger now move into a panel that is already open.
- Stop the separators of a `<neo-buttongroup>` from flickering on hover beside a `primary` button. Each separator is now the start border of the button after it.
- Fade the hover shadow of a `<neo-buttongroup>` or `<neo-toggle-group>` button over the next one. It was cut off when the pointer left. The `z-index` is now 3 on hover and 4 when selected, up from 1 and 2.
- Stop `<neo-button>`, `<neo-toggle>` and `button-` links from flickering when the pointer is on their bottom edge, where the hover lift moved them off it. A click on the outermost pixel could also get lost. A hovered button that lifts now uses its `::before`.
- Fire `neo-elastic-end` and apply `reset-on-collapse` of a `<neo-elastic>` with reduced motion, or when it is hidden during the transition. Neither happened.
- Apply `reset-on-collapse` of a `<neo-elastic>` that collapses in a hidden parent, such as a closed tab panel. It kept the old content.
- Show a `<neo-elastic>` at full height when a hidden parent appears, such as a tab panel or a `<neo-dialog>`. It grew from 0px each time and fired `neo-elastic-start` and `neo-elastic-end`.
- Draw the full accent border on `<neo-alert variant>` under `prefers-contrast: more`. The faint tinted border won.
- Stop a `<neo-avatars>` rule from slowing down inserts on every page in Safari. Appending 2000 elements took over 0.3s.
- Fit `<neo-avatars>` to its avatars in Safari. Images with a large natural size left empty space after the row.
- Brighten `--muted` in the dark mode of `theme-matrix.css`. Muted text had a contrast of 1.4:1, below the 4.5:1 of WCAG AA.
- Draw the `<neo-kbd>` label in the full surrounding text color on a fainter background. At 70% it had a contrast of 2.6:1 in muted text of the default light theme, below the 4.5:1 of WCAG AA.
- Stop `<neo-tabs>`, `<neo-slider>`, `<neo-slider-range>` and `<neo-progress>` from forcing a layout or style recalculation per element on page load. A page with many of them blocked the main thread for up to 0.9s.
- Stop the cursor rules of `<neo-resizable>` from restyling the whole page on almost every insert in Chrome, also on pages without one. Page load took up to 0.2s longer. Page CSS that sets a `cursor` on a handle now applies on hover.
- Stop rules of `<neo-card>`, `<neo-menu>`, `<neo-select>` and `<neo-combobox>` from restyling the whole page on every insert in Chrome, also on pages without them. It happened when the page CSS has a rule like `body:has(dialog[open]) main`. With 2000 elements, an insert took 4.2ms instead of 0.2ms.
- Keep the backdrop of an open `<neo-sidebar>` overlay when a morph patches its parent. The backdrop disappeared and a click outside no longer closed the sidebar, or the morph reused it as page content that closed the sidebar on click.
- Shrink a closed `<neo-sidebar>` to 0px. Its transparent border still took 1px.
- Keep focus in Chrome when a morph from raw HTML removes the `tabindex` a component set. `<neo-button>`, `<neo-toggle>`, `<neo-checkbox>`, `<neo-switch>`, `<neo-rating>`, `<neo-color-field>`, `<neo-revealable>`, `<neo-sidebar>`, a `<neo-tabpanel>`, a `<neo-carousel>` track whose slides all fit, and the triggers of popovers, lightboxes and context menus lost it to the page.
- Stop the wheel and touch over the backdrop of an open `<neo-dialog>` or `<neo-drawer>` from scrolling the page behind in Chrome and Firefox. In a shadow root, the content of the dialog didn't scroll either.
- Print `<neo-popover>`, `<neo-lightbox>`, `<neo-avatars>`, `<neo-breadcrumb>` and `<neo-tree>` in Firefox as the page shows them. Closed and folded content was printed too, and the tree had no labels.
- Stop a `<neo-toaster>` from freezing the tab when its toasts change places, as when a morph reorders them. A toast that a script moves to another toaster stays open there.
- Remove a `<neo-toast>` that the server fades out with `data-neo-toast-leaving` and then leaves out, and one that fades out while its `<neo-toaster>` moves in the page. Both stayed off screen, where screen readers read them.
- Print a page in Chrome when a page break cuts a `<neo-aura>` in it. Every sheet was blank. The light now prints unrotated.
- Print the items of a `<neo-scroller>` without the arrows and the fade. Safari printed it empty, and Firefox printed both arrows over the items.
- Hide list content with an inline `display` in the field of a `<neo-select>` and `<neo-combobox>` before upgrade. An icon or a whole row showed there, and the field changed height on upgrade.
- Keep hidden content with an inline `display` hidden in `<neo-tabs>`, `<neo-clipcopy>`, `<neo-toggle>`, `<neo-carousel>`, `<neo-if-network>`, `<neo-sidebar>`, `<neo-select>` and `<neo-combobox>`. It always showed, such as all tab panels at once.
- Keep closed content with an inline `display` hidden in `<neo-popover>`, `<neo-lightbox>`, `<neo-collapsible>` and `<neo-scroller>` before upgrade. A closed `<neo-collapsible>` also showed a `<neo-navgroup>` in it.
- Hide the marks of `<neo-slider>`, `<neo-slider-range>` and `<neo-progress>`, the avatars past `collapse-at` and the custom icons of `<neo-resizable>` before upgrade when they have an inline `display`. They showed until the upgrade.
- Hide the custom handle of a `<neo-compare>` before upgrade. An icon showed in the top left corner and jumped to the middle.
- Hide a closed `<neo-tooltip>` from screen readers when its content has an inline `display`.
- Show the exact value of `<neo-slider>` and `<neo-slider-range>` at `max` and at a mark. With `max="5.5"` it showed 6, and 2.5 couldn't be typed for a mark there.
- Keep the value of `<neo-slider>` and `<neo-slider-range>` when its number loses focus without an edit. A rounded number, or one older than a value set meanwhile, replaced it.
- Take the number typed into `<neo-slider>` and `<neo-slider-range>` when it matches the one shown. With 33.3333, typing 33 kept 33.3333.
- Keep the custom prev and next content of a `<neo-pagination>` when a script sets `page` before inserting it. It showed the default chevrons. A `page` set before `pages` went back to 1.
- Ignore `NaN` in `page` and `setPage()` of `<neo-pagination>`, as `Number()` returns for a bad query string. No page was highlighted, and next did nothing.
- Ignore `NaN` in the `value` property of `<neo-slider>`, `<neo-rating>`, `<neo-progress>` and `<neo-spinner>`, and in `valueMin` and `valueMax` of `<neo-slider-range>` and their attributes. It reset the sliders and the rating, and screen readers got `NaN` from the other 2.
- Accept a number as a string in the `value` property of `<neo-slider>` and `<neo-rating>`, and in `valueMin` and `valueMax` of `<neo-slider-range>`. It reset them.
- Keep the custom prev and next content of a `<neo-pagination>` in a copy made with `cloneNode(true)`. The copy showed the default chevrons.
- Set `aria-controls` on the trigger of a `<neo-select>` and `<neo-combobox>` without an `id`, or with one that a script or morph sets later. Screen readers got no link to the list.
- Let a morph that removes a `<neo-sidebar>` finish. Elements added after the sidebar stayed on the page, and a new `<div>` in its place could be missing.
- Keep a `<neo-sidebar>` closed when a morph adds it with `overlay`, `manual`, `open="false"` or a high `overlay-breakpoint`. It opened, with `overlay` as a modal over the page. This happened when the morph moved an element with an `id` into it.
- Fade out a `<neo-toast>` that a morph or script removes. It disappeared at once. In Safari, so did a toast closed right before `NeoToast.show()`, as `NeoToast.promise()` does.
- Bring back a `<neo-toast>` that a morph removes and another sends again while it fades out. It disappeared once the fade ended.
- Fade out a closed `<neo-toast>` to the end when a morph or script removes or moves it, or moves its `<neo-toaster>`, meanwhile. It disappeared at once.
- Shrink the close icon of `<neo-toast>` to its intended size and center it on the title. It was too big, which left empty space below the title of a toast without a description.
- Keep focus in the popover of hidden links of a `<neo-breadcrumb>` through a morph or resize. It jumped to the first link, and a resize dropped it from the closed `...` button. Close the popover when all links fit. It opened again later and took focus from the page.
- Let a morph of `<body>` finish when it removes a `<neo-sortable orientation="grid">` during a drag. Elements after the drag copy stayed on the page.
- Keep a `<neo-sortable>` drag on the right item through a morph. The drag copy could disappear, items the morph moved to another list were lost, and without an `id` on the items the wrong one moved.
- Keep a `<neo-sortable>` keyboard drag on the same item through a morph when the items have a `data-neo-sortable-id` but no `id`. It ended or went on with another item.
- Keep the new place of a dragged `<neo-sortable>` item through a morph, with the keyboard and in a grid. It went back to its old place.
- Support `<neo-sortable>` items with a `data-neo-sortable-id` but no `id` in `prepareReorderPatch()` and in the `id` of an aborted `neo-sortable-end`. They moved without an animation, and the event could name another item.
- Keep focus on the same `<neo-sortable>` item when a morph turns its element into another item, as it does when the items have no `id`. The space bar picked up the wrong item.
- Drag the pressed `<neo-sortable>` item when a morph comes between the press and the first move. The drag could take another item, float it away from the pointer or throw an error.
- Keep the scroll position when a morph blurs a focused `<neo-sortable>` item in Chrome. The page scrolled back to the item.
- End a `<neo-sortable>` keyboard drag as soon as a patch changes a text in the list. It ended at the next arrow key.
- Keep the `<template data-neo-sortable-placeholder>` of a `<neo-sortable>` when a patch cancels a drag. The next drag showed the default placeholder.
- Let a `<neo-sortable orientation="grid">` drag go on when its placeholder template has a text. It was cancelled at once.
- Select the number of a `<neo-slider>` or `<neo-slider-range>` on focus in Safari. Typing 4 on 33 gave 433, and typing after an up or down key did nothing. In Chrome and Safari, accept a `-` or `.` typed in front of or inside the number. It was rejected even where the result was valid.
- Raise the contrast of muted text in the light default theme and of the `<neo-alert>` title to at least 4.5:1. An inactive `<neo-tab>` had 4.2:1 and the title of a warning 3.7:1. `--muted` is now `oklch(0.51 0 0)`.
- Leave `aria-expanded` off the trigger of a `<neo-contextmenu>`. It is invalid on an element without a role, and accessibility checkers reported it. To style the open state, use `neo-contextmenu[open]`.

#### Templ wrappers

- Render the widest text of the mask in `data-neo-textinput-mask-text` in `neo.TextInput`, which sizes the field before upgrade.
- Render the formatted value in `data-neo-slider-value-text` in vertical `neo.Slider` and `neo.SliderRange`, which sizes the header before upgrade.
- Render `OverlayBreakpoint` also as an inline CSS variable in `neo.Sidebar`, which applies the breakpoint before upgrade.
- Render no `disabled` attribute for `Disabled: neo.Set(false)` in `neo.TextInput`, `neo.Textarea`, `neo.OTP`, `neo.Select` and `neo.Combobox`. They rendered `disabled="false"`, which disables a form field.
- Render no `readonly` attribute for `Readonly: neo.Set(false)` in `neo.TextInput`, `neo.Textarea` and `neo.OTP`. They rendered `readonly="false"`, which turns off form validation.

## [0.11.0] - 2026-12-20

### Changed

#### Components

- Draw focus rings as a 3px translucent outline flush with the control, and color a focused control's border with the new `--neo-focus-border`. The solid 2px `--accent` ring outshone the text. New kit-wide tokens `--neo-focus-ring` and `--neo-focus-ring-width` set the outline, and every component focus-ring token defaults to `--neo-focus-ring`. `theme-default.css` sets a mid-grey `--neo-focus-border`. `prefers-contrast: more` makes both solid `--page-fg`. Migration: a theme over `theme-default.css` with its own `--accent` sets `--neo-focus-border: var(--accent)`.
- Lay out the `<neo-carousel>` placeholder as a column, and reserve the dots row of a `dots` carousel. It grew 24.8px on upgrade. Migration: a page that moves the dots with `::part(dots)` resizes or hides the reserved row through `neo-carousel:not(:defined)::after`.

### Fixed

#### Components

- Stop `:state()` changes from recalculating the style of the whole page in Chrome, and skip setting a custom state that is already set. A `<neo-scroller>` rule for `<neo-sortable>` drags in `morpheus.css` made each change recalculate the whole page, and 25 `<neo-scroller>` blocked a page-wide text change for 250 ms instead of 15 ms.
- Cancel a `<neo-sortable>` keyboard drag when the sortable leaves the page or moves. It stayed in its drag state, which blocked text selection in the list, and sent no `neo-sortable-end`.
- Size the `<neo-select>` and `<neo-combobox>` placeholders like the upgraded trigger. Without a `placeholder` attribute they were 4px too short, and `size` didn't change them.
- Show the option marked `aria-selected="true"` in the `<neo-select>` and single `<neo-combobox>` placeholders. They showed only the `placeholder` text, and the trigger changed width on upgrade.
- Size the `<neo-collapsible>` placeholder with `--neo-collapsible-summary-padding`, room for the icon, the `summary-open` label and contained child margins. It grew on upgrade.
- Add a `<neo-textinput>` placeholder, which draws the empty field. The element was 0x0 until it upgraded.
- Align a `<neo-textinput>` in a line of text by its text, like `<input>` and `<neo-button>`. It sat 11px higher.
- Size the `<neo-otp>` placeholder to the 6 boxes of the default mask. It was 0px wide until it upgraded.
- Keep a `<neo-combobox multiple>` without a selection at the control height. It was 24px high and grew to 34px with the first chip.
- Show 1 chip per selected option in the `<neo-combobox multiple>` placeholder. It showed only the `placeholder` text, and the trigger changed size on upgrade.
- Show the chips of a `<neo-textinput chips>` value in its placeholder, from `[data-neo-textinput-preview]` children. The field grew on upgrade.
- Draw the boxes of a `<neo-otp>` `mask` in its placeholder, from `[data-neo-otp-preview]` children. It was 0px wide until it upgraded.
- Lay out the `<neo-tree-item>` placeholder like the upgraded row, with the chevron column, the row padding, the nested items of an `expanded` item and the width of collapsed ones. A tree with 2 expanded levels grew 156px on upgrade.
- Keep the `<neo-scroller>` placeholder at least as high as the arrows, and its padding inside a page-set size. It grew 6px on upgrade with short items, and a scroller with a set height shrank 8px.
- Align the `<neo-spinner>` placeholder in a line of text like the upgraded spinner. A 2rem spinner made its line 4px taller on upgrade.
- Size the placeholder of an `auto-resize-height` or `auto-resize-width` `<neo-textarea>` to its `value`. It grew on upgrade, 48px for a 4-line value.
- Reserve the marks column in the placeholder of a vertical `<neo-slider>`, `<neo-slider-range>` or `<neo-progress>` with mark labels. It grew 14.4px wider on upgrade.
- Fit a `<neo-select>` or `<neo-combobox>` placeholder in a `<neo-input-group>` to the group. It was 2px taller than the upgraded trigger.
- Count the host padding when `auto-resize-height` or `auto-resize-width` sizes a `<neo-textarea>`. With padding on the host, the field came out that much too small and scrolled.
- Inset the `<neo-tree-item>` placeholder label with margin, as the upgraded row does. Page padding on `[data-neo-tree-label]` replaced the row padding, and the row grew 10px on upgrade.
- Hold the `<neo-breadcrumb>` row at the overflow menu height, 1.5em. A breadcrumb grew 1.6px when it collapsed crumbs, on upgrade and on resize.
- Reserve 1 glyph and the text baseline in an empty `<neo-kbd key>` until upgrade, and the "Space" label for `key="space"`. It grew 4.7px on upgrade. A label that differs by platform, such as Ctrl, still grows on Windows and Linux.

#### Templ wrappers

- Render `aria-selected` on each `neo.Option` of `neo.Select` and `neo.Combobox`, `"true"` on the one matching `Value`, which the placeholder shows before upgrade.
- Render 1 `[data-neo-textinput-preview]` child per chip in `neo.TextInput` with `Chips`, which the placeholder shows before upgrade.
- Render 1 `[data-neo-otp-preview]` child per mask character in `neo.OTP`, which the placeholder shows before upgrade.
- Mirror `Spacing` of `neo.Carousel` into `--_neo-carousel-spacing` in `style`, which the placeholder uses before upgrade. With a `Spacing` other than 1rem, slides changed width on upgrade.
- Render the `Key` label of `neo.Kbd` without `UserAgent` when it is the same on every platform, such as a letter, a digit, an arrow or Space.

## [0.10.0] - 2026-12-18

### Added

#### Templ wrappers

- Add `AriaLabel` to `neo.LightboxOpts`. It names a lightbox whose content has no title.

### Changed

#### Components

- Open a `hover` `<neo-lightbox>` as a preview that isn't modal. Focus and page scroll stay with the page, and the preview closes when the pointer leaves. A click on the trigger makes it modal.
- Size the `<neo-lightbox>` surface to the screen minus `--neo-lightbox-screen-offset` instead of 90vw by 90vh, and scroll content that is larger. Larger content overflowed the screen.
- Color text on the `<neo-lightbox>` surface white, which reads on the dark backdrop. It took `--page-fg`, which is dark in light themes. Migration: a panel that sets `background` on `::part(surface)` sets `color` too.

### Removed

#### Components

- Remove `surfaceRect()` and the `restoreFocus` option of `hide()` from `<neo-lightbox>`. `hide()` returns focus to the trigger when focus was in the lightbox. Migration: call `hide()` without arguments. Nothing replaces `surfaceRect()`, which served the old scroll lock.

### Fixed

#### Components

- Focus the first control of the `<neo-lightbox>` content on open, and cycle `Tab` through its controls, including those in a shadow root such as the `<neo-select>` trigger. Focus went to the dialog box, and `Tab` didn't move.
- Close only the top `<neo-lightbox>` on `Esc`, and only after an open control inside it. `Esc` closed every open lightbox, also when an open `<neo-select>` inside was meant to take it.
- Close a `contained` `<neo-lightbox>` on `Esc` only while focus is inside it. `Esc` anywhere on the page closed it.
- Return focus to the trigger when a backdrop press closes a `<neo-lightbox>`. Focus went to the page.
- Open a `<neo-lightbox>` with `Enter` and `Space` on a trigger that isn't a button, such as a `<span>`. The trigger got `role="button"` but ignored the keys.
- Stop a `hover` `<neo-lightbox>` from closing and reopening while the pointer rests on its trigger, and from reopening after `Esc` or a backdrop press until the pointer leaves the trigger.
- Keep the page behind a `<neo-lightbox>` still under wheel, touch and scroll keys. Wheel and touch over the surface scrolled the page, and so did scroll keys in Safari.
- Keep the aspect ratio of the `<neo-lightbox>` surface during the zoom. A trigger with another aspect ratio stretched it.
- Skip the `<neo-lightbox>` zoom under the kit's reduced motion setting (`data-pref-reduced-motion`). Only the OS setting skipped it.
- Draw the whole focus ring of a `contained` `<neo-lightbox>` trigger. The host clipped it.
- Stop a `<neo-lightbox>` in the content of another from hanging the page. Both claimed the inner trigger and rewrote its ARIA in a loop.
- Rename the `<neo-lightbox>` dialog when the host `aria-label` changes. It kept the first name.
- Hide a `[data-neo-lightbox-content]` nested in a wrapper until the script loads. It showed next to the triggers.
- Land a `<neo-carousel>` on its `value` when it turns visible inside a scaled element, such as a zooming `<neo-lightbox>`. It settled on another slide and wrote that one to `value`.
- Hide the `<neo-scroller>` arrow at an end from the 1st frame. In Chrome and Firefox it showed on page load and faded out.
- Stop focus scrolling 4px short of a scroll container's edge. `Tab` and the arrow keys scrolled the next item flush to the edge, which cut off its focus ring on that side.
- Draw 1 focus ring on a `<neo-tree-item>`, inside its row. The kit's base ring also drew around the item and its children, and an expanded parent clipped its sides.

## [0.9.0] - 2026-12-08

### Added

#### Components

- Add `<neo-scroller>`, a row of items that scrolls sideways, or a column with `orientation="vertical"`, with an arrow over each edge that hides at its end. Scrolling snaps to the start of an item. It keeps the item with `aria-current` or `aria-selected="true"` in view and scrolls to it when the mark moves. A child marked `data-neo-scroller-items` lends its own children as the items, such as the items of a `<neo-sortable>`.

#### Templ wrappers

- Add `neo.Scroller`.

### Removed

#### Components

- Remove 147 CSS variables that each styled 1 element a selector reaches. Set the property on that element, its `[data-neo-*]` mark or its `::part()` instead, under the variant or state selector that set the variable. For example, `neo-badge { font-size: 0.7rem }` replaces `--neo-badge-font-size: 0.7rem`, and `neo-alert[variant="danger"] { background: ... }` replaces `--neo-alert-danger-bg`. A theme rule such as `.dark neo-card { border-color: ... }` outranks the variant and page rules a `:root` variable lost to. Wrap the theme selector in `:where()` to keep it at element specificity.
  - `<neo-alert>`: `--neo-alert-bg`, `--neo-alert-border-color`, `--neo-alert-border-width`, `--neo-alert-gap`, `--neo-alert-padding-x`, `--neo-alert-padding-y`, `--neo-alert-radius` on `neo-alert`; `--neo-alert-neutral-bg`, `--neo-alert-neutral-border-color`, `--neo-alert-info-bg`, `--neo-alert-info-border-color`, `--neo-alert-success-bg`, `--neo-alert-success-border-color`, `--neo-alert-warning-bg`, `--neo-alert-warning-border-color`, `--neo-alert-danger-bg`, `--neo-alert-danger-border-color` on `neo-alert[variant]`; `--neo-alert-content-gap` on `[data-neo-alert-content]`; `--neo-alert-action-gap` on `[data-neo-alert-actions]`; `--neo-alert-icon-margin-top` on `[data-neo-alert-icon]`; `--neo-alert-title-size`, `--neo-alert-title-weight`, `--neo-alert-title-line-height` on `[data-neo-alert-title]`; `--neo-alert-description-color` on `[data-neo-alert-description]`.
  - `<neo-aura>`: `--neo-aura-track-color` on `::part(ring)`.
  - `<neo-autohide>`: `--neo-autohide-z-index` on `neo-autohide`.
  - `<neo-avatar>`: `--neo-avatar-border-color`, `--neo-avatar-border-width`, `--neo-avatar-color`, `--neo-avatar-font-size`, `--neo-avatar-font-weight` on `neo-avatar`.
  - `<neo-avatars>`: `--neo-avatars-popover-z-index` on `[data-neo-avatars-overflow] > [data-neo-popover-content]`.
  - `<neo-badge>`: `--neo-badge-bg`, `--neo-badge-color`, `--neo-badge-font-size`, `--neo-badge-font-weight`, `--neo-badge-gap`, `--neo-badge-padding-x`, `--neo-badge-padding-y` on `neo-badge`.
  - `<neo-breadcrumb>`: `--neo-breadcrumb-gap` on `neo-breadcrumb`; `--neo-breadcrumb-separator-size` on `[data-neo-breadcrumb-sep]`.
  - `<neo-button>`: `--neo-button-secondary-hover-bg` and `--neo-button-secondary-active-bg` on `neo-button[variant="secondary"]:hover` and `:active`; `--neo-button-danger-active-bg` on `neo-button[variant="danger"]:active`; `--neo-button-anchor-underline-offset` on `neo-button[variant="anchor"]`.
  - `<neo-card>`: `--neo-card-border-color`, `--neo-card-color` on `neo-card`; `--neo-card-title-size`, `--neo-card-title-weight` on `[data-neo-card-title]`; `--neo-card-description-color` on `[data-neo-card-description]`.
  - `<neo-carousel>`: `--neo-carousel-dot-gap` on `::part(dots)`; `--neo-carousel-dot-radius` on `::part(dot)`; `--neo-carousel-track-radius` on `neo-carousel-track`; `--neo-carousel-slide-transition`, `--neo-carousel-snap-align` on `neo-carousel-slide`.
  - `<neo-checkbox>`: `--neo-checkbox-bg`, `--neo-checkbox-border`, `--neo-checkbox-border-width`, `--neo-checkbox-radius` on `neo-checkbox`; `--neo-checkbox-checked-bg`, `--neo-checkbox-checked-border` on `neo-checkbox[checked]` and `[indeterminate]`; `--neo-checkbox-mark-color` on `neo-checkbox::before`.
  - `<neo-collapsible>`: `--neo-collapsible-focus-ring` on `::part(summary):focus-visible`; `--neo-collapsible-icon-color` on `::part(icon)`.
  - `<neo-color-field>`: `--neo-color-field-border-color`, `--neo-color-field-height`, `--neo-color-field-shadow`, `--neo-color-field-width` on `neo-color-field`; `--neo-color-field-focus-ring` on `neo-color-field:focus-visible`.
  - `<neo-compare>`: `--neo-compare-handle-bg`, `--neo-compare-handle-border`, `--neo-compare-handle-fg`, `--neo-compare-handle-radius` on `::part(handle)`; `--neo-compare-focus-ring` on `::part(handle):focus-visible`; `--neo-compare-handle-grab-scale`, `--neo-compare-handle-grab-shadow` on `neo-compare:state(grabbed)::part(handle)`.
  - `<neo-dialog>`: `--neo-dialog-min-width`, `--neo-dialog-radius` on `neo-dialog > dialog`.
  - `<neo-elastic>`: `--neo-elastic-duration` as `transition-duration` on `neo-elastic`.
  - `<neo-input-group>`: `--neo-input-group-addon-padding` on the text addons, `neo-input-group > :is(span, neo-kbd, neo-kbd-group)`.
  - `<neo-kbd>`: `--neo-kbd-bg`, `--neo-kbd-border-color`, `--neo-kbd-color`, `--neo-kbd-font-size`, `--neo-kbd-font-weight`, `--neo-kbd-min-width`, `--neo-kbd-padding-x`, `--neo-kbd-radius` on `neo-kbd`.
  - `<neo-lightbox>`: `--neo-lightbox-overlay-bg` on `::part(backdrop)`; `--neo-lightbox-color`, `--neo-lightbox-max-height`, `--neo-lightbox-max-width`, `--neo-lightbox-radius`, `--neo-lightbox-shadow`, `--neo-lightbox-surface-bg`, `--neo-lightbox-surface-padding` on `::part(surface)`.
  - `<neo-menu>`: `--neo-menu-bg`, `--neo-menu-border-color`, `--neo-menu-color`, `--neo-menu-gap`, `--neo-menu-min-width`, `--neo-menu-shadow` on the panel, `[data-neo-menu-panel]`, `[data-neo-submenu-panel]` or `[data-neo-contextmenu-panel]`; `--neo-menu-item-padding-x`, `--neo-menu-item-padding-y`, `--neo-menu-item-radius` on `neo-menuitem`; `--neo-menu-item-active-bg` on `neo-submenu[open] > [data-neo-submenu-trigger]`; `--neo-menu-separator-color`, `--neo-menu-separator-width` on the panel's `hr`.
  - `<neo-otp>`: `--neo-otp-slot-width` on `::part(slot)`; `--neo-otp-invalid-color` on `neo-otp[aria-invalid="true"]::part(slot)`; `--neo-otp-conceal-glyph` as `content` on `::part(conceal)::before`.
  - `<neo-pagination>`: `--neo-pagination-gap` on `neo-pagination`; `--neo-pagination-active-active-bg` on `[data-neo-pagination-page][aria-current="page"]:active`.
  - `<neo-progress>`: `--neo-progress-fill-bg` on `::part(fill)`; `--neo-progress-indeterminate-duration` as `animation-duration` on `neo-progress[indeterminate]::part(fill)`.
  - `<neo-radio-group>`: `--neo-radio-group-gap` on `neo-radio-group`.
  - `<neo-resizable>`: `--neo-resizable-handle-color`, `--neo-resizable-handle-opacity` on `[data-neo-resizable-handle]`; `--neo-resizable-handle-hover-bg`, `--neo-resizable-handle-hover-color`, `--neo-resizable-handle-hover-opacity` on `[data-neo-resizable-handle]:hover`.
  - `<neo-revealable>`: `--neo-revealable-radius` on `neo-revealable`; `--neo-revealable-focus-ring` on `neo-revealable:focus-visible`.
  - `<neo-sidebar>`: `--neo-sidebar-bg`, `--neo-sidebar-fg` on `neo-sidebar`; `--neo-sidebar-backdrop-bg` on `[data-neo-sidebar-backdrop]`.
  - `<neo-skeleton>`: `--neo-skeleton-default-height` as `height` on `neo-skeleton`.
  - `<neo-sortable>`: `--neo-sortable-gap` on `neo-sortable`; `--neo-sortable-handle-color` and `--neo-sortable-handle-hover-color` on `[data-neo-sortable-handle]` and its `:hover`.
  - `<neo-spinner>`: `--neo-spinner-track-color` as `stroke` on `::part(track)`; `--neo-spinner-indeterminate-arc-display`, `--neo-spinner-sun-display`, `--neo-spinner-manual-arc-transition` on `::part(arc)` and `::part(sun)`.
  - `<neo-switch>`: `--neo-switch-track-off` and `--neo-switch-track-on` as `background` on `neo-switch` and `neo-switch[checked]`; `--neo-switch-thumb`, `--neo-switch-thumb-radius` on `neo-switch::before`.
  - `<neo-textinput>`: `--neo-textinput-chip-gap` on `neo-textinput[chips]`; `--neo-textinput-chip-color`, `--neo-textinput-chip-padding` on `::part(chip)`.
  - `<neo-toaster>`: `--neo-toaster-z-index` on `neo-toaster`; `--neo-toaster-max-height` on `neo-toaster:state(expanded)`.
  - `<neo-tree>`: `--neo-tree-row-padding`, `--neo-tree-row-radius` on `neo-tree-item::part(row)`; `--neo-tree-row-hover-bg` on `::part(row):hover`; `--neo-tree-indent` as `padding-left` on `::part(children)`.

### Fixed

#### Components

- Auto-scroll a scroll container in an ancestor's shadow root during a `<neo-sortable>` drag. The drag found only light-DOM scroll containers.

## [0.8.1] - 2026-12-07

### Changed

#### Components

- Move focus over the chips of a `chips` `<neo-textinput>` with the arrow keys, Home and End, and remove the focused chip with Backspace or Delete. Left at the start of the query enters the chips. This replaces the Shift+Left/Right chip selection.
- Hide the suggestions of a `chips` `<neo-textinput>` that are chips already.

### Fixed

#### Components

- Focus the query input of a `chips` `<neo-textinput>` on Tab and on a click on its padding or a chip label. Tab stopped on the 1st chip remove button, and a click moved focus out of the field.
- Focus the input of `<neo-textinput>` on a click on its `<label>`. The click focused nothing.
- Keep a `chips` `<neo-textinput>` at the control height and space its chip rows evenly. 1 row was 2px taller than `<neo-button>`, and the row with the query input was taller than the others.
- Wrap the query input of a `chips` `<neo-textinput>` to a new row when its placeholder doesn't fit after the last chip. The placeholder was cut off.
- Round the chips of a `chips` `<neo-textinput>` in a field with a radius under ~4.2px. The chips were square.

## [0.8.0] - 2026-12-07

### Added

#### Components

- Add separator-driven `chips=","` mode to `<neo-textinput>`. Typing the separator, suggestion selection, Enter and focus-out commit removable chips; exact duplicate values or visible labels are ignored after trimming, Enter on an empty query opens available suggestions, Shift+Left/Right or platform Select All selects chips for removal with Backspace/Delete, the control exposes committed `values` and the live `query`, and named fields submit one entry per chip. `chips-wrap="false"` keeps them on one horizontally scrollable row instead of wrapping, and `chip-remove-icon` replaces the default `x` icon.

#### Templ wrappers

- Add `Chips`, `ChipsWrap` and `ChipRemoveIcon` to `neo.TextInputOpts`.

### Changed

#### Components

- Stop writing `id` on elements the page renders. `<neo-carousel>`, its slides, `<neo-tabs>`, its tabs and panels, the `<dialog>` of `<neo-dialog>` and `<neo-drawer>` and their title and description, the `<neo-lightbox>` title, `<neo-tooltip>` content and the active `<neo-textinput>` suggestion get no generated `id`. A tab or panel `id` you set is no longer overwritten. ARIA references use your `id` when the target has one, else ARIA element reflection, which Chrome before 135 and Firefox before 136 lack. Migration: give an element an `id` in your markup if your CSS or script selects it by the generated one.
- Replace the `copied` attribute of `<neo-clipcopy>` with `:state(copied)`. Migration: change `neo-clipcopy[copied]` selectors to `neo-clipcopy:state(copied)`.
- Stop writing `variant` on `<neo-revealable>`, `orientation` on `<neo-tabs>` and `position` on `<neo-toaster>` when they are absent. The inferred revealable variant is `:state(inline)` or `:state(media)`. Migration: select `neo-revealable:state(media)` instead of `neo-revealable[variant="media"]` to match an inferred variant.
- Give `<neo-avatars>`, `<neo-breadcrumb>`, `<neo-color-field>`, `<neo-elastic>`, `<neo-rating>`, `<neo-resizable>`, `<neo-sidebar>` and `<neo-tooltip>` a shadow root. Their children stay in the page markup and page CSS still styles them.
  - Hidden avatars and collapsed crumbs are left out of the shadow root's slot and carry no `data-neo-avatars-hidden` or `data-neo-breadcrumb-hidden`.
  - `<neo-elastic>` no longer wraps its children. Its wrapper is in the shadow root as `::part(content)`.
  - `<neo-resizable>` keeps its size in the shadow root instead of the host `style`. A dragged size now overrides page CSS on the host, and page CSS can still override the size mirrored from the `width`, `height`, `min-*` and `max-*` attributes.
  - `<neo-sidebar>` no longer writes `inert` on its children.
  - `<neo-tooltip>` positions a shadow panel around `[data-neo-tooltip-content]`, which no longer gets `position`, `top`, `left` or `z-index`.
  - `<neo-rating>` renders its symbols in the shadow root after upgrade.
  - Migration: select hidden avatars and crumbs through the `neo-avatars-change` and `neo-breadcrumb-change` events instead of the attributes. Change `neo-elastic > [data-neo-elastic-content]` to `neo-elastic::part(content)`. Read a resizable's size from `getBoundingClientRect()` or the `neo-resizable-resize` event instead of its `style`. Detect a closed sidebar with `neo-sidebar:not([open])` instead of `[inert]` on its children. Set the tooltip stacking order with `--neo-tooltip-z-index` and drop `position` overrides on its content. Change `neo-rating neo-icon::part(svg)` to `neo-rating::part(svg)`, and restyle other rating internals through the `--neo-rating-*` tokens.
- Replace runtime marker attributes with custom states. Migration: change the selectors as listed.
  - `<neo-menu>` `data-mode-effective="push"` is `:state(push)`.
  - `<neo-select>` and `<neo-combobox>` `data-neo-trigger-rich` is `:state(trigger-rich)`.
  - The `<neo-toast>` markers `data-neo-mounted`, `data-neo-toast-leaving`, `data-neo-toast-hidden`, `data-neo-toast-dragging` and `data-neo-toast-swipe-dismiss` are `:state(mounted)`, `:state(leaving)`, `:state(hidden)`, `:state(dragging)` and `:state(swipe-dismiss)`. A server can still render `data-neo-toast-leaving` to play the exit before it removes a toast.
- Stop writing `data-neo-popover-placement` on `<neo-popover>`, `data-neo-value` on `<neo-option>`, `data-neo-toast-tracked` and `data-neo-toast-id` on toasts from markup, `data-neo-sortable-grip`, `data-neo-sortable-dragging` and inline styles on `<neo-sortable>` items, `data-neo-has-keyboard` and `data-neo-resizable-cursor` on `<html>`, and `overflow-anchor` on `<html>` and `<body>`. Migration: read the placement from `detail.placement` of `neo-popover-position`, select an option by `[value]`, take a toast's id from the return value of `NeoToast.show()`, and restyle the lifted sortable item through `--neo-sortable-drag-ring` and `--neo-sortable-drag-shadow`.
- Stop copying `mode`, `screen-offset`, `clamp-placement`, `min-fit-height` and `min-fit-width` from `<neo-contextmenu>` onto its `<neo-menu>`. The menu reads them from the contextmenu, and an attribute on the menu wins. Migration: read these attributes from the `<neo-contextmenu>`.
- Let page CSS override the values `<neo-popover>`, `<neo-textarea>`, `<neo-menu>` and `<neo-submenu>` mirror from their attributes. They were inline styles, which page CSS couldn't beat.
- Rename the `unbounded` attribute of `<neo-sortable>` to `unclamped`. Chrome 158 hides any element with an `unbounded` attribute. Migration: change `unbounded` to `unclamped`.

#### Templ wrappers

- Rename `SortableOpts.Unbounded` to `Unclamped`, which renders the `unclamped` attribute.

### Fixed

#### Components

- Keep `<neo-carousel>`, `<neo-tabs>` without an `id`, carousel slides and the `<dialog>` of `<neo-dialog>` and `<neo-drawer>` across a Datastar morph. The morph replaced them with new elements, which reset their state.
- Restore the ARIA of `<neo-tabs>`, `<neo-dialog>`, `<neo-drawer>`, `<neo-lightbox>` triggers and `<neo-tooltip>` after a morph strips it. Tabs lost `aria-selected` and `tabindex`, and dialogs lost their name and description.
- Point `aria-controls` of the `<neo-popover>` and `<neo-lightbox>` trigger at the content, and label the lightbox from its title. Both referenced ids in another tree, which resolved to nothing.
- Keep the collapsed `<neo-avatars>` row across a Datastar morph. It showed every avatar and lost its "+N" chip.
- Keep the content of `<neo-elastic>` across a Datastar morph. The morph replaced it with new elements, which lost typed input.
- Keep the dragged size of `<neo-resizable>` across a Datastar morph, and the size from its attributes in markup without a matching `style`. The morph reset both.
- Keep Safari in full screen when Escape closes `<neo-dialog>`, `<neo-drawer>`, `<neo-lightbox>`, `<neo-popover>`, an overlay `<neo-sidebar>` or a tooltip. Safari also left full screen.
- Close only the open `<neo-popover>` or tooltip when Escape is pressed inside `<neo-dialog>` or `<neo-drawer>`. The dialog closed with it.
- Restore the ARIA that a Datastar morph strips from `<neo-buttongroup>`, `<neo-color-field>`, `<neo-input-group>`, `<neo-optgroup>`, `<neo-pagination>`, `<neo-progress>`, `<neo-radio-group>`, `<neo-rating>`, `<neo-revealable>`, `<neo-spinner>`, `<neo-toast>`, `<neo-toggle-group>`, `<neo-tree>`, the options of `<neo-select>`, `<neo-combobox>` and `<neo-textinput>`, the `<neo-contextmenu>` trigger, the `<neo-button>` that opens a `<neo-menu>`, the roving tab stop of `<neo-navgroup>` and `aria-grabbed` of `<neo-sortable>`. Roles, states and tab stops stayed missing.
- Keep per-instance styles across a Datastar morph: the `screen-offset`, `min-fit-*` and `min-open-*` of `<neo-popover>`, `<neo-menu>` and `<neo-submenu>`, the caps, `resize` and grown size of `<neo-textarea>`, the hue and handle of `<neo-color-field>`, a `<neo-navgroup>` grid over 12 `columns`, the `<neo-rating>` fill, the tooltip position, the `<neo-toaster>` stack and a swipe in progress on `<neo-sidebar>`, `<neo-drawer>` and toasts. The morph stripped them from `style`.
- Keep the children of a closed `<neo-sidebar>` inert across a Datastar morph. Its links became reachable by Tab.
- Keep the `mode`, `screen-offset`, `clamp-placement` and `min-fit-*` of a `<neo-contextmenu>` in effect after a morph strips them from its `<neo-menu>`.
- Point `aria-controls` of the `<neo-contextmenu>` trigger at the menu from load on. It was set only once the menu opened.
- Keep a group-disabled `<neo-radio>` announced as disabled. The radio removed the group's `aria-disabled`.
- Give a segmented `<neo-buttongroup>` a tab stop when no button matches `value`.
- Keep an authored `role` on `<neo-revealable>`. It was always replaced with `button`.
- Return `<neo-rating>` to the tab order when `disabled` or `readonly` is removed.
- Update the `role` and `aria-live` of `<neo-toast>` when `variant` changes to or from `error`.
- Keep a swiped toast in its stack slot. The drag moved it to the front slot.

#### Templ wrappers

- Let page CSS override the size `neo.ResizableAttrs` renders from its options, and let a double-click reset drop it. The wrapper wrote the size into the host `style`, which page CSS couldn't beat.

## [0.7.0] - 2026-11-20

### Added

#### Components

- Add `<neo-collapsible>`, a summary button that shows and hides the content below it. Elements with the same `name` open 1 at a time. `neo.Collapsible` renders it from Templ.

### Changed

#### Components

- Make `<neo-slider>` and `<neo-slider-range>` stop on marks. With `step="10"` and a mark at 25, the arrow keys go 20, 25, 30, and a click or drag near 25 picks 25. `static-marks` turns this off.
- Show a `<neo-tooltip>` and the `<neo-slider>` and `<neo-slider-range>` value bubble on the other side when they don't fit. They used to hide at the edge of the screen and cover their trigger inside a `<neo-boundary>`.

### Fixed

#### Components

- Stop recentering the `<neo-compare>` divider when a drag of the handle quickly follows a click on it.
- Keep the `value` of a `<neo-compare>` that lists `min` or `max` before `value` in its markup. The divider started at 50, or at the range limit nearest to 50.
- Keep the `<neo-compare>` divider in place on a touch or pen tap on its handle. A slight movement between press and release moved the divider and fired `neo-compare-change`.
- Move the `<neo-compare>` divider from the first pixel of a mouse drag. It stood still for the first 4px, and a click off the handle moved it only on release.
- Minify the shadow CSS of `<neo-compare>` and `<neo-otp>` in the bundle. It shipped with its source indentation, 1.4 kB more (0.4 kB brotli).
- Make the content of a collapsed `<neo-elastic>` inert. Tab moved focus onto its hidden links and fields, and screen readers read them.
- Fix the Tab key skipping `<neo-select>` and `<neo-combobox>` in Safari.
- Fix the Tab key skipping the `<neo-toast>` close button and the `<neo-avatars>` "+N" button in Safari.
- Fix `<neo-menu>` and `<neo-submenu>` opening empty when a plain `<script>` in the `<head>` loads `bundle.js`.
- Fix submenus showing cut off for a moment in Safari as they open. A `<neo-button>` that holds a `<neo-menu>` no longer lifts on hover.
- Fix a page scroll that starts on `<neo-compare>` moving focus to its handle, which closed the on-screen keyboard.
- Fix slow dragging of a `<neo-compare>` whose layers hold a lot of HTML. Each move restyled every element in the layers.
- Fix a click on a `<neo-slider>` or `<neo-slider-range>` mark dot picking the nearest step instead of the mark. With `step="10"`, the dot at 25 gave 30.
- Fix the `<neo-slider>` and `<neo-slider-range>` value bubble staying open after a click or drag that ends off the thumb. It also closed while the thumb was held down.
- Fix the focus ring showing on the `<neo-slider>` and `<neo-slider-range>` thumb after a mouse click. It now shows on the next key press, as on a native slider. The new `:state(pointer-focus)` is set in between.
- Fix `--neo-tooltip-max-width` having no effect. A long tooltip grew as wide as the screen.
- Fix `<neo-textinput>` and `<neo-otp>` dropping digits typed on an Arabic or Persian keyboard. They now become ASCII digits in a `mask`, with `numeric-only` and with `format="number"`, which also reads the Arabic decimal separator as a decimal point.

## [0.6.1] - 2026-11-18

### Fixed

#### Components

- Stop the pre-upgrade skeleton pulse of `<neo-spinner>` after the upgrade in Safari. It kept pulsing behind the spinner.
- Resize a `<neo-textarea>` with `scale-vertical` or `scale-horizontal` by dragging its handle in Safari. The drag did nothing.
- Keep the resize cursor during a `<neo-textinput>` scrub drag in Safari.
- Fire `neo-slider-change` and `neo-slider-range-change` after a pointer click or drag on the track. Only the keyboard, mark labels and the value field fired them.
- Fire `<neo-color-field>` events on a value change instead of on every pointer event.

## [0.6.0] - 2026-11-17

### Added

#### Components

- Add `<neo-compare>`, 2 stacked layers such as 2 versions of a photo, split by a divider that the user drags horizontally or, with `vertical`, vertically. `neo.Compare` renders it from Templ.

### Fixed

#### Components

- Size the SVG that `neo.Icon` inlines into a `<neo-icon>` by `--neo-icon-size` before the script loads. It was 24px until then and changed size on upgrade.
- Render many `<neo-icon>` elements at once without a style recalculation per icon. Icons added by script, and every icon on a page whose theme sets its own icon set, stayed skeletons for several seconds and blocked input meanwhile.

## [0.5.0] - 2026-11-17

### Added

#### Components

- Add `<neo-otp>`, a code input with 1 box per character for one-time codes and PINs. `neo.OTP` renders it from Templ.
- Add `<neo-odometer>`, which animates changes to a number by rolling its digits. `neo.Odometer` renders it from Templ.
- Escape a slot character in the `mask` of `<neo-textinput>` and `<neo-otp>` with `\`, as in `\#` for a literal `#`. A `\` in an existing mask now escapes the character after it; write `\\` for a literal backslash.
- Step a `<neo-textinput>` number field (`format="number"` or `type="number"`) by `step` within `min` and `max`, with ArrowUp and ArrowDown, or PageUp and PageDown for 10 steps. The new `stepper` attribute adds increment and decrement buttons, and `increment-icon` and `decrement-icon` swap their icons. A masked field with `stepper` or `scrub` steps the digit group at the caret, like a native time field, within `min` and `max` written in mask form.
- Add `scrub="horizontal|vertical"` to a `<neo-textinput>` number field, a handle that steps the value when dragged. `scrub-side="start|end"` places it, `scrub-sensitivity` sets its steps per pixel and `scrub-icon` swaps its icon.
- Show a pulsing skeleton in a `<neo-icon>` while its SVG loads. The `loading` custom state (`neo-icon:state(loading)`) marks it.
- Translate the generated controls' labels with `dismiss-label` on `<neo-toast>` (`dismissLabel` in `NeoToast.show()`), `back-label` on `<neo-submenu>`, `search-label` on `<neo-combobox>`, `more-label` on `<neo-breadcrumb>`, `slide-label` on `<neo-carousel>`, `previous-label`, `next-label` and `page-label` on `<neo-pagination>`, and `increment-label` and `decrement-label` on `<neo-textinput>`. `{n}` stands for the number.

#### Templ wrappers

- Add `Stepper`, `IncrementIcon`, `DecrementIcon`, `Scrub`, `ScrubIcon`, `ScrubSide`, `ScrubSensitivity`, `Min`, `Max` and `Step` to `neo.TextInputOpts`.
- Add the label fields `DismissLabel` to `neo.ToastOpts`, `BackLabel` to `neo.SubMenuOpts`, `SearchLabel` to `neo.ComboboxOpts`, `MoreLabel` to `neo.BreadcrumbOpts`, `SlideLabel` to `neo.CarouselOpts`, `PreviousLabel`, `NextLabel` and `PageLabel` to `neo.PaginationOpts`, and `IncrementLabel` and `DecrementLabel` to `neo.TextInputOpts`.

### Changed

#### Components

- Hide the browser's spin buttons in `<neo-textinput type="number">`. Set `stepper` for the kit's buttons.

#### Templ wrappers

- Require templ v0.3.1118 in the `neo` and `datastar` packages. Upgrade the templ CLI to the same version and regenerate.

### Fixed

#### Components

- Reserve the upgraded size of a `<neo-progress>`, `<neo-pagination>`, `<neo-otp>` or `<neo-textarea>` (`rows` up to 10) before its script loads, and size a `<neo-spinner>` by `--neo-spinner-size` before then. They were 0px tall, the spinner 1em, and grew on upgrade.
- Reserve the upgraded size of a `<neo-slider>` or `<neo-slider-range>` before its script loads. It was 0px tall until then, or showed its mark labels as plain text, and grew on upgrade.
- Apply `collapse-at` (up to 10) and `overflow-count` to a `<neo-avatars>` before its script loads. The row showed every avatar until then, with its overflow template as an empty circle, and changed width on upgrade.
- Reserve the line height of a `<neo-kbd>` before its key glyph renders. It was 1 line shorter until the script loaded, which moved the content after it, such as the links below a button holding a shortcut, down by 1px.
- Give the links in the overflow menu of a `<neo-breadcrumb>` the role `menuitem`. As `link` children of `role="menu"` they failed the axe and Lighthouse check `aria-required-children`.
- Give a `<neo-sortable>` drag handle without a `role` the role `button`. As a focusable `<span>` with no role, its `aria-label` failed the axe and Lighthouse check `aria-prohibited-attr`.
- Move the keyboard-reorder announcer of `<neo-sortable>` out of the element, to a `<neo-announcer>` at the end of `<body>` or of the open modal `<dialog>`. Inside the element it was a child that `role="list"` does not allow, which failed the axe and Lighthouse check `aria-required-children`.
- Keep the roving tab stop of a `<neo-navgroup>` on its `<neo-button>`, `<neo-checkbox>`, `<neo-switch>` and `<neo-toggle>` items. Arrow keys moved focus but not the tab stop, and in some load orders every item stayed a tab stop.
- Restore the `tabindex` of a `<neo-switch>` or `<neo-toggle>` when `disabled` is removed. It stayed `-1`, which left the control out of the tab order.
- Size a `<neo-skeleton variant="circle">` or `variant="line"` by a `width` or `height` set from a class. The variant defaults overrode it, and a circle in a flex row rendered at 0x0.
- Follow a right-to-left `dir` in `<neo-tabs>`, `<neo-radio-group>`, `<neo-toggle-group>`, `<neo-buttongroup>`, `<neo-tree>`, `<neo-menu>`, `<neo-submenu>`, `<neo-carousel>`, `<neo-sortable>`, `<neo-slider>`, `<neo-slider-range>`, `<neo-progress>`, `<neo-switch>`, `<neo-pagination>` and `<neo-input-group>`. Left and Right arrows moved the wrong way, and fills, thumbs, rounded corners and chevrons stayed left to right.
- Mirror the `*-start` and `*-end` placements of popovers, selects, comboboxes, menus and text input suggestions in a right-to-left context. They aligned to the left edge.
- Size a `<neo-textinput>` by a `width` set on it. `--neo-input-min-width` (12rem) was a floor that left a narrower field overflowing the element, and kept the field from shrinking in a narrow `<neo-input-group>`. It is now the width when none is set.
- Keep the decimal point of a `value` set on a `<neo-textinput format="number">` with `thousands-separator="."`. The value "1234.56" showed as "123.456" and read back as "123456".
- Align ArrowUp and ArrowDown in a `<neo-textinput>` without suggestions with native fields, which move the caret to the start or end, or select with Shift.
- Keep the form value of a `<neo-textinput type="email">` in step when `case`, `prefix` or `numeric-only` changes the typed text. A capital letter in a `case="lower"` field threw an error and left the form value behind.
- Keep the caret after a character typed right after the `prefix` of a `<neo-textinput>` that reformats it. The caret jumped into the prefix.
- Keep the scroll of `<neo-textinput>` suggestions across a reposition, such as a window resize. A list shorter than the viewport jumped to the top.
- Place popovers, tooltips, menus, selects, comboboxes and text input suggestions in the visible area of a pinch-zoomed page. An open panel slid away from its trigger during a pinch, and one opened while zoomed landed outside the zoomed area.

## [0.4.0] - 2026-11-13

### Added

#### Components

- Add `<neo-autohide>`, a sticky bar that hides on scroll down and returns on scroll up. `neo.Autohide` renders it from Templ.

### Fixed

#### Components

- Style an `<a data-neo-link>` without `variant`, which `neo.Link` renders when `Variant` is unset, as a plain link. It had the button shadow and the hover lift.

## [0.3.3] - 2026-11-04

### Added

#### Components

- Add `--neo-select-list-gap`, the gap between the rows of the option panels in `<neo-select>`, `<neo-combobox>` and `<neo-textinput>` and inside `<neo-optgroup>`. It defaults to `--neo-select-list-padding`.
- Add `--neo-menu-gap`, the gap between the rows of `<neo-menu>`, `<neo-contextmenu>` and `<neo-submenu>` panels. It defaults to `--neo-menu-padding`.
- Add `--neo-tabs-list-gap`, the gap between tabs. It defaults to `--neo-tabs-list-padding`.
- Add `--neo-sortable-radius`, the corner radius of `<neo-sortable>` items and the drop placeholder. It defaults to `--page-radius`.

### Changed

#### Components

- Space option rows by `--neo-select-list-gap` (0.25rem) instead of `--neo-navgroup-gap` (0.5rem), equal to the panel padding. Set `--neo-select-list-gap: calc(var(--page-spacing) * 2)` on `:root` to restore the old spacing.
- Space menu rows by `--neo-menu-gap` (0.25rem) instead of a fixed 0.05rem, equal to the panel padding. Separators drop their 0.25rem margin, which the gap replaces. Set `--neo-menu-gap: 0.05rem` on `:root` to restore the old row spacing.
- Default `--neo-tabs-list-padding` to `--page-spacing` instead of a fixed 0.25rem. Themes that change `--page-spacing` now change the tablist padding and the gap between tabs.

### Removed

#### Components

- Remove `--page-max-width` from `morpheus.css`, since no component uses it. If your own styles use it, define it yourself with `:root { --page-max-width: 64rem; }`.
- Remove `--neo-alert-title-line-size`. No rule read it, and setting it had no effect.
- Remove `--neo-card-horizontal-collapse`. Setting it had no effect, because CSS can't read a custom property in a container query. A horizontal `<neo-card>` still collapses below 28rem.

### Fixed

#### Components

- Space the rows of the `<neo-breadcrumb>` overflow menu by its panel padding. They were 0.5rem apart and 0.25rem from the border. The panel padding now follows `--page-spacing`.
- Inset the `<input type="color">` swatch from the field border in Firefox. It was drawn flush with the border.
- Round `<neo-sortable>` items and the drop placeholder by `--page-radius`. They read the undefined `--neo-radius` and stayed 0.5rem in every theme. If you set `--neo-radius`, set `--neo-sortable-radius` instead.
- Apply `--neo-textarea-border-width` to `<neo-textarea>`. It always drew a 1px border.

## [0.3.2] - 2026-11-03

### Added

#### Components

- Add `--neo-select-list-padding`, the padding of the option panels in `<neo-select>`, `<neo-combobox>` and `<neo-textinput>`. It defaults to `--page-spacing` and replaces a fixed `0.25rem`.

### Fixed

#### Components

- Keep popup rows concentric with their panel in `<neo-select>`, `<neo-combobox>`, `<neo-textinput>`, `<neo-menu>`, `<neo-contextmenu>` and `<neo-breadcrumb>`, and the `<input type="color">` swatch with its field. The corner gaps were uneven.
- Drop the 2px floor of `--neo-tabs-tab-radius`. A tablist with a radius under 6px got tabs rounder than concentric, such as 2px tabs in a square tablist.
- Round all 4 corners of the only `<neo-toggle>` in a vertical `<neo-toggle-group>`. Its top corners were square.
- Set `--page-radius: 0px` in `theme-matrix.css`. The unitless `0` gave some `<neo-aura>` rings square corners. Use `0px` in your own themes too.

## [0.3.1] - 2026-10-29

### Changed

#### Templ wrappers

- Require templ v0.3.1100 in the `neo` and `datastar` packages. Upgrade the templ CLI to the same version and regenerate. This version replaces the string value of a spread attribute whose name starts with `on`, such as `online`, unless it is a `templ.ComponentScript`.

## [0.3.0] - 2026-10-25

### Added

#### Components

- Offer `theme-ocean.css` and `theme-matrix.css` in the bundle builder and `morpheus bundle -themes`.

### Changed

#### Components

- Fire `neo-toast-close` on every close of a toast, not only on a close-button click. `detail.reason` names the cause: `close`, `action`, `timeout`, `swipe`, `dismiss` or `remove`. To handle only close-button clicks, check `detail.reason === "close"`.
- Pulse the opacity of an indeterminate `<neo-spinner>` under reduced motion. Its static starburst looked the same as a stalled page.

### Removed

#### Components

- Remove `--neo-sidebar-overlay-breakpoint`, which had no effect. Set the `overlay-breakpoint` attribute instead.

### Fixed

#### Components

- Show the `not-allowed` cursor on a disabled `<neo-button>`. The button showed the cursor of the element behind it, and a `title` on it never showed.
- Stop the hover and press styles on a disabled `<neo-toggle>`, `<neo-tab>` and `<neo-option>`, on the handles of a disabled `<neo-sortable>` and on the button of a disabled file input.
- Collapse the `<neo-toaster>` stack when the pointer leaves after a click on a close button. The stack stayed expanded, with every auto-dismiss timer paused, until a click outside the toaster.
- Stop `theme-ocean.css` and `theme-matrix.css` from requesting fonts from `/static/fonts/`, a doc-site path that returns 404 elsewhere. The themes still name Nunito and VT323 first. To use them, host the fonts and declare their `@font-face`.
- Render the `<template data-neo-pagination-prev>` and `<template data-neo-pagination-next>` content of a `<neo-pagination>` that is on the page before the bundle loads. It showed the default chevrons.
- Fire `neo-avatars-change` whenever `<neo-avatars>` changes which avatars it shows. It fired only when no avatar fit.
- Take the colours of `<neo-button>`, `<neo-popover>` and `<neo-option>` from the theme. Outside the doc site they used fixed colours, such as a blue primary button and white buttons and popovers in dark mode.

## [0.2.0] - 2026-10-24

### Added

#### Components

- Add `<neo-aura>`, a decorative light around the element it wraps. `neo.Aura` renders it from Templ.
- Add `<neo-if-network>`, which shows its content only while online or offline. `neo.IfNetwork` renders it from Templ.
- Add the bundler, which builds `morpheus.min.js` and `morpheus.min.css` with only the chosen components, and `theme-default.css` or other themes. Run it on the [bundle builder](https://romshark.github.io/morpheus/bundle-builder/) page or with `go run github.com/romshark/morpheus@<version> bundle -components select,dialog`.

### Changed

#### Components

- Replace `<neo-condition>` with `<neo-if-platform>`, which takes a boolean attribute per platform. Migrate `platform="apple"` to `macos ios` and `platform="linux"` to `linux android chromeos`; `x="false"` excludes a platform.

#### Templ wrappers

- Replace `neo.Condition` with `neo.IfPlatform`, and `ConditionOpts.Platform` with a `bool` field per platform.
- Replace `neo.PlatformApple` with `neo.PlatformMacOS` and `neo.PlatformIOS`. `neo.DetectPlatform` also returns `PlatformAndroid` and `PlatformChromeOS`.

- Require templ v0.3.1070 in the `neo` and `datastar` packages. Upgrade the templ CLI to the same version and regenerate. This version reads `@` after a space in text as a component call, and renders the line break after a call without children as a space. Check text next to component calls.
- Require Go 1.26.10 in the `neo` and `datastar` packages.

### Fixed

#### Components

- Name `<neo-switch>` from the text of a wrapping `<label>` when the switch has no `aria-label` or `aria-labelledby`, as `<neo-checkbox>` and `<neo-radio>` do.
- Restore the name that `<neo-checkbox>` and `<neo-radio>` take from a wrapping `<label>` after a morph removes their `aria-label`.
- Show `<neo-switch>` and `<neo-checkbox>` with `checked="false"` as unchecked before the script loads. The `neo` wrappers render that attribute for `Checked: neo.Set(false)`. These controls showed as checked until the script loaded, then animated to unchecked.
- Collapse `<neo-elastic>` with `open="false"` before the script loads. The `neo` wrapper renders that attribute for `Collapsed: neo.Set(true)`. The content showed at full height until the script loaded.
- Keep `<neo-sidebar>` with `open="false"` closed. The `neo` wrapper renders that attribute for `Open: neo.Set(false)`. The sidebar showed as open until the script loaded, and on wide layouts without `Manual` it stayed open.
- Conceal `<neo-revealable>` with `open="false"` before the script loads. The `neo` wrapper renders that attribute for `Open: neo.Set(false)`. The content was visible and in the accessibility tree until the script loaded, and stayed that way if the script never loaded.
- Reflect the open state on `<neo-dialog>`, `<neo-drawer>`, `<neo-popover>`, `<neo-menu>`, `<neo-submenu>`, `<neo-lightbox>` and `<neo-contextmenu>` rendered with `open="false"`, as `Open: neo.Set(false)` does. The element kept `open="false"` after the script loaded, also while open. Popover, menu and submenu showed their panel, and the triggers of popover, menu, submenu and lightbox reported `aria-expanded="true"`.
- Open `<neo-contextmenu>` rendered with `open`. It threw a `TypeError` and stayed closed.
- Bind `<neo-popover>`, `<neo-dialog>`, `<neo-drawer>`, `<neo-lightbox>` and `<neo-contextmenu>` when a blocking script loads the bundle before their markup. Their triggers did nothing.
- Hide `<neo-tooltip>` content with `open="false"` before the script loads. The `neo` wrapper renders that attribute for `Open: neo.Set(false)`. Content in the markup, such as an element marked with `neo.TooltipContent`, showed until the script loaded.
- Register `<neo-option>` and `<neo-optgroup>` in a bundle without `<neo-select>`. With `<neo-combobox>`, `<neo-datalist>` or `<neo-textinput>` and no `<neo-select>`, every option stayed hidden and the console reported both elements as missing from the bundle.
- Make `<neo-buttongroup>` a single-selection group when its `value` is set after it connects, as by a Datastar `data-attr:value` binding or a morph. The group stayed a plain button group. Clicks selected nothing, and it had no radio roles or arrow-key navigation.
- Stop warning that the styles of `<neo-avatar>`, `<neo-badge>` and the other CSS-only components are missing when such an element is not rendered, as in the option and trigger markup of `<neo-combobox>`. Chrome logged the warning with the full bundle loaded.
- Keep a `<neo-if-platform>` branch shown after a morph. `<neo-condition>` hid it.
- Warn in the console when `<a data-neo-link>` is used but its styles are missing from the loaded bundle, as for `<neo-*>` elements. A trimmed bundle without the link styles left these anchors unstyled without a warning.

#### Templ wrappers

- Pre-render `enter` and `delete` in `neo.Kbd` with the labels the client shows. They changed after the script loaded.

[Unreleased]: https://github.com/romshark/morpheus/compare/v0.11.1...HEAD
[0.11.1]: https://github.com/romshark/morpheus/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/romshark/morpheus/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/romshark/morpheus/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/romshark/morpheus/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/romshark/morpheus/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/romshark/morpheus/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/romshark/morpheus/compare/v0.6.1...v0.7.0
[0.6.1]: https://github.com/romshark/morpheus/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/romshark/morpheus/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/romshark/morpheus/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/romshark/morpheus/compare/v0.3.3...v0.4.0
[0.3.3]: https://github.com/romshark/morpheus/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/romshark/morpheus/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/romshark/morpheus/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/romshark/morpheus/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/romshark/morpheus/compare/v0.1.0...v0.2.0
