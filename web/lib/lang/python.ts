import { styleTags, tags as t } from "@lezer/highlight";
import { parser } from "@lezer/python";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// The grammar tags only the @ of a decorator, and its name as a plain variable.
const decorators = styleTags({ "Decorator/VariableName Decorator/PropertyName": t.meta });

register("python", lezerLanguage(parser.configure({ props: [decorators] }), [{ tag: t.meta, class: "function" }]));
