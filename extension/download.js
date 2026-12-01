const action = "browser.download";
const verification = "browser.verify_download";
export const revealDownload = "filesystem.reveal_download";
export const downloadCapabilities = [action, verification];

export function downloadSession(send, signal) {
  let id;
  let objectUrl;
  return {
    async execute(operation, phase) {
      if (operation.action === verification) {
        if (phase === "checking") return "absent";
        if (id === undefined) return "download_failed";
        const [item] = await chrome.downloads.search({ id });
        if (!item || item.state === "interrupted") return "download_failed";
        if (item.state !== "complete") return "mismatch";
        return item.exists ? "match" : "download_failed";
      }

      const deadline = Date.now() + 3_000;
      const asset = await send("execute", { operation, deadline });
      if (signal.aborted) return "cancelled";
      if (typeof asset === "string") return asset;
      const bytes = Uint8Array.from(atob(asset.encoded), (character) => character.charCodeAt(0));
      objectUrl = URL.createObjectURL(new Blob([bytes], { type: asset.mime }));
      id = await chrome.downloads.download({
        url: objectUrl,
        filename: operation.value.split("/").at(-1),
        conflictAction: "uniquify",
        saveAs: false,
      });
      return "ok";
    },
    async reveal(operation) {
      if (operation.action !== revealDownload || id === undefined) return "failed";
      const [item] = await chrome.downloads.search({ id });
      if (signal.aborted) return "cancelled";
      if (item?.state !== "complete" || !item.exists) return "failed";
      chrome.downloads.show(id);
      return "requested";
    },
    async close(state) {
      try {
        if (state !== "verified" && id !== undefined) await chrome.downloads.cancel(id);
      } catch {
        // Chrome may already have ended the download.
      } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
    },
  };
}
