"""Bundle the static atlas, including all regional details, in one offline HTML file."""
from pathlib import Path
import argparse
import base64
import gzip
import json
import re


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    site = Path(__file__).resolve().parents[1] / "docs"
    page = (site / "index.html").read_text(encoding="utf-8")

    files = {}
    for folder in ("data", "assets"):
        for path in sorted((site / folder).rglob("*")):
            if path.suffix not in {".json", ".geojson", ".webp", ".jpg"}:
                continue
            payload = path.read_bytes()
            if folder == "data":
                payload = gzip.compress(payload, mtime=0)
            files[path.relative_to(site).as_posix()] = base64.b64encode(payload).decode()

    css = (site / "style.css").read_text(encoding="utf-8")
    page = re.sub(r'<link rel="stylesheet" href="style\.css(?:\?v=\d+)?">',
                  lambda _: "<style>" + css + "</style>", page)
    loader = (site / "standalone.js").read_text(encoding="utf-8")
    bundle = '<script type="application/json" id="atlas-files">' + json.dumps(files) + "</script>"
    page = page.replace("<script src=", bundle + "<script>" + loader + "</script><script src=", 1)

    def inline(match):
        if match[1] == "offline.js":
            return ""
        source = (site / match[1]).read_text(encoding="utf-8")
        return "<script>" + source.replace("</script", "<\\/script") + "</script>"

    page = re.sub(r'<script src="([a-z0-9-]+\.js)(?:\?v=\d+)?"></script>', inline, page)
    args.output.write_text(page, encoding="utf-8")


if __name__ == "__main__":
    main()
