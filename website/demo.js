"use strict";
// This public sandbox can only change the two controls in the demo.
const switches = [...document.querySelectorAll("#settings input")];
const button = document.getElementById("try-run");
const reset = document.getElementById("reset-demo");
const statusLabel = document.getElementById("demo-status");
const [what, how] = document.querySelectorAll("#recap p");
const steps = [];
let mode = "ready";

function setMode(next, label) {
  mode = next;
  button.textContent = label;
  button.disabled = mode === "playing";
  reset.hidden = mode === "ready" || mode === "playing";
  statusLabel.hidden = !reset.hidden;
  button.closest(".demo").classList.toggle("running",mode === "recording" || mode === "playing");
  for (const input of switches) input.disabled = mode !== "recording";
}

for (const input of switches) {
  input.addEventListener("change", () => {
    if (mode !== "recording") return;
    steps.push({input, value:input.checked});
    what.textContent = "Captured " + steps.length + (steps.length === 1 ? " change." : " changes.");
    if (steps.length === 32) stopDemo();
  });
}

function stopDemo() {
  if (!steps.length) {
    what.textContent = "Nothing changed. Try recording a switch.";
    setMode("ready","Start recording");
    return;
  }
  const labels = [...new Set(steps.map(step => step.input.parentElement.textContent))];
  what.textContent = "You changed " + labels.join(" and ") + ".";
  how.textContent = "I’ll repeat " + steps.length + (steps.length === 1 ? " change." : " changes in order.");
  setMode("review","Replay");
}

button.addEventListener("click", async () => {
  if (mode === "ready") {
    setMode("recording","Stop recording");
    what.textContent = "Change either switch, then stop recording.";
    how.textContent = "";
    switches[0].focus();
  } else if (mode === "recording") {
    stopDemo();
  } else if (mode === "review") {
    setMode("playing","Replaying…");
    for (const input of switches) input.checked = false;
    for (const step of steps) {
      await new Promise(resolve => setTimeout(resolve,matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420));
      step.input.checked = step.value;
    }
    how.textContent = "Replayed " + (steps.length === 1 ? "one change." : "all " + steps.length + " changes.");
    setMode("review","Replay again");
  }
});
reset.addEventListener("click", () => {
  steps.length = 0;
  for (const input of switches) input.checked = false;
  what.textContent = "Start a fresh demonstration.";
  how.textContent = "";
  setMode("ready","Start recording");
});
