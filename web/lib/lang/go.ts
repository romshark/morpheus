import { parser } from "@lezer/go";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register("go", lezerLanguage(parser));

// templ.ts parses templ's Go with it.
export { parser };
