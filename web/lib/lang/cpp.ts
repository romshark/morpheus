import { parser } from "@lezer/cpp";
import { tags as t } from "@lezer/highlight";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register(
	"cpp",
	lezerLanguage(parser, [
		{ tag: t.processingInstruction, class: "keyword" },
		{ tag: t.special(t.name), class: "constant" },
	]),
);
