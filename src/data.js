/* Market panels use one common numeraire. Rates are quote units per base unit. */
"use strict";
const FXData = (() => {
  const names = {
    AUD: "Australian dollar",
    BRL: "Brazilian real",
    CAD: "Canadian dollar",
    CHF: "Swiss franc",
    CNY: "Chinese yuan",
    CZK: "Czech koruna",
    DKK: "Danish krone",
    EUR: "Euro",
    GBP: "Pound sterling",
    HKD: "Hong Kong dollar",
    HUF: "Hungarian forint",
    IDR: "Indonesian rupiah",
    ILS: "Israeli new shekel",
    INR: "Indian rupee",
    ISK: "Icelandic krona",
    JPY: "Japanese yen",
    KRW: "South Korean won",
    MXN: "Mexican peso",
    MYR: "Malaysian ringgit",
    NOK: "Norwegian krone",
    NZD: "New Zealand dollar",
    PHP: "Philippine peso",
    PLN: "Polish zloty",
    RON: "Romanian leu",
    SEK: "Swedish krona",
    SGD: "Singapore dollar",
    THB: "Thai baht",
    TRY: "Turkish lira",
    USD: "US dollar",
    ZAR: "South African rand",
  };
  const day = 86400000;
  function validDate(s) {
    if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const dt = new Date(s + "T00:00:00Z");
    return (
      Number.isFinite(+dt) &&
      dt.toISOString().slice(0, 10) === s &&
      s >= "1900-01-01" &&
      s < "9900-01-01"
    );
  }
  function code(value) {
    if (typeof value !== "string" || !/^[A-Z]{3}$/.test(value))
      throw Error("Use a three-letter currency code such as USD.");
    return value;
  }
  function usable(rows) {
    if (rows.length < 64) throw Error("At least 64 daily observations are required.");
    if (rows.length > 30000) throw Error("Keep the file under 30,000 observations.");
    let previous;
    for (const [date, price] of rows) {
      if (!validDate(date) || !Number.isFinite(price) || price < 1e-10 || price > 1e10)
        throw Error("Invalid date or rate. Use positive decimal rates and ISO dates.");
      if (previous && date <= previous) throw Error("Dates must be unique. Check " + date + ".");
      if (previous && (Date.parse(date) - Date.parse(previous)) / day > 14)
        throw Error(
          "Data gap longer than two weeks before " + date + ". Use a continuous daily series.",
        );
      previous = date;
    }
    if ((Date.parse(rows.at(-1)[0]) - Date.parse(rows[0][0])) / day / (rows.length - 1) > 2.2)
      throw Error("Expected daily rates. Weekly or monthly observations would distort volatility.");
    return rows;
  }
  function fromPair(base, quote, rows) {
    code(base);
    code(quote);
    if (base === quote) throw Error("Select different currencies.");
    if (!Array.isArray(rows) || rows.some((r) => !Array.isArray(r) || r.length !== 2))
      throw Error("Invalid price rows.");
    usable(rows);
    return {
      source: "Local series",
      codes: [base, quote],
      pair(a, b) {
        if (a === base && b === quote) return rows;
        if (a === quote && b === base) return rows.map(([d, r]) => [d, 1 / r]);
        throw Error("This file contains a different pair.");
      },
    };
  }
  function ecb(raw) {
    const lines = raw.trim().split(/\r?\n/);
    const header = lines.shift().split(",");
    const codes = Object.keys(names);
    const fields = Object.fromEntries(codes.map((k) => [k, header.indexOf(k)]));
    const data = lines.map((line) => line.split(",")).reverse();
    return {
      source: "ECB",
      codes,
      pair(a, b) {
        if (a === b || !codes.includes(a) || !codes.includes(b))
          throw Error("Select two different supported currencies.");
        const rows = [];
        for (const row of data) {
          const x = a === "EUR" ? 1 : Number(row[fields[a]]);
          const y = b === "EUR" ? 1 : Number(row[fields[b]]);
          if (!(x > 0 && y > 0)) continue;
          // Never bridge a suspended series. Retain only the most recent continuous segment.
          if (rows.length && Date.parse(row[0]) - Date.parse(rows.at(-1)[0]) > 14 * day) rows.length = 0;
          rows.push([row[0], y / x]);
        }
        return usable(rows);
      },
    };
  }
  function csv(text, base, quote) {
    const lines = text
      .replace(/^\uFEFF/, "")
      .trim()
      .split(/\r?\n/);
    const parts = (s) =>
      s.split(",").map((x) =>
        x
          .trim()
          .replace(/^"(.*)"$/, "$1")
          .trim(),
      );
    const head = parts(lines.shift()).map((x) => x.toLowerCase());
    const di = head.indexOf("date"),
      ci = head.findIndex((k) => ["close", "rate"].includes(k));
    if (di < 0 || ci < 0 || head.length !== 2)
      throw Error("Expected exactly two columns, date and close (or rate).");
    const rows = [];
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue;
      const r = parts(line);
      if (
        r.length !== 2 ||
        !validDate(r[di]) ||
        !/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(r[ci]) ||
        !(Number(r[ci]) > 0)
      )
        throw Error(
          "Check line " + (i + 2) + ". Use YYYY-MM-DD and a positive rate with a decimal point.",
        );
      rows.push([r[di], Number(r[ci])]);
    }
    rows.sort((a, b) => a[0].localeCompare(b[0]));
    if (rows.some(([date]) => [0, 6].includes(new Date(date).getUTCDay())))
      throw Error("Remove weekend rows. The model expects one quote per market weekday.");
    return fromPair(base, quote, rows);
  }
  return { names, ecb, csv, fromPair, validDate, usable, code };
})();
if (typeof module !== "undefined") module.exports = FXData;
