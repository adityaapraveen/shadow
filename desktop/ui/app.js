"use strict";

const element = (id) => document.getElementById(id);
const pending = new Map();
let requestId = 0;
let snapshot = { workflows: [], runs: [] };
let activeView = "workflows";
let workflow;
let selection;
let approval;
let busy = false;
let stopping = false;

const states = {
  checking: "Checking", running: "Running", verifying: "Verifying",
  verified: "Verified", failed: "Failed", cancelled: "Stopped", interrupted: "Interrupted",
};

window.shadowReply = (id, response) => {
  const request = pending.get(id);
  if (!request) return;
  pending.delete(id);
  if (response.error) request.reject(new Error(response.error));
  else request.resolve(response.value);
};

function call(op, fields = {}) {
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      window.webkit.messageHandlers.shadow.postMessage(JSON.stringify({ id, op, ...fields }));
    } catch {
      pending.delete(id);
      reject(new Error("The local desktop bridge is unavailable."));
    }
  });
}

function alert(text = "") {
  const label = element("message");
  label.hidden = !text;
  label.textContent = text;
}

function progress(text = "") {
  const label = element("progress");
  label.hidden = !text;
  label.textContent = text;
}

function setBusy(value) {
  busy = value;
  for (const id of ["nav-workflows", "nav-activity", "new-copy", "back", "pick-source",
    "preview", "edit-review", "workflow-name", "destination", "consent"]) {
    element(id).disabled = value;
  }
  element("save").disabled = value || !element("consent").checked;
  element("stop").hidden = !(value && stopping);
  if (value && stopping) element("stop").disabled = false;
  for (const button of element("workflow-list").querySelectorAll("button")) button.disabled = value;
}

function action(fn) {
  return async (event) => {
    event.preventDefault();
    if (busy) return;
    alert();
    setBusy(true);
    try {
      await fn();
    } catch (error) {
      alert(error.message);
    } finally {
      stopping = false;
      setBusy(false);
    }
  };
}

function show(view, heading, description) {
  activeView = view;
  for (const id of ["workflows", "activity", "editor"]) element(id).hidden = id !== view;
  for (const id of ["workflows", "activity"]) {
    if (id === view || (id === "workflows" && view === "editor")) {
      element("nav-" + id).setAttribute("aria-current", "page");
    } else {
      element("nav-" + id).removeAttribute("aria-current");
    }
  }
  element("heading").textContent = heading;
  element("description").textContent = description;
  element("new-copy").hidden = view !== "workflows" || !snapshot.workflows.length;
}

function showWorkflows() {
  show("workflows", "Workflows", "Teach a repeatable task and verify it every time it runs.");
}

function showActivity() {
  show("activity", "Activity", "Review the results of recent runs in this workspace.");
}

function startEditor(item) {
  workflow = item;
  selection = approval = undefined;
  element("copy-form").reset();
  element("consent").checked = false;
  element("review").hidden = true;
  element("copy-form").hidden = false;
  element("label-workflow-name").hidden = !!item;
  element("workflow-name").required = !item;
  element("form-heading").textContent = item ? item.name : "File copy";
  element("form-help").textContent = item
    ? "Select a file in the approved folder and enter a new filename."
    : "Choose one example file. Shadow will learn a reusable copy with two filename inputs.";
  element("preview").textContent = item ? "Run and verify" : "Review workflow →";
  element("scope-path").textContent = item?.folder ?? "Select a source file to set the folder.";
  element("source-file").textContent = "No file selected";
  progress();
  show("editor", item ? "Run workflow" : "Teach a file copy",
    item ? "Supply the filenames for this run." : "Show Shadow what one successful copy should look like.");
  requestAnimationFrame(() => element(item ? "pick-source" : "workflow-name").focus());
}

function suggestCopy(source) {
  const dot = source.lastIndexOf(".");
  return dot > 0 ? source.slice(0, dot) + "-copy" + source.slice(dot) : source + "-copy";
}

