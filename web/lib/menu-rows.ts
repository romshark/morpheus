import { boolAttr } from "./command";

// menuRows returns the rows of a <neo-menu> or <neo-submenu> panel, disabled included.
export function menuRows(panel: Element | null): HTMLElement[] {
	return (Array.from(panel?.children ?? []) as HTMLElement[]).filter((el) => el.matches("neo-menuitem, neo-submenu"));
}

export function isRowEnabled(row: HTMLElement): boolean {
	return !boolAttr(row, "disabled", false);
}

// siblingRow returns the next enabled row from the focused one, wrapping around.
// `rows` includes the disabled rows, because the focused row can be disabled while it has focus.
export function siblingRow(rows: HTMLElement[], delta: 1 | -1): HTMLElement | null {
	const active = document.activeElement;
	// Focus may live inside a submenu's generated trigger row.
	const i = active ? rows.findIndex((row) => row.contains(active)) : -1;
	if (i < 0) return null;
	const n = rows.length;
	for (let step = 1; step <= n; step++) {
		const row = rows[(i + delta * step + n) % n];
		if (isRowEnabled(row)) return row;
	}
	return null;
}
