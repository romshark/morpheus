import { parser } from "@lezer/javascript";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register("javascript", lezerLanguage(parser));

// html.ts parses <script> content with it.
export { parser };
