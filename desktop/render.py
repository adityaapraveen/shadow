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
if mode == "website":
    demo = (template / "demo.html").read_text()
else:
    demo = """
  <div class="demo" id="timeline">
    <div class="demo-top"><b id="watch-heading">Your demonstration</b></div>
    <div id="watch-summary" aria-live="polite" hidden><p></p><p></p></div>
    <ol id="watch-steps"></ol>
    <div id="batch" hidden>
      <label class="ai-option"><input type="checkbox" id="repeat"> Run for multiple rows</label>
      <div id="batch-input" hidden>
        <p id="columns"></p>
        <textarea id="rows" rows="4" aria-label="Rows for replay" autocomplete="off" spellcheck="false" placeholder="Paste spreadsheet rows without a header"></textarea>
        <p id="row-count" role="status"></p>
        <label class="ai-option"><input type="checkbox" id="allow-repeat"> Repeat the listed actions for every row</label>
      </div>
    </div>
    <p id="watch-status" role="status"></p>
  </div>"""
    hero = hero.replace("Teach Shadow a desktop task. Run it locally and verify the result every time.",
                        "Start recording, work across open apps, then stop to review and replay the changes.")
hero = hero.replace("<!-- demonstration -->", demo)
Path(output).write_text(before + hero + after)
