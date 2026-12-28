// Selection in an editable element of a shadow root. In WebKit, addRange ignores
// a range in a shadow root and getRangeAt returns one outside of it.
// The one from Chrome is outside as well once the user moves the caret.

export function selectText(el: HTMLElement) {
	window.getSelection()?.setBaseAndExtent(el, 0, el, el.childNodes.length);
}

export function caretToEnd(el: HTMLElement) {
	window.getSelection()?.collapse(el, el.childNodes.length);
}

// Returns the text el has after `insert` is typed.
export function projectInsertion(el: HTMLElement, e: InputEvent, insert: string): string {
	const target = e.getTargetRanges()[0] ?? shadowRange(el);
	if (!target || !el.contains(target.startContainer) || !el.contains(target.endContainer)) {
		return (el.textContent ?? "") + insert;
	}
	const before = document.createRange();
	before.setStart(el, 0);
	before.setEnd(target.startContainer, target.startOffset);
	const after = document.createRange();
	after.selectNodeContents(el);
	after.setStart(target.endContainer, target.endOffset);
	return `${before}${insert}${after}`;
}

// Chrome gives a typed key no target range. Only Chrome has this getSelection,
// and Selection.getComposedRanges is missing before 137.
function shadowRange(el: HTMLElement): Range | null {
	const sel = (el.getRootNode() as { getSelection?(): Selection | null }).getSelection?.();
	return sel?.rangeCount ? sel.getRangeAt(0) : null;
}
