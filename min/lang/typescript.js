/*! Morpheus v0.11.0 | MIT License | https://github.com/romshark/morpheus */
import{parser as a}from"./javascript.js";import{lezerLanguage as r}from"./lezer.js";function n(i,o){Promise.any(["neo-codearea","neo-textdiff"].map(e=>customElements.whenDefined(e))).then(e=>e.defineLanguage(i,o))}n("typescript",r(a.configure({dialect:"ts"})));n("tsx",r(a.configure({dialect:"ts jsx"})));
