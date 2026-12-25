"use strict";
const FXCharts = (() => {
  const colors = { rw: "#147b66", garch: "#5161b0", fhs: "#ad5c18", block: "#ab4174" };
  const short = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const long = new Intl.DateTimeFormat("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
  const date = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
  const pct = (x) => (100 * x).toFixed(1) + "%";
  // Only constant labels and validated numeric/time data enter SVG markup.
  function draw(box, dates, series, options = {}) {
    const { price = false, format = pct, title = "Series", steps = false } = options;
    const n = dates.length;
    const ticks = dates.map(Date.parse);
    const start = ticks[0],
      end = ticks.at(-1),
      span = end - start;
    const legend = series
      .map(
        (s) =>
          '<span><i style="border-color:' +
          s.color +
          ";border-top-style:" +
          (s.dash ? "dashed" : "solid") +
          '"></i>' +
          s.label +
          "</span>",
      )
      .join("");
    box.innerHTML =
      '<div class="legend">' +
      legend +
      '</div><svg class="plot" role="img"></svg><div class="charttip" hidden></div>';
    const svg = box.querySelector("svg"),
      tip = box.querySelector(".charttip");
    svg.setAttribute("aria-label", title);
    box.tabIndex = 0;
    box.setAttribute("aria-label", title + ". Use the left and right arrows to inspect dates.");
    const W = svg.clientWidth || 680,
      H = svg.clientHeight || 270;
    svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    const L = price ? Math.min(95, Math.max(52, format(series[0].values[0]).length * 7 + 10)) : 39;
    const R = W - 15,
      T = 12,
      B = H - 29;
    const X = (i) => (span ? L + ((R - L) * (ticks[i] - start)) / span : (R + L) / 2);
    let lo = 0,
      hi = 1;
    if (price) {
      lo = Math.min(...series[0].values);
      hi = Math.max(...series[0].values);
      const pad = (hi - lo) * 0.12 || hi * 0.005;
      lo -= pad;
      hi += pad;
    }
    const Y = (v) => T + ((hi - v) * (B - T)) / (hi - lo);
    const line = (x1, y1, x2, y2, stroke, more = "") =>
      '<line x1="' +
      x1 +
      '" y1="' +
      y1 +
      '" x2="' +
      x2 +
      '" y2="' +
      y2 +
      '" stroke="' +
      stroke +
      '" ' +
      more +
      "/>";
    const label = (x, y, s, anchor) =>
      '<text x="' +
      x +
      '" y="' +
      y +
      '" fill="#536970" text-anchor="' +
      anchor +
      '" font-size="11.5">' +
      s +
      "</text>";
    const gradient = box.id + "-area";
    let shape =
      '<defs><linearGradient id="' +
      gradient +
      '" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#0d9375" stop-opacity=".19"/><stop offset="100%" stop-color="#0d9375" stop-opacity=".015"/></linearGradient></defs>';
    for (let j = 0; j <= 4; j++) {
      const v = lo + (j * (hi - lo)) / 4,
        y = Y(v);
      shape += line(
        L,
        y,
        R,
        y,
        j === 2 && !price ? "#aabcb8" : "#e1e9e7",
        j === 2 && !price ? 'stroke-dasharray="4 4"' : "",
      );
      shape += label(L - 8, y + 4, price ? format(v) : Math.round(v * 100) + "%", "end");
    }
    const formatter = span > 31536000000 ? long : short;
    const intervals = Math.min(n - 1, Math.max(2, Math.min(6, Math.floor((R - L) / 82))));
    for (let j = 0; j <= intervals; j++) {
      const i = intervals ? Math.round(((n - 1) * j) / intervals) : 0;
      shape += label(
        X(i),
        H - 6,
        formatter.format(ticks[i]),
        !j ? "start" : j === intervals ? "end" : "middle",
      );
    }
    const layers = [];
    series.forEach((s, j) => {
      let path = "";
      for (let i = 0; i < n; i++) {
        const x = X(i).toFixed(2),
          y = Y(s.values[i]).toFixed(2);
        path += !i ? "M" + x + "," + y : steps && j === 0 ? "H" + x + "V" + y : "L" + x + "," + y;
      }
      if (!j && options.fill !== false)
        shape +=
          '<path d="' +
          path +
          "L" +
          X(n - 1) +
          "," +
          B +
          "L" +
          X(0) +
          "," +
          B +
          'Z" fill="url(#' +
          gradient +
          ')"/>';
      layers.push(
        '<path d="' +
          path +
          '" stroke="' +
          s.color +
          '" stroke-width="' +
          (j ? 2 : 2.6) +
          '" fill="none" stroke-linejoin="round" stroke-linecap="round" ' +
          (s.dash ? 'stroke-dasharray="5 5"' : "") +
          '/><circle cx="' +
          X(n - 1) +
          '" cy="' +
          Y(s.values[n - 1]) +
          '" r="3.5" fill="' +
          s.color +
          '"/>',
      );
    });
    svg.innerHTML = shape + layers.reverse().join("") + '<g class="cursor"></g>';
    const cursor = svg.querySelector(".cursor");
    let index = n - 1;
    function inspect(i) {
      index = Math.max(0, Math.min(n - 1, i));
      const x = X(index);
      cursor.innerHTML =
        line(x, T, x, B, "#829b94", 'stroke-dasharray="3 4"') +
        series
          .map(
            (s) =>
              '<circle r="4" cx="' +
              x +
              '" cy="' +
              Y(s.values[index]) +
              '" fill="' +
              s.color +
              '" stroke="#fff" stroke-width="1.3"/>',
          )
          .join("");
      tip.innerHTML =
        "<strong>" +
        date.format(ticks[index]) +
        "</strong>" +
        series.map((s) => "<div>" + s.label + " <b>" + format(s.values[index]) + "</b></div>").join("");
      tip.hidden = false;
      tip.style.top = svg.offsetTop + 4 + "px";
      tip.style.left =
        Math.max(0, x + tip.offsetWidth + 16 < W ? x + 10 : x - tip.offsetWidth - 10) + "px";
    }
    function hover(evt) {
      const x = evt.clientX - svg.getBoundingClientRect().left;
      let a = 0,
        b = n - 1;
      while (a < b) {
        const mid = (a + b) >> 1;
        if (X(mid) < x) a = mid + 1;
        else b = mid;
      }
      inspect(a > 0 && x - X(a - 1) < X(a) - x ? a - 1 : a);
    }
    function hide() {
      tip.hidden = true;
      cursor.replaceChildren();
    }
    svg.onpointermove = hover;
    svg.onpointerdown = hover;
    svg.onpointerleave = hide;
    box.onblur = hide;
    box.onkeydown = (e) => {
      if (e.key === "Escape") hide();
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        inspect(index + (e.key === "ArrowRight" ? 1 : -1));
      }
    };
  }
  return { draw, colors };
})();
