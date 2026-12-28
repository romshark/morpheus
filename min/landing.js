/*! Morpheus v0.11.1 | MIT License | https://github.com/romshark/morpheus */
var u=window.matchMedia("(prefers-reduced-motion: reduce)");function h(){return u.matches||document.documentElement.hasAttribute("data-pref-reduced-motion")}function m(i){u.addEventListener("change",i);let t=new MutationObserver(i);return t.observe(document.documentElement,{attributes:!0,attributeFilter:["data-pref-reduced-motion"]}),()=>{u.removeEventListener("change",i),t.disconnect()}}var k="\u65E5\uFF8A\uFF90\uFF8B\uFF70\uFF73\uFF7C\uFF85\uFF93\uFF86\uFF7B\uFF9C\uFF82\uFF75\uFF98\uFF71\uFF8E\uFF83\uFF8F\uFF79\uFF92\uFF74\uFF76\uFF77\uFF91\uFF95\uFF97\uFF7E\uFF88\uFF7D\uFF80\uFF87\uFF8D0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";function n(i,t,e){let s=Number(i.getAttribute(t));return Number.isFinite(s)?s:e}function f(i,t,e){return i.getAttribute(t)||e}var g=class extends HTMLElement{static observedAttributes=["charset","font-size","column-gap","density","fps","speed-min","speed-max","trail-min","trail-max","fade-opacity","head-color","body-color","dim-color","glow","blur","mutate-rate","max-fall-ratio","max-fall-height","fall-variance"];#r;#e=null;#s=null;#l;#t;#i=!0;#o=null;#h=0;#c=0;constructor(){super(),this.#r=this.attachShadow({mode:"open"}),this.#r.innerHTML=`
      <style>
        :host {
          display: block;
          contain: strict;
          overflow: hidden;
          pointer-events: none;
        }

        canvas {
          display: block;
          width: 100%;
          height: 100%;
        }
      </style>
    `,this.#l=new ResizeObserver(t=>{let{width:e,height:s}=t[t.length-1].contentRect;e===0||s===0||(this.#h=e,this.#c=s,this.#m())}),this.#t=new IntersectionObserver(t=>{this.#i=t[t.length-1].isIntersecting,this.#a()})}connectedCallback(){this.#l.observe(this),this.#t.observe(this),document.addEventListener("visibilitychange",this.#a),this.#o=m(()=>this.#f()),this.#f()}disconnectedCallback(){this.#g(),this.#l.disconnect(),this.#t.disconnect(),document.removeEventListener("visibilitychange",this.#a),this.#o?.(),this.#o=null}attributeChangedCallback(){this.#m()}#f(){if(h()){this.#g(),this.style.display="none";return}this.style.display="",this.#w()}#w(){if(this.#s)return;this.#e=document.createElement("canvas"),this.#e.setAttribute("part","canvas"),this.#r.append(this.#e),this.#s=new Worker(new URL("./matrix_rain_worker.js",import.meta.url),{type:"module"});let t=this.#e.transferControlToOffscreen();this.#d({type:"init",canvas:t},[t]),this.#m(),this.#a()}#g(){this.#s?.terminate(),this.#s=null,this.#e?.remove(),this.#e=null}#d(t,e=[]){this.#s?.postMessage(t,e)}#m(){this.#h!==0&&this.#d({type:"layout",options:this.#n(),width:Math.max(1,this.#h),height:Math.max(1,this.#c),ratio:Math.min(window.devicePixelRatio||1,2)})}#a=()=>{this.#d({type:"play",playing:this.#i&&!document.hidden})};#n(){return{chars:Array.from(this.getAttribute("charset")||k),fontSize:n(this,"font-size",18),columnGap:n(this,"column-gap",1),density:n(this,"density",.88),fps:n(this,"fps",30),speedMin:n(this,"speed-min",8),speedMax:n(this,"speed-max",24),trailMin:n(this,"trail-min",9),trailMax:n(this,"trail-max",28),fadeOpacity:n(this,"fade-opacity",.09),headColor:f(this,"head-color","#eafff2"),bodyColor:f(this,"body-color","#00ff8a"),dimColor:f(this,"dim-color","#047a43"),glow:n(this,"glow",12),blur:n(this,"blur",0),mutateRate:n(this,"mutate-rate",.035),maxFallRatio:n(this,"max-fall-ratio",.72),maxFallHeight:n(this,"max-fall-height",0),fallVariance:n(this,"fall-variance",.18)}}};customElements.get("matrix-rain")||customElements.define("matrix-rain",g);var w="01\u30A2\u30A4\u30A6\u30A8\u30AA\u30AB\u30AD\u30AF\u30B1\u30B3\u30B5\u30B7\u30B9\u30BB\u30BDABCDEFGHIJKLMNOPQRSTUVWXYZ#$%&";function E(){return w[Math.floor(Math.random()*w.length)]}function T(i,t){return i.padEnd(t," ").slice(0,t)}function p(i,t){return i+Math.random()*(t-i)}function c(i,t,e){let s=Number(i.getAttribute(t));return Number.isFinite(s)?s:e}var b=class extends HTMLElement{#r;#e;#s;#l;#t=[];#i=0;#o=2300;#h=34;#c=28;#f=1200;#w=3600;#g=80;#d=220;#m=.6;#a=1.5;#n;#u;#p;#b;#y;#_=null;#x;#M=!0;constructor(){super(),this.#x=new IntersectionObserver(e=>{this.#M=e[e.length-1].isIntersecting,this.#k()});let t=this.attachShadow({mode:"open"});t.innerHTML=`
      <style>
        :host {
          position: relative;
          display: inline-grid;
          white-space: nowrap;
          /* Host line-height (1/1.05 on .landing-brand/.landing-slogan)
           * cascades into the shadow DOM and clips g/j/p/y descenders
           * at multi-rem font-size. 1.15 is the smallest value that
           * keeps them inside the box across all cycled phrases. */
          line-height: 1.15;
        }

        .text,
        .glitch {
          grid-area: 1 / 1;
          display: inline-block;
          width: var(--glitch-text-width, 17ch);
          max-width: 100%;
          overflow: visible;
          white-space: nowrap;
        }

        .glitch {
          pointer-events: none;
          opacity: 0;
        }

        .glitch-left {
          color: #ff3f7f;
          transform: translateX(calc(var(--glitch-shift, 0.035em) * -1));
        }

        .glitch-right {
          color: var(--cyan, #6ef7ff);
          transform: translateX(var(--glitch-shift, 0.035em));
        }

        :host(.is-scrambling) .glitch-left,
        :host(.is-flickering) .glitch-left {
          animation: glitch-left 120ms steps(2, end) infinite;
        }

        :host(.is-scrambling) .glitch-right,
        :host(.is-flickering) .glitch-right {
          animation: glitch-right 150ms steps(2, end) infinite;
        }

        @keyframes glitch-left {
          0%,
          100% {
            clip-path: inset(0 0 82% 0);
            opacity: calc(0.82 * var(--glitch-opacity, 1));
          }

          35% {
            clip-path: inset(36% 0 46% 0);
          }

          70% {
            clip-path: inset(74% 0 4% 0);
          }
        }

        @keyframes glitch-right {
          0%,
          100% {
            clip-path: inset(72% 0 8% 0);
            opacity: calc(0.72 * var(--glitch-opacity, 1));
          }

          42% {
            clip-path: inset(12% 0 70% 0);
          }

          78% {
            clip-path: inset(46% 0 28% 0);
          }
        }

        @media (prefers-reduced-motion: reduce) {
          :host(.is-scrambling) .glitch-left,
          :host(.is-scrambling) .glitch-right,
          :host(.is-flickering) .glitch-left,
          :host(.is-flickering) .glitch-right {
            animation: none;
          }
        }
      </style>
      <span class="text" part="text"></span>
      <span class="glitch glitch-left" aria-hidden="true"></span>
      <span class="glitch glitch-right" aria-hidden="true"></span>
      <slot hidden></slot>
    `,this.#r=t.querySelector(".text"),this.#e=t.querySelectorAll(".glitch"),this.#s=t.querySelector("slot"),this.#l=[this.#r,...this.#e].map(e=>{let s=document.createTextNode("");return e.appendChild(s),s})}connectedCallback(){window.clearInterval(this.#n),window.clearInterval(this.#u),window.clearTimeout(this.#p),window.clearTimeout(this.#b),window.clearTimeout(this.#y),this.#n=void 0,this.#t=this.#q(),this.#o=Number(this.getAttribute("interval"))||2300,this.#h=Number(this.getAttribute("frame-delay"))||34,this.#c=Number(this.getAttribute("frames"))||28,this.#f=c(this,"flickering-interval-min",1200),this.#w=c(this,"flickering-interval-max",3600),this.#g=c(this,"flickering-duration-min",80),this.#d=c(this,"flickering-duration-max",220),this.#m=c(this,"flickering-intensity-min",.6),this.#a=c(this,"flickering-intensity-max",1.5),this.#i=0,this.#t.length===0&&(this.#t=["Server-Driven"]),this.#v(this.#t[0]),this.#x.observe(this),this.#_=m(()=>this.#k()),this.#k()}disconnectedCallback(){window.clearInterval(this.#n),window.clearInterval(this.#u),window.clearTimeout(this.#p),window.clearTimeout(this.#b),window.clearTimeout(this.#y),this.#x.disconnect(),this.#_?.(),this.#_=null}#k(){this.#M&&this.#t.length>1?this.#n??=window.setInterval(()=>this.#S(),this.#o):(window.clearInterval(this.#n),this.#n=void 0),this.#M&&!h()?this.#E():this.#T()}#T(){window.clearInterval(this.#u),window.clearTimeout(this.#p),window.clearTimeout(this.#b),window.clearTimeout(this.#y),this.classList.remove("is-scrambling"),this.classList.remove("is-flickering"),this.style.removeProperty("--glitch-shift"),this.style.removeProperty("--glitch-opacity"),this.#v(this.#t[this.#i])}#q(){let t=this.#s.assignedNodes({flatten:!0}).map(r=>(r.textContent??"").trim()).filter(Boolean);if(t.length>0)return t;let e=(this.getAttribute("words")||"").split("|").map(r=>r.trim()).filter(Boolean);if(e.length>0)return e;let s=(this.textContent??"").trim();return s?[s]:["Server-Driven"]}#v(t){for(let e of this.#l)e.data=t}#S(){if(this.#i=(this.#i+1)%this.#t.length,h()){this.#v(this.#t[this.#i]);return}this.#L(this.#t[this.#i])}#L(t){let e=this.#r.textContent?.trimEnd()??"",s=Math.max(e.length,t.length),r=T(t,s),a=0;window.clearInterval(this.#u),window.clearTimeout(this.#p),this.classList.add("is-scrambling"),this.#u=window.setInterval(()=>{let o=a/this.#c,M=Math.floor(o*s),v="";for(let d=0;d<s;d+=1)v+=d<M?r[d]:E();this.#v(v),a+=1,a>this.#c&&(window.clearInterval(this.#u),this.#v(t),this.#p=window.setTimeout(()=>this.classList.remove("is-scrambling"),180))},this.#h)}#E(){let t=Math.max(0,this.#f),e=Math.max(t,this.#w);e!==0&&(h()||(window.clearTimeout(this.#b),this.#b=window.setTimeout(()=>this.#R(),p(t,e))))}#R(){let t=Math.max(0,this.#g),e=Math.max(t,this.#d),s=Math.max(0,this.#m),r=Math.max(s,this.#a),a=p(s,r);this.style.setProperty("--glitch-shift",`${.035*a}em`),this.style.setProperty("--glitch-opacity",String(Math.min(a,1.6))),this.classList.add("is-flickering"),window.clearTimeout(this.#y),this.#y=window.setTimeout(()=>{this.classList.remove("is-flickering"),this.style.removeProperty("--glitch-shift"),this.style.removeProperty("--glitch-opacity"),this.#E()},p(t,e))}};customElements.get("glitch-cycle-text")||customElements.define("glitch-cycle-text",b);import q from"/static/datasim.js";var l=q;l.setLatency(0,0);l.setHandlerDelay(0);l.setUnreachable(!1);l.setErrorResponse("");var _={flat:{_lf_eq_60:0,_lf_eq_170:0,_lf_eq_310:0,_lf_eq_600:0,_lf_eq_1k:0,_lf_eq_3k:0,_lf_eq_6k:0,_lf_eq_12k:0,_lf_eq_14k:0,_lf_eq_16k:0},bass:{_lf_eq_60:9,_lf_eq_170:7,_lf_eq_310:4,_lf_eq_600:1,_lf_eq_1k:-1,_lf_eq_3k:-2,_lf_eq_6k:-2,_lf_eq_12k:-3,_lf_eq_14k:-4,_lf_eq_16k:-5},studio:{_lf_eq_60:4,_lf_eq_170:2,_lf_eq_310:-1,_lf_eq_600:0,_lf_eq_1k:1,_lf_eq_3k:3,_lf_eq_6k:5,_lf_eq_12k:4,_lf_eq_14k:2,_lf_eq_16k:-2}};l.post("/lf-eq/preset/:name/",async(i,t)=>{let e=i.params.name||"studio";t.patchSignals(_[e]||_.studio)});var x=i=>{let t=document.getElementById(i);return t?t.innerHTML.trim():""};l.post("/lf-select/options/",async(i,t)=>{await t.delay(500),t.patchElements(x("lf-how-section-stage-2"))});l.post("/lf-select/reset/",async(i,t)=>{t.patchElements(x("lf-how-section-stage-3"))});l.post("/lf-tree/collapse/",async(i,t)=>{let e=document.getElementById("lf-tree");if(!e)return;let r=new DOMParser().parseFromString(e.outerHTML,"text/html").getElementById("lf-tree");if(r){for(let a of r.querySelectorAll("neo-tree-item[expanded]"))a.setAttribute("expanded","false");t.patchElements(r.outerHTML,{mode:"replace"})}});var y=i=>i.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;"),S=["Open Release Notes","release-2026.05.txt","Release pipeline settings","Changelog 2026.05","Tag version v2026.06","#releases channel","Draft release v2026.06","Pipeline status","Rollback last release"];l.post("/lf-search/suggest/",async(i,t)=>{let e=String(i.signals?.lf_search_q??""),s=e.trim().toLowerCase(),r=s?S.filter(o=>o.toLowerCase().includes(s)).slice(0,6):[],a;s&&r.length===0?a=`<div data-neo-empty-results>No matches for "${y(e.trim())}". Try release, changelog, tag, pipeline, or channel.</div>`:a=r.map(o=>`<neo-option value="${y(o)}">${y(o)}</neo-option>`).join(""),t.patchElements(`<neo-datalist id="lf-search-suggestions" slot="suggestions">${a}</neo-datalist>`)});
