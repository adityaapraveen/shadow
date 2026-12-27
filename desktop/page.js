// Isolated world shared by WebKit and the explicitly paired Chrome document.
(() => {
  const url = location.href;
  const targets = [];
  const extension = !!globalThis.chrome?.runtime?.id;
  let channel;
  let active = !extension;
  let valid = true;
  const scoped = () => valid && location.href === url && window === top;
  const post = message => extension ? channel.postMessage({step:message}) :
    window.webkit.messageHandlers.observed.postMessage(JSON.stringify(message));
  addEventListener("pagehide", () => { valid = false; });
  function describe(node) {
    if (!node?.isConnected || node.ownerDocument !== document ||
        node.closest('[inert],[hidden],[aria-hidden=true],[aria-disabled=true],[contenteditable]') ||
        node.matches(':disabled') || !node.getClientRects().length ||
        getComputedStyle(node).visibility !== 'visible') return;
    let kind;
    if (node instanceof HTMLButtonElement && node.type === "button") kind = "press";
    if (node instanceof HTMLInputElement) {
      if (node.type === "checkbox" && !node.indeterminate) kind = "toggle";
      if (["text","search"].includes(node.type) && !node.readOnly &&
          ["","off"].includes(node.autocomplete)) kind = "fill";
    }
    if (!kind) return;
    const label = (node.getAttribute("aria-label") || (kind === "press" ? node.innerText :
      Array.from(node.labels || [], x => x.innerText).join(" "))).trim().replace(/\s+/g," ");
    if (!label || label.length > 100 || (kind === "fill" &&
        /password|passcode|secret|token|pin\b|otp|credential|verification.code|card|account|private.key|cvv|api.key/i
          .test([label,node.id,node.name,node.placeholder].join(" ")))) return;
    return {kind,label};
  }
  // Only a uniquely identified text input can survive DOM replacement.
  // Keep all hints inside this document. Never send selectors to the host.
  function uniqueInput(id) {
    const matches = document.querySelectorAll("#" + CSS.escape(id));
    return matches.length === 1 && matches[0] instanceof HTMLInputElement ? matches[0] : null;
  }
  function anchorFor(node,kind) {
    if (kind !== "fill" || !node.id || node.id.length > 128 || uniqueInput(node.id) !== node) return;
    return {id:node.id,parent:node.parentElement,form:node.form,type:node.type,name:node.name};
  }
  function observe(event) {
    if (!active || !scoped() || !event.isTrusted) return;
    const node = event.target.closest("button,input");
    const info = describe(node);
    if (!info || (info.kind === "press" ? "click" : "input") !== event.type) return;
    const previous = targets.at(-1);
    if (info.kind === "fill" && previous?.node === node && previous.label === info.label &&
        previous.kind === "fill") {
      post({...info,id:targets.length-1});
      return;
    }
    if (targets.length >= 32) return;
    const id = targets.push({...info,node,anchor:anchorFor(node,info.kind),checked:info.kind === "toggle" && node.checked}) - 1;
    post({...info,id,checked:targets[id].checked});
  }
  addEventListener("input",observe,true);
  addEventListener("click",observe,true);
  const stopCapture = () => { active = false; return true; };
  function resolve(id) {
    if (!scoped() || active) return;
    const item = targets[id];
    if (!item) return;
    let {node,anchor} = item;
    if (anchor) {
      const candidate = uniqueInput(anchor.id);
      if (!candidate || (node.isConnected && node !== candidate) ||
          candidate.parentElement !== anchor.parent || candidate.form !== anchor.form ||
          candidate.name !== anchor.name || candidate.type !== anchor.type) return;
      node = candidate;
    }
    const now = describe(node);
    if (!now || now.kind !== item.kind || now.label !== item.label) return;
    item.node = node;
    return item;
  }
  function bindSaved(items) {
    active = false;
    if (!scoped() || !Array.isArray(items) || items.length > 32) return false;
    const controls = document.querySelectorAll("input,button");
    if (controls.length > 2000) return false;
    const available = new Map();
    for (const node of controls) {
      const info = describe(node);
      if (!info) continue;
      const key = JSON.stringify([info.kind,info.label]);
      available.set(key,available.has(key) ? null : node);
    }
    const resolved = [];
    for (const item of items) {
      const node = available.get(JSON.stringify([item.kind,item.label]));
      if (!node) return false;
      resolved.push({...item,node,anchor:anchorFor(node,item.kind)});
    }
    targets.splice(0,targets.length,...resolved);
    return true;
  }
  const preflight = (ids,items) => (!items || bindSaved(items)) && ids.every(id => !!resolve(id));
  const applyStep = (id,value) => {
    const item = resolve(id);
    if (!item) return "failed";
    const {node,kind,checked} = item;
    if (kind === "fill") {
      if (typeof value !== "string" || (node.maxLength >= 0 && value.length > node.maxLength)) return "failed";
      node.value = value;
      node.dispatchEvent(new Event("input",{bubbles:true}));
      const live = resolve(id)?.node;
      if (!live || live.value !== value) return "failed";
      live.dispatchEvent(new Event("change",{bubbles:true}));
    } else {
      if (kind === "toggle" && node.checked === checked) return "matched";
      node.click();
      if (kind === "press") return "sent";
    }
    const live = resolve(id)?.node;
    return live && (kind === "fill" ? live.value === value : live.checked === checked)
      ? "changed" : "failed";
  };
  const actions = {stopCapture,preflight,applyStep};
  if (!extension) {
    Object.assign(globalThis,actions);
    return;
  }
  globalThis.releaseShadowTab?.();
  function release() {
    valid = active = false;
    targets.length = 0;
    removeEventListener("input",observe,true);
    removeEventListener("click",observe,true);
    chrome.runtime.onConnect.removeListener(connect);
    channel?.disconnect();
  }
  function connect(port) {
    if (!["shadow-desktop","shadow-restore"].includes(port.name) || channel || !scoped()) return;
    channel = port;
    active = port.name === "shadow-desktop";
    channel.onDisconnect.addListener(release);
    channel.onMessage.addListener(({operation,args,serial}) => {
      let status = "failed";
      try {
        if (Object.hasOwn(actions,operation)) status = String(actions[operation](...args));
      } finally {
        port.postMessage({serial,status});
      }
    });
  }
  globalThis.releaseShadowTab = release;
  chrome.runtime.onConnect.addListener(connect);
  addEventListener("pagehide",release,{once:true});
  return url;
})();
