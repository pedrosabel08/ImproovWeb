// Controlled reproduction using the actual snapshot loader; no HTTP or database access.
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(
  path.join(__dirname, "../FlowReview/script.js"),
  "utf8",
);
const legacy = source.includes(
  "async function refreshFlowReviewTaskSnapshot()",
);
const start = legacy
  ? source.indexOf("async function refreshFlowReviewTaskSnapshot()")
  : source.indexOf("// Shared snapshot transport.");
const end = legacy
  ? source.indexOf("\n}", start) + 2
  : source.indexOf("\nfunction refreshFlowReviewVisibleTaskList", start);
if (start < 0 || end < start) throw new Error("Snapshot function not found");
const stats = { requests: 0, active: 0, max_active: 0 };
const sandbox = {
  Set,
  Date,
  dadosTarefas: [],
  refreshHomeFilterOptions() {},
  async fetch(url, options) {
    if (url !== "atualizar.php") throw new Error("Unexpected endpoint");
    stats.requests++;
    stats.active++;
    stats.max_active = Math.max(stats.max_active, stats.active);
    await new Promise((resolve) => setTimeout(resolve, 30));
    stats.active--;
    return {
      ok: true,
      async json() {
        return { tarefas: [] };
      },
    };
  },
};
vm.createContext(sandbox);
vm.runInContext(source.slice(start, end), sandbox);
(async () => {
  await Promise.all([
    sandbox.refreshFlowReviewTaskSnapshot(),
    sandbox.refreshFlowReviewTaskSnapshot(),
  ]);
  const expected = legacy ? 2 : 1;
  if (stats.requests !== expected || stats.max_active !== expected)
    throw new Error("Unexpected overlap behavior");
  const report = {
    test: "two concurrent invocations of the production snapshot loader",
    transport: "mock fetch, 30ms; no browser/network/database",
    ...stats,
    conclusion: legacy
      ? "legacy loader can overlap"
      : "shared in-flight promise prevents duplicate requests",
  };
  const target = process.argv[2];
  if (target) fs.writeFileSync(target, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
})();
