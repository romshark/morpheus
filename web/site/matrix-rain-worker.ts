// Simulates and draws the rain of matrix-rain.ts on the canvas it transfers,
// off the main thread.

export interface MatrixOptions {
	chars: string[];
	fontSize: number;
	columnGap: number;
	density: number;
	fps: number;
	speedMin: number;
	speedMax: number;
	trailMin: number;
	trailMax: number;
	fadeOpacity: number;
	headColor: string;
	bodyColor: string;
	dimColor: string;
	glow: number;
	blur: number;
	mutateRate: number;
	maxFallRatio: number;
	maxFallHeight: number;
	fallVariance: number;
}

// "init" comes first and once. "layout" restarts the rain, "play" doesn't.
export type MatrixMessage =
	| { type: "init"; canvas: OffscreenCanvas }
	| { type: "layout"; options: MatrixOptions; width: number; height: number; ratio: number }
	| { type: "play"; playing: boolean };

interface MatrixColumn {
	x: number;
	row: number;
	speed: number;
	trail: number;
	active: boolean;
	elapsed: number;
	fallLimit: number;
	cells: Map<number, string>;
}

// Clears the residue within about 1 s at 30 fps, in alpha steps too small to see.
const residueSweepFrames = 8;

function matrixRandomBetween(min: number, max: number): number {
	return min + Math.random() * (max - min);
}

function matrixRandomItem<T>(items: readonly T[]): T {
	return items[Math.floor(Math.random() * items.length)];
}

class MatrixRenderer {
	#canvas: OffscreenCanvas;
	#context: OffscreenCanvasRenderingContext2D;
	#mask = new OffscreenCanvas(1, 1).getContext("2d")!;
	#frame = 0;
	#columns: MatrixColumn[] = [];
	#lastFrameTime = 0;
	#animationFrame = 0;
	#playing = false;
	// Unset until the first layout.
	#options?: MatrixOptions;
	#width!: number;
	#height!: number;
	#fallLimit!: number;
	#cellHeight!: number;
	#columnStep!: number;
	#rowCount!: number;

	constructor(canvas: OffscreenCanvas) {
		this.#canvas = canvas;
		this.#context = canvas.getContext("2d", { alpha: true })!;
	}

	layout(options: MatrixOptions, width: number, height: number, ratio: number) {
		this.#options = options;
		this.#width = width;
		this.#height = height;
		// Resizing a canvas also clears it.
		this.#canvas.width = Math.floor(width * ratio);
		this.#canvas.height = Math.floor(height * ratio);
		this.#context.setTransform(ratio, 0, 0, ratio, 0, 0);
		this.#mask.canvas.width = Math.floor(width);
		this.#mask.canvas.height = Math.floor(height);
		this.#fallLimit = this.#resolveFallLimit(options);
		this.#createColumns(options);
		this.#schedule();
	}

	play(playing: boolean) {
		this.#playing = playing;
		this.#schedule();
	}

