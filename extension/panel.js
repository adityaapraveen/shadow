import { activePage, capabilities, connect, dispatch, loadRuntime, wait } from "./browser.js";
import { downloadCapabilities, downloadSession, revealDownload } from "./download.js";

const field = (id) => document.getElementById(id);
const message = field("message");
const review = field("review");
const runForm = field("run");
const workflowSelect = field("workflow");
const basis = field("basis");
const expected = field("expected");
const history = field("history");
const storage = chrome.storage.local;
const journalLock = "shadow-run-journal";
const workflowLock = "shadow-workflows";
const runningStates = ["checking", "running", "verifying"];
const errors = {
  absent: "The required control was not present.",
  ambiguous: "More than one visible control matched the target.",
  already_satisfied: "The outcome already matches. Reset the page before replaying.",
  disabled: "The matching control was disabled or read-only.",
  input_rejected: "The field could not accept that value.",
  unsupported: "The adapter did not recognize this action.",
  timeout: "The adapter or outcome check timed out.",
  recording_active: "Discard or save the recording on this page before replaying.",
  interrupted: "The run was interrupted. Inspect the page before running again.",
  cancelled: "Stopped. Any action already delivered may have taken effect.",
  download_target_changed: "The download link changed. Teach the updated download before running it.",
  download_failed: "Chrome could not complete the approved download.",
  download_too_large: "The download is larger than the 1 MiB limit.",
};

const handoffLabels = {
  pending: "File manager handoff started.",
  requested: "Chrome was asked to show the download in the file manager.",
  failed: "The download is verified. Shadow could not request file manager handoff.",
  cancelled: "The download is verified. File manager handoff was stopped.",
};

let call;
let page;
let send;
let demonstration;
let draft;
let workflows = [];
let abort;
let recordingMode = "idle";

function alert(text = "") {
  message.textContent = text;
  message.hidden = !text;
}

function handle(action) {
  return async (event) => {
    event.preventDefault();
    alert();
    try {
      await action(event);
    } catch (error) {
      alert(error instanceof Error ? error.message : "The operation failed.");
    }
  };
}

function option(text, value) {
  const item = document.createElement("option");
  item.textContent = text;
  item.value = value;
  return item;
}

function addLine(list, text) {
  const line = document.createElement("li");
  line.textContent = text;
  list.append(line);
  return line;
}

function changedDraft() {
  draft = undefined;
  field("approval").hidden = true;
  field("grant").checked = false;
  field("save").disabled = true;
  const download = !!demonstration?.outcome?.downloadPath;
  field("reveal-label").hidden = !download;
  basis.hidden = field("basis-label").hidden = download;
  expected.hidden = field("expected-label").hidden = download || basis.value !== "literal";
}

function showDemonstration(recording) {
  recordingMode = recording.mode;
  const active = ["recording", "paused", "picking"].includes(recording.mode);
  field("teach-start").hidden = recording.mode !== "idle";
  field("teach-active").hidden = !active;
  review.hidden = recording.mode !== "stopped";
  field("start").disabled = !page || !!abort;
  field("run-button").disabled = !page || !!abort || recordingMode !== "idle";
  if (recording.mode !== "stopped") return;
  demonstration = recording;
  field("reveal-download").checked = false;
  changedDraft();
  field("events").replaceChildren();
  basis.replaceChildren(option("Literal text", "literal"));
  let inputCount = 0;
  for (const event of recording.events) {
    const edit = event.kind === "edit";
    const description = (edit ? "Edit " : "Click ") + event.target.name;
    addLine(field("events"), description);
    if (edit) basis.append(option("Run input · " + event.target.name, "input" + ++inputCount));
  }
  expected.value = recording.outcome?.text ?? "";
  field("outcome-name").textContent = recording.outcome
    ? "Selected outcome · " + recording.outcome.target.name
    : "No outcome selected. Discard and record again, then pick an outcome before stopping.";
  field("compile").disabled = !recording.outcome || recording.overflow === true;
  if (recording.overflow) alert("This demonstration exceeded 40 actions. Discard and record a shorter task.");
}

