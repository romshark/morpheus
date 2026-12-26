import { parser } from "@lezer/javascript";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register("javascript", lezerLanguage(parser));
register("jsx", lezerLanguage(parser.configure({ dialect: "jsx" })));

// html.ts parses <script> content with it.
export { parser };
