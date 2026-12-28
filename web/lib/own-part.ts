// ownPart returns the first match in host that doesn't belong to an element of the
// same tag nested in it. 2 hosts bound to 1 trigger undo each other's ARIA
// attributes, and their observers never settle.
export function ownPart<T extends HTMLElement>(host: HTMLElement, selector: string): T | null {
	const first = host.querySelector<T>(selector);
	if (!first || first.closest(host.localName) === host) return first;
	for (const el of host.querySelectorAll<T>(selector)) if (el.closest(host.localName) === host) return el;
	return null;
}