async function loadWorkflows(selection = workflowSelect.value) {
  ({ workflows = [] } = await storage.get("workflows"));
  workflowSelect.replaceChildren(...workflows.map(({ id, workflow }) => option(workflow.name, id)));
  if (workflows.some(({ id }) => id === selection)) workflowSelect.value = selection;
  runForm.hidden = !workflows.length;
  field("empty-workflows").hidden = !!workflows.length;
  showInputs();
}

function showInputs() {
  const item = workflows.find(({ id }) => id === workflowSelect.value);
  field("inputs").replaceChildren();
  if (!item) return;
  const { workflow } = item;
  field("workflow-scope").textContent = workflow.scope.origin + workflow.scope.path;
  field("workflow-handoff").hidden = !workflow.outcome.revealDownload;
  for (const step of workflow.steps.filter(({ input }) => input)) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "text";
    input.name = input.id = step.input;
    input.autocomplete = "off";
    input.required = true;
    input.maxLength = 512;
    label.htmlFor = input.id;
    label.textContent = step.target.name;
    field("inputs").append(label, input);
  }
}

async function loadHistory() {
  const { runs = [] } = await storage.get("runs");
  history.replaceChildren();
  field("empty-history").hidden = !!runs.length;
  for (const run of runs) {
    const line = addLine(history, run.name + " · " + labelState(run.state, run.total));
    const detail = document.createElement("small");
    detail.textContent = new Date(run.started).toLocaleString() + " · " + run.id.slice(0, 8);
    line.append(detail);
    if (run.handoff) {
      const handoff = document.createElement("small");
      handoff.textContent = handoffLabels[run.handoff];
      line.append(handoff);
    }
    if (run.state.code) {
      const reason = document.createElement("small");
      reason.textContent = errors[run.state.code] ?? "The adapter did not complete the operation.";
      line.append(reason);
    }
  }
}

async function markInterrupted() {
  const { runs = [] } = await storage.get("runs");
  const active = runs.filter(({ state }) => runningStates.includes(state.status));
  if (!active.length) return;
  for (const run of active) {
    run.state = { ...run.state, status: "interrupted", code: "interrupted" };
  }
  await storage.set({ runs });
}

async function persist(run) {
  const { runs = [] } = await storage.get("runs");
  await storage.set({ runs: [run, ...runs.filter(({ id }) => id !== run.id)].slice(0, 50) });
}

function labelState(state, total) {
  if (state.status === "checking") return "Checking initial outcome";
  if (state.status === "running") return "Running step " + (state.index + 1) + " of " + total;
  if (state.status === "verifying") return "Verifying outcome";
  return state.status[0].toUpperCase() + state.status.slice(1);
}

function setRunning(running) {
  field("start").disabled = running || !page;
  field("run-button").disabled = running || !page || recordingMode !== "idle";
  field("workflow").disabled = running;
  for (const input of field("inputs").querySelectorAll("input")) input.disabled = running;
  field("cancel").hidden = !running;
  field("cancel").disabled = false;
}

