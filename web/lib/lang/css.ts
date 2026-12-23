import { parser } from "@lezer/css";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register("css", lezerLanguage(parser));

// html.ts parses <style> content with it.
export { parser };
