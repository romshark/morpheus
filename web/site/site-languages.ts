// Inserted once the bundle has run, the languages don't share the bandwidth
// with it. As module scripts in the page, they registered the landing page's
// components 0.29 s later on a 1.6 Mbps link. Script elements, unlike import(),
// hold the load event, at which the elements warn about undefined languages.
// html.js and templ.js also load css.js, go.js and javascript.js.
for (const file of ["html", "templ", "typescript"]) {
	const script = document.createElement("script");
	script.type = "module";
	script.src = new URL(`./lang/${file}.js`, import.meta.url).href;
	document.head.append(script);
}
