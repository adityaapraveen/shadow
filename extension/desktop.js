// One loopback session, with an explicitly granted port per original document.
let current;
const maxTabs = 4;

function session(socket, first, proof, reply) {
  const tabs = [];
  let expected;
  let heartbeat, pending, joining = false, recording = true, ready = false;
  const timeout = setTimeout(close, 5000);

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
      const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(url.href));
      const digest = Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,"0")).join("");
      if (expected && expected[tabs.length]?.digest !== digest) return false;
      const [frame] = await chrome.scripting.executeScript({
        target:{tabId:message.tabId,documentIds:[message.documentId]}, files:["page.js"],
      });
      if (!recording || current?.close !== close || frame.documentId !== message.documentId ||
          frame.result !== message.url) return false;
      const slot = tabs.length;
      const port = chrome.tabs.connect(message.tabId, {documentId:frame.documentId,name:expected ? "shadow-restore" : "shadow-desktop"});
      tabs.push({port,id:message.tabId});
      port.onDisconnect.addListener(close);
      port.onMessage.addListener(payload => receive(slot,payload));
      send({slot,origin:url.origin,digest});
      chrome.action.setBadgeText({tabId:message.tabId,text:(expected ? "" : "REC")+(slot+1)}).catch(close);
      return true;
    } finally {
      joining = false;
    }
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
      expected = data.expected;
      if (data.proof !== proof || data.protocol !== 3 || !await add(first)) return close();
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
  if (sender.url !== chrome.runtime.getURL("panel.html")) return;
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
