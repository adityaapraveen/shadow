// Only the worker can authenticate the desktop invitation. Never read page content.
chrome.runtime.sendMessage({type:"launch"}).catch(()=>{});
