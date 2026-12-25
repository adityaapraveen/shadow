export const capabilities = ["ui.click", "ui.fill", "ui.assert"];

export async function activePage() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || tab.id === undefined) {
    throw new Error("Open a trusted HTTPS or local page and launch Shadow from the toolbar.");
  }
  const url = new URL(tab.url);
  if (url.username || url.password || (url.protocol === "https:" && (url.search || url.hash))) {
    throw new Error("Choose a page without credentials, a query or a fragment.");
  }
  return { tabId: tab.id, scope: { origin: url.origin, path: url.pathname } };
}

export async function connect(page) {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId: page.tabId },
    files: ["content.js"],
  });
  if (!frame?.documentId) throw new Error("The browser could not bind a document for this tab.");
  return async (kind, extras = {}) => {
    const response = await chrome.tabs.sendMessage(
      page.tabId, { kind, scope: page.scope, ...extras }, { documentId: frame.documentId },
    );
    if (!response || response.error) throw new Error(response?.error ?? "No response from the page adapter.");
    return response.value;
  };
}

export async function loadRuntime() {
  const go = new globalThis.Go();
  const module = await WebAssembly.instantiateStreaming(fetch("runtime.wasm"), go.importObject);
  void go.run(module.instance);
  return (request) => {
    const response = JSON.parse(globalThis.shadowRuntime(JSON.stringify(request)));
    if (response.error) throw new Error(response.error);
    return response.value;
  };
}

export function wait(ms, signal) {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

export async function dispatch(send, operation, signal) {
  if (signal.aborted) return "cancelled";
  const deadline = Date.now() + 1_500;
  let timer;
  try {
    return await Promise.race([
      send("execute", { operation, deadline }),
      new Promise((resolve) => { timer = setTimeout(() => resolve("timeout"), 1_500); }),
    ]);
  } catch {
    return "interrupted";
  } finally {
    clearTimeout(timer);
  }
}
