import { parser } from "@lezer/yaml";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// Without the coreSchema dialect, every plain scalar is untyped text, true and
// 8443 included.
register("yaml", lezerLanguage(parser.configure({ dialect: "coreSchema" })));
