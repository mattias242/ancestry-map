"""Put the data, the background map and Leaflet into one HTML file that works offline."""
import html
import json
import re
from pathlib import Path

HERE = Path(__file__).parent


def _script_json(value):
    # '<' never appears raw, so no name in the tree can close the script element.
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")


def render(data, basemap):
    leaflet = HERE / "vendor" / "leaflet"
    css = re.sub(r"url\([^)]*\)", "none", (leaflet / "leaflet.css").read_text(encoding="utf-8"))
    js = (leaflet / "leaflet.js").read_text(encoding="utf-8")
    js = js.replace("//# sourceMappingURL=leaflet.js.map", "").replace("</script", "<\\/script")
    parts = {"/*LCSS*/": css, "/*LJS*/": js, "/*BASE*/": _script_json(basemap),
             "/*DATA*/": _script_json(data), "<!--TITLE-->": html.escape(data["m"]["title"])}
    template = (HERE / "template.html").read_text(encoding="utf-8")
    # One pass, so a marker inside the inserted text is left alone.
    return re.sub("|".join(map(re.escape, parts)), lambda m: parts[m[0]], template)
