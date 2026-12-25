"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const e = require("../src/engine.js");
const data = require("../src/data.js");
require("../data/ecb.js");
const market = data.ecb(ECB_CSV);
const rows = market.pair("EUR", "USD");
const start = rows.at(-1)[0],
  bid = rows.at(-1)[1];
const base = {
  start,
  bid,
  amount: 1000,
  fee: 0,
  goal: bid * 1020,
  months: 3,
  frequency: "daily",
  models: Object.keys(e.MODELS),
  lookback: 1260,
  paths: 1000,
  seed: 42,
  closed: [],
};
const run = (cfg = {}) => e.forecast(rows, { ...base, ...cfg });
const close = (a, b, eps = 1e-10) => assert.ok(Math.abs(a - b) < eps, a + " versus " + b);
test("all 870 directions have valid, reciprocal data", () => {
  assert.equal(market.codes.length, 30);
  let n = 0;
  for (const a of market.codes)
    for (const b of market.codes)
      if (a < b) {
        const f = market.pair(a, b),
          r = market.pair(b, a);
        assert.equal(f.length, r.length);
        assert.ok(f.length > 1260);
        assert.equal(f.at(-1)[0], start);
        for (const i of [0, f.length >> 1, f.length - 1]) close(f[i][1] * r[i][1], 1);
        for (const pair of [f, r]) {
          const rate = pair.at(-1)[1];
          const result = e.forecast(pair, {
            ...base,
            bid: rate,
            goal: rate * 1010,
            months: 1,
            models: ["rw"],
            paths: 100,
          });
          assert.ok(result.curve.at(-1).hit >= 0 && result.curve.at(-1).hit <= 1);
          n++;
        }
      }
  assert.equal(n, 870);
});
test("cross rate divides quote by base, without mixing dates", () => {
  const x = market.pair("GBP", "CHF").at(-1);
  close(x[1], market.pair("EUR", "CHF").at(-1)[1] / market.pair("EUR", "GBP").at(-1)[1]);
  assert.throws(() => market.pair("CHF", "CHF"));
});
test("CSV validates a daily series, sorts descending input, and permits inverse analysis", () => {
  const prices = rows.slice(-100);
  const csv =
    "\uFEFFDate,Rate\r\n" +
    prices
      .slice()
      .reverse()
      .map((p) => p.join(","))
      .join("\r\n");
  const x = data.csv(csv, "USD", "AED");
  assert.deepEqual(x.pair("USD", "AED"), prices);
  close(x.pair("AED", "USD")[0][1], 1 / prices[0][1]);
  for (const v of [
    "2011-02-30,1",
    "2011-02-28,-2",
    "2011-02-28,Infinity",
    prices[0].join(","),
    "2000-01-01,1",
    "2011-01-03,0",
  ]) {
    assert.throws(() => data.csv(csv + "\n" + v, "USD", "AED"));
  }
  assert.throws(() => data.csv(csv, "EUR", "EUR"));
  assert.throws(() => data.csv(csv, "<x>", "USD"));
});
test("month-end scheduling clamps leap years and honors holidays", () => {
  const days = e.calendar("2024-01-31", 1, ["2024-02-16"]);
  assert.equal(days.at(-1).date, "2024-02-29");
  assert.equal(days.find((x) => x.date === "2024-02-15").weekly, true);
  assert.equal(days.find((x) => x.date === "2024-02-16").open, false);
  assert.ok(days.every((d) => ![0, 6].includes(new Date(d.date).getUTCDay())));
  assert.throws(() =>
    e.calendar(
      "2024-01-31",
      1,
      days.map((d) => d.date),
    ),
  );
});
test("deterministic simulations and equal-weight mixtures", () => {
  const f = run();
  assert.deepEqual(f, run());
  for (const model of f.models) assert.deepEqual(model, run({ models: [model.id] }).models[0]);
  let cumulative = 0;
  f.curve.forEach((point, i) => {
    cumulative += point.first;
    close(cumulative, point.hit);
    close(point.hit, e.mean(f.models.map((m) => m.curve[i].hit)));
    assert.ok(point.hit >= point.point && point.hit <= 1);
  });
  assert.ok(f.exit.p10 <= f.exit.median && f.exit.median <= f.exit.p90);
});
test("fee and observation cadence never improve reachability for the same random draws", () => {
  const d = run(),
    w = run({ frequency: "weekly" }),
    f = run({ fee: 12 });
  close(f.required, (base.goal + 12) / base.amount);
  d.curve.forEach((v, i) => {
    assert.ok(f.curve[i].hit <= v.hit && w.curve[i].hit <= v.hit);
    close(v.point, w.curve[i].point);
    if (!w.curve[i].check) assert.equal(w.curve[i].first, 0);
  });
});
test("immediate target, cent shortfall, and unreachable target", () => {
  const now = run({ amount: 100, bid: 1.1, goal: 109, fee: 1 });
  assert.equal(now.median, start);
  assert.equal(now.curve[0].hit, 1);
  assert.equal(now.failed, null);
  close(now.exit.median, 109);
  assert.equal(run({ amount: 100, bid: 1.0999, goal: 109, fee: 1 }).ready, false);
  const high = run({ goal: 1e10 });
  assert.equal(high.median, null);
  assert.equal(high.curve.at(-1).hit, 0);
});
test("fitted variances and standardized t innovations", () => {
  const f = run().garch;
  assert.ok(f.alpha + f.beta < 1 && f.omega > 0 && f.vol > 0 && f.df > 2);
  const rnd = e.random(299),
    sample = Array.from({ length: 50000 }, () => rnd.student(8));
  close(e.mean(sample), 0, 0.02);
  close(e.sd(sample), 1, 0.025);
});
test("invalid settings and short or flat samples fail explicitly", () => {
  for (const change of [
    { fee: -1 },
    { amount: 0 },
    { months: 20 },
    { bid: Infinity },
    { goal: NaN },
    { models: [] },
    { models: ["bad"] },
    { models: ["rw", "rw"] },
    { closed: ["2026-02-30"] },
    { start: "2000-01-01" },
    { seed: -1 },
    { paths: 100001 },
  ])
    assert.throws(() => run(change));
  assert.throws(() => e.forecast(rows.slice(-252), base));
  assert.throws(() =>
    e.forecast(
      rows.slice(-300).map(([d]) => [d, 1]),
      base,
    ),
  );
});
test("rolling tests are causal and scores match observed windows", () => {
  const r = rows.slice(-395),
    cfg = { ...base, paths: 120, months: 1 };
  const a = e.backtest(r, cfg),
    shocked = r.map(([d, p], i) => [d, i === r.length - 1 ? p * 1.05 : p]);
  const b = e.backtest(shocked, cfg);
  assert.deepEqual(
    a.events.map((d) => d.p),
    b.events.map((d) => d.p),
  );
  a.events.forEach((o) => {
    const i = r.findIndex((row) => row[0] === o.origin);
    assert.equal(o.end, r[i + a.horizon][0]);
    assert.equal(
      o.actual,
      Number(r.slice(i + 1, i + a.horizon + 1).some((x) => x[1] / r[i][1] >= 1.02)),
    );
  });
  a.scores.forEach((s) => close(s.brier, e.mean(a.events.map((d) => (d.p[s.key] - d.actual) ** 2))));
});
