"""Bundle the static atlas, including all regional details, in one offline HTML file."""
from pathlib import Path
import argparse
import base64
import gzip
import json
import re


def public_files(site):
    """Match offlinePaths() in docs/offline.js. Never bundle unreferenced files."""
    paths = {"assets/terrain.webp"}
    paths.update("data/" + name + ".json" for name in ("catalog", "features", "seats", "arrivals"))
    paths.update("data/" + name + ".geojson" for name in
                 ("provinces", "cities", "islands", "neighbors", "rivers", "lakes"))
    catalog = json.loads((site / "data/catalog.json").read_text(encoding="utf-8"))
    for spot in catalog:
        code = spot["provinceCode"]
        if not re.fullmatch(r"[0-9]{6}", code):
            raise ValueError("Invalid province code")
        paths.add(f"data/regions/{code}.json")
    features = json.loads((site / "data/features.json").read_text(encoding="utf-8"))
    for item in features:
        if not item.get("photo"):
            continue
        pictures = [item["photo"]] + [entry["photo"] for entry in item.get("gallery", [])]
        for image in pictures:
            if not re.fullmatch(r"[a-zA-Z0-9_-]+\.jpg", image):
                raise ValueError("Invalid public photo name")
            paths.add("assets/" + image)
        paths.add("assets/" + item["photo"].replace(".jpg", ".thumb.webp"))
    return sorted(paths)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    site = Path(__file__).resolve().parents[1] / "docs"
    page = (site / "index.html").read_text(encoding="utf-8")

    files = {}
    for path in public_files(site):
        payload = (site / path).read_bytes()
        if path.startswith("data/"):
            payload = gzip.compress(payload, mtime=0)
        files[path] = base64.b64encode(payload).decode()

    def styles(match):
        css = (site / match[1]).read_text(encoding="utf-8")
        return "<style>" + css + "</style>"

    page = re.sub(r'<link rel="stylesheet" href="([a-z0-9-]+\.css)(?:\?v=\d+)?">', styles, page)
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
