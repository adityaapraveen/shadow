// A document-specific acknowledgement lets the worker dismiss only the launch page.
// The loopback script grant alone does not expose tab URLs to chrome.tabs.get().
const invitation = location.href;
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message.type === "finishLaunch") reply(location.href === invitation && history.length === 1);
});
chrome.runtime.sendMessage({type:"launch"}).catch(()=>{});
