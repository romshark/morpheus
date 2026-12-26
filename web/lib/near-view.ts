// An element is near within 1 viewport of view. rootMargin grows only the
// viewport, and a scroll container still clips at its edge. scrollMargin grows
// every scrollport, but it is opt-in because it spent 30% more time on
// intersections with 1000 <neo-codearea> elements in Chrome 159
// (/debug-codearea-perf/). Both in 1 observer would grow the viewport twice.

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

// clipped reports whether an ancestor's overflow hides r by more than grow
// times the ancestor's size, which is how far scrollMargin 100% reaches.
// It errs toward false. A wrong false costs 1 extra computation, a wrong true an
// unprepared frame. It stops at an absolute or fixed box, whose containing
// block can skip ancestors, and before the viewport, which the caller checks.
// styles caches computed styles across calls.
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
		// Overflow doesn't apply to inline or display: contents boxes.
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

// IntersectionObserver first reports after the first paint. A ResizeObserver
// reports after layout and before paint, once content-visibility: auto has
// picked what to skip. Measuring there settles the elements in view before
// their first frame without forcing a layout. Created before any element's own
// ResizeObserver, it reports first in the same pass.
const unmeasured = new Set<Element>();
const firstLayout = new ResizeObserver(() => {
	const els = [...unmeasured];
	unmeasured.clear();
	for (const el of els) firstLayout.unobserve(el);
	// All reads come before any write.
	const near = measure(els);
	els.forEach((el, i) => {
		const w = watched.get(el);
		if (w && w.near === null) setNear(w, near[i]);
	});
});

// measure reports from their rects which of els are near. A rect read in a
// skipped subtree forces its layout, and a skipped subtree is off screen anyway.
// Safari before 17.4 has no checkVisibility.
function measure(els: Element[]): boolean[] {
	const h = window.innerHeight;
	const w = window.innerWidth;
	const styles = new Map<Element, CSSStyleDeclaration>();
	return els.map((el) => {
		if (el.checkVisibility?.({ contentVisibilityAuto: true }) === false) return false;
		const r = el.getBoundingClientRect();
		if (!((r.width > 0 || r.height > 0) && r.bottom >= -h && r.top <= 2 * h && r.right >= -w && r.left <= 2 * w))
			return false;
		return !clipped(el, r, watched.get(el)?.observer === inScrollers ? 1 : 0, styles);
	});
}

window.addEventListener("beforeprint", () => {
	for (const w of watched.values()) setNear(w, true);
});

// The observers report only changes, and printing changed none of them.
// Observing again reports in Chrome and WebKit, but not in Firefox 162.
window.addEventListener("afterprint", () => {
	const els = [...watched.keys()];
	const near = measure(els);
	els.forEach((el, i) => {
		setNear(watched.get(el) as Watch, near[i]);
	});
});

// observeNear calls onChange whenever el comes near or leaves, the first time
// before el's first paint. With scrollers, el is also near within 1 height of
// any scroll container around it. Observing el again does nothing.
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
