// Inlines the engine (glue JS + WASM as base64) into the test page template.
// Usage: node inline-test-page.mjs <template.html> <glue.js> <engine.wasm> <out.html>
import { readFileSync, writeFileSync } from "node:fs";

const [template, gluePath, wasmPath, out] = process.argv.slice(2);
const glue = readFileSync(gluePath, "utf8");
const wasm = readFileSync(wasmPath).toString("base64");

if (/<\/script/i.test(glue)) throw new Error("glue code contains </script>; cannot inline safely");

let html = readFileSync(template, "utf8");
for (const marker of ["/*__ENGINE_GLUE__*/", "__ENGINE_WASM_BASE64__"]) {
  if (html.split(marker).length !== 2) throw new Error(`expected exactly one ${marker} in template`);
}
// Use split/join, not replace(): replace() would treat "$" in the code specially.
html = html.split("/*__ENGINE_GLUE__*/").join(glue).split("__ENGINE_WASM_BASE64__").join(wasm);
writeFileSync(out, html);
console.log(`Wrote ${out} (${(html.length / 1e6).toFixed(1)} MB)`);
