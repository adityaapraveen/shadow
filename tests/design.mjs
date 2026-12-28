import { chromium } from "playwright";
import { readFile, mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import { join } from "node:path";
const browser = await chromium.launch({executablePath:process.env.SHADOW_BROWSER,chromiumSandbox:true});
await mkdir("dist/design",{recursive:true});
try {
  for (const [width,height] of [[1280,850],[390,844]]) {
    for(const target of process.argv.slice(2)) {
      const page=await browser.newPage({viewport:{width,height}, reducedMotion:width<500?"reduce":"no-preference"});
      const errors=[];
      page.on("pageerror",err=>errors.push(err.message));
      await page.route("http://preview.test/**",async route=>{
        const file=new URL(route.request().url()).pathname.slice(1)||"index.html";
        if (!/^[a-z.-]+$/.test(file)) return route.abort();
        const data=await readFile(join("dist",target==="desktop"?"desktop/ui":target,file),"utf8");
        await route.fulfill({contentType:file.endsWith(".html")?"text/html":file.endsWith(".js")?"text/javascript":"text/css",body:data.replaceAll("shadow:","'self'")});
      });
      if(target==="desktop") await page.addInitScript(()=>{
        window.webkit={messageHandlers:{shadow:{postMessage(raw){
          const {id,op,inputs,rows}=JSON.parse(raw);
          if(op==="watchReplay") window.testBindings=rows || inputs;
          if(op==="taskOpen") window.openRequest=JSON.parse(raw);
          const value=op==="taskList"?[{name:"Prepare drawings",id:"sample",count:3,chrome:true,automatic:true,
            apps:["Canvas"],origins:["https://example.org","https://example.org"]}]:
            op==="taskOpen"?{steps:[{app:"Canvas",kind:"toggle",label:"Show grid"}],pairing:"Opening Chrome tabs"}:
            op==="watchReplay"?{recording:false,running:true,steps:[]}:op==="watch"?{recording:true,steps:[]}:
            op==="watchStop"?{recording:false,steps:[{app:"Canvas",label:"Show grid",checked:true},{app:"Editor",label:"Snap to grid",checked:true}]}:
            op==="list"?{workflows:[],runs:[],media:[]}:{source:"weekly-report.txt",folder:"/tmp/practice"};
          queueMicrotask(()=>window.shadowReply(id,{value}));
        }}}};
      });
      await page.goto("http://preview.test/");
      await page.waitForTimeout(1250);
      await page.screenshot({path:"dist/design/"+target+"-"+width+".png",fullPage:true});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && [...document.querySelectorAll('button,a')].filter(x=>x.offsetWidth).every(x=>x.getBoundingClientRect().right<=innerWidth+1)),true);
      if(target==="site"){
        assert.match(await page.getByRole("link",{name:"Chrome extension",exact:true}).getAttribute("href"), /v0\.15\.1-preview\.1\/shadow-chromium\.zip$/);
        await page.click("#try-run");
        const switches = page.getByRole("switch");
        await switches.first().click();
        await switches.last().click();
        await page.click("#try-run");
        await page.getByText("You changed Show grid and Snap to grid.").waitFor({timeout:3000});
        await page.click("#try-run");
        await page.getByText("Replayed all 2 changes.").waitFor({timeout:3000});
        assert.ok(await switches.first().isChecked() && await switches.last().isChecked());
        await page.click("#reset-demo");
        assert.ok(!await switches.first().isChecked());
        await page.click("#try-run");
        await page.fill("#draft-title","Teaching only");
        await page.click("#preview-title");
        await page.click("#try-run");
        assert.equal(await page.inputValue("#draft-title"),"");
        assert.equal(await page.textContent("#preview-result"),"");
        await page.fill("#draft-title","New sketch");
        await page.click("#try-run");
        await page.getByText("Replayed all 2 changes.").waitFor({timeout:3000});
        assert.equal(await page.textContent("#preview-result"),"New sketch");
        await page.click("a[href='#workflows']");
        await page.getByText("Play or pause VLC",{exact:true}).click();
        assert.equal(await page.locator("details[open] summary").textContent(),"Play or pause VLC");
        assert.match(await page.locator(".pitch a.primary").getAttribute("href"), /shadow_0\.15\.1_amd64\.deb$/);
      }
      if(target==="site"){
        await page.goto(new URL("practice.html",page.url()).href);
        await page.getByLabel("Drawing title").fill("Coastal range");
        await page.getByLabel("Show grid").check();
        await page.getByRole("button",{name:"Preview"}).click();
        assert.equal(await page.textContent("output"),"Coastal range");
        for (const title of ["Summit","Lagoon","Harbor"]) {
          await page.getByLabel("Drawing title").fill(title);
          await page.getByRole("button",{name:"Preview"}).click();
        }
        assert.equal(await page.textContent("#count"),"4 previews");
        assert.equal(await page.textContent("output"),"Harbor");
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await page.screenshot({path:"dist/design/practice-"+width+".png",fullPage:true});
      }
      if(target==="desktop"){
        await page.getByRole("button",{name:"Open and review"}).click();
        assert.equal(await page.evaluate(()=>window.openRequest.automatic),true);
        assert.equal(await page.isDisabled("#watch"),true);
        assert.equal(await page.isVisible("#pair-help"),false);
        await page.evaluate(()=>window.recordingChanged({steps:[]}));
        await page.click("#watch");
        await page.click("#watch");
        await page.locator("#watch-summary").waitFor();
        assert.equal(await page.locator("#watch-summary p").count(),2);
        await page.screenshot({path:"dist/design/summary-"+width+".png",fullPage:true});
        await page.evaluate(()=>window.recordingChanged({steps:[
          {kind:"fill",app:"Canvas",label:"Title"},
          {kind:"fill",app:"Web · example.org",label:"Drawing",web:true},
          {kind:"press",app:"Web · example.org",label:"Preview",web:true},
          {kind:"fill",app:"Editor",label:"Title"}
        ]}));
        const sources = page.locator("#watch-steps select");
        assert.equal(await sources.first().inputValue(),"");
        await page.locator("[data-fill='0']").fill("Sketch");
        await sources.first().selectOption("0");
        assert.ok(await page.locator("[data-fill='1']").isDisabled());
        await sources.last().selectOption("1");
        await sources.last().selectOption("");
        await page.locator("[data-fill='3']").fill("Draft");
        await page.locator("[data-fill='0']").fill("Revised");
        await page.click("#watch");
        assert.deepEqual(await page.evaluate(()=>window.testBindings),{"0":"Revised","1":"Revised","3":"Draft"});
        await page.evaluate(()=>window.recordingChanged({steps:[
          {kind:"fill",app:"Canvas",label:"Title"},
          {kind:"fill",app:"Chrome 1",label:"Drawing",web:true},
          {kind:"press",app:"Chrome 1",label:"Preview",web:true},
          {kind:"fill",app:"Editor",label:"Project"}
        ]}));
        await sources.first().selectOption("0");
        await page.check("#repeat");
        await page.fill("#rows","One\tA\nTwo");
        assert.match(await page.textContent("#row-count"), /Row 2/);
        await page.check("#allow-repeat");
        await page.fill("#rows","One\tA\nTwo\tB\n");
        assert.ok(!await page.isChecked("#allow-repeat"));
        assert.match(await page.textContent("#row-count"), /2 button presses/);
        await page.check("#allow-repeat");
        await page.screenshot({path:"dist/design/batch-"+width+".png",fullPage:true});
        await page.click("#watch");
        assert.deepEqual(await page.evaluate(()=>window.testBindings),[
          {"0":"One","1":"One","3":"A"},{"0":"Two","1":"Two","3":"B"}]);
        assert.equal(await page.inputValue("#rows"),"");
        await page.evaluate(()=>window.recordingChanged({steps:[]}));
        await page.click("#first-media");await page.locator("#media").waitFor();
        await page.click("#nav-workflows");await page.click("#sample");await page.locator("#editor").waitFor();
        await page.screenshot({path:"dist/design/editor-"+width+".png",fullPage:true});
      }
      assert.deepEqual(errors,[]);
      console.log(target,width,"passed");
      await page.close();
    }
  }
} finally {await browser.close();}
