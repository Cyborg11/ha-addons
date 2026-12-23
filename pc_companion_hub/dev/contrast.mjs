// Contrast of text and background in Diorama for every time of day through a year. The page takes its colours from the light in the room
// (light.js and paintPage in stage.js), so a palette cannot be checked once by eye. Prints the worst case of each pair.
//
//   node dev/contrast.mjs [--json]          tests/test_frontend.py expects 4.5 for text and 3 for chart lines
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const ROOM = join(dirname(fileURLToPath(import.meta.url)), "..", "app", "designs", "diorama"), read = f => readFileSync(join(ROOM, f), "utf8");
vm.runInThisContext(read("light.js"));

// the colour rules exactly as stage.js has them
const src = read("stage.js"), cut = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); if (i < 0 || j < 0) throw new Error("stage.js: " + a); return src.slice(i, j); };
const colours = new Function("PccLight", "l", cut("const rgb = c =>", "  function paintPage") + cut("const r = document.documentElement.style, ", "\n").replace("const r = document.documentElement.style, ", "const ") + "\n" + cut("const set = {", "\n") + "\nreturn { set, contrast };");
const css = read("style.css"), fixed = n => { const m = new RegExp("--" + n + ":#([0-9a-f]{6})").exec(css); if (!m) throw new Error("style.css: --" + n); return [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)); };

const PAIRS = [["ink", "front2"], ["ink2", "front2"], ["ink3", "front"], ["ink3", "desk"], ["ink3", "well"], ["warn", "front"], ["warn", "desk"], ["crit", "front"], ["ok", "front"], ["wallink", "head-bg"], ["wallink2", "head-bg"],
  ["wallink2", "wwell"], ["wallink", "wfront"], ["woodink", "birch"], ["woodink", "wood"], ["load", "well"]];
const worst = {};
for (let day = 5; day < 366; day += 12) for (let h = 0; h < 24; h += 0.1) for (const mode of day === 5 ? ["auto", "day", "night"] : ["auto"]) {
  const { set, contrast } = colours(PccLight, PccLight.at(new Date(2026, 0, day, Math.floor(h), (h % 1) * 60), mode)), get = n => set["--" + n] || fixed(n);
  for (const [a, b] of PAIRS) { const k = a + " on " + b, c = contrast(get(a), get(b)); if (!worst[k] || c < worst[k].c) worst[k] = { c, when: `day ${day}, ${h.toFixed(1)} h, ${mode}` }; }
}
if (process.argv.includes("--json")) console.log(JSON.stringify(Object.fromEntries(Object.entries(worst).map(([k, v]) => [k, Number(v.c.toFixed(3))]))));
else for (const [k, v] of Object.entries(worst)) console.log(k.padEnd(22), v.c.toFixed(2).padStart(6), " ", v.when);