function append(parent, tag, text, className) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  parent.append(node);
  return node;
}

function render() {
  const list = element("workflow-list");
  list.replaceChildren();
  list.hidden = !snapshot.workflows.length;
  element("empty-workflows").hidden = !list.hidden;
  element("new-copy").hidden = activeView !== "workflows" || list.hidden;
  for (const item of snapshot.workflows) {
    const card = append(list, "article", "", "workflow-card");
    append(card, "h2", item.name);
    append(card, "p", item.folder);
    const run = append(card, "button", "Run workflow →", "secondary");
    run.setAttribute("aria-label", "Run " + item.name);
    run.addEventListener("click", action(() => startEditor(item)));
  }
  const runs = element("run-list");
  runs.replaceChildren();
  element("empty-activity").hidden = !!snapshot.runs.length;
  for (const run of snapshot.runs) {
    const row = append(runs, "li");
    append(row, "strong", run.name);
    append(row, "span", states[run.status] ?? run.status, "pill " + run.status);
    const date = new Date(run.finishedAt || run.startedAt);
    const time = append(row, "time", date.toLocaleString());
    time.dateTime = date.toISOString();
    if (run.reason) append(row, "p", run.reason);
  }
}

async function refresh() {
  snapshot = await call("list");
  render();
}

element("nav-workflows").addEventListener("click", action(showWorkflows));
element("back-to-workflows").addEventListener("click", action(showWorkflows));
element("nav-activity").addEventListener("click", action(showActivity));
element("first-copy").addEventListener("click", action(() => startEditor()));
element("new-copy").addEventListener("click", action(() => startEditor()));
element("back").addEventListener("click", action(showWorkflows));
element("pick-source").addEventListener("click", action(async () => {
  const next = await call("chooseSource", { folder: workflow?.folder ?? selection?.folder });
  if (!next) return;
  if (workflow && next.folder !== workflow.folder) {
    throw new Error("Choose a file directly inside the approved folder.");
  }
  selection = next;
  element("source-file").textContent = next.source;
  element("scope-path").textContent = next.folder;
  element("destination").value = suggestCopy(next.source);
  progress();
}));

element("copy-form").addEventListener("submit", action(async () => {
  if (!selection) throw new Error("Choose a source file.");
  const files = { source: selection.source, destination: element("destination").value };
  if (workflow) {
    stopping = true;
    setBusy(true);
    progress("Copying and verifying…");
    try {
      const run = await call("run", { workflowId: workflow.id, files });
      progress(run.status === "verified"
        ? "Verified. Shadow created the copy and matched its contents."
        : (states[run.status] ?? run.status) + ". " + run.reason);
      stopping = false;
      element("stop").hidden = true;
      await refresh();
    } catch (error) {
      progress();
      throw error;
    }
    return;
  }
  const checked = await call("preview", { name: element("workflow-name").value, folder: selection.folder, files });
  approval = { ...checked, files };
  element("review-name").textContent = checked.name;
  element("review-source").textContent = checked.folder + "/" + files.source;
  element("review-destination").textContent = checked.folder + "/" + files.destination;
  element("consent").checked = false;
  element("copy-form").hidden = true;
  element("review").hidden = false;
  element("consent").focus();
}));

element("edit-review").addEventListener("click", action(() => {
  approval = undefined;
  element("consent").checked = false;
  element("review").hidden = true;
  element("copy-form").hidden = false;
}));
element("consent").addEventListener("change", (event) => {
  element("save").disabled = busy || !event.target.checked;
});
element("save").addEventListener("click", action(async () => {
  if (!approval || !element("consent").checked) return;
  await call("save", approval);
  approval = undefined;
  await refresh();
  showWorkflows();
}));
element("stop").addEventListener("click", async () => {
  element("stop").disabled = true;
  try {
    if (await call("cancel")) progress("Stopping before publish if possible…");
  } catch (error) {
    alert(error.message);
  }
});

setBusy(true);
refresh().catch((error) => alert(error.message)).finally(() => setBusy(false));
