"use strict";
const lines = document.querySelector("svg g");
for (let i = 0; i < 26; i++) {
  const path = document.createElementNS(lines.namespaceURI, "path");
  const y = 82 + i * 5;
  path.setAttribute("d", 'M -10 '+y+' C 155 '+(y+120)+' 210 '+(y-148+i*6)+' 355 '+y+
    ' S '+(555-i*3)+' '+(y-100)+' 740 '+(y-32));
  path.setAttribute("opacity", 1 - i / 34);
  lines.append(path);
}
let previews = 0;
document.querySelector("button").addEventListener("click", () => {
  previews++;
  document.querySelector("#count").textContent = previews === 1 ? "1 preview" : previews + " previews";
  document.querySelector("output").textContent = document.querySelector("#title").value.trim() || "Untitled drawing";
});
