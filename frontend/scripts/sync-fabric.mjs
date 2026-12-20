// Syncs Fabric Kit (https://fabrickit.org) registry sources into the frontend.
// - Engine JS / types and component CSS are written verbatim into src/ (generated).
// - React TSX wrappers are written to scripts/fabric-raw/ as reference for the Solid ports
//   that live in src/components/fabricui/ (hand-ported; this script never overwrites them).
// - theme.css is generated from the registry theme item.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(here, "..");
const srcRoot = path.join(frontendRoot, "src");
const rawRoot = path.join(here, "fabric-raw");
const registryRoot = "https://fabrickit.org/r";

const ITEMS = [
  "theme", "mount", "dither", "cloth-drop", "cloth-sheet", "snapshot", "goo", "goo-slide",
  "button", "input", "textarea", "checkbox", "radio", "switch", "goo-slider", "badge", "avatar",
  "skeleton", "progress", "tooltip", "tabs", "accordion", "dialog", "sheet", "drawer", "popover",
  "toast", "dropdown", "context-menu", "command", "select", "combobox", "calendar", "date-picker",
  "dropzone", "hold-to-delete", "scrubber", "folder", "gradient", "ripple", "moon", "drape",
];

const seen = new Set();
const queue = [...ITEMS];
const items = [];

async function fetchItem(name) {
  const res = await fetch(`${registryRoot}/${name}.json`);
  if (!res.ok) throw new Error(`fetch ${name}: ${res.status}`);
  return res.json();
}

while (queue.length > 0) {
  const name = queue.shift();
  if (seen.has(name)) continue;
  seen.add(name);
  const item = await fetchItem(name);
  items.push(item);
  for (const dep of item.registryDependencies ?? []) {
    const depName = dep.split("/r/").pop().replace(/\.json$/, "");
    if (!seen.has(depName)) queue.push(depName);
  }
  for (const file of item.files ?? []) {
    const target = file.target || file.path;
    if (target.startsWith("components/fabricui/") && target.endsWith(".tsx")) {
      const out = path.join(rawRoot, target.replace(/^components\/fabricui\//, ""));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, file.content);
    } else if (target.startsWith("components/fabricui/") || target.startsWith("lib/fabricui/")) {
      const out = path.join(srcRoot, target);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, file.content);
    } else {
      console.warn("skipped", item.name, target);
    }
  }
}

const theme = items.find((i) => i.name === "theme");
function decls(obj) {
  return Object.entries(obj).map(([k, v]) => `${k}: ${v};`).join("\n  ");
}
let css = "/* Generated from https://fabrickit.org/r/theme.json by scripts/sync-fabric.mjs. Do not edit. */\n";
for (const [selector, block] of Object.entries(theme.css ?? {})) {
  css += `${selector} {\n  ${decls(block)}\n}\n`;
}
fs.mkdirSync(path.join(srcRoot, "fabric"), { recursive: true });
fs.writeFileSync(path.join(srcRoot, "fabric", "theme.css"), css);
console.log(`synced ${items.length} items: ${items.map((i) => i.name).join(", ")}`);
