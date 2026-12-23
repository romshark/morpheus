import { parser } from "@lezer/go";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register("go", lezerLanguage(parser));

// templ.ts parses the Go of a templ file with it.
export { parser };
