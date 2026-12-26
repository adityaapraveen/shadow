// Extension worker owns the loopback connection after the action popup closes.
let current;
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.url !== chrome.runtime.getURL("panel.html")) return;
  if (message.type === "status") {
    reply({connected: !!current});
    return;
  }
  if (message.type === "detach") {
    current?.close();
    reply(true);
    return;
  }
  if (message.type !== "pair" || current || !/^\d{1,5}\.[\w-]{22}\.[\w-]{22}$/.test(message.code)) {
    reply(false);
    return;
  }
  const [port, client, proof] = message.code.split(".");
  if (+port < 1024 || +port > 65535) { reply(false); return; }
  const socket = new WebSocket("ws://127.0.0.1:" + port + "/pair");
  let channel, heartbeat, ready = false;
  const timeout = setTimeout(close, 5000);
  function close() {
    if (current?.close !== close) return;
    current = null;
    clearTimeout(timeout);
    clearInterval(heartbeat);
    channel?.disconnect();
    socket.close();
    chrome.action.setBadgeText({tabId:message.tabId,text:""}).catch(()=>{});
    if (!ready) reply(false);
  }
  current = {close};
  socket.onclose = socket.onerror = close;
  socket.onopen = () => socket.send(JSON.stringify({client}));
  socket.onmessage = async event => {
    try {
      const data = JSON.parse(event.data);
      if (ready) {
        if (data.operation === "stopCapture") {
          chrome.action.setBadgeText({tabId:message.tabId,text:""});
        }
        channel.postMessage(data);
        return;
      }
      if (data.proof !== proof) return close();
      const [frame] = await chrome.scripting.executeScript({
        target:{tabId:message.tabId}, files:["page.js"],
      });
      if (current?.close !== close || frame.documentId !== message.documentId ||
          frame.result !== message.url) return close();
      const url = new URL(frame.result);
      if (url.search || url.hash || url.username || url.password ||
          !(url.protocol === "https:" || (url.protocol === "http:" && url.hostname === "127.0.0.1"))) return close();
      channel = chrome.tabs.connect(message.tabId, {documentId:frame.documentId,name:"shadow-desktop"});
      channel.onDisconnect.addListener(close);
      channel.onMessage.addListener(payload => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
      });
      socket.send(JSON.stringify({origin:new URL(message.url).origin}));
      heartbeat = setInterval(()=>socket.send("{}"), 20000);
      clearTimeout(timeout);
      ready = true;
      chrome.action.setBadgeText({tabId:message.tabId,text:"REC"});
      reply(true);
    } catch {
      close();
    }
  };
  return true;
});
