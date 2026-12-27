// <matrix-rain> is a decorative falling-glyph canvas for the landing
// backdrop. Pure visual; pointer-events:none, hidden entirely under
// reduced motion (the worker is terminated, not just paused).
// matrix-rain-worker.ts draws it. This element reports the attributes, size and
// visibility, none of which a worker can see.

import type { MatrixMessage, MatrixOptions } from "./matrix-rain-worker";
import { prefersReducedMotion, watchReducedMotion } from "./reduced-motion";

const defaultMatrixChars = "日ﾊﾐﾋｰｳｼﾅﾓﾆｻﾜﾂｵﾘｱﾎﾃﾏｹﾒｴｶｷﾑﾕﾗｾﾈｽﾀﾇﾍ0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

function readMatrixNumber(element: Element, name: string, fallback: number): number {
	const value = Number(element.getAttribute(name));
	return Number.isFinite(value) ? value : fallback;
}

function readMatrixColor(element: Element, name: string, fallback: string): string {
	return element.getAttribute(name) || fallback;
}

class MatrixRain extends HTMLElement {
	static observedAttributes = [
		"charset",
		"font-size",
		"column-gap",
		"density",
		"fps",
		"speed-min",
		"speed-max",
		"trail-min",
		"trail-max",
		"fade-opacity",
		"head-color",
		"body-color",
		"dim-color",
		"glow",
		"blur",
		"mutate-rate",
		"max-fall-ratio",
		"max-fall-height",
		"fall-variance",
	];

	#root: ShadowRoot;
	#canvas: HTMLCanvasElement | null = null;
	#worker: Worker | null = null;
	#resizeObserver: ResizeObserver;
	#intersectionObserver: IntersectionObserver;
	// Whether any part of the backdrop is in the viewport. A decorative
	// off-screen canvas must not keep repainting behind content the user
	// isn't looking at.
	#onScreen = true;
	#unwatchReducedMotion: (() => void) | null = null;
	// 0 until the first ResizeObserver report.
	#width = 0;
	#height = 0;

	constructor() {
		super();

		this.#root = this.attachShadow({ mode: "open" });
		this.#root.innerHTML = `
      <style>
        :host {
          display: block;
          contain: strict;
          overflow: hidden;
          pointer-events: none;
        }

        canvas {
          display: block;
          width: 100%;
          height: 100%;
        }
      </style>
    `;

		this.#resizeObserver = new ResizeObserver((entries) => {
			const { width, height } = entries[entries.length - 1].contentRect;
			// Empty while the host is display:none under reduced motion.
			if (width === 0 || height === 0) return;
			this.#width = width;
			this.#height = height;
			this.#layout();
		});
		// isIntersecting at threshold 0 stays true while any sliver is visible.
		// The loop runs a little past the edge rather than blanking on a
		// partially-visible backdrop.
		this.#intersectionObserver = new IntersectionObserver((entries) => {
			this.#onScreen = entries[entries.length - 1].isIntersecting;
			this.#syncPlayback();
		});
	}

	connectedCallback() {
		this.#resizeObserver.observe(this);
		this.#intersectionObserver.observe(this);
		document.addEventListener("visibilitychange", this.#syncPlayback);
		this.#unwatchReducedMotion = watchReducedMotion(() => this.#applyReducedMotion());
		this.#applyReducedMotion();
	}

	disconnectedCallback() {
		this.#stop();
		this.#resizeObserver.disconnect();
		this.#intersectionObserver.disconnect();
		document.removeEventListener("visibilitychange", this.#syncPlayback);
		this.#unwatchReducedMotion?.();
		this.#unwatchReducedMotion = null;
	}

	attributeChangedCallback() {
		this.#layout();
	}

	#applyReducedMotion() {
		if (prefersReducedMotion()) {
			this.#stop();
			this.style.display = "none";
			return;
		}
		this.style.display = "";
		this.#start();
	}

	#start() {
		if (this.#worker) return;
		// A canvas can be transferred only once. Each worker gets a new one.
		this.#canvas = document.createElement("canvas");
		this.#canvas.setAttribute("part", "canvas");
		this.#root.append(this.#canvas);
		this.#worker = new Worker(new URL("./matrix_rain_worker.js", import.meta.url), { type: "module" });
		const canvas = this.#canvas.transferControlToOffscreen();
		this.#post({ type: "init", canvas }, [canvas]);
		this.#layout();
		this.#syncPlayback();
	}

	#stop() {
		this.#worker?.terminate();
		this.#worker = null;
		this.#canvas?.remove();
		this.#canvas = null;
	}

	#post(message: MatrixMessage, transfer: Transferable[] = []) {
		this.#worker?.postMessage(message, transfer);
	}

	#layout() {
		if (this.#width === 0) return;
		this.#post({
			type: "layout",
			options: this.#readOptions(),
			width: Math.max(1, this.#width),
			height: Math.max(1, this.#height),
			ratio: Math.min(window.devicePixelRatio || 1, 2),
		});
	}

	#syncPlayback = () => {
		this.#post({ type: "play", playing: this.#onScreen && !document.hidden });
	};

	#readOptions(): MatrixOptions {
		return {
			chars: Array.from(this.getAttribute("charset") || defaultMatrixChars),
			fontSize: readMatrixNumber(this, "font-size", 18),
			columnGap: readMatrixNumber(this, "column-gap", 1),
			density: readMatrixNumber(this, "density", 0.88),
			fps: readMatrixNumber(this, "fps", 30),
			speedMin: readMatrixNumber(this, "speed-min", 8),
			speedMax: readMatrixNumber(this, "speed-max", 24),
			trailMin: readMatrixNumber(this, "trail-min", 9),
			trailMax: readMatrixNumber(this, "trail-max", 28),
			fadeOpacity: readMatrixNumber(this, "fade-opacity", 0.09),
			headColor: readMatrixColor(this, "head-color", "#eafff2"),
			bodyColor: readMatrixColor(this, "body-color", "#00ff8a"),
			dimColor: readMatrixColor(this, "dim-color", "#047a43"),
			glow: readMatrixNumber(this, "glow", 12),
			blur: readMatrixNumber(this, "blur", 0),
			mutateRate: readMatrixNumber(this, "mutate-rate", 0.035),
			maxFallRatio: readMatrixNumber(this, "max-fall-ratio", 0.72),
			maxFallHeight: readMatrixNumber(this, "max-fall-height", 0),
			fallVariance: readMatrixNumber(this, "fall-variance", 0.18),
		};
	}
}

if (!customElements.get("matrix-rain")) {
	customElements.define("matrix-rain", MatrixRain);
}
