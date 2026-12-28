type Read = () => (() => void) | undefined;

const pending = new Map<Element, Read>();

// A ResizeObserver reports after layout and before paint, which makes the
// reads free. A read in connectedCallback forces a layout per element,
// because the next element to upgrade dirties it again.
const observer = new ResizeObserver((entries) => {
	const writes: ((() => void) | undefined)[] = [];
	// All reads come before any write.
	for (const { target } of entries) {
		const read = pending.get(target);
		cancelFirstLayout(target);
		writes.push(read?.());
	}
	for (const write of writes) write?.();
});

// onFirstLayout calls read once, when el first has a size and before that frame
// paints. read only measures, and returns the function that writes.
// An element in a hidden subtree waits until it shows.
export function onFirstLayout(el: Element, read: Read): void {
	pending.set(el, read);
	observer.observe(el);
}

export function cancelFirstLayout(el: Element): void {
	pending.delete(el);
	observer.unobserve(el);
}
