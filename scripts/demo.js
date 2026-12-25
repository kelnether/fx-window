"use strict";
// Generate the README figure from a fixed, reproducible scenario.
const fs = require("node:fs"),
  path = require("node:path");
const engine = require("../src/engine.js"),
  market = require("../src/data.js");
require("../data/ecb.js");
const start = "2026-12-24";
const rows = market
  .ecb(ECB_CSV)
  .pair("EUR", "USD")
  .filter(([date]) => date <= start);
const cfg = {
  start,
  bid: rows.at(-1)[1],
  amount: 1000,
  goal: 1100,
  fee: 0,
  frequency: "daily",
  months: 3,
  closed: [],
  seed: 42,
  paths: 10000,
  lookback: 1260,
  models: Object.keys(engine.MODELS),
};
const result = engine.forecast(rows, cfg),
  curve = result.curve;
const pct = (x) => (100 * x).toFixed(1) + "%";
const x = (i) => (73 + (i / (curve.length - 1)) * 825).toFixed(1),
  y = (v) => (293 - 400 * v).toFixed(1);
function curvePath(k) {
  return curve.map((d, i) => (i ? "L" : "M") + x(i) + "," + y(d[k])).join(" ");
}
const tick = (i) =>
  new Date(curve[i].date).toLocaleDateString("en-GB", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
const last = curve.at(-1);
const svg = `<svg viewBox="0 0 960 380" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="FX Window historical scenario for EUR to USD">
<rect width="960" height="380" rx="16" fill="#f3f8f6"/>
<g font-family="Arial, sans-serif" fill="#153436">
<text x="40" y="46" font-size="23" font-weight="bold">EUR / USD  ·  Can €1,000 reach $1,100?</text>
<text x="40" y="76" font-size="15" fill="#46615d">24 Dec 2026   /   3 months   /   40,000 paths   /   No extra fee</text>
<text x="890" text-anchor="end" y="46" font-size="19" fill="#016951" font-weight="bold">${pct(last.hit)} by deadline</text>
<text x="890" text-anchor="end" y="76" font-size="16" fill="#9a4e16">${pct(last.point)} on final day</text>
${[0, 0.1, 0.2, 0.3, 0.4].map((v) => `<path d="M73 ${y(v)}H898" stroke="#ceddd7"/><text x="29" y="${+y(v) + 5}" font-size="14">${(100 * v).toFixed(0)}%</text>`).join("")}
<path d="${curvePath("hit")} V293 H73 Z" fill="#0d916e" opacity=".1"/>
<path d="${curvePath("hit")}" fill="none" stroke="#006951" stroke-width="3.5"/>
<path d="${curvePath("point")}" fill="none" stroke="#a5541e" stroke-width="3" stroke-dasharray="6 5"/>
${[0, 16, 32, 48, curve.length - 1].map((i) => `<text x="${x(i)}" y="318" text-anchor="middle" font-size="14">${tick(i)}</text>`).join("")}
<text x="40" y="356" font-size="14" fill="#46615d">Source: ECB statistics. Illustrative simulation using the four-model blend and weekday checks.</text>
</g></svg>`;
fs.writeFileSync(path.join(__dirname, "../docs/example.svg"), svg);
