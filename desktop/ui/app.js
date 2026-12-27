"use strict";

const element = (id) => document.getElementById(id);
const pending = new Map();
let requestId = 0;
let snapshot = { workflows: [], runs: [] };
let activeView = "workflows";
let workflow;
let selection;
let chosenDestination;
let approval;
let sample;
let busy = false;
let watchState = { recording: false, running: false, steps: [] };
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
  const payload = JSON.stringify({id, op, ...fields});
  if (payload.length > 131072) return Promise.reject(new Error("Use fewer rows. The input exceeds the desktop message limit."));
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    try {
      window.webkit.messageHandlers.shadow.postMessage(payload);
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
  element("watch").disabled = value || !!watchState.pairing;
  element("discard").disabled = value;
  value = value || watchState.recording || watchState.running;
  for (const id of ["first-media", "reveal", "nav-media", "media-next", "media-reset", "sample", "first-copy", "nav-workflows", "nav-activity", "new-copy", "back", "pick-source",
    "preview", "edit-review", "workflow-name", "destination", "consent", "pick-destination", "use-source-folder"]) {
    element(id).disabled = value;
  }
  element("save").disabled = value || !element("consent").checked;
  element("stop").hidden = !(value && stopping);
  if (value && stopping) element("stop").disabled = false;
  for (const button of document.querySelectorAll(".workflow-list button")) button.disabled = value;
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
  for (const id of ["workflows", "media", "activity", "editor"]) element(id).hidden = id !== view;
  for (const id of ["workflows", "media", "activity"]) {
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

function startEditor(item, example) {
  workflow = item;
  selection = chosenDestination = approval = undefined;
  element("copy-form").reset();
  element("reveal-choice").hidden = !item;
  element("consent").checked = false;
  element("review").hidden = true;
  element("copy-form").hidden = false;
  element("label-workflow-name").hidden = !!item;
  element("workflow-name").required = !item;
  element("form-heading").textContent = item ? item.name : "File copy";
  element("form-help").textContent = item
    ? "Choose a file from the approved source folder and name the copy."
    : "Choose an example file and where its copy should go.";
  element("preview").textContent = item ? "Run and verify" : "Review workflow →";
  element("destination-choice").hidden = !!item;
  selection = example;
  showScope();
  element("source-file").textContent = example?.source ?? "No file selected";
  element("destination").value = example?.destination ?? suggestedFilename();
  if (item && example) {
    element("form-help").textContent = "Workflow saved. Run this copy now or go back to run it later.";
  }
  progress();
  show("editor", item ? "Run workflow" : "Teach a file copy",
    item ? "Supply the filenames for this run." : "Show Shadow what one successful copy should look like.");
  requestAnimationFrame(() => element(item ? (example ? "preview" : "pick-source") : "workflow-name").focus());
}

function destinationPath() {
  return workflow?.destinationFolder ?? chosenDestination ?? selection?.folder;
}

function showScope() {
  element("scope-source").textContent = workflow?.folder ?? selection?.folder ?? "Choose a source file";
  element("scope-destination").textContent = destinationPath() ?? "Same as source folder";
  element("destination-folder").textContent = chosenDestination ?? "Same as source folder";
  element("use-source-folder").hidden = !chosenDestination;
}

function suggestedFilename() {
  if (!selection) return "";
  const { source, folder } = selection;
  if (destinationPath() !== folder) return source;
  const dot = source.lastIndexOf(".");
  return dot > 0 ? source.slice(0, dot) + "-copy" + source.slice(dot) : source + "-copy";
}

function changeDestination(folder) {
  const filename = element("destination");
  const useSuggestion = !filename.value || filename.value === suggestedFilename();
  chosenDestination = folder;
  if (useSuggestion) filename.value = suggestedFilename();
  showScope();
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
    if (item.folder === item.destinationFolder) {
      append(card, "p", item.folder);
    } else {
      append(card, "p", "From " + item.folder);
      append(card, "p", "To " + item.destinationFolder);
    }
    const run = append(card, "button", "Run workflow →", "secondary");
    run.setAttribute("aria-label", "Run " + item.name);
    run.addEventListener("click", action(() => startEditor(item)));
  }
  renderMedia();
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
element("sample").addEventListener("click", action(async () => {
  sample ??= await call("sample");
  element("sample").firstElementChild.textContent = "Use sample report";
  startEditor(undefined, sample);
  element("workflow-name").value = "Back up weekly report";
}));
element("destination").addEventListener("input", () => {
  progress();
  alert();
});
element("first-media").addEventListener("click", () => element("nav-media").click());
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
  showScope();
  element("destination").value = suggestedFilename();
  progress();
}));

