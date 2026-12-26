import { tags as t } from "@lezer/highlight";
import { parser } from "@lezer/java";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register("java", lezerLanguage(parser, [{ tag: t.annotation, class: "function" }]));
