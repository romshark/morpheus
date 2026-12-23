import { parser } from "./javascript";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

// TypeScript and TSX are dialects of the JavaScript grammar, whose tables
// javascript.js ships. The build keeps ./javascript as an import of that
// module, which loads with this one and defines javascript too.
register("typescript", lezerLanguage(parser.configure({ dialect: "ts" })));
register("tsx", lezerLanguage(parser.configure({ dialect: "ts jsx" })));
