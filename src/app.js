"use strict";
(() => {
  const engine = createFXEngine(),
    $ = (id) => document.getElementById(id);
  const all = (selector) => Array.from(document.querySelectorAll(selector));
  const put = (id, text) => {
    $(id).textContent = text;
  };
  const show = (id, visible = true) => {
    $(id).hidden = !visible;
  };
  const note = (id, msg = "") => {
    put(id, msg);
    show(id, Boolean(msg));
  };
  const fmt = (x, n = 2) =>
    x.toLocaleString("en-US", { minimumFractionDigits: n, maximumFractionDigits: n });
  const rate = (x) => Number(x.toPrecision(7)).toString();
  const pct = (x) => (x * 100).toFixed(1) + "%";
  const dt = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const date = (x) => (x ? dt.format(Date.parse(x)) : "Beyond horizon");
  const isoToday = () => {
    const d = new Date();
    return new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const maxDate = (a, b) => (a > b ? a : b);
  const modelText = {
    rw: "Gaussian daily returns with volatility estimated from the latest 63 returns. Requires 64 prices.",
    garch:
      "A GARCH(1,1) variance process with standardized Student-t shocks. Captures volatility clustering and fat tails. Requires 253 prices.",
    fhs: "Five-session blocks of filtered, standardized historical shocks, rescaled by GARCH variance. Requires 253 prices.",
    block:
      "Ten-session blocks of centered historical log returns. Preserves short sequences of moves. Requires 64 prices.",
  };
  const modelKeys = Object.keys(engine.MODELS);
  const archive = FXData.ecb(globalThis.ECB_CSV);
  const latest = archive.pair("EUR", "USD").at(-1)[0];
  let source = archive,
    rows,
    from,
    to,
    active = null,
    view = "forecast",
    chart = "timing",
    period = 63;
  let pending = null,
    job = 0,
    dirty = false;
  const fields = ["bid", "amount", "fee", "goal", "seed", "start", "lookback", "paths", "frequency"];
  const settings = () => ({
    ...Object.fromEntries(
      fields.map((id) => [
        id,
        ["start", "frequency"].includes(id)
          ? $(id).value
          : $(id).value === ""
            ? NaN
            : Number($(id).value),
      ]),
    ),
    months: Number(document.querySelector("[name=months]:checked").value),
    models: modelKeys.filter((k) => $("m-" + k).checked),
    closed: $("closed")
      .value.trim()
      .split(/[\s,]+/)
      .filter(Boolean),
  });
  const money = (x, currency = to) => {
    const decimals = new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions()
      .maximumFractionDigits;
    return fmt(x, decimals);
  };
  function row(table, values, em = false) {
    const tr = document.createElement("tr");
    if (em) tr.className = "em";
    values.forEach((v) => {
      const td = document.createElement("td");
      td.textContent = v;
      tr.append(td);
    });
    $(table).append(tr);
  }
  function stats(id, entries) {
    $(id).replaceChildren();
    entries.forEach(([label, value]) => {
      const cell = document.createElement("div"),
        small = document.createElement("small"),
        b = document.createElement("b");
      small.textContent = label;
      b.textContent = value;
      cell.append(small, b);
      $(id).append(cell);
    });
  }
  function init() {
    for (const key of modelKeys) {
      const label = document.createElement("label");
      label.innerHTML =
        '<input type="checkbox" checked id="m-' +
        key +
        '">' +
        engine.MODELS[key] +
        '<i style="background:' +
        FXCharts.colors[key] +
        '"></i>';
      $("models").append(label);
      const text = document.createElement("p");
      text.innerHTML = "<b>" + engine.MODELS[key] + "</b> · " + modelText[key];
      $("methodList").append(text);
    }
    put(
      "ecbInfo",
      "Source: ECB statistics. " +
        archive.codes.length +
        " active currencies through " +
        date(latest) +
        ". Pair coverage depends on publication history. No automatic updates.",
    );
    reset();
  }
  function fillCurrencies() {
    for (const id of ["from", "to"]) {
      $(id).replaceChildren();
      for (const code of source.codes) {
        const opt = new Option(code, code);
        opt.title = FXData.names[code] || code;
        $(id).add(opt);
      }
    }
  }
  function weight() {
    const n = settings().models.length;
    put(
      "weight",
      n
        ? n === 1
          ? "Single model"
          : n + " models · " + pct(1 / n) + " weight each"
        : "Choose at least one model.",
    );
  }
  function pair(a, b, resetAmounts = true) {
    const updated = source.pair(a, b);
    from = a;
    to = b;
    rows = updated;
    $("from").value = a;
    $("to").value = b;
    const [asof, price] = rows.at(-1);
    $("bid").value = Number(price.toPrecision(8));
    $("start").min = asof;
    $("start").value = maxDate(isoToday(), asof);
    put("feeText", "Fee in " + to);
    put("ref", source.source + " · " + rate(price) + " " + to + " / " + from);
    put("source", fmt(rows.length, 0) + " prices · through " + date(asof));
    if (resetAmounts) {
      $("fee").value = 0;
      const amt = $("amount").valueAsNumber > 0 ? $("amount").valueAsNumber : 1000;
      $("amount").value = amt;
      $("goal").value = Number((amt * price * 1.02).toPrecision(6));
      $("closed").value = "";
      $("applyRef").title = "Restore the latest reference rate";
    }
    modelKeys.forEach((k) => {
      const el = $("m-" + k);
      if (rows.length <= engine.MIN[k]) el.checked = false;
      el.disabled = rows.length <= engine.MIN[k];
      el.parentNode.title = el.disabled
        ? "Insufficient history. Requires " + (engine.MIN[k] + 1) + " rows."
        : modelText[k];
    });
    if (!settings().models.length) $("m-rw").checked = true;
    weight();
  }
  function reset() {
    $("controls").reset();
    source = archive;
    fillCurrencies();
    pair("EUR", "USD", false);
    $("amount").value = 1000;
    $("goal").value = 1100;
    setView("forecast");
    analyze();
  }
  function invalidate() {
    job++;
    if (pending) {
      pending.terminate();
      pending = null;
    }
    $("submit").disabled = false;
    $("runBack").disabled = false;
    $("export").disabled = true;
    dirty = true;
    show("output", false);
    note("warning");
    note("error");
    note("status", "Setup changed. Run the forecast to update all views.");
    show("quickRun");
    quotePreview();
    title();
    weight();
  }
  function roundedUp(x) {
    const digits = Math.max(0, 5 - Math.floor(Math.log10(x)));
    return Number((Math.ceil(x * 10 ** digits - 1e-9) / 10 ** digits).toFixed(digits));
  }
  function quotePreview() {
    const { amount, goal, bid, fee } = settings();
    const ok =
      [amount, goal, bid, fee].every(Number.isFinite) && amount > 0 && goal > 0 && bid > 0 && fee >= 0;
    show("preview", ok);
    if (!ok) return;
    const proceeds = amount * bid - fee;
    const label = proceeds >= goal ? "Above target" : "Shortfall";
    stats("quoteStats", [
      ["Net " + to, money(proceeds)],
      [label + " · " + to, money(Math.abs(goal - proceeds))],
      ["Required rate", roundedUp((goal + fee) / amount)],
      ["Required gain", pct(Math.max(0, (goal + fee) / (amount * bid) - 1))],
    ]);
    if (!document.body.classList.contains("editing")) {
      const recent = rows.slice(-64);
      FXCharts.draw(
        $("previewChart"),
        recent.map((r) => r[0]),
        [
          {
            label: "Recent " + from + " / " + to + " reference rates",
            color: "#00745b",
            values: recent.map((r) => r[1]),
          },
        ],
        { title: "Recent price history", price: true, format: rate },
      );
    }
  }
  function title() {
    put("title", from + " / " + to);
    put(
      "subtitle",
      source.source +
        " · " +
        date(rows.at(-1)[0]) +
        "  ·  " +
        rate(rows.at(-1)[1]) +
        " " +
        to +
        " per " +
        from,
    );
  }
  function workerJob(task, rows, cfg, tick, done, fail) {
    if (pending) pending.terminate();
    const ticket = ++job;
    const success = (value) => {
      if (ticket !== job) return;
      pending?.terminate();
      pending = null;
      done(value);
    };
    const error = (message) => {
      if (ticket !== job) return;
      pending?.terminate();
      pending = null;
      fail(message);
    };
    const fallback = () => {
      if (ticket !== job) return;
      pending?.terminate();
      pending = null;
      setTimeout(() => {
        if (ticket !== job) return;
        try {
          success(engine[task](rows, cfg, tick));
        } catch (e) {
          error(e.message);
        }
      }, 20);
    };
    // Classic scripts plus a Blob worker allow offline use without module fetches.
    try {
      const code =
        "const engine=(" +
        createFXEngine.toString() +
        ")();onmessage=({data:d})=>{try{postMessage({value:engine[d.task](d.rows,d.cfg,p=>postMessage({progress:p}))})}catch(e){postMessage({error:e.message})}}";
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      try {
        pending = new Worker(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      pending.onerror = (e) => {
        e.preventDefault();
        fallback();
      };
      pending.onmessage = (e) => {
        if (ticket !== job) return;
        const d = e.data;
        if (d.error) error(d.error);
        else if (d.value) success(d.value);
        else tick(d.progress);
      };
      pending.postMessage({ task, rows, cfg });
    } catch {
      fallback();
    }
  }
  function edit(on) {
    document.body.classList.toggle("editing", on);
    if (on) $("amount").focus();
    else if (dirty && !$("quickRun").hidden) quotePreview();
  }
  function analyze() {
    invalidate();
    show("quickRun", false);
    show("preview", false);
    const cfg = settings();
    try {
      engine.validate(cfg);
      if (cfg.start < rows.at(-1)[0]) throw Error("Choose a start date on or after the last price.");
    } catch (e) {
      note("error", e.message);
      note("status", e.message);
      if (window.matchMedia("(max-width:850px)").matches) edit(true);
      return;
    }
    const project = { rows, from, to, cfg, source: source.source };
    $("submit").disabled = true;
    const progress = (p) =>
      note(
        "status",
        "Simulating " + fmt(cfg.paths * cfg.models.length, 0) + " paths · " + Math.round(100 * p) + "%",
      );
    progress(0);
    workerJob(
      "forecast",
      rows,
      cfg,
      progress,
      (value) => {
        active = { ...project, result: value };
        dirty = false;
        $("submit").disabled = false;
        $("export").disabled = false;
        note("status");
        show("output");
        edit(false);
        render();
        if (window.matchMedia("(max-width:850px)").matches) window.scrollTo(0, 0);
      },
      (msg) => {
        $("submit").disabled = false;
        note("error", msg);
        note("status", "Forecast unavailable. " + msg);
        if (window.matchMedia("(max-width:850px)").matches) edit(true);
      },
    );
  }
  function render() {
    const { cfg: c, result: r } = active,
      final = r.curve.at(-1);
    const daysOld = Math.floor((Date.parse(c.start) - Date.parse(rows.at(-1)[0])) / 86400000);
    const warnings = [];
    if (daysOld > 7)
      warnings.push(
        "History ends " +
          daysOld +
          " days before the simulation. Check the quote and consider importing newer data.",
      );
    if (Math.abs(c.bid / rows.at(-1)[1] - 1) > 0.12)
      warnings.push("Your rate differs from the reference by over 12%. Check the direction.");
    if (r.vol < 0.015)
      warnings.push("Very low recent volatility. Peg changes or sudden breaks may be missed.");
    if (r.vol > 0.4)
      warnings.push("Unusually high volatility. Check for jumps or changes in currency units.");
    note("warning", warnings.join(" "));
    const net = (x) => money(x, to);
    const compact = (x) => x.toLocaleString("en-US", { maximumSignificantDigits: 9 });
    put(
      "subtitle",
      compact(c.amount) +
        " " +
        from +
        " → " +
        compact(c.goal) +
        " " +
        to +
        " · " +
        source.source +
        " history to " +
        date(rows.at(-1)[0]),
    );
    put("hit", pct(final.hit));
    put("endDate", "By " + date(final.date));
    put("median", r.ready ? "Now" : r.median ? date(r.median) : "Beyond horizon");
    put(
      "medNote",
      r.ready ? "Target already met" : c.frequency === "weekly" ? "Weekly checks" : "Weekday checks",
    );
    put("netLabel", "Proceeds now · " + to);
    put("now", net(r.now));
    put("shortfall", net(Math.abs(c.goal - r.now)) + (r.ready ? " above target" : " short of target"));
    const threshold = roundedUp(r.required);
    put(
      "insight",
      r.ready
        ? "The starting quote already meets your target after fees. The cumulative probability includes today."
        : "You need " +
            threshold +
            " " +
            to +
            " per " +
            from +
            " (+" +
            (r.gap * 100).toFixed(2) +
            "%). The chance on the final day alone is " +
            pct(final.point) +
            ".",
    );
    put(
      "strategySub",
      "Net amounts in " +
        to +
        " after a " +
        net(c.fee) +
        " fee. If the target is missed, exchange on " +
        date(final.date) +
        ".",
    );
    $("strategy").replaceChildren();
    for (const [name, q] of [
      ["First hit or deadline", r.exit],
      ["Wait until deadline", r.end],
    ]) {
      row("strategy", [name, net(q.p10), net(q.median), net(q.p90), pct(q.belowNow)]);
    }
    put(
      "failure",
      r.failed
        ? "Among paths that never reach the target, median proceeds at the deadline are " +
            net(r.failed.median) +
            " " +
            to +
            "."
        : "Every simulated path reached the target.",
    );
    $("breakdown").replaceChildren();
    for (const m of r.models)
      row("breakdown", [
        engine.MODELS[m.id],
        pct(1 / r.models.length),
        pct(m.p),
        r.ready ? "Now" : date(m.median),
      ]);
    if (r.models.length > 1)
      row(
        "breakdown",
        ["Equal-weight mix", "100%", pct(final.hit), r.ready ? "Now" : date(r.median)],
        true,
      );
    const fit = r.garch;
    put(
      "params",
      fmt(c.paths * r.models.length, 0) +
        " paths · Seed " +
        c.seed +
        " · Recent annualized volatility " +
        pct(r.vol) +
        (fit
          ? " · GARCH next volatility " +
            pct(fit.vol) +
            " (α " +
            fit.alpha.toFixed(3) +
            ", β " +
            fit.beta.toFixed(3) +
            ", df " +
            fit.df +
            ")"
          : ""),
    );
    put(
      "btIntro",
      r.ready
        ? "Choose a target above current proceeds to evaluate the probability of a rise."
        : "Estimate how often a " +
            (r.gap * 100).toFixed(2) +
            "% rise occurred within " +
            c.months * 21 +
            " sessions. Models refit at up to 78 historical origins using " +
            (c.frequency === "daily" ? "daily" : "weekly") +
            " checks.",
    );
    $("runBack").disabled = r.ready;
    note("btMessage");
    show("btResults", false);
    show("btSave", false);
    redraw();
  }
  function setView(name) {
    view = name;
    all("[data-view]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === name)));
    all(".view").forEach((v) => (v.hidden = v.id !== view));
    redraw();
  }
  function redraw() {
    if (!active || dirty || document.body.classList.contains("editing")) return;
    const { result: r } = active;
    if (view === "forecast") {
      const series =
        chart === "timing"
          ? [
              { label: "Reached by date", values: r.curve.map((d) => d.hit), color: "#00745b" },
              {
                label: "On date only",
                values: r.curve.map((d) => d.point),
                color: "#b95824",
                dash: true,
              },
            ]
          : r.models.map((m) => ({
              label: engine.MODELS[m.id],
              values: m.curve.map((d) => d.hit),
              color: FXCharts.colors[m.id],
            }));
      FXCharts.draw(
        $("probChart"),
        r.curve.map((d) => d.date),
        series,
        { title: "Target probabilities", steps: chart === "timing", fill: chart === "timing" },
      );
    } else if (view === "history") {
      const data = period ? rows.slice(-period - 1) : rows;
      const prices = data.map((d) => d[1]),
        q = prices.at(-1);
      const change = q / prices[0] - 1;
      stats("histStats", [
        ["Last rate", rate(q)],
        ["Change", (change > 0 ? "+" : "") + pct(change)],
        ["Low", rate(Math.min(...prices))],
        ["High", rate(Math.max(...prices))],
      ]);
      FXCharts.draw(
        $("priceChart"),
        data.map((d) => d[0]),
        [{ label: from + " / " + to, color: "#00745b", values: prices }],
        { price: true, format: rate, title: "Historical reference rates" },
      );
      put(
        "historyNote",
        date(data[0][0]) +
          " to " +
          date(data.at(-1)[0]) +
          " · " +
          fmt(data.length, 0) +
          " reference prices. Changes here do not adjust the simulation.",
      );
      $("recent").replaceChildren();
      for (let i = rows.length - 1; i >= rows.length - 10; i--) {
        const [d, p] = rows[i];
        row("recent", [
          date(d),
          rate(p),
          pct(p / rows[i - 1][1] - 1),
          money(p * active.cfg.amount - active.cfg.fee) + " " + to,
        ]);
      }
    } else if (active.bt) {
      const t = active.bt;
      FXCharts.draw(
        $("btChart"),
        t.events.map((x) => x.origin),
        [
          { label: "Forecast by origin", values: t.events.map((x) => x.p.blend), color: "#00745b" },
          {
            label: "Full test hit rate",
            values: t.events.map(() => t.scores[0].observed),
            color: "#b95824",
            dash: true,
          },
        ],
        { title: "Forecast estimates at historical origins" },
      );
    }
  }
  function testHistory() {
    const { cfg } = active;
    $("runBack").disabled = true;
    show("btResults", false);
    show("btSave", false);
    const tick = (p) => note("btMessage", "Running historical tests · " + Math.round(100 * p) + "%");
    tick(0);
    workerJob(
      "backtest",
      rows,
      cfg,
      tick,
      (bt) => {
        active.bt = bt;
        $("runBack").disabled = false;
        const mix = bt.scores.at(-1);
        stats("btStats", [
          ["Origins", bt.events.length],
          ["Observed", pct(mix.observed)],
          ["Predicted", pct(mix.forecast)],
          ["Brier score", mix.brier.toFixed(4)],
        ]);
        $("btRows").replaceChildren();
        bt.scores.forEach((s) => {
          if (s.key === "blend" && cfg.models.length === 1) return;
          row(
            "btRows",
            [
              s.key === "blend" ? "Equal-weight mix" : engine.MODELS[s.key],
              pct(s.forecast),
              pct(s.observed),
              s.brier.toFixed(4),
            ],
            s.key === "blend",
          );
        });
        show("btResults");
        show("btSave");
        note(
          "btMessage",
          "Origins from " +
            date(bt.events[0].origin) +
            " to " +
            date(bt.events.at(-1).origin) +
            " · " +
            fmt(bt.samples, 0) +
            " paths per model per origin.",
        );
        redraw();
      },
      (msg) => {
        note("btMessage", msg);
        $("runBack").disabled = false;
      },
    );
  }
  function csv(lines) {
    return lines.map((row) => row.join(",")).join("\r\n") + "\r\n";
  }
  function download(label, content, ext = "csv") {
    const a = document.createElement("a");
    const url = URL.createObjectURL(
      new Blob([content], { type: ext === "csv" ? "text/csv;charset=utf-8" : "application/json" }),
    );
    a.href = url;
    a.download = from + "-" + to + "-" + label + "." + ext;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function savePrices() {
    download("history", csv([["date", "close"], ...rows]));
  }
  function checkScenario(obj) {
    if (obj?.schema !== "fx-window/v1") throw Error("Choose a scenario saved by FX Window.");
    const { base, quote, history, cfg } = obj;
    const dataset = FXData.fromPair(base, quote, history);
    if (history.some(([d]) => [0, 6].includes(new Date(d).getUTCDay())))
      throw Error("Remove weekend observations.");
    engine.validate(cfg);
    if (
      !FXData.validDate(cfg.start) ||
      cfg.start < history.at(-1)[0] ||
      ![1, 3, 6, 12].includes(cfg.months) ||
      ![252, 756, 1260].includes(cfg.lookback) ||
      ![1000, 10000, 25000, 100000].includes(cfg.paths) ||
      cfg.models.some((id) => typeof id !== "string" || history.length <= engine.MIN[id])
    )
      throw Error("Unsupported settings or insufficient history in the scenario.");
    engine.calendar(cfg.start, cfg.months, cfg.closed);
    return { dataset, cfg };
  }
  async function loadFile() {
    const file = $("file").files[0];
    note("loadError");
    if (!file || file.size > 5000000) {
      note("loadError", "Choose a CSV or JSON file up to 5 MB.");
      return;
    }
    $("load").disabled = true;
    try {
      const text = await file.text();
      const json = file.name.toLowerCase().endsWith(".json");
      const { dataset, cfg } = json
        ? checkScenario(JSON.parse(text))
        : {
            dataset: FXData.csv(
              text,
              $("baseCode").value.trim().toUpperCase(),
              $("quoteCode").value.trim().toUpperCase(),
            ),
          };
      source = dataset;
      fillCurrencies();
      pair(...source.codes);
      if (cfg) {
        for (const id of fields) $(id).value = cfg[id];
        $("closed").value = cfg.closed.join(", ");
        all("[name=months]").forEach((el) => (el.checked = Number(el.value) === cfg.months));
        modelKeys.forEach((k) => ($("m-" + k).checked = cfg.models.includes(k)));
      }
      $("dataDialog").close();
      setView("forecast");
      analyze();
    } catch (e) {
      note("loadError", e.message);
    } finally {
      $("load").disabled = false;
    }
  }

  $("quickRun").onclick = () => $("controls").requestSubmit();
  $("controls").onsubmit = (e) => {
    e.preventDefault();
    analyze();
  };
  $("controls").addEventListener(
    "invalid",
    (e) => {
      if (window.matchMedia("(max-width:850px)").matches) edit(true);
      if ($("advanced").contains(e.target)) $("advanced").open = true;
    },
    true,
  );
  $("controls").oninput = (e) => {
    if (e.target.id !== "from" && e.target.id !== "to") invalidate();
  };
  for (const id of ["from", "to"]) {
    $(id).onchange = () => {
      let a = $("from").value,
        b = $("to").value;
      if (a === b) {
        if (id === "from") b = from;
        else a = to;
      }
      pair(a, b);
      invalidate();
    };
  }
  $("applyRef").onclick = () => {
    $("bid").value = Number(rows.at(-1)[1].toPrecision(8));
    invalidate();
  };
  $("reverse").onclick = () => {
    const carry = Number($("goal").value);
    if (carry > 0) $("amount").value = carry;
    pair(to, from);
    invalidate();
  };
  $("reset").onclick = reset;
  $("edit").onclick = () => edit(true);
  const closeSetup = document.createElement("button");
  closeSetup.textContent = "Close";
  closeSetup.className = "mobile link";
  closeSetup.onclick = () => {
    edit(false);
    redraw();
  };
  $("reset").parentNode.append(closeSetup);
  $("runBack").onclick = testHistory;
  for (const b of all("[data-view]")) b.onclick = () => setView(b.dataset.view);
  for (const [attr, key] of [
    ["chart", "chart"],
    ["period", "period"],
  ]) {
    const items = all("[data-" + attr + "]");
    items.forEach(
      (b) =>
        (b.onclick = () => {
          items.forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
          if (key === "chart") chart = b.dataset.chart;
          else period = Number(b.dataset.period);
          redraw();
        }),
    );
  }
  $("method").onclick = $("about").onclick = () => $("methodDialog").showModal();
  $("import").onclick = () => {
    put(
      "dataInfo",
      source.source +
        " · " +
        from +
        " / " +
        to +
        " · " +
        fmt(rows.length, 0) +
        " observations · " +
        date(rows[0][0]) +
        " to " +
        date(rows.at(-1)[0]),
    );
    $("baseCode").value = from;
    $("quoteCode").value = to;
    $("file").value = "";
    note("loadError");
    $("dataDialog").showModal();
  };
  $("load").onclick = loadFile;
  $("restore").onclick = () => {
    const a = from,
      b = to;
    $("dataDialog").close();
    if (!archive.codes.includes(a) || !archive.codes.includes(b)) {
      reset();
      return;
    }
    source = archive;
    fillCurrencies();
    pair(a, b);
    setView("forecast");
    analyze();
  };
  $("example").onclick = () => download("example", csv([["date", "close"], ...rows.slice(-756)]));
  $("export").onclick = () => {
    if (!dirty) $("saveDialog").showModal();
  };
  $("project").onclick = () =>
    download(
      "scenario",
      JSON.stringify({
        schema: "fx-window/v1",
        base: from,
        quote: to,
        cfg: active.cfg,
        history: rows,
        source: source === archive ? "Calculated from ECB statistics" : "Local series",
      }),
      "json",
    );
  $("historyCSV").onclick = savePrices;
  $("saveCSV").onclick = () => {
    const { result: r, cfg } = active;
    download(
      "forecast",
      csv([
        [
          "date",
          "from",
          "to",
          "amount",
          "target",
          "bid",
          "fee",
          "check",
          "cumulative_hit",
          "first_hit",
          "on_date",
          ...cfg.models,
        ],
        ...r.curve.map((d, i) => [
          d.date,
          from,
          to,
          cfg.amount,
          cfg.goal,
          cfg.bid,
          cfg.fee,
          Number(d.check),
          d.hit,
          d.first,
          d.point,
          ...r.models.map((m) => m.curve[i].hit),
        ]),
      ]),
    );
  };
  $("btSave").onclick = () => {
    const keys = [...active.cfg.models, "blend"];
    download(
      "backtest",
      csv([
        ["origin", "end", "hit", ...keys],
        ...active.bt.events.map((e) => [e.origin, e.end, e.actual, ...keys.map((k) => e.p[k])]),
      ]),
    );
  };
  $("print").onclick = () => {
    $("saveDialog").close();
    window.print();
  };
  all(".close").forEach((b) => (b.onclick = () => b.closest("dialog").close()));
  let resizing;
  window.addEventListener("resize", () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => {
      if (!window.matchMedia("(max-width:850px)").matches) edit(false);
      redraw();
    }, 80);
  });
  window.addEventListener("beforeprint", redraw);
  window.addEventListener("afterprint", redraw);
  init();
})();