async function runWorkflow(item, inputs, signal) {
  await navigator.locks.request(journalLock, { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error("A workflow is already running in another Shadow popup.");
    await markInterrupted();
    if (signal.aborted) return;
    const available = [...capabilities];
    if (chrome.downloads) available.push(...downloadCapabilities);
    if (typeof chrome.downloads?.show === "function") available.push(revealDownload);
    const plan = call({
      op: "prepare", workflow: item.workflow, digest: item.digest,
      scope: page.scope, capabilities: available, inputs,
    });
    const run = {
      id: crypto.randomUUID(), workflowId: item.id, name: item.workflow.name,
      started: Date.now(), total: plan.steps.length, state: call({ op: "start" }),
    };
    const advance = (result) => {
      run.state = call({ op: "advance", plan, state: run.state, result });
    };
    const download = downloadSession(send, signal);
    const execute = async (operation) => {
      if (signal.aborted) return "cancelled";
      if (!downloadCapabilities.includes(operation.action)) return dispatch(send, operation, signal);
      try {
        return await download.execute(operation, run.state.status);
      } catch {
        return "download_failed";
      }
    };
    try {
      while (runningStates.includes(run.state.status)) {
        await persist(run);
        field("progress").textContent = labelState(run.state, run.total);
        const operation = call({ op: "next", plan, state: run.state });
        if (run.state.status === "verifying") {
          const deadline = performance.now() + 5_000;
          while (run.state.status === "verifying") {
            if (performance.now() >= deadline) {
              advance("timeout");
              break;
            }
            const result = await execute(operation);
            advance(signal.aborted ? "cancelled" : result);
            if (run.state.status === "verifying") await wait(100, signal);
          }
        } else {
          const result = await execute(operation);
          advance(signal.aborted ? "cancelled" : result);
          if (runningStates.includes(run.state.status)) await wait(150, signal);
        }
      }
      await persist(run);
      field("progress").textContent = labelState(run.state, run.total);
      if (run.state.code) alert(errors[run.state.code]);
      if (run.state.status === "verified" && plan.postVerification) {
        // A desktop switch can close this popup. Record the verified transfer and the handoff attempt first.
        run.handoff = "pending";
        await persist(run);
        try {
          run.handoff = await download.reveal(plan.postVerification);
        } catch {
          run.handoff = "failed";
        }
        await persist(run);
        if (run.handoff === "failed") alert(handoffLabels.failed);
      }
    } finally {
      await download.close(run.state.status);
    }
  });
}

field("start").addEventListener("click", handle(async () => {
  if ((await chrome.runtime.sendMessage({type:"status"})).connected) throw new Error("Disconnect desktop first.");
  showDemonstration(await send("start", { captureEdits: field("capture").checked }));
  window.close();
}));
field("stop").addEventListener("click", handle(async () => showDemonstration(await send("stop"))));
for (const id of ["discard", "discard-active"]) {
  field(id).addEventListener("click", handle(async () => {
    showDemonstration(await send("discard"));
    review.reset();
    demonstration = undefined;
    changedDraft();
  }));
}
for (const id of ["name", "basis", "expected", "reveal-download"]) field(id).addEventListener("input", changedDraft);
field("grant").addEventListener("input", () => { field("save").disabled = !draft || !field("grant").checked; });
review.addEventListener("submit", handle(() => {
  const outcome = { target: demonstration.outcome.target };
  if (demonstration.outcome.downloadPath) {
    outcome.downloadPath = demonstration.outcome.downloadPath;
    if (field("reveal-download").checked) outcome.revealDownload = true;
  } else if (basis.value === "literal") {
    outcome.text = expected.value.trim().replace(/\s+/gu, " ");
  } else {
    outcome.input = basis.value;
  }
  draft = call({
    op: "compile", name: field("name").value, scope: page.scope,
    events: demonstration.events, outcome,
  });
  const list = field("plan-preview");
  list.replaceChildren();
  for (const step of draft.steps) {
    if (step.action === "browser.download") {
      addLine(list, "Download " + outcome.downloadPath + " to Chrome’s download folder");
    } else {
      addLine(list, step.input
        ? "Fill " + step.target.name + " using a prompted value"
        : "Click " + step.target.name);
    }
  }
  addLine(list, outcome.downloadPath
    ? "Verify Chrome completed this download"
    : "Verify " + outcome.target.name + " equals " + (outcome.text ?? "the selected run input"));
  if (outcome.revealDownload) addLine(list, "Ask the file manager to show the verified download");
  field("approval").hidden = false;
  field("grant").checked = false;
  field("save").disabled = true;
}));
field("save").addEventListener("click", handle(async () => {
  if (!draft || !field("grant").checked || field("save").disabled) return;
  const workflow = draft;
  const id = crypto.randomUUID();
  const digest = call({ op: "approve", workflow });
  field("save").disabled = true;
  try {
    await navigator.locks.request(workflowLock, async () => {
      const { workflows: records = [] } = await storage.get("workflows");
      if (records.length >= 100) throw new Error("This profile has reached its 100-workflow storage limit.");
      await storage.set({ workflows: [...records, { id, digest, workflow }] });
    });
  } catch (error) {
    field("save").disabled = !draft || !field("grant").checked;
    throw error;
  }
  await loadWorkflows(id);
  showDemonstration(await send("discard"));
  review.reset();
  demonstration = undefined;
  changedDraft();
  field("progress").textContent = "Workflow saved.";
}));
workflowSelect.addEventListener("change", showInputs);
runForm.addEventListener("submit", handle(async () => {
  if (abort || recordingMode !== "idle" || !page || !send) return;
  if ((await chrome.runtime.sendMessage({type:"status"})).connected) throw new Error("Disconnect desktop first.");
  const item = workflows.find(({ id }) => id === workflowSelect.value);
  if (!item) return;
  const inputs = Object.fromEntries(new FormData(runForm));
  abort = new AbortController();
  setRunning(true);
  try {
    await runWorkflow(item, inputs, abort.signal);
  } finally {
    abort = undefined;
    setRunning(false);
    for (const input of field("inputs").querySelectorAll("input")) input.value = "";
    await loadHistory();
  }
}));
field("cancel").addEventListener("click", () => {
  abort?.abort();
  field("cancel").disabled = true;
});

