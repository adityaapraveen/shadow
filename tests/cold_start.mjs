// Teach on public practice pages using a dedicated, persistently installed extension.
import { chromium } from "playwright";
import { openPanel, until } from "./chrome_helpers.mjs";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const profile = process.env.SHADOW_TEACH_PROFILE;
const urls = ["https://adityaapraveen.github.io/shadow/practice.html",
  "https://www.selenium.dev/selenium/web/web-form.html"];

if (process.argv[2] === "verify") {
  const port = readFileSync(profile+"/DevToolsActivePort","utf8").split("\n")[0];
  assert.match(port,/^\d+$/);
  const browser = await chromium.connectOverCDP("http://127.0.0.1:"+port,{noDefaults:true});
  const root = await browser.newBrowserCDPSession();
  try {
    const pages = browser.contexts()[0].pages();
    const [drawing,form] = urls.map(url=>pages.find(page=>page.url()===url));
    assert.equal(pages.filter(page=>page.url().includes("/shadow-launch/")).length,0);
    assert.equal(await drawing.textContent("output"),"Cold replay");
    assert.equal(await drawing.textContent("#count"),"1 preview");
    assert.equal(await form.locator("#my-check-2").isChecked(),true);
  } finally {
    await root.send("Browser.close");
  }
  process.exit(0);
}

const code = readFileSync(0,"utf8").trim();
const ctx = await chromium.launchPersistentContext(process.env.SHADOW_TEACH_PROFILE,{
  executablePath:"/usr/bin/google-chrome",timeout:14000,headless:false,chromiumSandbox:true,
  ignoreDefaultArgs:["--disable-extensions"], args:["--ozone-platform=x11","--enable-unsafe-extension-debugging"]
});
try {
  ctx.setDefaultTimeout(6000);
  const root = await ctx.browser().newBrowserCDPSession();
  const {extensions} = await root.send("Extensions.getExtensions");
  const shadow = extensions.find(item=>item.name==="Shadow" && item.enabled);
  console.log("Extension version",shadow?.version);
  assert.ok(shadow,"Install Shadow persistently in the dedicated test profile first");
  const settings = ctx.pages()[0];
  await settings.goto("chrome://extensions/");
  await settings.locator("extensions-item#"+shadow.id+" #dev-reload-button").click();
  await until(()=>ctx.serviceWorkers().find(w=>w.url().includes(shadow.id)),"reloaded extension");
  for (const [index,url] of urls.entries()) {
    const page = index ? await ctx.newPage() : ctx.pages()[0];
    console.log("Opening practice site",index);
    await page.goto(url,{waitUntil:"domcontentloaded",timeout:12000});
    await page.bringToFront();
    const popup = await openPanel(root,page,shadow.id);
    await popup.click("#reopen");
    if (!index) await popup.set("#code",code);
    await popup.click(index ? "#add-tab" : "#join").catch(e=>{
      if (!/closed|Target|Session/.test(e.message)) throw e;
    });
    const worker = ctx.serviceWorkers().find(w=>w.url().includes(shadow.id));
    await until(()=>worker.evaluate(async number=>{
      const [tab] = await chrome.tabs.query({active:true,lastFocusedWindow:true});
      return tab && await chrome.action.getBadgeText({tabId:tab.id})==="REC"+number;
    },index+1),"recording tab");
    console.log("Paired",index);
    if (index) await page.locator("#my-check-2").check();
    else {
      await page.locator("#title").fill("Synthetic drawing");
      await page.getByRole("button",{name:"Preview"}).click();
    }
  }
} finally {
  await ctx.close();
}
