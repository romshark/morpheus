// Value grid of <neo-slider> and <neo-slider-range>: the points min + k * step,
// plus stops at the interactive marks. A mark at 25 on a step-10 slider is a
// stop between 20 and 30 for the keys, the rail and the typed value.

type Stop = { readonly value: number };

function decimalDigits(n: number): number {
	// 15 significant digits drop the FP debris of a computed bound (0.1 + 0.2).
	const [mantissa, exp = "0"] = String(Number(n.toPrecision(15))).split("e");
	const dot = mantissa.indexOf(".");
	const digits = dot < 0 ? 0 : mantissa.length - dot - 1;
	return Math.max(0, digits - Number(exp));
}

// Decimals of the grid points. A fractional base gives them to an integer step.
function gridDigits(base: number, step: number): number {
	return Math.max(decimalDigits(base), decimalDigits(step));
}

function formatOnGrid(v: number, base: number, step: number): string {
	return v.toFixed(gridDigits(base, step));
}

// The text shown for v. hi and the stops can lie between 2 grid points and show
// their own decimals. Any other v, such as 33.3333 from the page, is rounded to the grid's.
export function formatValue(v: number, base: number, step: number, hi: number, stops: readonly Stop[]): string {
	const digits = gridDigits(base, step);
	const exact = v === hi || stops.some((s) => s.value === v);
	return v.toFixed(exact ? Math.max(digits, decimalDigits(v)) : digits);
}

// Whether a grid point, hi or a stop has decimals.
export function hasDecimals(base: number, step: number, hi: number, stops: readonly Stop[]): boolean {
	return Math.max(gridDigits(base, step), decimalDigits(hi), ...stops.map((s) => decimalDigits(s.value))) > 0;
}

// Clamp v to [lo, hi] and return the nearest grid point or stop.
// A grid point wins a tie.
export function snapToGrid(
	v: number,
	base: number,
	step: number,
	lo: number,
	hi: number,
	stops: readonly Stop[],
): number {
	const x = Math.min(hi, Math.max(lo, v));
	const k = Math.round((x - base) / step);
	// Round away the FP debris (0.1 + 0.2 -> 0.30000000000000004) before the clamp,
	// because rounding an off-grid hi could pass it.
	let best = Math.min(hi, Math.max(lo, Number(formatOnGrid(base + k * step, base, step))));
	for (const s of stops) {
		if (s.value >= lo && s.value <= hi && Math.abs(s.value - x) < Math.abs(best - x)) best = s.value;
	}
	return best;
}

// The next grid point or stop past v in direction dir, clamped to [lo, hi].
// From an off-grid v (a stop) it moves to the adjacent grid point,
// which takes 25 to 30 on a step-10 grid, not 25 + 10.
export function stepOnGrid(
	v: number,
	dir: 1 | -1,
	base: number,
	step: number,
	lo: number,
	hi: number,
	stops: readonly Stop[],
): number {
	// The tolerance keeps FP debris in v (2.9999999 on a 0.1 grid) from
	// counting as a point short of the one v sits on.
	const k = (v - base) / step;
	const g = dir > 0 ? Math.floor(k + 1e-9) + 1 : Math.ceil(k - 1e-9) - 1;
	let next = Number(formatOnGrid(base + g * step, base, step));
	for (const s of stops) {
		if (dir > 0 ? s.value > v && s.value < next : s.value < v && s.value > next) next = s.value;
	}
	return Math.min(hi, Math.max(lo, next));
}