	#schedule() {
		cancelAnimationFrame(this.#animationFrame);
		const options = this.#options;
		if (!this.#playing || !options) return;
		this.#animationFrame = requestAnimationFrame((time) => {
			if (time - this.#lastFrameTime >= 1000 / Math.max(1, options.fps)) {
				this.#lastFrameTime = time;
				this.#drawFrame(options);
			}
			this.#schedule();
		});
	}

	#resolveFallLimit(options: MatrixOptions): number {
		if (options.maxFallHeight > 0) {
			return Math.min(this.#height, options.maxFallHeight);
		}

		return this.#height * Math.max(0.05, Math.min(options.maxFallRatio, 1));
	}

	#createColumns(options: MatrixOptions) {
		this.#cellHeight = Math.max(4, options.fontSize);
		this.#columnStep = Math.max(4, options.fontSize + options.columnGap);
		this.#rowCount = Math.ceil(this.#fallLimit / this.#cellHeight) + 2;
		const count = Math.ceil(this.#width / this.#columnStep);

		this.#columns = Array.from({ length: count }, (_, index) => {
			const active = Math.random() <= options.density;
			const x = index * this.#columnStep + matrixRandomBetween(-this.#columnStep * 0.12, this.#columnStep * 0.12);

			return this.#createColumn(options, x, active);
		});
	}

	#createColumn(options: MatrixOptions, x: number, active: boolean): MatrixColumn {
		return {
			x,
			row: Math.floor(matrixRandomBetween(-this.#rowCount, 0)),
			speed: matrixRandomBetween(options.speedMin, options.speedMax),
			trail: Math.round(matrixRandomBetween(options.trailMin, options.trailMax)),
			active,
			elapsed: 0,
			fallLimit: this.#randomColumnFallLimit(options),
			cells: new Map(),
		};
	}

	#randomColumnFallLimit(options: MatrixOptions): number {
		const variance = Math.max(0, options.fallVariance);
		const min = this.#fallLimit * Math.max(0.05, 1 - variance);
		const max = Math.min(this.#height, this.#fallLimit * (1 + variance));

		return matrixRandomBetween(min, max);
	}

	// destination-out, not source-over fade-to-bg. Fading toward
	// --page-bg leaves a faint seam where the rain ends, because iterative
	// fillRect rounding lands the canvas +/-1 off the body and the host
	// opacity compounds it. Erasing to transparent has no seam.
	#fadePreviousFrame(options: MatrixOptions) {
		this.#context.save();
		this.#context.globalCompositeOperation = "destination-out";
		this.#context.fillStyle = `rgba(0, 0, 0, ${options.fadeOpacity})`;
		this.#context.fillRect(0, 0, this.#width, this.#height);
		this.#context.restore();
	}

	// The canvas stores 8-bit alpha. An alpha of at most 0.5 / fadeOpacity loses
	// less than half a step per fade, rounds back and stays as a faint trail.
	// Multiply the canvas by its own amplified alpha, which erases that range and
	// saturates to a no-op above it.
	#sweepResidue(options: MatrixOptions) {
		const mask = this.#mask;
		const { width, height } = mask.canvas;
		mask.globalCompositeOperation = "copy";
		mask.drawImage(this.#canvas, 0, 0, width, height);
		mask.globalCompositeOperation = "lighter";
		const maxGain = 255 / (0.5 / options.fadeOpacity);
		for (let gain = 2; gain <= maxGain; gain *= 2) mask.drawImage(mask.canvas, 0, 0);

		this.#context.save();
		this.#context.globalCompositeOperation = "destination-in";
		this.#context.drawImage(mask.canvas, 0, 0, this.#width, this.#height);
		this.#context.restore();
	}

	#drawFrame(options: MatrixOptions) {
		this.#fadePreviousFrame(options);
		if (++this.#frame % residueSweepFrames === 0) this.#sweepResidue(options);
		const ctx = this.#context;
		ctx.font = `${options.fontSize}px "Roboto Mono", "SFMono-Regular", Consolas, monospace`;
		ctx.textAlign = "center";
		ctx.textBaseline = "top";
		// shadowColor and filter are constant across the frame; set once here,
		// not per glyph. filter keeps its "none" default unless blur is set.
		ctx.shadowColor = options.bodyColor;
		const blurred = options.blur > 0;
		if (blurred) ctx.filter = `blur(${options.blur}px)`;

		for (const column of this.#columns) {
			if (!column.active) continue;
			this.#advanceColumn(options, column);
			this.#drawColumn(options, column);
		}

		// The last glyph leaves globalAlpha/shadowBlur set; clear them so the
		// next frame's fade (a plain erase) isn't dimmed or blurred.
		ctx.globalAlpha = 1;
		ctx.shadowBlur = 0;
		if (blurred) ctx.filter = "none";
	}

	#advanceColumn(options: MatrixOptions, column: MatrixColumn) {
		column.elapsed += column.speed;

		while (column.elapsed >= this.#cellHeight) {
			column.elapsed -= this.#cellHeight;
			column.row += 1;
			column.cells.set(column.row, matrixRandomItem(options.chars));

			for (const row of column.cells.keys()) {
				if (row < column.row - column.trail) {
					column.cells.delete(row);
				}
			}

			if ((column.row - column.trail) * this.#cellHeight > column.fallLimit) {
				Object.assign(column, this.#createColumn(options, column.x, Math.random() <= options.density));
				break;
			}
		}
	}

	// Per-glyph varying state only; constant state and the post-loop reset
	// live in #drawFrame.
	#drawColumn(options: MatrixOptions, column: MatrixColumn) {
		const ctx = this.#context;

		for (const [row, char] of column.cells) {
			let glyph = char;

			if (Math.random() < options.mutateRate) {
				glyph = matrixRandomItem(options.chars);
				column.cells.set(row, glyph);
			}

			const y = row * this.#cellHeight;

			if (y < -options.fontSize || y > column.fallLimit + options.fontSize) {
				continue;
			}

			const distance = Math.max(0, column.row - row);
			const age = distance / Math.max(1, column.trail - 1);
			const alpha = Math.max(0, 1 - age);
			const isHead = distance === 0;

			ctx.globalAlpha = isHead ? 1 : alpha * 0.72;
			ctx.fillStyle = isHead ? options.headColor : age > 0.72 ? options.dimColor : options.bodyColor;
			ctx.shadowBlur = isHead ? options.glow * 1.4 : options.glow * alpha;
			ctx.fillText(glyph, column.x, y);
		}
	}
}

let renderer: MatrixRenderer | undefined;

self.addEventListener("message", ({ data }: MessageEvent<MatrixMessage>) => {
	switch (data.type) {
		case "init":
			renderer = new MatrixRenderer(data.canvas);
			break;
		case "layout":
			renderer?.layout(data.options, data.width, data.height, data.ratio);
			break;
		case "play":
			renderer?.play(data.playing);
			break;
	}
});
