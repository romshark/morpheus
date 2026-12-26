import { parser } from "@lezer/xml";
import { lezerLanguage } from "./lezer";
import { register } from "./register";

register("xml", lezerLanguage(parser));
