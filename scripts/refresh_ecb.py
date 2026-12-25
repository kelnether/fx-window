"""Refresh the offline ECB archive from the publisher or a local download."""
import argparse
import csv
import datetime as dt
import io
import json
import math
import os
from pathlib import Path
import re
import tempfile
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-hist.zip"
LIMIT = 12_000_000
CODES = set("USD JPY CZK DKK GBP HUF PLN RON SEK CHF ISK NOK TRY AUD BRL CAD CNY HKD IDR ILS INR KRW MXN MYR NZD PHP SGD THB ZAR".split())


def validate(archive):
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        info = z.getinfo("eurofxref-hist.csv")
        if info.file_size > LIMIT:
            raise ValueError("Unexpectedly large CSV")
        raw = z.read(info).decode("ascii")
    # Keep the entire source CSV unchanged, including retired series and blanks.
    rows = csv.reader(io.StringIO(raw))
    header = next(rows)
    if header[0] != "Date" or not CODES.issubset(header) or len(set(header)) != len(header):
        raise ValueError("Unrecognized ECB columns")
    if not all(re.fullmatch("[A-Z]{3}", c) for c in header[1:] if c):
        raise ValueError("Invalid currency code")
    dates = []
    for row in rows:
        date = dt.date.fromisoformat(row[0])
        if len(row) != len(header) or (dates and date >= dates[-1]):
            raise ValueError(f"Invalid row at {date}")
        for code, val in zip(header[1:], row[1:]):
            if val not in ("", "N/A"):
                rate = float(val)
                if not math.isfinite(rate) or rate <= 0:
                    raise ValueError(f"Invalid {code} quote at {date}")
            elif not dates and code in CODES:
                raise ValueError(f"Check discontinued currency {code} before refreshing")
        dates.append(date)
    if len(dates) < 2000:
        raise ValueError("Expected the full historical archive")
    return raw, dates


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--archive", type=Path, help="Local eurofxref-hist.zip (no network)")
    args = p.parse_args()
    if args.archive:
        payload = args.archive.read_bytes()
    else:
        with urllib.request.urlopen(URL, timeout=40) as reply:
            payload = reply.read(LIMIT + 1)
    if len(payload) > LIMIT:
        raise ValueError("Archive too large")
    raw, dates = validate(payload)
    output = ROOT / "data" / "ecb.js"
    text = ("// Source: ECB statistics. Unmodified eurofxref-hist.csv. See data/README.md.\n"
            "globalThis.ECB_CSV = " + json.dumps(raw).replace("<", "\\u003c") + ";\n")
    with tempfile.NamedTemporaryFile(mode="w", dir=output.parent, delete=False, encoding="ascii") as tmp:
        tmp.write(text)
    os.chmod(tmp.name, 0o644)
    os.replace(tmp.name, output)
    print(f"Saved {len(dates):,} reference dates from {dates[-1]} through {dates[0]}.")


if __name__ == "__main__":
    main()
