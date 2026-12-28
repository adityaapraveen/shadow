import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export async function until(read, description, deadline = 8_000) {
  const started = performance.now();
  while (performance.now() - started < deadline) {
    const result = await read();
    if (result) return result;
    await delay(50);
  }
  throw new Error("Timed out waiting for " + description);
}

// Chrome exposes action popups as CDP page targets, separate from Playwright's tab list.
export async function openPanel(root, page, id) {
  const targetUrl = "chrome-extension://" + id + "/panel.html";
  const { targetInfos } = await root.send("Target.getTargets", { filter: [{ type: "tab" }] });
  const tab = targetInfos.find((item) => item.url === page.url() && item.embedderData?.tabActive);
  assert.ok(tab, "The lab tab should be active");
  await root.send("Extensions.triggerAction", { id, targetId: tab.targetId });
  const target = await until(async () => {
    const { targetInfos: targets } = await root.send("Target.getTargets");
    return targets.find((item) => item.url === targetUrl);
  }, "Shadow toolbar popup");
  const { sessionId } = await root.send("Target.attachToTarget", { targetId: target.targetId });
  let nextId = 0;
  async function evaluate(fn, ...args) {
    const requestId = ++nextId;
    const result = await new Promise((done, reject) => {
      const finish = (fn, value) => {
        clearTimeout(timer);
        root.off("Target.receivedMessageFromTarget", receive);
        fn(value);
      };
      const timer = setTimeout(() => finish(reject, new Error("Popup CDP request timed out")), 5_000);
      function receive(event) {
        if (event.sessionId !== sessionId) return;
        const reply = JSON.parse(event.message);
        if (reply.id === requestId) finish(done, reply);
      }
      root.on("Target.receivedMessageFromTarget", receive);
      root.send("Target.sendMessageToTarget", {
        sessionId,
        message: JSON.stringify({
          id: requestId, method: "Runtime.evaluate",
          params: { userGesture:true, expression: "(" + fn.toString() + ")(..." + JSON.stringify(args) + ")", returnByValue: true, awaitPromise: true },
        }),
      }).catch((error) => finish(reject, error));
    });
    if (result.error || result.result.exceptionDetails) {
      throw new Error(JSON.stringify(result.error ?? result.result.exceptionDetails));
    }
    return result.result.result.value;
  }
  const present = (selector) => evaluate((selector) => {
    const el = document.querySelector(selector);
    return !!el && !el.disabled && el.getClientRects().length > 0;
  }, selector);
  return {
    visible: present,
    waitFor: (selector) => until(() => present(selector), selector),
    text: (selector) => evaluate((selector) => document.querySelector(selector)?.textContent, selector),
    async click(selector) {
      await until(() => present(selector), selector);
      await evaluate((selector) => { document.querySelector(selector).click(); }, selector);
    },
    async set(selector, value) {
      await until(() => present(selector), selector);
      await evaluate((selector, value) => {
        const el = document.querySelector(selector);
        el.value = value;
        el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
        if (el.tagName === "SELECT") el.dispatchEvent(new Event("input", { bubbles: true }));
      }, selector, value);
    },
    storage: () => evaluate(() => chrome.storage.local.get()),
    async close() {
      await root.send("Target.closeTarget", { targetId: target.targetId }).catch(() => {});
      await until(async () => {
        const { targetInfos: targets } = await root.send("Target.getTargets");
        return !targets.some(({ targetId }) => targetId === target.targetId);
      }, "the popup closing");
    },
  };
}