element("pick-destination").addEventListener("click", action(async () => {
  const folder = await call("chooseDestination", { folder: destinationPath() });
  if (folder) changeDestination(folder);
}));
element("use-source-folder").addEventListener("click", action(() => changeDestination(undefined)));

element("copy-form").addEventListener("submit", action(async () => {
  if (!selection) throw new Error("Choose a source file.");
  const files = { source: selection.source, destination: element("destination").value };
  if (workflow) {
    stopping = true;
    setBusy(true);
    progress("Copying and verifying…");
    try {
      const reveal = element("reveal").checked;
      element("reveal").checked = false;
      const run = await call("run", { workflowId: workflow.id, files, reveal });
      progress(run.status === "verified"
        ? "Verified. Shadow created the copy and matched its contents. " + run.reason
        : (states[run.status] ?? run.status) + ". " + run.reason);
      stopping = false;
      element("stop").hidden = true;
    } catch (error) {
      progress();
      throw error;
    }
    await refresh();
    return;
  }
  const checked = await call("preview", {
    name: element("workflow-name").value, folder: selection.folder, destinationFolder: destinationPath(), files,
  });
  approval = { ...checked, files };
  element("review-name").textContent = checked.name;
  element("review-source").textContent = checked.folder + "/" + files.source;
  element("review-destination").textContent = checked.destinationFolder + "/" + files.destination;
  element("consent").checked = false;
  element("copy-form").hidden = true;
  element("review").hidden = false;
  requestAnimationFrame(() => element("consent").focus());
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
  const saved = await call("save", approval);
  const example = { folder: saved.folder, ...approval.files };
  // Leave the consent screen as soon as save commits, even if refreshing fails.
  snapshot.workflows.unshift(saved);
  render();
  startEditor(saved, example);
}));
element("stop").addEventListener("click", async () => {
  element("stop").disabled = true;
  try {
    if (await call("cancel")) progress("Stopping before publish if possible…");
  } catch (error) {
    alert(error.message);
  }
});

let baseline;
let observed;

function resetMedia() {
  baseline = observed = undefined;
  element("media-step").textContent = "Teach a playback change";
  element("media-help").textContent = "Open one VLC window and start a track. Shadow reads playback status only when you ask. Track titles and filenames stay private.";
  element("media-next").textContent = "Read current state";
  element("media-reset").hidden = true;
  element("media-result").textContent = "";
  renderMedia();
}

function renderMedia() {
  const list = element("media-list");
  list.replaceChildren();
  element("media-empty").hidden = !!snapshot.media?.length;
  for (const target of snapshot.media ?? []) {
    const card = append(list, "article", "", "workflow-card");
    const name = target === "Playing" ? "Play VLC" : "Pause VLC";
    append(card, "h2", name);
    append(card, "p", "Current track in the primary VLC player");
    if (baseline) continue;
    const run = append(card, "button", "Run and verify", "primary");
    run.setAttribute("aria-label", "Run " + name);
    run.addEventListener("click", action(async () => {
      const label = element("media-result");
      label.textContent = "";
      const result = await call("mediaRun", { target });
      label.textContent = name + " · " + states[result.status] + ". " + result.reason;
      await refresh();
    }));
    const forget = append(card, "button", "Revoke approval", "inline-action");
    forget.setAttribute("aria-label", "Revoke approval for " + name);
    forget.addEventListener("click", action(async () => {
      await call("mediaForget", { target });
      element("media-result").textContent = name + " approval removed.";
      await refresh();
    }));
  }
}

element("nav-media").addEventListener("click", action(() => {
  show("media", "VLC playback", "Teach Shadow to play or pause a track in the primary VLC player.");
  resetMedia();
}));
element("media-reset").addEventListener("click", action(resetMedia));
element("media-next").addEventListener("click", action(async () => {
  const help = element("media-help");
  const step = element("media-step");
  const next = element("media-next");
  if (observed) {
    await call("mediaSave", observed);
    resetMedia();
    await refresh();
    element("media-result").textContent = "Saved. Reverse the change in VLC, then run the workflow to test it.";
  } else if (baseline) {
    const current = await call("mediaObserve");
    if (current.owner !== baseline.owner) {
      resetMedia();
      throw new Error("VLC restarted. Begin again.");
    }
    if (current.target === baseline.target) throw new Error("No change yet. Toggle playback in VLC and check again.");
    observed = current;
    step.textContent = baseline.target + " → " + current.target;
    help.textContent = "Allow Shadow to " + (current.target === "Playing" ? "play" : "pause") +
      " the current track in the primary VLC player whenever you run this workflow, including after a restart.";
    next.textContent = "Approve and save";
  } else {
    baseline = await call("mediaObserve");
    element("media-result").textContent = "";
    step.textContent = "VLC is " + baseline.target.toLowerCase();
    help.textContent = (baseline.target === "Playing" ? "Pause" : "Resume") +
      " the track in VLC. Then return here to compare playback states.";
    next.textContent = "Check for change";
    element("media-reset").hidden = false;
    renderMedia();
  }
}));

