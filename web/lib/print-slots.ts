// Firefox prints a copy of the page without the slot.assign() assignments, and
// slots the children in it by their `slot` attribute. Name each child's slot there
// until the copy is made. Manual slots ignore the attribute in the live page.

const UNASSIGNED = "neo-unassigned";
const authored = new Map<Element, string | null>();

function nameSlots(root: ParentNode): void {
	for (const host of root.querySelectorAll("*")) {
		const shadow = host.shadowRoot;
		if (!shadow) continue;
		nameSlots(shadow);
		if (shadow.slotAssignment !== "manual" || !host.localName.startsWith("neo-")) continue;
		for (const child of host.children) {
			const name = child.assignedSlot ? child.assignedSlot.name : UNASSIGNED;
			const own = child.getAttribute("slot");
			if ((own ?? "") === name) continue;
			authored.set(child, own);
			child.setAttribute("slot", name);
		}
	}
}

window.addEventListener("beforeprint", () => nameSlots(document));

window.addEventListener("afterprint", () => {
	for (const [child, own] of authored) {
		if (own === null) child.removeAttribute("slot");
		else child.setAttribute("slot", own);
	}
	authored.clear();
});
