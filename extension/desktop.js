// One loopback session, with an explicitly granted port per original document.
let current;
const maxTabs = 4;

const hex = bytes => Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
const encode = text => new TextEncoder().encode(text);
const access = url => ({origins:[url.protocol+"//"+url.hostname+"/*"]});

async function rememberPage(url,digest) {
  if (!await chrome.permissions.contains(access(url))) throw new Error();
  await chrome.storage.local.setAccessLevel({accessLevel:"TRUSTED_CONTEXTS"});
  const {navigationKey = hex(crypto.getRandomValues(new Uint8Array(32)))} =
    await chrome.storage.local.get("navigationKey");
  await chrome.storage.local.set({navigationKey,["page:"+digest]:url.href});
  return navigationKey;
}

async function launch(sender,reply) {
  const match = /^http:\/\/127\.0\.0\.1:(\d{4,5})\/shadow-launch\/([a-f0-9]{32})$/.exec(sender.url);
  if (!match || sender.frameId !== 0 || !sender.tab || current) return reply(false);
  const [,port,nonce] = match;
  const {navigationKey} = await chrome.storage.local.get("navigationKey");
  if (!navigationKey) return reply(false);
  const key = await crypto.subtle.importKey("raw",encode(navigationKey),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const sign = async role => hex(await crypto.subtle.sign("HMAC",key,encode(role+":"+port+":"+nonce)));
  const client = await sign("client"), proof = await sign("server");
  if (current) return reply(false);
  const socket = new WebSocket("ws://127.0.0.1:"+port+"/pair");
  session(socket,null,proof,async ready=>{
    reply(ready);
    if (!ready || !sender.documentId) return;
    try {
      const id = sender.tab.id;
      const sameDocument = await chrome.tabs.sendMessage(id,{type:"finishLaunch"},{documentId:sender.documentId});
      if (sameDocument === true) await chrome.tabs.remove(id);
    } catch {
      // The invitation was already closed or replaced. Leave other pages alone.
    }
  });
  socket.onopen = () => socket.send(JSON.stringify({client,protocol:3}));
}

async function addresses(expected) {
  if (!Array.isArray(expected) || !expected.length || expected.length > maxTabs) throw new Error();
  return Promise.all(expected.map(async ({origin,digest})=>{
    const name = "page:"+digest;
    const url = new URL((await chrome.storage.local.get(name))[name]);
    if (url.origin !== origin || hex(await crypto.subtle.digest("SHA-256",encode(url.href))) !== digest ||
        !await chrome.permissions.contains(access(url))) throw new Error();
    return url.href;
  }));
}

function session(socket, first, proof, reply) {
  const tabs = [];
  let expected, authenticating = false;
  let heartbeat, pending, joining = false, recording = true, ready = false;
  const timeout = setTimeout(close, first ? 5000 : 30000);

  function close() {
    if (current?.close !== close) return;
    current = null;
    clearTimeout(timeout);
    clearInterval(heartbeat);
    for (const tab of tabs) {
      tab.port.disconnect();
      chrome.action.setBadgeText({tabId:tab.id,text:""}).catch(()=>{});
    }
    socket.close();
    if (!ready) reply(false);
  }

  function send(data) {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(data));
  }

  function receive(slot, data) {
    if (data.step) {
      if (recording && !expected) send({slot,step:data.step});
      return;
    }
    if (!pending || data.serial !== pending.serial || !pending.waiting.delete(slot)) return;
    if (pending.group && data.status !== "true") pending.failed = true;
    if (!pending.waiting.size) {
      send({serial:data.serial,status:pending.failed ? "failed" : data.status});
      pending = null;
    }
  }

  function canAdd(id) {
    return current?.close === close && recording && !joining && tabs.length < (expected?.length || maxTabs) &&
      !tabs.some(tab => tab.id === id);
  }

  async function add(message) {
    if (!canAdd(message.tabId)) return false;
    joining = true;
    try {
      const url = new URL(message.url);
      if (url.search || url.hash || url.username || url.password ||
          !(url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1"))) return false;
      const digest = hex(await crypto.subtle.digest("SHA-256",encode(url.href)));
      if (expected && expected[tabs.length]?.digest !== digest) return false;
      const [frame] = await chrome.scripting.executeScript({
        target:{tabId:message.tabId,documentIds:[message.documentId]}, files:["page.js"],
      });
      if (!recording || current?.close !== close || frame.documentId !== message.documentId ||
          frame.result !== message.url) return false;
      const navigationKey = message.remember ? await rememberPage(url,digest) : undefined;
      if (current?.close !== close) return false;
      const slot = tabs.length;
      const port = chrome.tabs.connect(message.tabId, {documentId:frame.documentId,name:expected ? "shadow-restore" : "shadow-desktop"});
      tabs.push({port,id:message.tabId});
      port.onDisconnect.addListener(close);
      port.onMessage.addListener(payload => receive(slot,payload));
      send({slot,origin:url.origin,digest,navigationKey});
      chrome.action.setBadgeText({tabId:message.tabId,text:(expected ? "" : "REC")+(slot+1)}).catch(close);
      return true;
    } finally {
      joining = false;
    }
  }

  async function reopen() {
    const urls = await addresses(expected);
    for (const url of urls) {
      if (current?.close !== close) return false;
      const {id} = await chrome.tabs.create({url,active:true});
      while (current?.close === close) {
        const tab = await chrome.tabs.get(id);
        if (tab.status === "complete" && tab.url && tab.url !== "about:blank") {
          if (tab.url !== url) return false;
          const [frame] = await chrome.scripting.executeScript({target:{tabId:id},func:()=>location.href});
          if (frame.result !== url || !await add({tabId:id,url,documentId:frame.documentId})) return false;
          break;
        }
        await new Promise(resolve=>setTimeout(resolve,100));
      }
    }
    return current?.close === close;
  }

  function dispatch({operation,args,serial}) {
    if (operation === "stopCapture") {
      recording = false;
      tabs.forEach((tab,slot) => {
        chrome.action.setBadgeText({tabId:tab.id,text:String(slot+1)}).catch(close);
      });
    }
    if (operation === "applyStep") {
      const [[slot,id],value] = args;
      pending = {serial,waiting:new Set([slot])};
      tabs[slot].port.postMessage({operation,serial,args:[id,value]});
      return;
    }
    if (!["stopCapture","preflight"].includes(operation)) return close();
    pending = {serial,group:true,waiting:new Set(tabs.keys())};
    tabs.forEach(({port},slot) => {
      const local = operation === "preflight" ?
        [args[0].filter(([index])=>index===slot).map(([,id])=>id)] : [];
      if (operation === "preflight" && expected) local.push(args[1][slot]);
      port.postMessage({operation,serial,args:local});
    });
  }

  current = {close,canAdd:id=>ready && canAdd(id),add};
  socket.onclose = socket.onerror = close;
  socket.onmessage = async event => {
    try {
      const data = JSON.parse(event.data);
      if (ready) return dispatch(data);
      if (authenticating) return close();
      authenticating = true;
      expected = data.expected;
      if (data.proof !== proof || data.protocol !== 3 || !await (first ? add(first) : reopen())) return close();
      heartbeat = setInterval(()=>send({}), 20000);
      clearTimeout(timeout);
      ready = true;
      reply(true);
    } catch {
      close();
    }
  };
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type === "launch") {
    launch(sender,reply).catch(()=>reply(false));
    return true;
  }
  if (sender.url !== chrome.runtime.getURL("panel.html")) return;
  if (message.type === "forgetPages" && !current) {
    chrome.storage.local.get().then(data=>chrome.storage.local.remove(
      Object.keys(data).filter(k=>k==="navigationKey" || k.startsWith("page:"))
    )).then(()=>reply(true),()=>reply(false));
    return true;
  }
  if (message.type === "status") {
    reply({connected:!!current,canAdd:!!current?.canAdd(message.tabId)});
    return;
  }
  if (message.type === "detach") {
    current?.close();
    reply(true);
    return;
  }
  if (message.type === "add" && current?.canAdd(message.tabId)) {
    current.add(message).then(reply,()=>reply(false));
    return true;
  }
  if (message.type !== "pair" || current || !/^\d{1,5}\.[\w-]{22}\.[\w-]{22}$/.test(message.code)) {
    reply(false);
    return;
  }
  const [port, client, proof] = message.code.split(".");
  if (+port < 1024 || +port > 65535) { reply(false); return; }
  const socket = new WebSocket("ws://127.0.0.1:" + port + "/pair");
  session(socket,message,proof,reply);
  socket.onopen = () => socket.send(JSON.stringify({client,protocol:3}));
  return true;
});
