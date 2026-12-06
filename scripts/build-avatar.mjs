// Generates public/yuka-avatar.js and public/yuka-avatar.css from design/Yuka.dc.html (single source of the character).
import fs from "node:fs";
const src = fs.readFileSync("design/Yuka.dc.html", "utf8");
const css = src.match(/<style>([\s\S]*?)<\/style>/)[1].replace(/body\{margin:0\}\n?/, "");
const svg = src.match(/<svg[\s\S]*?<\/svg>/)[0];
const logic = src.match(/class Component extends DCLogic \{[\s\S]*?\n\}\n/)[0];
const out = `// Generated from design/Yuka.dc.html by scripts/build-avatar.mjs — do not edit by hand.
class DCLogic { constructor(props) { this.props = props; } }
${logic}
const TEMPLATE = ${JSON.stringify(svg)};
let uid = 0;
export function yukaSVG(state = "idle", size = 40) {
  const v = new Component({ state, size }).renderVals();
  uid += 1;
  return TEMPLATE.replace(/\\{\\{\\s*([\\w.]+)\\s*\\}\\}/g, (_, k) => String(v[k] ?? "")).replace(/yk-visor/g, "yk-visor" + uid);
}
`;
fs.writeFileSync("public/yuka-avatar.js", out);
fs.writeFileSync("public/yuka-avatar.css", "/* Generated from design/Yuka.dc.html */\n" + css.trim() + "\n");
console.log("ok", out.length, css.length);

// Standalone animated SVG (styles inlined) for pages that cannot load our JS, e.g. the Rilka app's promo card.
const { yukaSVG } = await import(new URL("../public/yuka-avatar.js", import.meta.url).href + "?t=" + Date.now());
const face = yukaSVG("idle", 64).replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ').replace(/(<svg[^>]*>)/, `$1<style>${css.trim()}</style>`);
fs.writeFileSync("public/yuka-face.svg", face);