function summarize(steps, skipped) {
  const apps = [...new Set(steps.map(step => step.app))];
  const scope = apps.length < 3 ? apps.join(" and ") : apps.length + " apps";
  if (steps.some(step => step.web)) {
    const route = steps.filter((step,i) => !i || step.app !== steps[i-1].app).map(step => step.app);
    return ["You worked with " + steps.slice(0,3).map(step => step.label).join(", ") + (steps.length > 3 ? " and more." : "."),
      "Replay " + steps.length + " steps in order · " + route.join(" → ") + ". Check button results."];
  }
  const names = steps.slice(0, 2).map(step => step.label);
  if (steps.some(step => step.kind && step.kind !== "toggle")) {
    const labels = names.join(" and ") + (steps.length > 2 ? " and other controls" : "");
    return ["You worked with " + labels + " in " + scope + ".",
      "Review edits and confirm which focused buttons to press."];
  }
  const first = steps[0];
  const same = steps.every(step => step.checked === first.checked);
  const verb = same ? (first.checked ? "enabled " : "disabled ") : "adjusted ";
  const rest = steps.length - names.length;
  const items = rest ? names.join(", ") + " and " + rest + " more" : names.join(" and ");
  const what = "You " + verb + items + " in " + scope + ".";
  const how = skipped ? "I can only repeat the listed changes. Some controls were skipped." :
    steps.length === 1 ? "I’ll check the control and turn it " + (first.checked ? "on" : "off") + " if needed." :
    "I’ll apply these " + steps.length + " changes in order and verify each one.";
  return [what, how];
}

let explanationId = 0;
let taskGoal = "";
async function explainRecording() {
  const id = ++explanationId;
  const title = element("watch-heading");
  title.textContent = "Interpreting locally…";
  const goal = await call("explain").catch(() => null);
  if (id !== explanationId || watchState.running || watchState.recording) return;
  if (goal) {
    taskGoal = goal;
    element("watch-summary").firstElementChild.textContent = "Likely goal · " + goal;
  }
  title.textContent = goal ? "Local AI estimate · check the steps" : "No AI estimate · showing observed steps";
}

// Spreadsheet columns correspond to independent inputs. Reused fields take
// their value from an earlier column in the same row, never from another row.
function batchRows() {
  const fields = [...document.querySelectorAll("[data-fill]")];
  const columns = fields.filter(field => !field.dataset.source);
  element("columns").textContent = "Paste columns in order · " + columns.map(field => {
    const step = watchState.steps[field.dataset.fill];
    return "#" + (Number(field.dataset.fill)+1) + " " + step.app + " / " + step.label;
  }).join(" → ");
  const lines = element("rows").value.replace(/\r\n?/g,"\n").replace(/\n$/, "").split("\n");
  const limit = Math.min(100, Math.floor(1000/watchState.steps.length));
  if (lines.length < 2 || lines.length > limit) throw new Error("Use 2–" + limit + " rows, separated by new lines.");
  return lines.map((line,i) => {
    const cells = line.split("\t");
    if (cells.length !== columns.length || cells.some(cell=>!cell.trim() || cell.length > 512 || /[\p{C}]/u.test(cell))) {
      throw new Error("Row " + (i+1) + " needs " + columns.length + " nonempty tab-separated values, up to 512 characters each.");
    }
    const row = {};
    let column = 0;
    for (const field of fields) {
      row[field.dataset.fill] = field.dataset.source ? row[field.dataset.source] : cells[column++];
    }
    return row;
  });
}

function reviewBatch() {
  const repeat = element("repeat").checked;
  element("allow-repeat").checked = false;
  element("batch-input").hidden = !repeat;
  for (const input of document.querySelectorAll("[data-fill]")) input.hidden = repeat;
  element("watch").textContent = "Approve and replay";
  if (!repeat) return;
  try {
    const count = batchRows().length;
    const presses = watchState.steps.filter(s=>s.kind==="press").length + document.querySelectorAll("[data-click]:checked").length;
    element("row-count").textContent = count + " rows · " + (count * presses) + " button presses. Stops on the first failed check.";
    element("watch").textContent = "Approve " + count + " rows";
  } catch (error) {
    element("row-count").textContent = error.message;
  }
}
element("repeat").addEventListener("change",reviewBatch);
element("rows").addEventListener("input",reviewBatch);
element("watch-steps").addEventListener("change",reviewBatch);

