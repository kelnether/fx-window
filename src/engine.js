"use strict";
// Self contained so the same code can run in Node, a page or a local Blob worker.
function createFXEngine() {
  const MODELS = {
    rw: "Random walk",
    garch: "GARCH-t",
    fhs: "Filtered bootstrap",
    block: "Block bootstrap",
  };
  const MIN = { rw: 63, garch: 252, fhs: 252, block: 63 };
  const DAY = 86400000;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const mean = (x) => x.reduce((a, b) => a + b, 0) / x.length;
  function sd(x) {
    const m = mean(x);
    return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
  }
  function quantile(sorted, p) {
    if (!sorted.length) return null;
    const a = (sorted.length - 1) * p,
      i = Math.floor(a);
    return sorted[i] + (a - i) * (sorted[Math.ceil(a)] - sorted[i]);
  }
  function returns(rows) {
    const r = [];
    for (let i = 1; i < rows.length; i++) r.push(Math.log(rows[i][1] / rows[i - 1][1]));
    return r;
  }
  function calendar(start, months, closed = []) {
    const date = new Date(start + "T00:00:00Z");
    if (
      !Number.isFinite(+date) ||
      iso(date) !== start ||
      !Number.isInteger(months) ||
      months < 1 ||
      months > 12
    )
      throw Error("Choose a valid start date and a horizon of 1 to 12 months.");
    const y = date.getUTCFullYear(),
      m = date.getUTCMonth() + months;
    const last = Date.UTC(
      y,
      m,
      Math.min(date.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate()),
    );
    const skip = new Set(closed),
      days = [];
    for (let t = +date + DAY; t <= last; t += DAY) {
      const dow = new Date(t).getUTCDay();
      if (dow === 0 || dow === 6) continue;
      days.push({ date: iso(t), open: !skip.has(iso(t)), week: Math.floor((t / DAY + 3) / 7) });
    }
    let next = null;
    for (let k = days.length - 1; k >= 0; k--) {
      const d = days[k];
      d.weekly = d.open && next !== d.week;
      if (d.open) next = d.week;
    }
    if (next === null) throw Error("No observation dates remain.");
    return days;
  }

  // Mulberry32 with a nonzero uniform variate for transforms involving log.
  function random(seed) {
    let state = seed >>> 0,
      spare = null;
    function u() {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return (((t ^ (t >>> 14)) >>> 0) + 0.5) / 4294967296;
    }
    function normal() {
      if (spare !== null) {
        const x = spare;
        spare = null;
        return x;
      }
      const r = Math.sqrt(-2 * Math.log(u())),
        a = 2 * Math.PI * u();
      spare = r * Math.sin(a);
      return r * Math.cos(a);
    }
    // Marsaglia & Tsang for shapes greater than one.
    function gamma(shape) {
      const d = shape - 1 / 3,
        c = 1 / Math.sqrt(9 * d);
      while (true) {
        const x = normal(),
          w = 1 + c * x;
        if (w <= 0) continue;
        const v = w ** 3,
          q = u();
        if (q < 1 - 0.0331 * x ** 4 || Math.log(q) < (x * x) / 2 + d * (1 - v + Math.log(v)))
          return d * v;
      }
    }
    return { u, normal, student: (nu) => normal() * Math.sqrt((nu - 2) / (2 * gamma(nu / 2))) };
  }
  function logGamma(x) {
    // Inputs are positive integers or half integers in the degrees-of-freedom grid.
    let a = 0;
    while (x > 1) {
      x -= 1;
      a += Math.log(x);
    }
    return a + (x === 0.5 ? Math.log(Math.PI) / 2 : 0);
  }

  // Constrained standardized Student-t maximum likelihood via coarse search
  // and coordinate refinement. Returns are rescaled for low-volatility pairs.
  function fitGarch(values) {
    const x = values.slice(-1260);
    const scale = Math.sqrt(x.reduce((a, b) => a + b * b, 0) / x.length);
    if (!(scale > 1e-12)) throw Error("GARCH requires a moving exchange rate.");
    const squared = x.map((r) => (r / scale) ** 2);
    let best = { loss: Infinity };
    function evaluate(a, persist, v, nu) {
      if (a < 0.001 || a > 0.45 || persist < a || persist > 0.998 || v < 0.15 || v > 6) return;
      const b = persist - a,
        omega = (1 - persist) * v;
      let h = 1,
        loss = 0;
      for (const r2 of squared) {
        loss += Math.log(h) + (nu + 1) * Math.log1p(r2 / (h * (nu - 2)));
        h = omega + a * r2 + b * h;
      }
      loss =
        loss / (2 * x.length) -
        logGamma((nu + 1) / 2) +
        logGamma(nu / 2) +
        Math.log(Math.PI * (nu - 2)) / 2;
      if (loss < best.loss) best = { loss, a, b, persist, v, nu, omega };
    }
    const dfs = [4, 5, 6, 8, 10, 14, 20, 30, 60];
    for (const a of [0.02, 0.06, 0.12, 0.2])
      for (const p of [0.7, 0.91, 0.97, 0.994]) for (const nu of [5, 8, 14, 30]) evaluate(a, p, 1, nu);
    for (let round = 0; round < 8; round++) {
      const step = 0.06 * Math.pow(0.58, round);
      for (let pass = 0; pass < 2; pass++) {
        for (const direction of [-1, 1]) {
          evaluate(best.a + direction * step, best.persist, best.v, best.nu);
          evaluate(best.a, best.persist + direction * step, best.v, best.nu);
          evaluate(best.a, best.persist, best.v * Math.exp(direction * step * 5), best.nu);
        }
      }
      if (round % 2 === 1) for (const nu of dfs) evaluate(best.a, best.persist, best.v, nu);
    }
    const { a, b, nu } = best,
      omega = best.omega * scale ** 2;
    let h = scale ** 2;
    const e = x
      .map((r) => {
        const z = r / Math.sqrt(h);
        h = omega + a * r * r + b * h;
        return z;
      })
      .slice(-756);
    const avg = mean(e),
      s = sd(e) * Math.sqrt((e.length - 1) / e.length);
    return { a, b, omega, nu, h, residuals: e.map((z) => (z - avg) / s) };
  }
  function prepare(r, models) {
    const needed = Math.max(...models.map((id) => MIN[id]));
    if (r.length < needed)
      throw Error(
        "Selected models require at least " +
          (needed + 1) +
          " closing prices. Use a longer history or choose only Random walk or Block bootstrap.",
      );
    const recent = r.slice(-756),
      avg = mean(recent);
    const sigma = sd(r.slice(-63));
    if (!Number.isFinite(sigma) || sigma < 1e-12)
      throw Error("The last 63 returns have no variation. Check the data or choose another pair.");
    const fit = models.some((k) => k === "garch" || k === "fhs") ? fitGarch(r) : null;
    return { fit, sigma, raw: recent.map((z) => z - avg) };
  }
  function validate(cfg) {
    const { bid, amount, goal, fee, months, paths, models, seed, lookback, frequency, closed, start } =
      cfg;
    if (
      ![bid, amount, goal, fee].every(Number.isFinite) ||
      bid < 1e-10 ||
      bid > 1e10 ||
      amount <= 0 ||
      goal <= 0 ||
      fee < 0 ||
      Math.max(fee, amount, goal) > 1e14
    )
      throw Error("Enter a positive amount, target and rate. The fee must be zero or positive.");
    if (
      !Number.isInteger(months) ||
      months < 1 ||
      months > 12 ||
      !Number.isInteger(paths) ||
      paths < 100 ||
      paths > 100000 ||
      !Number.isInteger(seed) ||
      seed < 0 ||
      seed > 4294967295
    )
      throw Error("Check the horizon, path count and integer seed.");
    if (
      !Array.isArray(models) ||
      !models.length ||
      new Set(models).size !== models.length ||
      models.some((k) => typeof k !== "string" || !Object.hasOwn(MODELS, k))
    )
      throw Error("Select at least one available model.");
    if (![252, 756, 1260, 2520, 0].includes(lookback) || !["daily", "weekly"].includes(frequency))
      throw Error("Choose a valid observation schedule and history window.");
    if (
      !Array.isArray(closed) ||
      closed.length > 365 ||
      closed.some(
        (d) =>
          typeof d !== "string" ||
          !/^\d{4}-\d\d-\d\d$/.test(d) ||
          !Number.isFinite(Date.parse(d)) ||
          iso(Date.parse(d)) !== d,
      )
    )
      throw Error("Enter excluded dates in YYYY-MM-DD format.");
    if (
      typeof start !== "string" ||
      !/^\d{4}-\d\d-\d\d$/.test(start) ||
      start < "1900-01-01" ||
      start >= "9900-01-01"
    )
      throw Error("Select a valid start date.");
  }
  function estimate(draws, cut) {
    let below = 0;
    for (const v of draws) if (v < cut) below++;
    draws.sort((a, b) => a - b);
    if (!draws.length) return null;
    if (!Number.isFinite(draws[0]) || !Number.isFinite(draws.at(-1)))
      throw Error("An extreme simulation overflowed. Check the input for price jumps.");
    return {
      p10: quantile(draws, 0.1),
      median: quantile(draws, 0.5),
      p90: quantile(draws, 0.9),
      belowNow: below / draws.length,
    };
  }
  // The backtest uses the same path generator but records only the first hit.
  function runModel(input, key, pool, days, count, salt = 0, onlyHit = false) {
    const { bid, amount, goal, fee, seed, frequency } = input;
    const rng = random(seed ^ Math.imul(1 + Object.keys(MODELS).indexOf(key), 0x45d9f3b) ^ salt);
    const { fit, raw, sigma } = pool;
    const t = key === "garch",
      fhs = key === "fhs",
      gauss = key === "rw";
    const block = fhs ? 5 : 10,
      values = fhs ? fit.residuals : raw;
    const required = Math.log((goal + fee) / (bid * amount)),
      ready = bid * amount - fee >= goal;
    const at = new Uint32Array(days.length),
      first = new Uint32Array(days.length);
    const end = [],
      exit = [],
      failed = [];
    let hits = 0,
      finalIndex = days.findLastIndex((d) => d.open);
    for (let i = 0; i < count; i++) {
      let h = fit?.h ?? 0,
        total = 0,
        checked = ready,
        proceeds = bid * amount - fee,
        j = 0;
      for (let k = 0; k <= finalIndex; k++) {
        let r;
        if (gauss) r = rng.normal() * sigma;
        else {
          let z;
          if (t) z = rng.student(fit.nu);
          else {
            if (k % block === 0) j = Math.floor(rng.u() * values.length);
            z = values[j];
            j = (j + 1) % values.length;
          }
          r = t || fhs ? z * Math.sqrt(h) : z;
          if (t || fhs) h = fit.omega + fit.a * r * r + fit.b * h;
        }
        total += r;
        const d = days[k];
        if (!d.open || total < required) continue;
        if (!onlyHit) at[k]++;
        if (!checked && (frequency === "daily" || d.weekly)) {
          checked = true;
          if (onlyHit) break;
          first[k]++;
          proceeds = bid * amount * Math.exp(total) - fee;
        }
      }
      if (checked) hits++;
      if (!onlyHit) {
        const finish = bid * amount * Math.exp(total) - fee;
        end.push(finish);
        exit.push(checked ? proceeds : finish);
        if (!checked) failed.push(finish);
      }
    }
    if (onlyHit) return hits / count;
    let n = ready ? count : 0;
    const curve = [];
    days.forEach((d, i) => {
      if (!d.open) return;
      n += first[i];
      curve.push({
        date: d.date,
        hit: n / count,
        first: first[i] / count,
        point: at[i] / count,
        check: frequency === "daily" || d.weekly,
      });
    });
    return {
      key,
      curve,
      end,
      exit,
      failed,
      p: hits / count,
      median: ready ? input.start : (curve.find((d) => d.hit >= 0.5)?.date ?? null),
    };
  }
  const trim = (arr, bound) => (bound ? arr.slice(-bound) : arr);
  function forecast(rows, cfg, progress = () => {}) {
    validate(cfg);
    if (cfg.start < rows.at(-1)[0])
      throw Error("Start on or after the latest observation to avoid using future prices.");
    const days = calendar(cfg.start, cfg.months, cfg.closed);
    const history = trim(returns(rows), cfg.lookback);
    const pool = prepare(history, cfg.models),
      models = [],
      end = [],
      exit = [],
      failed = [];
    const now = cfg.amount * cfg.bid - cfg.fee,
      ready = now >= cfg.goal;
    for (const key of cfg.models) {
      const part = runModel(cfg, key, pool, days, cfg.paths);
      for (const [dest, src] of [
        [end, part.end],
        [exit, part.exit],
        [failed, part.failed],
      ])
        for (const val of src) dest.push(val);
      models.push({ id: key, p: part.p, median: part.median, curve: part.curve });
      progress(models.length / cfg.models.length);
    }
    const curve = models[0].curve.map((d, i) => {
      const avg = (field) => mean(models.map((m) => m.curve[i][field]));
      return { ...d, hit: avg("hit"), first: avg("first"), point: avg("point") };
    });
    const fit = pool.fit;
    return {
      models,
      curve,
      ready,
      now,
      required: (cfg.goal + cfg.fee) / cfg.amount,
      gap: (cfg.goal + cfg.fee) / (cfg.bid * cfg.amount) - 1,
      n: history.length,
      vol: pool.sigma * Math.sqrt(252),
      garch: fit
        ? { alpha: fit.a, beta: fit.b, omega: fit.omega, df: fit.nu, vol: Math.sqrt(252 * fit.h) }
        : null,
      median: ready ? cfg.start : (curve.find((d) => d.hit >= 0.5)?.date ?? null),
      end: estimate(end, now),
      exit: estimate(exit, now),
      failed: estimate(failed, now),
    };
  }
  function backtest(rows, cfg, progress = () => {}) {
    validate(cfg);
    if (cfg.bid * cfg.amount - cfg.fee >= cfg.goal)
      throw Error("Choose a target above the current proceeds to test a positive hurdle.");
    const r = returns(rows),
      H = Math.round(21 * cfg.months);
    const threshold = Math.log((cfg.goal + cfg.fee) / (cfg.bid * cfg.amount));
    const minimum = Math.max(...cfg.models.map((m) => MIN[m])),
      origins = [];
    for (let i = r.length - H; i >= minimum && origins.length < 78; i -= 5) origins.push(i);
    if (origins.length < 5)
      throw Error("Too little history for five rolling tests. Shorten the horizon or import more data.");
    const samples = Math.min(1024, cfg.paths),
      events = [];
    // Historical blocks of five observed sessions approximate one week.
    const days = Array.from({ length: H }, (_, j) => ({
      open: true,
      weekly: (j + 1) % 5 === 0 || j === H - 1,
    }));
    for (const i of origins.reverse()) {
      const past = trim(r.slice(0, i), cfg.lookback);
      const pool = prepare(past, cfg.models),
        p = {};
      for (const key of cfg.models)
        p[key] = runModel(cfg, key, pool, days, samples, Math.imul(i, 2654435761), true);
      p.blend = mean(Object.values(p));
      let sum = 0,
        actual = 0;
      for (let j = 0; j < H; j++) {
        sum += r[i + j];
        if ((cfg.frequency === "daily" || days[j].weekly) && sum >= threshold) {
          actual = 1;
          break;
        }
      }
      events.push({ origin: rows[i][0], end: rows[i + H][0], actual, p });
      if (events.length % 5 === 0) progress(events.length / origins.length);
    }
    const scores = [...cfg.models, "blend"].map((key) => {
      const probs = events.map((e) => e.p[key]);
      return {
        key,
        forecast: mean(probs),
        observed: mean(events.map((e) => e.actual)),
        brier: mean(events.map((e) => (e.p[key] - e.actual) ** 2)),
      };
    });
    return { events, scores, horizon: H, samples };
  }
  return { MODELS, MIN, calendar, returns, fitGarch, random, mean, sd, validate, forecast, backtest };
}
if (typeof module !== "undefined") module.exports = createFXEngine();
