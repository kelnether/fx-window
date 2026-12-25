"""Make a portable, self-contained HTML edition with the local rate archive."""
import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def bundle():
    page = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "src/style.css").read_text(encoding="utf-8")
    page = page.replace('<link rel="stylesheet" href="src/style.css">', f'<style>{css}</style>')
    for path in ["data/ecb.js", "src/data.js", "src/engine.js", "src/charts.js", "src/app.js"]:
        src = (ROOT / path).read_text(encoding="utf-8")
        tag = f'<script src="{path}"></script>'
        if tag not in page or "</script" in src.lower():
            raise ValueError(f"Cannot inline {path}")
        page = page.replace(tag, f"<script>\n{src}\n</script>")
    if '<script src=' in page or 'rel="stylesheet"' in page:
        raise ValueError("Unbundled local assets")
    return page


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", nargs="?", type=Path, default=ROOT / "dist/FX-Window.html")
    output = parser.parse_args().destination
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(bundle(), encoding="utf-8")
    print(f"Built {output.name}")
