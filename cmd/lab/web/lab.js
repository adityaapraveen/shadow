const byId = (id) => document.getElementById(id);
const setStatus = (label, text) => {
  document.querySelector('[aria-label="' + label + '"]').textContent = text;
};
const faults = new URLSearchParams(location.search);
if (faults.get("download") === "changed") byId("report-download").href = "/another-report.csv";
if (faults.get("download") === "redirect") byId("report-download").href = "/redirect-report.csv";
if (faults.has("duplicate")) {
  const duplicate = byId("pending").cloneNode(true);
  duplicate.id = "another-pending-button";
  byId("pending").after(duplicate);
}
if (faults.has("rename")) byId("pending").textContent = "Filter outstanding items";
for (const button of document.querySelectorAll("#pending, #another-pending-button")) {
  button.addEventListener("click", () => {
    byId("queue").lastElementChild.hidden = true;
    setStatus("Queue view", faults.has("wrong") ? "Could not filter queue" : "Showing pending items");
  });
}
byId("draft").addEventListener("click", () => {
  setStatus("Draft preview", byId("title").value || "Enter a draft title");
});
let weekly = false;
byId("weekly").addEventListener("click", () => {
  weekly = true;
  setStatus("Report preview", "Weekly report selected");
});
byId("generate").addEventListener("click", () => {
  if (!weekly) return;
  setStatus("Report preview", "Generating report");
  setTimeout(() => setStatus("Report preview", "Weekly preview ready"), 1_400);
});
