"""Assemble the shared interactive hero without injecting scripts at runtime."""
from pathlib import Path
import sys

here = Path(__file__).resolve().parent
mode, output = sys.argv[1:]
template = here / "ui" if mode == "desktop" else here.parent / "website"
html = (template / "index.html").read_text()
before, rest = html.split("<!-- hero -->")
action, after = rest.split("<!-- end-hero -->")
hero = (here / "hero.html").read_text().replace("<!-- primary-action -->", action.strip())
Path(output).write_text(before + hero + after)
