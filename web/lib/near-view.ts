// An element is near within 1 viewport of view. rootMargin stops at the first
// scroll container, while scrollMargin grows every scrollport up to and
// including the viewport's, which adds 1 scroll container height of head
// start inside one. Both in 1 observer grow the viewport twice. scrollMargin
// is opt-in, because its observer spent 30% more time computing intersections
// than rootMargin's over 60 scroll steps of 1000 <neo-codearea> elements in
// Chrome 159 (/debug-codearea-perf/).

interface Watch {
	onChange: (near: boolean) => void;
	near: boolean | null;
	observer: IntersectionObserver;
}

const watched = new Map<Element, Watch>();

function setNear(w: Watch, near: boolean): void {
	if (w.near === near) return;
	w.near = near;
	w.onChange(near);
}

function report(entries: IntersectionObserverEntry[]): void {
	for (const e of entries) {
		const w = watched.get(e.target);
		if (w) setNear(w, e.isIntersecting);
	}
}

const inViewport = new IntersectionObserver(report, { rootMargin: "100%" });
// A browser without scrollMargin gets no head start inside a scroll container.
const inScrollers =
	"scrollMargin" in IntersectionObserver.prototype
		? new IntersectionObserver(report, { scrollMargin: "100%" })
		: inViewport;

// clipped reports whether an ancestor's overflow hides rect r of el by more
// than grow times the ancestor's size on that axis, which is how far
// scrollMargin 100% reaches in Chrome 159. A
// wrong false costs 1 computation too many, and a wrong true a frame shown
// unprepared, which is why it errs toward false. It stops at an absolutely or
// fixed positioned box, whose containing block can skip ancestors, and at the
// viewport, which the caller checks. styles caches the ancestors that elements
// share.
function clipped(el: Element, r: DOMRect, grow: number, styles: Map<Element, CSSStyleDeclaration>): boolean {
	const style = (n: Element) => {
		let s = styles.get(n);
		if (!s) {
			s = getComputedStyle(n);
			styles.set(n, s);
		}
		return s;
	};
	for (let n = el; ; ) {
		const pos = style(n).position;
		if (pos === "absolute" || pos === "fixed") return false;
		const a = n.assignedSlot ?? n.parentElement ?? ((n.getRootNode() as ShadowRoot).host as Element | undefined);
		if (!a || a === document.body || a === document.documentElement) return false;
		const s = style(a);
		// Overflow doesn't apply to an inline box or a box display: contents
		// removes.
		if (s.display !== "inline" && s.display !== "contents") {
			const b = a.getBoundingClientRect();
			const gy = grow * b.height;
			const gx = grow * b.width;
			if (s.overflowY !== "visible" && (r.bottom < b.top - gy || r.top > b.bottom + gy)) return true;
			if (s.overflowX !== "visible" && (r.right < b.left - gx || r.left > b.right + gx)) return true;
		}
		n = a;
	}
}

// The intersection observers first report after the first paint. A resize
// observer reports after layout and before paint, once content-visibility:
// auto has picked the subtrees it skips. Measuring there settles the elements
// in view before their first frame, and reads rects without forcing a layout.
// It is created before any element's own resize observer, which makes it
// report first in the same pass.
const unmeasured = new Set<Element>();
const firstLayout = new ResizeObserver(() => {
	const els = [...unmeasured];
	unmeasured.clear();
	const h = window.innerHeight;
	const w = window.innerWidth;
	const styles = new Map<Element, CSSStyleDeclaration>();
	// Every read comes before any write. A rect read inside a skipped subtree
	// lays out that subtree alone, and a skipped subtree is off screen anyway.
	// Safari before 17.4 has no checkVisibility.
	const near = els.map((el) => {
		firstLayout.unobserve(el);
		if (el.checkVisibility?.({ contentVisibilityAuto: true }) === false) return false;
		const r = el.getBoundingClientRect();
		if (!((r.width > 0 || r.height > 0) && r.bottom >= -h && r.top <= 2 * h && r.right >= -w && r.left <= 2 * w))
			return false;
		return !clipped(el, r, watched.get(el)?.observer === inScrollers ? 1 : 0, styles);
	});
	els.forEach((el, i) => {
		const w = watched.get(el);
		if (w && w.near === null) setNear(w, near[i]);
	});
});

window.addEventListener("beforeprint", () => {
	for (const w of watched.values()) setNear(w, true);
});

// observeNear calls onChange each time el comes near or leaves, first before
// el's first paint. With scrollers, el is also near within 1 scroll container
// height inside a scroll container. Observing el again keeps its state and
// options.
export function observeNear(el: Element, onChange: (near: boolean) => void, scrollers = false): void {
	if (watched.has(el)) return;
	const observer = scrollers ? inScrollers : inViewport;
	watched.set(el, { onChange, near: null, observer });
	observer.observe(el);
	unmeasured.add(el);
	firstLayout.observe(el);
}

// unobserveNear stops observeNear without calling onChange.
export function unobserveNear(el: Element): void {
	const w = watched.get(el);
	if (!w) return;
	watched.delete(el);
	w.observer.unobserve(el);
	unmeasured.delete(el);
	firstLayout.unobserve(el);
}
