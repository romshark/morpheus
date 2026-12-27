// Build script run by Make and templier custom watchers.
//
// Default invocation (`node build.ts`) runs both stages. It bundles the
// TypeScript (the kit -> ../min/bundle.js, the bundle builder ->
// ../min/bundlebuilder.min.js and ../min/brotli_worker.js, the landing-page
// graph -> ../min/bundle_graph.js, the landing-page bundle ->
// ../min/landing.js, the docs UI bundle -> ../min/site_docs.js and the code
// languages -> ../min/lang/), then minifies every top-level CSS
// entry in ../internal/site/static/ into ../min/. Local @imports
// (including morpheus/*.css modules) are bundled into their top-level entry.
//
// /min/ at the repo root is the tracked deliverable directory. Every
// vendorable artifact lands there and is committed; internal/cmd/gen
// later mirrors it to dst/static/min/.
//
// Pass --js or --css to run a single stage; templier watchers do
// this so a TS save doesn't redo CSS work and vice versa.

import fs from "node:fs";
import path from "node:path";
import esbuild, { type PartialMessage, type Plugin } from "esbuild";

const STATIC_DIR = "../internal/site/static";
const MIN_DIR = "../min";

// Release version, single-sourced from the repo-root VERSION file that the Go
// site generator (internal/cmd/gen) also reads. Stamped as a legal-comment
// banner on every bundled JS artifact so the vendorable /min/ deliverable is
// self-identifying; the `/*!` form survives esbuild's minifier.
const VERSION = fs.readFileSync("../VERSION", "utf8").trim();
const BANNER = `/*! Morpheus ${VERSION} | MIT License | https://github.com/romshark/morpheus */`;

const commonBuildOptions: Parameters<typeof esbuild.buildSync>[0] = {
	bundle: true,
	minify: true,
	target: ["es2022"],
	logLevel: "info",
	// ESM: external imports stay browser module imports.
	format: "esm",
	external: ["https://*"],
	banner: { js: BANNER },
};

// Minify .css modules pulled in via the `text` loader. esbuild inlines text
// imports verbatim and does not minify CSS inside a string. Without this,
// a module's comments and indentation would ship in bundle.js. scopeCssToHost
// runs on this text at runtime and treats `{`/`}` as selector boundaries,
// which makes minified output (`}neo-x{`) scope the same as pretty-printed source.
const minifyCssText: Plugin = {
	name: "minify-css-text",
	setup(build) {
		build.onLoad({ filter: /\.css$/ }, (file) => ({
			contents: esbuild.transformSync(fs.readFileSync(file.path, "utf8"), {
				loader: "css",
				minify: true,
			}).code,
			loader: "text",
		}));
	},
};

