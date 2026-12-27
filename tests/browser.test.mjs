import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { chromium } from "playwright";

async function until(read, description, deadline = 8_000) {
  const started = performance.now();
  while (performance.now() - started < deadline) {
    const result = await read();
    if (result) return result;
    await delay(50);
  }
  throw new Error("Timed out waiting for " + description);
}

async function startLab() {
  const child = spawn(resolve("dist/shadow-lab"), ["-port", "0"], { stdio: ["ignore", "ignore", "pipe"] });
  let output = "";
  try {
    const origin = await new Promise((done, reject) => {
      const timer = setTimeout(() => reject(new Error("Lab did not start: " + output)), 5_000);
      const finish = (fn, value) => {
        clearTimeout(timer);
        fn(value);
      };
      child.stderr.on("data", (data) => {
        output += data;
        const match = output.match(/Shadow Lab (http:\/\/127\.0\.0\.1:\d+)/);
        if (match) finish(done, match[1]);
      });
      child.once("error", (error) => finish(reject, error));
      child.once("exit", () => finish(reject, new Error("Lab exited: " + output)));
    });
    return { origin, close: () => child.kill() };
  } catch (error) {
    child.kill();
    throw error;
  }
}

// Chrome exposes action popups as CDP page targets, separate from Playwright's tab list.
async function openPanel(root, page, id) {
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

async function indicatorControl(context, page, label) {
  const cdp = await context.newCDPSession(page);
  try {
    function find(node) {
      if (node.nodeName === "BUTTON" && node.children?.some((child) => child.nodeValue === label)) return node;
      for (const child of [...(node.shadowRoots ?? []), ...(node.children ?? [])]) {
        const result = find(child);
        if (result) return result;
      }
    }
    const node = await until(async () => {
      const { root } = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
      return find(root);
    }, "recording toolbar control " + label);
    const { model: { border } } = await cdp.send("DOM.getBoxModel", { nodeId: node.nodeId });
    await page.mouse.click((border[0] + border[4]) / 2, (border[1] + border[5]) / 2);
  } finally {
    await cdp.detach();
  }
}

const tasks = [
  {
    name: "Filter my queue", outcome: "Queue view",
    record: (page) => page.getByRole("button", { name: "Show pending items" }).click(),
    expected: "Showing pending items",
  },
  {
    name: "Preview my draft", outcome: "Draft preview", input: "Follow-up note",
    async record(page) {
      await page.getByRole("textbox", { name: "Draft title" }).pressSequentially("Teaching-only secret");
      await page.getByRole("button", { name: "Preview draft" }).click();
    },
    expected: "Follow-up note",
  },
  {
    name: "Preview weekly report", outcome: "Report preview",
    async record(page) {
      await page.getByRole("button", { name: "Choose weekly report" }).click();
      await page.getByRole("button", { name: "Generate preview" }).click();
      await page.getByRole("status", { name: "Report preview" }).getByText("Weekly preview ready").waitFor();
    },
    expected: "Weekly preview ready",
  },
];

test("Kubuntu browser workflow acceptance", { timeout: 100_000 }, async (t) => {
  const lab = await startLab();
  const profile = await mkdtemp(join(tmpdir(), "shadow-browser-"));
  let extensionDir = resolve("dist/chromium");
  if (process.env.SHADOW_TEST_PAIR === "1") {
    // Pre-grant the lab origin only. Headless Chrome has no site approval dialog.
    const fixture = join(profile,"extension");
    await cp(extensionDir,fixture,{recursive:true});
    const manifest = JSON.parse(await readFile(join(fixture,"manifest.json"),"utf8"));
    manifest.host_permissions = ["http://127.0.0.1/*"];
    await writeFile(join(fixture,"manifest.json"),JSON.stringify(manifest));
    extensionDir = fixture;
  }
  const downloads = join(profile, "fixture-downloads");
  await mkdir(downloads);
  await mkdir(join(profile, "Default"));
  await writeFile(join(profile, "Default", "Preferences"), JSON.stringify({
    download: { default_directory: downloads, prompt_for_download: false, directory_upgrade: true },
  }));
  let context, root, page, extension, nativeChrome;
  const usesDolphin = process.env.SHADOW_TEST_DOLPHIN === "1";
  async function closeBrowser() {
    if (nativeChrome) {
      if (root) await root.send("Browser.close").catch(() => {});
      const exited = () => nativeChrome.exitCode !== null || nativeChrome.signalCode !== null;
      try {
        await until(exited, "Chrome shutdown", 5_000);
      } finally {
        if (!exited()) nativeChrome.kill();
      }
      nativeChrome = undefined;
    } else {
      await context?.close();
    }
    context = root = undefined;
  }

  const launch = async () => {
    const headed = process.env.SHADOW_HEADED !== "0";
    if (usesDolphin) {
      // DevTools download interception replaces Chromium's native download delegate.
      // Preserve the normal browser behavior to exercise an actual desktop handoff.
      const portFile = join(profile, "DevToolsActivePort");
      await rm(portFile, { force: true });
      nativeChrome = spawn(process.env.SHADOW_BROWSER ?? chromium.executablePath(), [
        "--user-data-dir=" + profile, "--remote-debugging-port=0", "--remote-debugging-address=127.0.0.1", "--no-first-run",
        "--ozone-platform=wayland", "about:blank",
      ], { stdio: "ignore" });
      const port = await until(async () =>
        (await readFile(portFile, "utf8").catch(() => "")).split("\n")[0], "native Chrome debugger");
      const browser = await chromium.connectOverCDP("http://127.0.0.1:" + port, { noDefaults: true });
      context = browser.contexts()[0];
      root = await browser.newBrowserCDPSession();
    } else {
      context = await chromium.launchPersistentContext(profile, {
        channel: "chromium",
        executablePath: process.env.SHADOW_BROWSER,
        downloadsPath: downloads,
        headless: !headed,
        chromiumSandbox: true,
        ignoreDefaultArgs: ["--disable-extensions"],
        args: [
          "--enable-unsafe-extension-debugging",
          ...(headed && process.env.WAYLAND_DISPLAY ? ["--ozone-platform=wayland"] : []),
        ],
      });
      root = await context.browser().newBrowserCDPSession();
      await root.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
    }
    context.setDefaultTimeout(8_000);
    ({ id: extension } = await root.send("Extensions.loadUnpacked", { path: extensionDir }));
    page = context.pages()[0];
    await page.goto(lab.origin);
    t.diagnostic((await root.send("Browser.getVersion")).product + (headed ? " headed" : " headless"));
  };
  async function teach(task, query = "") {
    await page.goto((task.origin ?? lab.origin) + "/" + query);
    const panel = await openPanel(root, page, extension);
    if (task.input) await panel.click("#capture");
    await panel.click("#start").catch((error) => {
      if (!/Session|Target|closed/.test(error.message)) throw error;
    });
    // Start closes its own popup only after the content adapter acknowledges recording.
    await indicatorControl(context, page, "Pause");
    if (task.origin) await indicatorControl(context, page, "Move toolbar");
    await indicatorControl(context, page, "Resume");
    if (task.record) await task.record(page);
    await indicatorControl(context, page, "Pick outcome");
    await page.getByRole(task.download ? "link" : "status", { name: task.outcome }).click();
    await indicatorControl(context, page, "Stop recording");
    const review = await openPanel(root, page, extension);
    await review.waitFor("#review");
    if (!task.download) assert.match(await review.text("#events"), /Click/);
    assert.doesNotMatch(await review.text("#events"), /Teaching-only secret/);
    await review.set("#name", task.name);
    if (task.input) await review.set("#basis", "input1");
    if (task.reveal) await review.click("#reveal-download");
    await review.click("#compile");
    await review.click("#grant");
    await review.click("#save");
    await until(async () => (await review.text("#progress")) === "Workflow saved.", "saved workflow");
    const storage = await review.storage();
    assert.doesNotMatch(JSON.stringify(storage), /Teaching-only secret/);
    await review.close();
    return storage.workflows.find(({ workflow }) => workflow.name === task.name).id;
  }
  async function startRun(task, id, query = "", reload = true) {
    if (reload) await page.goto((task.origin ?? lab.origin) + "/" + query);
    const panel = await openPanel(root, page, extension);
    await panel.set("#workflow", id);
    if (task.input) await panel.set("#input1", task.input);
    await panel.click("#run-button");
    return panel;
  }
  const status = async (panel, text) => {
    await until(async () => (await panel.text("#progress")) === text, text);
    await until(async () => (await panel.text("#history"))?.includes(text), text + " in history");
  };
  try {
    await launch();
    for (const mode of ["reload","close","limit","auto"]) await t.test(mode==="auto" ? "reopen a native app and two saved Chrome tabs" : "desktop pairing stops on tab " + mode, {
      skip:process.env.SHADOW_TEST_PAIR !== "1",
    }, async () => {
      const desktop = spawn("/usr/bin/python3",["tests/chrome_session.py",mode],{stdio:["pipe","pipe","inherit"]});
      const lines = [];
      let pending = "";
      desktop.stdout.on("data",chunk=>{
        pending += chunk.toString();
        const parts = pending.split("\n");
        pending = parts.pop();
        lines.push(...parts);
      });
      const next = label=>until(()=>lines.shift(),label,12000);
      try {
        const code = await next("desktop startup");
        const panel = await openPanel(root,page,extension);
        await panel.set("#code",code.replace(/\.[^.]+\./,"."+"0".repeat(22)+"."));
        await panel.click("#join");
        await until(async ()=>(await panel.text("#message")).includes("Pairing failed"),"reject wrong code");
        if (mode === "auto") await panel.click("#reopen");
        await panel.set("#code",code);
        await panel.click("#join").catch(e=>{if(!/closed|Target|Session/.test(e.message))throw e;});
        assert.equal(await next("tab paired"),"ready");
        if (mode === "close") {
          await page.evaluate(()=>{
            window.previewCount = 0;
            document.querySelector("#draft").addEventListener("click",()=>{
              const input = document.querySelector("#title");
              input.replaceWith(input.cloneNode());
              window.previewCount++;
            });
          });
        }
        await page.locator("#title").fill("Teaching-only secret");
        await page.locator("#draft").click();
        const extra = [];
        const count = mode === "limit" ? 3 : ["close","auto"].includes(mode) ? 1 : 0;
        for (let i=0; i<count; i++) {
          const second = await context.newPage();
          extra.push(second);
          await second.goto(lab.origin);
          await second.bringToFront();
          const other = await openPanel(root,second,extension);
          if (mode === "auto") await other.click("#reopen");
          await other.click("#add-tab").catch(e=>{if(!/closed|Target|Session/.test(e.message))throw e;});
          assert.equal(await next("second tab paired"),"added");
          await second.locator("#title").fill("Other title " + i);
          await second.locator("#draft").click();
        }
        if (mode === "auto") {
          const address = await next("automatic launch");
          assert.match(address,/^http:\/\/127\.0\.0\.1:\d+\/shadow-launch\/[a-f0-9]{32}$/);
          const placeholder = await context.newPage();
          await page.close();
          await extra.pop().close();
          const opened = [];
          const collect = tab=>opened.push(tab);
          context.on("page",collect);
          if (process.env.SHADOW_HEADED === "0") {
            await (await context.newPage()).goto(address);
          } else {
            const child = spawn(process.env.SHADOW_BROWSER ?? chromium.executablePath(),
              ["--user-data-dir="+profile,address],{stdio:"ignore"});
            await until(()=>child.exitCode===0,"Chrome launcher");
          }
          await until(()=>opened.filter(tab=>tab.url()===lab.origin+"/").length===2,"automatic tabs");
          context.off("page",collect);
          const restored = opened.filter(tab=>tab.url()===lab.origin+"/");
          page = restored[0];
          extra.push(restored[1]);
          await placeholder.close();
        }
        if (mode === "close") {
          const reconnect = await next("new task code");
          await page.bringToFront();
          const fresh = await openPanel(root,page,extension);
          await fresh.set("#code",reconnect);
          await fresh.click("#join").catch(e=>{if(!/closed|Target|Session/.test(e.message))throw e;});
          const wrong = await context.newPage();
          await wrong.goto(lab.origin + "/different");
          await wrong.bringToFront();
          const badPanel = await openPanel(root,wrong,extension);
          await badPanel.click("#add-tab");
          await until(async ()=>(await badPanel.text("#message")).includes("Pairing failed"),"reject wrong saved URL");
          await badPanel.close();
          await wrong.close();
          await extra[0].bringToFront();
          const reattach = await openPanel(root,extra[0],extension);
          await reattach.click("#add-tab").catch(e=>{if(!/closed|Target|Session/.test(e.message))throw e;});
        }
        if (mode === "limit") {
          const fifth = await context.newPage();
          await fifth.goto(lab.origin);
          await fifth.bringToFront();
          const popup = await openPanel(root,fifth,extension);
          await popup.waitFor("#detach");
          assert.equal(await popup.visible("#add-tab"),false);
          await popup.close();
          await fifth.close();
          desktop.stdin.write("continue\n");
        }
        assert.equal(await next("desktop replay"),"replayed");
        assert.equal(await page.getByRole("status",{name:"Draft preview"}).textContent(),"Paired draft");
        if (mode === "close") assert.equal(await page.evaluate(()=>window.previewCount), 3);
        const worker = context.serviceWorkers().find(w => w.url().startsWith("chrome-extension://" + extension + "/"));
        const badges = await worker.evaluate(async () => {
          const tabs = await chrome.tabs.query({});
          return Promise.all(tabs.map(tab => chrome.action.getBadgeText({tabId:tab.id})));
        });
        assert.deepEqual(badges.filter(Boolean).sort(),Array.from({length:count+1},(_,i)=>String(i+1)));
        if (extra.length) {
          for (const [i,tab] of extra.entries()) {
            assert.equal(await tab.getByRole("status",{name:"Draft preview"}).textContent(),"Other draft " + i);
          }
          if (mode === "limit") {
            await extra.at(-1).locator("#draft").evaluate(button=>button.textContent="Renamed");
            desktop.stdin.write("changed\n");
            assert.equal(await next("stale fourth tab"),"refused");
          }
          await extra.at(-1).close();
          for (const tab of extra.slice(0,-1)) await tab.close();
          await page.bringToFront();
        } else await page.reload();
        assert.equal(await next("navigation refusal"),"invalidated");
        if (mode === "auto") {
          const forget = await openPanel(root,page,extension);
          await forget.click("#forget-pages").catch(e=>{if(!/closed|Target|Session/.test(e.message))throw e;});
          await until(()=>worker.evaluate(async ()=>{
            const keys = Object.keys(await chrome.storage.local.get());
            return !keys.some(k=>k==="navigationKey" || k.startsWith("page:"));
          }),"removed navigation grants");
        }
      } finally {
        if(desktop.exitCode===null) {
          try { await until(()=>desktop.exitCode!==null,"fixture shutdown",1200).catch(()=>{}); }
          finally { if(desktop.exitCode===null) desktop.kill(); }
        }
      }
    });
    const ids = [];
    for (const task of tasks) {
      await t.test(task.name + " can be taught and verified", async () => {
        const id = await teach(task);
        ids.push(id);
        const panel = await startRun(task, id);
        await status(panel, "Verified");
        assert.equal(await page.getByRole("status", { name: task.outcome }).textContent(), task.expected);
        if (task.input) assert.doesNotMatch(JSON.stringify(await panel.storage()), /Follow-up note/);
        await panel.close();
      });
    }
    await t.test("download workflows verify a new file and refuse changed or redirected links", async () => {
      const task = { name: "Download my report", outcome: "Download weekly report", download: true };
      const id = await teach(task);
      assert.deepEqual(await readdir(downloads), [], "Teaching must not download the report");
      const panel = await startRun(task, id);
      await status(panel, "Verified");
      const written = await readdir(downloads);
      assert.equal(written.length, 1);
      assert.match(written[0], /\.csv$/);
      assert.match(await readFile(join(downloads, written[0]), "utf8"), /Review outline,pending/);
      assert.doesNotMatch(JSON.stringify(await panel.storage()), /Review outline,pending|blob:chrome-extension/);
      await panel.close();
      const changed = await startRun(task, id, "?download=changed");
      await status(changed, "Failed");
      assert.match(await changed.text("#message"), /link changed/);
      await changed.close();

      const redirectTask = { ...task, name: "Refuse a redirect" };
      const redirectId = await teach(redirectTask, "?download=redirect");
      const redirect = await startRun(redirectTask, redirectId, "?download=redirect");
      await status(redirect, "Failed");
      assert.deepEqual(await readdir(downloads), written, "Unsafe replay must not create a download");
      await redirect.close();
    });
    await t.test("stale outcomes, ambiguous targets and wrong results fail", async () => {
      const task = tasks[0];
      const initial = await startRun(task, ids[0]);
      await status(initial, "Verified");
      await initial.close();
      const stale = await startRun(task, ids[0], "", false);
      await status(stale, "Failed");
      assert.match(await stale.text("#message"), /already matches/);
      await stale.close();
      const ambiguous = await startRun(task, ids[0], "?duplicate");
      await status(ambiguous, "Failed");
      assert.match(await ambiguous.text("#message"), /More than one/);
      assert.equal(await page.getByRole("status", { name: task.outcome }).textContent(), "Showing all items");
      await ambiguous.close();
      const renamed = await startRun(task, ids[0], "?rename");
      await status(renamed, "Failed");
      assert.match(await renamed.text("#message"), /was not present/);
      await renamed.close();
      const wrong = await startRun(task, ids[0], "?wrong");
      await status(wrong, "Failed");
      assert.match(await wrong.text("#message"), /timed out/);
      await wrong.close();
    });
    await t.test("replay refuses a different pathname and recording refuses data documents", async () => {
      await page.goto(lab.origin + "/lab.js");
      const otherPath = await openPanel(root, page, extension);
      await otherPath.set("#workflow", ids[0]);
      await otherPath.click("#run-button");
      await until(async () => (await otherPath.text("#message"))?.includes("approved page"), "scope rejection");
      await otherPath.close();

      await page.goto("data:text/html,<h1>Out of scope</h1>");
      const nonLocal = await openPanel(root, page, extension);
      await until(async () => (await nonLocal.text("#scope"))?.includes("Open a trusted HTTPS or local HTTP page"), "non-local page rejection");
      assert.equal(await page.locator("html > div").count(), 0);
      await nonLocal.close();
    });
    await t.test("HTTPS app records a textarea and a named button, excluding password fields", async () => {
      const origin = "https://notes.example.test";
      await page.route(origin + "/**", route => route.fulfill({
        contentType: "text/html",
        body: `<textarea aria-label="Draft title"></textarea>
          <input type="password" aria-label="Password">
          <button onclick="document.querySelector('output').textContent=document.querySelector('textarea').value">Preview draft</button>
          <output aria-label="Draft preview">Waiting</output>`,
      }));
      const task = {...tasks[1], origin, name:"HTTPS draft", async record(tab) {
        await tab.locator('input[type=password]').fill("Teaching-only secret");
        await tasks[1].record(tab);
      }};
      const id = await teach(task);
      const panel = await startRun(task, id);
      await status(panel,"Verified");
      assert.equal(await page.locator("textarea").inputValue(),task.input);
      assert.equal(await page.locator("input").inputValue(),"");
      assert.doesNotMatch(JSON.stringify(await panel.storage()),/Teaching-only secret|Follow-up note/);
      await panel.close();
      await page.goto(origin + "/?private=1");
      const rejected = await openPanel(root,page,extension);
      await until(async () => (await rejected.text("#scope"))?.includes("Open a trusted"), "HTTPS query refusal");
      await rejected.close();
    });
    await t.test("emergency stop and popup interruption are recorded", async () => {
      const task = tasks[2];
      const stopped = await startRun(task, ids[2]);
      await until(async () => (await stopped.text("#progress")) === "Verifying outcome", "verification");
      await stopped.click("#cancel");
      await status(stopped, "Cancelled");
      await stopped.close();
      const interrupted = await startRun(task, ids[2]);
      await until(async () => (await interrupted.text("#progress")) === "Verifying outcome", "verification");
      await interrupted.close();
      const next = await openPanel(root, page, extension);
      await until(async () => (await next.text("#history"))?.includes("Interrupted"), "interrupted history");
      await next.close();
    });
    await t.test("saved approval and run history survive browser restart", async () => {
      await closeBrowser();
      await launch();
      const panel = await startRun(tasks[1], ids[1]);
      await status(panel, "Verified");
      assert.match(await panel.text("#history"), /Cancelled/);
      await panel.close();
    });
    await t.test("Chrome hands the exact verified file to Dolphin", {
      skip: process.env.SHADOW_TEST_DOLPHIN !== "1",
    }, async () => {
      const task = { name: "Download and reveal report", outcome: "Download weekly report", download: true, reveal: true };
      const id = await teach(task);
      const previous = new Set(await readdir(downloads));
      const monitor = spawn("dbus-monitor", [
        "--session", "type='method_call',interface='org.freedesktop.FileManager1',member='ShowItems'",
      ], { stdio: ["ignore", "pipe", "pipe"] });
      let messages = "";
      let failure;
      monitor.stdout.setEncoding("utf8");
      monitor.stdout.on("data", (data) => { messages = (messages + data).slice(-8_192); });
      monitor.on("error", (error) => { failure = error; });
      monitor.stderr.on("data", (data) => { failure = String(data); });
      try {
        await until(() => messages.includes("NameAcquired") || failure, "Dolphin bus monitor");
        assert.equal(failure, undefined);
        const panel = await startRun(task, id);
        const files = await until(async () => {
          const newlyWritten = (await readdir(downloads)).filter((name) => !previous.has(name) && name.endsWith(".csv"));
          return newlyWritten.length ? newlyWritten : null;
        }, "a new verified report on disk");
        assert.equal(files.length, 1);
        const file = join(downloads, files[0]);
        const expected = pathToFileURL(file).href;
        try {
          await until(() => messages.includes("member=ShowItems") && messages.includes('"' + expected + '"'),
            "Dolphin ShowItems for the exact downloaded file");
        } catch (error) {
          const stored = await panel.storage().catch(() => ({}));
          t.diagnostic(JSON.stringify({ expected, handoff: stored.runs?.[0]?.handoff, messages }));
          throw error;
        }
        assert.match(await readFile(file, "utf8"), /Review outline,pending/);
        await panel.close();
        await page.bringToFront();
        const historyPanel = await openPanel(root, page, extension);
        await until(async () => (await historyPanel.text("#history"))?.includes(task.name + " · Verified"),
          "durable verified result and file manager handoff");
        const { runs } = await historyPanel.storage();
        assert.ok(["pending", "requested"].includes(runs.find((item) => item.workflowId === id).handoff));
        await historyPanel.close();
      } finally {
        monitor.kill();
      }
    });
  } finally {
    try {
      await closeBrowser();
    } finally {
      lab.close();
      await rm(profile, { recursive: true, force: true });
    }
  }
});
