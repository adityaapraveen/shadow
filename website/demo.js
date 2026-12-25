"use strict";
// This public sandbox can only change the controls in the demo.
const switches = [...document.querySelectorAll("#settings input[type=checkbox]")];
const title = document.getElementById("draft-title");
const preview = document.getElementById("preview-title");
const output = document.getElementById("preview-result");

function showPreview() {
  output.hidden = false;
  output.textContent = title.value.trim() || "Untitled drawing";
}

function capture(step) {
  if (mode !== "recording") return;
  steps.push(step);
  what.textContent = "Captured " + steps.length + (steps.length === 1 ? " action." : " actions.");
  if (steps.length === 32) stopDemo();
}
title.addEventListener("input", () => {
  if (steps.at(-1)?.input !== title) capture({input:title});
});
preview.addEventListener("click", () => {
  showPreview();
  capture({input:preview});
});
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
  const needsTitle = mode === "review" && steps.some(step => step.input === title);
  title.disabled = mode !== "recording" && !needsTitle;
  title.placeholder = needsTitle ? "New title for replay" : "Drawing title";
  preview.disabled = mode !== "recording";
  for (const input of switches) input.disabled = mode !== "recording";
}

for (const input of switches) {
  input.addEventListener("change", () => {
    capture({input,value:input.checked});
  });
}

function stopDemo() {
  if (!steps.length) {
    what.textContent = "Nothing changed. Try typing a title.";
    setMode("ready","Start recording");
    return;
  }
  const labels = [...new Set(steps.map(({input}) => input === title ? "the drawing title" :
    input === preview ? "the preview" : input.parentElement.textContent))];
  title.value = output.textContent = "";
  output.hidden = true;
  what.textContent = "You changed " + labels.join(" and ") + ".";
  how.textContent = "I’ll repeat " + steps.length + (steps.length === 1 ? " change." : " changes in order.");
  if (steps.some(step => step.input === title)) how.textContent = "Enter a fresh title to replay the same steps.";
  setMode("review","Replay");
}

button.addEventListener("click", async () => {
  if (mode === "ready") {
    setMode("recording","Stop recording");
    what.textContent = "Type a title, press Preview or change a switch.";
    how.textContent = "";
    title.focus();
  } else if (mode === "recording") {
    stopDemo();
  } else if (mode === "review") {
    const replacement = title.value;
    if (steps.some(step => step.input === title) && !replacement.trim()) {
      how.textContent = "Enter a new title first.";
      title.focus();
      return;
    }
    setMode("playing","Replaying…");
    title.value = output.textContent = "";
    output.hidden = true;
    for (const input of switches) input.checked = false;
    for (const step of steps) {
      await new Promise(resolve => setTimeout(resolve,matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 420));
      if (step.input === title) title.value = replacement;
      else if (step.input === preview) showPreview();
      else step.input.checked = step.value;
    }
    how.textContent = "Replayed " + (steps.length === 1 ? "one change." : "all " + steps.length + " changes.");
    setMode("review","Replay again");
  }
});
reset.addEventListener("click", () => {
  steps.length = 0;
  title.value = output.textContent = "";
  output.hidden = true;
  for (const input of switches) input.checked = false;
  what.textContent = "Start a fresh demonstration.";
  how.textContent = "";
  setMode("ready","Start recording");
});
