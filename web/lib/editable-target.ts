// Input types that are not text entry.
// Shortcuts stay live when focus is on them.
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "radio", "range", "color", "file", "submit", "reset", "image"]);

// Reports whether a key event comes from a text-entry context.
export function isEditableTarget(e: KeyboardEvent): boolean {
	// e.target is retargeted to the host for a field in a shadow root.
	const node = (e.composedPath?.()[0] ?? e.target) as Element | null;
	if (!(node instanceof HTMLElement)) return false;
	if (node.isContentEditable) return true;
	switch (node.tagName) {
		case "TEXTAREA":
		case "SELECT":
			return true;
		case "INPUT":
			return !NON_TEXT_INPUTS.has((node as HTMLInputElement).type);
		default:
			return false;
	}
}
