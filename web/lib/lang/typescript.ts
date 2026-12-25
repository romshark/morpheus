import { parser } from "./javascript";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// TypeScript and TSX are dialects of the JavaScript grammar.
// The build keeps ./javascript as an import of javascript.js,
// which ships the grammar and defines javascript too.
register("typescript", lezerLanguage(parser.configure({ dialect: "ts" })));
register("tsx", lezerLanguage(parser.configure({ dialect: "ts jsx" })));