async function initialize() {
  await storage.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
  await navigator.locks.request(journalLock, { ifAvailable: true }, async (lock) => {
    if (lock) await markInterrupted();
  });
  await Promise.all([loadWorkflows(), loadHistory()]);
  try {
    call = await loadRuntime();
    const current = await activePage();
    call({ op: "scope", scope: current.scope });
    send = await connect(current);
    page = current;
    field("scope").textContent = current.scope.origin + current.scope.path;
    showDemonstration(await send("inspect"));
    const {connected,canAdd} = await chrome.runtime.sendMessage({type:"status",tabId:page.tabId});
    field("add-tab").hidden = !canAdd || recordingMode !== "idle";
    field("forget-pages").hidden = connected || !(await storage.get("navigationKey")).navigationKey;
    field("pair").hidden = connected;
    field("detach").hidden = !connected;
    if (connected) {
      field("start").disabled = true;
      field("run-button").disabled = true;
    }
    field("join").disabled = connected || recordingMode !== "idle";
  } catch (error) {
    page = undefined;
    field("scope").textContent = "Open a trusted HTTPS or local HTTP page";
    alert(error.message);
    setRunning(false);
  }
}

field("detach").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({type:"detach"});
  window.close();
});
field("forget-pages").addEventListener("click", handle(async () => {
  if (await chrome.runtime.sendMessage({type:"forgetPages"})) window.close();
}));
async function joinDesktop(type) {
  if (!page || recordingMode !== "idle" || abort) return;
  const remember = field("reopen").checked;
  const site = new URL(page.scope.origin);
  const origins = [site.protocol + "//" + site.hostname + "/*"];
  if (remember && !await chrome.permissions.request({origins})) {
    throw new Error("Site access declined. Uncheck automatic opening to pair manually.");
  }
  const code = field("code").value.trim();
  field("code").value = "";
  const [frame] = await chrome.scripting.executeScript({target:{tabId:page.tabId},func:()=>location.href});
  if (frame.result !== page.scope.origin + page.scope.path) throw new Error("Reopen on the original page without query or fragment.");
  const paired = await chrome.runtime.sendMessage({type,code,remember,tabId:page.tabId,documentId:frame.documentId,url:frame.result});
  if (!paired) throw new Error("Pairing failed. Check the current desktop code and page.");
  window.close();
}
field("pair").addEventListener("submit", handle(()=>joinDesktop("pair")));
field("add-tab").addEventListener("click", handle(()=>joinDesktop("add")));

initialize().catch(() => alert("Shadow could not load its local storage."));
