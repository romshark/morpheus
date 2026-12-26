import { parser } from "@lezer/sass";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// The indented syntax is a dialect of the SCSS grammar.
register("scss", lezerLanguage(parser));
register("sass", lezerLanguage(parser.configure({ dialect: "indented" })));
