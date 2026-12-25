(() => {
  if (globalThis.shadowAdapterInstalled) return;
  globalThis.shadowAdapterInstalled = true;

  const buttonSelector = 'button[type="button"],button:not([type]),[role="button"]';
  const fieldSelector = 'input[type="text"],input[type="search"],input:not([type]),textarea';
  const statusSelector = '[role="status"][aria-label], output[aria-label]';
  const downloadSelector = 'a[href][download]';
  const selectors = { button: buttonSelector, textbox: fieldSelector, status: statusSelector, link: downloadSelector };
  const downloadTypes = { txt: "text/plain", csv: "text/csv", json: "application/json" };
  const maxDownloadBytes = 1_048_576;
  const normalize = (value) => (value ?? "").replace(/\s+/gu, " ").trim();
  const bounded = (value, max) => new TextEncoder().encode(value).length <= max;
  const roleName = (element, role) => {
    const aria = normalize(element.getAttribute("aria-label"));
    if (aria) return aria;
    if (role === "button" || role === "link") return normalize(element.innerText);
    if (role === "textbox") {
      return normalize(Array.from(element.labels ?? [], (label) => label.innerText).join(" "));
    }
    return "";
  };
  const visible = (element) => !element.closest('[hidden], [inert], [aria-hidden="true"]') &&
    element.getClientRects().length > 0 &&
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  function supported(element, role) {
    if (role === "button") {
      if (element.closest("a[href], [contenteditable], [aria-disabled=true]")) return false;
      return element instanceof HTMLButtonElement
        ? element.type === "button" || (element.type === "submit" && !element.form)
        : !element.closest("form") && !element.matches("input,select,textarea");
    }
    if (role !== "textbox") return true;
    const autocomplete = element.autocomplete || "";
    return ["", "off"].includes(autocomplete) && !element.readOnly &&
      !element.closest("[contenteditable], [aria-disabled=true]") &&
      !/pass(word|code)?|secret|token|otp|card|pin\b|credential|verification.code|cvv|account|api.key/i.test(
        [element.name, element.id, element.placeholder, roleName(element, role)].join(" "));
  }
  const targetOf = (element, role) => {
    if (!supported(element, role)) return null;
    const name = roleName(element, role);
    return name && bounded(name, 160) ? { role, name } : null;
  };
  const matchesScope = (scope) => scope?.origin === location.origin && scope.path === location.pathname &&
    (location.protocol !== "https:" || (!location.search && !location.hash));
  const idle = () => ({ mode: "idle", events: [], outcome: null });
  let recording = idle();
  let overlay;
  let expiry;
  let limit;

  function downloadPath(anchor) {
    if (location.protocol !== "http:" || !URL.canParse(anchor.href)) return "";
    const url = new URL(anchor.href);
    const filename = url.pathname.split("/").at(-1);
    if (url.origin !== location.origin || url.username || url.password || url.search || url.hash ||
        url.pathname.length > 512 || filename.length > 120 ||
        !/^(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)+\.(txt|csv|json)$/u.test(url.pathname)) return "";
    return url.pathname;
  }

  function removeOverlay() {
    overlay?.remove();
    overlay = undefined;
  }

  function reset() {
    clearTimeout(expiry);
    removeOverlay();
    recording = idle();
  }

  function setMode(mode) {
    recording.mode = mode;
    renderIndicator();
  }

  function renderIndicator() {
    removeOverlay();
    if (!["recording", "paused", "picking"].includes(recording.mode)) return;
    overlay = document.createElement("div");
    Object.assign(overlay.style, {
      position: "fixed", top: recording.bottom ? "auto" : "14px", bottom: recording.bottom ? "14px" : "auto", right: "14px", zIndex: "2147483647",
    });
    const root = overlay.attachShadow({ mode: "closed" });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(':host{all:initial;position:fixed;top:14px;right:14px;z-index:2147483647} section{display:flex;align-items:center;flex-wrap:wrap;gap:8px;max-width:min(92vw,530px);padding:12px;background:#17182b;color:white;border:1px solid #675bc4;border-radius:10px;box-shadow:0 8px 28px #0005;font:14px system-ui} strong{margin-right:4px} button{font:inherit;color:white;background:#353054;border:1px solid #8678df;padding:6px 9px;border-radius:5px;cursor:pointer} button:focus-visible{outline:2px solid white;outline-offset:2px}');
    root.adoptedStyleSheets = [sheet];
    const bar = document.createElement("section");
    bar.setAttribute("aria-label", "Shadow recording controls");
    const label = document.createElement("strong");
    label.setAttribute("aria-live", "polite");
    label.textContent = {
      recording: "● Shadow is recording",
      paused: "Shadow is paused",
      picking: "Click a visible outcome or download link",
    }[recording.mode];
    bar.append(label);
    const control = (text, action) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = text;
      button.addEventListener("click", (event) => {
        if (event.isTrusted) action();
      });
      bar.append(button);
    };
    if (recording.mode === "recording") {
      control("Pause", () => setMode("paused"));
      control("Pick outcome", () => setMode("picking"));
      control("Stop recording", () => setMode("stopped"));
    } else if (recording.mode === "paused") {
      control("Resume", () => setMode("recording"));
      control("Stop recording", () => setMode("stopped"));
    } else {
      control("Cancel picking", () => setMode("recording"));
    }
    control("Move toolbar", () => {
      recording.bottom = !recording.bottom;
      renderIndicator();
    });
    control("Discard", reset);
    root.append(bar);
    document.documentElement.append(overlay);
  }

  function canObserve(event) {
    if (!event.isTrusted || event.composedPath().includes(overlay)) return false;
    if (recording.mode === "idle" || recording.mode === "stopped") return false;
    if (Date.now() >= limit || !matchesScope(recording.scope) || !overlay?.isConnected ||
        getComputedStyle(overlay).display === "none" || overlay.getClientRects().length === 0) {
      reset();
      return false;
    }
    return event.target instanceof Element;
  }

  function append(kind, target) {
    if (!target) return;
    const previous = recording.events.at(-1);
    if (kind === "edit" && previous?.kind === kind && previous.target.name === target.name) return;
    if (recording.events.length === 40) {
      recording.overflow = true;
      setMode("stopped");
      return;
    }
    recording.events.push({ kind, target });
  }

  document.addEventListener("click", (event) => {
    if (!canObserve(event)) return;
    if (recording.mode === "picking") {
      event.preventDefault();
      event.stopImmediatePropagation();
      const element = event.target.closest(statusSelector);
      const target = element && visible(element) && targetOf(element, "status");
      const text = element && normalize(element.innerText);
      if (target && text && bounded(text, 512)) {
        recording.outcome = { target, text };
        setMode("recording");
        return;
      }
      const anchor = event.target.closest(downloadSelector);
      const link = anchor && visible(anchor) && targetOf(anchor, "link");
      const resource = link && downloadPath(anchor);
      if (resource) {
        recording.outcome = { target: link, downloadPath: resource };
        setMode("recording");
      }
      return;
    }
    if (recording.mode !== "recording") return;
    const element = event.target.closest(buttonSelector);
    if (element && !element.matches(":disabled") && visible(element)) {
      append("click", targetOf(element, "button"));
    }
  }, true);

  document.addEventListener("input", (event) => {
    if (!canObserve(event) || recording.mode !== "recording" || !recording.captureEdits) return;
    if (event.target.matches(fieldSelector) && visible(event.target)) {
      append("edit", targetOf(event.target, "textbox"));
    }
  }, true);

  addEventListener("pagehide", reset);

  async function execute(operation, deadline) {
    const { action, target, value } = operation;
    const roles = { "ui.click": "button", "ui.fill": "textbox", "ui.assert": "status", "browser.download": "link" };
    if (!Object.hasOwn(roles, action) || roles[action] !== target.role) return "unsupported";
    const elements = [...document.querySelectorAll(selectors[target.role])].filter(
      (element) => visible(element) && roleName(element, target.role) === target.name,
    );
    if (elements.length > 1) return "ambiguous";
    const [element] = elements;
    if (!element) return "absent";
    if (action === "ui.assert") return normalize(element.innerText) === value ? "match" : "mismatch";
    if (!supported(element, target.role)) return "disabled";
    if (action === "browser.download") {
      if (downloadPath(element) !== value) return "download_target_changed";
      return fetchDownload(value, deadline);
    }
    if (element.matches(":disabled, [aria-disabled='true'], [readonly]")) return "disabled";
    if (action === "ui.click") {
      element.click();
    } else {
      if (typeof value !== "string" || !bounded(value, 512) ||
          (element.maxLength !== -1 && value.length > element.maxLength)) return "input_rejected";
      Object.getOwnPropertyDescriptor(element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value").set.call(element, value);
      element.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      element.dispatchEvent(new Event("change", { bubbles: true }));
      if (element.value !== value) return "input_rejected";
    }
    return "ok";
  }

  async function fetchDownload(resource, deadline) {
    const filename = resource.split("/").at(-1);
    const mime = downloadTypes[filename.split(".").at(-1)];
    const remaining = deadline - Date.now();
    if (remaining <= 0) return "timeout";

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), remaining);
    try {
      const response = await fetch(new URL(resource, location.origin), {
        mode: "same-origin", credentials: "omit", redirect: "error",
        cache: "no-store", signal: controller.signal,
      });
      const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
      if (response.status !== 200 || type !== mime || !response.body) return "download_failed";
      const reader = response.body.getReader();
      const chunks = [];
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxDownloadBytes) return "download_too_large";
        chunks.push(value);
      }
      // Keep transport values out of persisted workflow data and history.
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.length;
      }
      let binary = "";
      for (let index = 0; index < bytes.length; index += 8192) {
        binary += String.fromCharCode(...bytes.subarray(index, index + 8192));
      }
      return { encoded: btoa(binary), mime };
    } catch {
      return controller.signal.aborted ? "timeout" : "download_failed";
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  }

  chrome.runtime.onMessage.addListener((request, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("panel.html")) return;
    if (!matchesScope(request.scope)) {
      respond({ error: "The page changed. Reopen Shadow on the approved page." });
      return;
    }
    if (request.kind === "start") {
      reset();
      limit = Date.now() + 10 * 60 * 1000;
      expiry = setTimeout(reset, 10 * 60 * 1000);
      recording.captureEdits = request.captureEdits === true;
      recording.scope = request.scope;
      setMode("recording");
    } else if (request.kind === "stop") {
      if (recording.mode !== "idle") setMode("stopped");
    } else if (request.kind === "discard") {
      reset();
    } else if (request.kind === "execute") {
      if (recording.mode !== "idle") {
        respond({ value: "recording_active" });
        return;
      }
      if (!Number.isFinite(request.deadline) || Date.now() > request.deadline) {
        respond({ value: "timeout" });
        return;
      }
      execute(request.operation, request.deadline).then(
        (value) => respond({ value }),
        () => respond({ value: "interrupted" }),
      );
      return true;
    } else if (request.kind !== "inspect") {
      return;
    }
    const { mode, events, outcome, overflow } = recording;
    respond({ value: { mode, events, outcome, overflow } });
  });
})();
