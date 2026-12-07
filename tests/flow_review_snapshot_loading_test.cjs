const fs = require("node:fs");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const source = fs.readFileSync(
  require("node:path").join(__dirname, "../FlowReview/script.js"),
  "utf8",
);
const start = source.indexOf("// Shared snapshot transport.");
const end = source.indexOf(
  "\nfunction refreshFlowReviewVisibleTaskList",
  start,
);
assert(start > 0 && end > start);
function setup() {
  const requests = [];
  const publications = [];
  const context = {
    Set,
    Date,
    Promise,
    dadosTarefas: [],
    refreshHomeFilterOptions() {
      publications.push(context.dadosTarefas);
    },
    fetch() {
      return new Promise((resolve, reject) =>
        requests.push({ resolve, reject }),
      );
    },
  };
  vm.createContext(context);
  vm.runInContext(source.slice(start, end), context);
  const respond = (index, tasks) =>
    requests[index].resolve({
      ok: true,
      json: async () => ({ tarefas: tasks }),
    });
  return { context, requests, publications, respond };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));
(async () => {
  let s = setup();
  const a = s.context.refreshFlowReviewTaskSnapshot(),
    b = s.context.refreshFlowReviewTaskSnapshot();
  assert.equal(a, b);
  assert.equal(s.requests.length, 1);
  s.respond(0, [{ id: 1 }]);
  await Promise.all([a, b]);
  assert.equal(s.publications.length, 1);
  s = setup();
  const first = s.context.refreshFlowReviewTaskSnapshot();
  const version = s.context.flowReviewInvalidateSnapshot();
  const second = s.context.refreshFlowReviewTaskSnapshot({
    minimumVersion: version,
  });
  s.respond(0, [{ id: "stale" }]);
  await tick();
  assert.equal(s.requests.length, 2);
  assert.equal(s.publications.length, 0);
  s.respond(1, [{ id: "fresh" }]);
  await Promise.all([first, second]);
  assert.equal(s.context.dadosTarefas[0].id, "fresh");
  await s.context.refreshFlowReviewTaskSnapshot({ minimumVersion: version });
  assert.equal(s.requests.length, 2);
  s = setup();
  const failure = s.context.refreshFlowReviewTaskSnapshot();
  s.requests[0].reject(new Error("offline"));
  await assert.rejects(failure, /offline/);
  const retry = s.context.refreshFlowReviewTaskSnapshot();
  assert.equal(s.requests.length, 2);
  s.respond(1, []);
  await retry;
  s = setup();
  const pending = s.context.refreshFlowReviewTaskSnapshot();
  s.context.flowReviewInvalidateSnapshot();
  s.context.flowReviewInvalidateSnapshot();
  s.context.flowReviewInvalidateSnapshot();
  s.respond(0, []);
  await tick();
  assert.equal(s.requests.length, 2);
  s.respond(1, []);
  await pending;
  assert.equal(s.requests.length, 2);
  const handlerStart = source.indexOf(
    "async function handleFlowReviewRealtimeEvent(",
  );
  const handlerEnd = source.indexOf("\n}", handlerStart) + 2;
  const seen = new Set();
  let fail = true;
  const realtime = {
    flowReviewRealtimeSeen: seen,
    getFlowReviewRealtimeScope: () => ({ taskOpen: false }),
    flowReviewEventBelongsToView: () => true,
    refreshFlowReviewVisibleTaskList() {},
    async refreshFlowReviewTaskSnapshot() {
      if (fail) throw new Error("offline");
    },
  };
  vm.createContext(realtime);
  vm.runInContext(source.slice(handlerStart, handlerEnd), realtime);
  const event = { event: "approval.updated", event_id: "event-1" };
  await assert.rejects(
    realtime.handleFlowReviewRealtimeEvent(event),
    /offline/,
  );
  assert.equal(seen.has("event-1"), false);
  fail = false;
  await realtime.handleFlowReviewRealtimeEvent(event);
  assert.equal(seen.has("event-1"), true);
  console.log(
    "OK: single flight, trailing refresh, stale response rejection, event consolidation and error recovery.",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