// Minify the CSS inside inline <style>...</style> shadow-template strings.
// esbuild minifies JS but treats template-literal contents as opaque.
// Without this, a component's inlined shadow CSS would ship with its source
// indentation in bundle.js. A source-level CSS minify is safe only for a block
// without interpolation or escapes, and any other block fails the build.
const minifyInlineStyles: Plugin = {
	name: "minify-inline-styles",
	setup(build) {
		build.onLoad({ filter: /\.ts$/ }, (file) => {
			const src = fs.readFileSync(file.path, "utf8");
			if (!src.includes("<style>")) return { contents: src, loader: "ts" };
			const errors: PartialMessage[] = [];
			const out = src.replace(/<style>([\s\S]*?)<\/style>/g, (m, css: string, offset: number) => {
				if (/[`\\]|\$\{/.test(css)) {
					errors.push({
						text: "<style> block holds ${, a backtick or a backslash, which a source-level CSS minify would break",
						location: { file: path.relative(process.cwd(), file.path), line: src.slice(0, offset).split("\n").length },
					});
					return m;
				}
				return `<style>${esbuild.transformSync(css, { loader: "css", minify: true }).code.trim()}</style>`;
			});
			return errors.length > 0 ? { errors } : { contents: out, loader: "ts" };
		});
	},
};

// Resolve every "./neo-X" and "../neo-X" folder import to neo-X/neo-X.ts, past
// the folder's re-exporting index.ts, which the Go bundler (internal/bundle)
// flattens away. An extra index.ts in the graph shifts esbuild's tie-breaks
// between minified names, and bundle.js stops matching the Go build.
const skipFolderIndex: Plugin = {
	name: "skip-folder-index",
	setup(build) {
		build.onResolve({ filter: /^\.\.?\/neo-[a-z0-9-]+$/ }, (args) => {
			const dir = path.resolve(args.resolveDir, args.path);
			const file = path.join(dir, `${path.basename(dir)}.ts`);
			return fs.existsSync(file) ? { path: file } : null;
		});
	},
};

// Points a grammar's Lezer runtime imports at ../min/lang/lezer.js and a sibling
// language import at its module. Bundled, each grammar would carry its own copy of both.
const lezerRuntime: Plugin = {
	name: "lezer-runtime",
	setup(build) {
		build.onResolve({ filter: /^(@lezer\/(common|lr|highlight)|\.\/lezer)$/ }, () => ({
			path: "./lezer.js",
			external: true,
		}));
		build.onResolve({ filter: /^\.\/(css|go|html|javascript)$/ }, (args) => ({
			path: `${args.path}.js`,
			external: true,
		}));
	},
};

const args = new Set(process.argv.slice(2));
const all = args.size === 0;
if (all) console.log("building ALL");
if (all || args.has("--js")) await buildJS();
if (all || args.has("--css")) buildCSS();

async function buildJS() {
	console.log("building JS");
	fs.mkdirSync(MIN_DIR, { recursive: true });

	// The kit: every web component, ESM, into bundle.js. Shadow-DOM
	// components import their .css module as raw text (the `text` loader)
	// to adopt it into a shadow root via scopeCssToHost; no .css enters
	// the JS graph as a stylesheet, which makes this loader safe here.
	await esbuild.build({
		...commonBuildOptions,
		entryPoints: ["lib/index.ts"],
		loader: { ".css": "text" },
		plugins: [skipFolderIndex, minifyCssText, minifyInlineStyles],
		outfile: path.join(MIN_DIR, "bundle.js"),
	});

	// 1 module per language in ../min/lang/, for <neo-codearea> and
	// <neo-textdiff>. A page loads only the ones it uses.
	const langDir = path.join(MIN_DIR, "lang");
	esbuild.buildSync({
		...commonBuildOptions,
		entryPoints: [
			"lib/lang/bash.ts",
			"lib/lang/dotenv.ts",
			"lib/lang/icu.ts",
			"lib/lang/json.ts",
			"lib/lang/lezer.ts",
			"lib/lang/sql.ts",
			"lib/lang/toml.ts",
		],
		outdir: langDir,
	});
	await esbuild.build({
		...commonBuildOptions,
		entryPoints: [
			"lib/lang/cpp.ts",
			"lib/lang/css.ts",
			"lib/lang/go.ts",
			"lib/lang/html.ts",
			"lib/lang/java.ts",
			"lib/lang/javascript.ts",
			"lib/lang/markdown.ts",
			"lib/lang/php.ts",
			"lib/lang/python.ts",
			"lib/lang/rust.ts",
			"lib/lang/sass.ts",
			"lib/lang/templ.ts",
			"lib/lang/typescript.ts",
			"lib/lang/xml.ts",
			"lib/lang/yaml.ts",
		],
		plugins: [lezerRuntime],
		outdir: langDir,
	});

	// The /bundle-builder page's in-browser builder.
	// Its esbuild-wasm and brotli-wasm imports stay CDN URLs.
	esbuild.buildSync({
		...commonBuildOptions,
		entryPoints: ["site/bundle-size.ts"],
		outfile: path.join(MIN_DIR, "bundlebuilder.min.js"),
	});

	// The landing page's <bundle-graph> element. Its d3 import stays a CDN URL,
	// and its shadow CSS loads as minified text.
	await esbuild.build({
		...commonBuildOptions,
		entryPoints: ["site/bundle-graph.ts"],
		loader: { ".css": "text" },
		plugins: [minifyCssText],
		outfile: path.join(MIN_DIR, "bundle_graph.js"),
	});

	// The /code-colors page's editor.
	esbuild.buildSync({
		...commonBuildOptions,
		entryPoints: ["site/code-colors.ts"],
		outfile: path.join(MIN_DIR, "code_colors.js"),
	});

	// The bundle builder's brotli worker.
	// bundle-size.ts loads it from next to bundlebuilder.min.js.
	esbuild.buildSync({
		...commonBuildOptions,
		entryPoints: ["site/brotli-worker.ts"],
		outfile: path.join(MIN_DIR, "brotli_worker.js"),
	});

	// Landing-page bundle: <matrix-rain> + <glitch-cycle-text> + the
	// landing simulator handlers. The shared, separately served
	// /static/datasim.js stays external, not inlined.
	esbuild.buildSync({
		...commonBuildOptions,
		entryPoints: ["site/landing.ts"],
		outfile: path.join(MIN_DIR, "landing.js"),
		external: ["/static/datasim.js"],
	});

	// The docs UI, with the playground and the command palette.
	esbuild.buildSync({
		...commonBuildOptions,
		entryPoints: ["site/site-docs.ts"],
		outfile: path.join(MIN_DIR, "site_docs.js"),
	});
}

function buildCSS() {
	console.log("building CSS");
	fs.mkdirSync(MIN_DIR, { recursive: true });
	const entries = fs
		.readdirSync(STATIC_DIR, { withFileTypes: true })
		.filter((d) => d.isFile() && d.name.endsWith(".css"))
		.map((d) => path.join(STATIC_DIR, d.name));
	if (entries.length === 0) return;
	esbuild.buildSync({
		...commonBuildOptions,
		entryPoints: entries,
		outdir: MIN_DIR,
		external: ["/static/*"],
		loader: { ".css": "css" },
	});
}
