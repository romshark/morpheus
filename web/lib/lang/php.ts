import { parseMixed } from "@lezer/common";
import { tags as t } from "@lezer/highlight";
import { parser } from "@lezer/php";
import { parser as html } from "./html";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// The text outside <?php ... ?> parses as 1 HTML document. The build keeps
// ./html as an import of html.js, which then defines its languages too.
const wrap = parseMixed((node) => (node.type.isTop ? { parser: html, overlay: (n) => n.name === "Text" } : null));

register("php", lezerLanguage(parser.configure({ wrap }), [{ tag: t.processingInstruction, class: "keyword" }]));
