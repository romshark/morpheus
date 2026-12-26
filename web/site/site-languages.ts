// Added once the bundle has run, the languages don't compete with it for bandwidth.
// As module scripts in the page, they delay the landing page's components by
// 0.29 s on a 1.6 Mbps link. Unlike import(), a script element  holds the load event,
// when the elements warn about undefined languages.
// html.js and templ.js pull in css.js, go.js and javascript.js.
for (const file of ["bash", "html", "templ", "typescript"]) {
	const script = document.createElement("script");
	script.type = "module";
	script.src = new URL(`./lang/${file}.js`, import.meta.url).href;
	document.head.append(script);
}
