import { boolAttr } from "./command";

// menuRows returns the rows of a <neo-menu> or <neo-submenu> panel, disabled included.
export function menuRows(panel: Element | null): HTMLElement[] {
	return (Array.from(panel?.children ?? []) as HTMLElement[]).filter((el) => el.matches("neo-menuitem, neo-submenu"));
}

export function isRowEnabled(row: HTMLElement): boolean {
	return !boolAttr(row, "disabled", false);
}

export function setTabStop(rows: HTMLElement[], active: HTMLElement | undefined): void {
	for (const row of rows) row.tabIndex = row === active ? 0 : -1;
}

// RowKey finds a row again after a morph replaced it with a new element.
export interface RowKey {
	id: string;
	name: string;
	index: number;
	open: boolean;
}

function rowName(row: Element): string {
	return row.getAttribute("value") || row.getAttribute("label") || row.textContent?.trim() || "";
}

function rowIndex(row: Element): number {
	return Array.from(row.parentElement?.children ?? []).indexOf(row);
}

// rowPath returns the keys of the submenus around target and of its own row, outermost first.
export function rowPath(target: Element, menu: Element): RowKey[] {
	const path: RowKey[] = [];
	for (let el: Element | null = target; el && el !== menu; el = el.parentElement) {
		if (!el.parentElement?.matches("[data-neo-menu-panel], [data-neo-submenu-panel]")) continue;
		path.unshift({ id: el.id, name: rowName(el), index: rowIndex(el), open: el.matches("neo-submenu[open]") });
	}
	return path;
}

// findRow returns the row of key, or undefined if it is gone. The index only
// decides between rows of the same name.
export function findRow(rows: HTMLElement[], key: RowKey): HTMLElement | undefined {
	const byId = key.id ? rows.find((row) => row.id === key.id) : undefined;
	if (byId) return byId;
	const same = rows.filter((row) => rowName(row) === key.name);
	return same.find((row) => rowIndex(row) === key.index) ?? same[0];
}

// skipEntryTransition shows a panel that a morph rebuilt without its @starting-style transition.
export function skipEntryTransition(panel: HTMLElement): void {
	panel.style.transition = "none";
	requestAnimationFrame(() => {
		panel.style.transition = "";
	});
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