window.recordingChanged = (state) => {
  const stopped = watchState.recording && !state.recording && state.steps.length;
  if (!state.steps.length || state.recording || state.running) {
    explanationId++;
    taskGoal = "";
  }
  element("local-ai").disabled = state.recording || state.running || !!state.steps.length;
  element("chrome-tab").disabled = element("local-ai").disabled;
  element("web-page").disabled = element("local-ai").disabled;
  element("pair-help").hidden = !state.pairCode;
  element("pair-code").value = state.pairCode || "";
  element("save-task").hidden = hideSaveTask(state);
  element("saved-tasks").hidden = !!(state.steps.length || state.recording || state.running || !element("task-list").childElementCount);
  if (element("save-task").hidden) {
    element("task-name").value = "";
    element("store-task").disabled = false;
    element("store-task").textContent = "Save task";
  }
  watchState = state;
  const {recording, running, steps, result, skipped} = state;
  element("batch").hidden = !!state.pairing || recording || running || !steps.some(s=>s.kind==="fill");
  element("batch-input").hidden = true;
  element("repeat").checked = element("allow-repeat").checked = false;
  element("rows").value = "";
  const watch = element("watch");
  watch.textContent = recording ? "■ Stop recording" : running ? "■ Stop replay" :
    steps.length ? "Approve and replay" : "● Start recording";
  watch.classList.toggle("recording", recording || running);
  element("discard").hidden = running || (!recording && !steps.length);
  element("watch-heading").textContent = recording ? "Recording · " + steps.length + " captured" :
    steps.length ? "Review · " + steps.length + " captured" : "Your demonstration";
  if (running && state.total > 1) element("watch-heading").textContent = "Row " + (state.completed+1) + " of " + state.total;
  const summary = element("watch-summary");
  summary.hidden = recording || !steps.length;
  if (!summary.hidden) {
    const [what, how] = summarize(steps, skipped);
    summary.firstElementChild.textContent = taskGoal ? "Likely goal · " + taskGoal : what;
    summary.lastElementChild.textContent = how;
  } else {
    summary.firstElementChild.textContent = summary.lastElementChild.textContent = "";
  }
  const list = element("watch-steps");
  list.replaceChildren();
  for (const [index, step] of steps.entries()) {
    const row = append(list, "li");
    append(row, "small", step.app);
    if (step.kind === "press") {
      append(row, "strong", "Click · " + step.label);
    } else if (step.kind === "candidate") {
      append(row, "strong", "Button focused · " + step.label);
      if (!state.pairing && !recording && !running) {
        const label = append(row, "label");
        const box = append(label, "input");
        box.type = "checkbox";
        box.dataset.click = index;
        label.append(" Press on replay");
      }
    } else if (step.kind === "fill") {
      append(row, "strong", "Replace text · " + step.label);
      if (!state.pairing && !recording && !running) {
        const earlier = steps.slice(0,index).map((item,i) => ({item,i})).filter(({item}) => item.kind === "fill");
        const field = append(row, "input");
        if (earlier.length) {
          const source = append(row, "select");
          source.setAttribute("aria-label", "Text source for " + step.app + " · " + step.label);
          source.autocomplete = "off";
          append(source, "option", "Enter separate text").value = "";
          for (const {item,i} of earlier) {
            append(source, "option", "Reuse #" + (i+1) + " · " + item.app + " · " + item.label).value = i;
          }
          source.addEventListener("change", () => {
            field.value = "";
            field.disabled = source.value !== "";
            field.dataset.source = source.value;
            field.placeholder = field.disabled ? "Using text from step " + (Number(source.value)+1) : "Text for this run";
          });
        }
        field.type = "text";
        field.dataset.fill = index;
        field.maxLength = 512;
        field.autocomplete = "off";
        field.spellcheck = false;
        field.placeholder = "Text for this run";
        field.setAttribute("aria-label", "Text for " + step.label);
      }
    } else {
      append(row, "strong", (step.checked ? "Turn on " : "Turn off ") + step.label);
    }
  }
  if (recording) list.scrollTop = list.scrollHeight;
  const hint = recording && element("chrome-tab").checked ?
    (state.chromeHost ? "Connected to " + state.chromeHost + ". Open Shadow on another tab to add it." : state.pairCode ? "Waiting for Chrome…" : "Chrome disconnected. Discard and pair again.") :
    recording ? "Change controls in other apps. Return here to stop." :
    "Changes appear here as you work. Only listed actions can replay in the original open windows.";
  element("watch-status").textContent = (state.pairing || result || hint) +
    (skipped ? " Skipped " + skipped + " unsupported changes." : "") +
    (steps.length && !recording && !running ? " Only replay if all listed changes are safe." : "");
  setBusy(busy);
  if (stopped && element("local-ai").checked) void explainRecording();
};
element("chrome-tab").addEventListener("change", () => {
  element("web-page").parentElement.hidden = element("chrome-tab").checked;
});
element("pair-code").addEventListener("click", event => event.target.select());
element("watch").addEventListener("click", action(async () => {
  const op = watchState.recording ? "watchStop" : watchState.running ? "watchCancel" :
    watchState.steps.length ? "watchReplay" : "watch";
  const fields = {};
  if (op === "watch") {
    fields.chrome = element("chrome-tab").checked;
    fields.url = fields.chrome ? "" : element("web-page").value.trim();
  }
  if (op === "watchReplay") {
    if (element("repeat").checked) {
      fields.rows = batchRows();
      if (!element("allow-repeat").checked) throw new Error("Confirm the repeated actions before running.");
    } else {
      fields.inputs = {};
      for (const input of document.querySelectorAll("[data-fill]")) {
        const value = input.dataset.source ? fields.inputs[input.dataset.source] : input.value;
        if (!value?.trim()) throw new Error("Enter text for each field or choose an earlier value.");
        fields.inputs[input.dataset.fill] = value;
      }
    }
    fields.clicks = [...document.querySelectorAll("[data-click]:checked")].map(box => Number(box.dataset.click));
    if (!fields.clicks.length && watchState.steps.every(step => step.kind === "candidate")) {
      throw new Error("Confirm at least one button. Focus alone does not prove a click.");
    }
  }
  window.recordingChanged(await call(op, fields));
}));
element("discard").addEventListener("click", action(async () => {
  window.recordingChanged(await call("watchDiscard"));
}));
function hideSaveTask(state) {
  return !state.steps.length || state.recording || state.running || !!state.pairing;
}
function showTasks(tasks) {
  const list = element("task-list");
  list.replaceChildren();
  if (!Array.isArray(tasks)) return;
  for (const task of tasks) {
    const row = append(list,"div",null,"task-line");
    const details = append(row,"div");
    append(details,"strong",task.name);
    const destinations = [...(task.apps || []), ...task.origins];
    const hint = task.chrome ? (task.automatic ? "Reopens saved tabs" : "Reconnect Chrome in order") :
      task.origins.length ? "Enter the original URL above" : "Opens missing apps";
    append(details,"small",[task.count + " steps",hint,...destinations].join(" · "));
    const label = task.automatic || task.apps?.length ? "Open and review" : "Open for review";
    const open = append(row,"button",label,"secondary");
    const load = automatic => action(async () => {
      open.textContent = "Opening…";
      try {
        if (!task.chrome && task.origins.length && element("chrome-tab").checked) {
          element("chrome-tab").click();
          element("web-page").focus();
          throw new Error("Enter the original web page address and open the task again.");
        }
        const state = await call("taskOpen",{key:task.id,automatic,url:element("web-page").value.trim()});
        element("chrome-tab").checked = !!task.chrome;
        element("chrome-tab").dispatchEvent(new Event("change"));
        window.recordingChanged(state);
        element("recorder").scrollIntoView();
      } finally {
        open.textContent = label;
      }
    });
    open.addEventListener("click",load(true));
    if (task.automatic) append(row,"button","Connect manually","secondary").addEventListener("click",load(false));
    const forget = append(row,"button","Forget","secondary");
    forget.addEventListener("click", action(async () => {
      if (forget.textContent === "Forget") {
        forget.textContent = "Confirm removal";
        return;
      }
      showTasks(await call("taskForget",{key:task.id}));
    }));
  }
  element("saved-tasks").hidden = !!(watchState.steps.length || watchState.recording || watchState.running || !tasks.length);
}
element("store-task").addEventListener("click", action(async () => {
  const name = element("task-name").value.trim();
  if (!name) throw new Error("Name the task before saving.");
  showTasks(await call("taskSave",{name}));
  element("store-task").disabled = true;
  element("store-task").textContent = "Saved";
}));
window.recordingChanged(watchState);

setBusy(true);
refresh().then(()=>call("taskList")).then(showTasks).catch((error) => alert(error.message)).finally(() => setBusy(false));
