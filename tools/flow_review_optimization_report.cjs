const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.join(__dirname, ".."),
  dir = path.join(root, "tmp/flow-review-optimization");
const old = JSON.parse(
  fs.readFileSync(path.join(root, "tmp/flow-review-diagnostic/summary.json")),
);
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
function blocks(report) {
  const counts = {
    base: 0,
    sla: 0,
    shared_history: 0,
    priority: 0,
    pending: 0,
    runtime_migration: 0,
  };
  for (const q of report.trace) {
    if (q.blocked || q.prepare_ms > 0) continue;
    const k = q.stack.includes("flow_review_pending_enrich")
      ? "pending"
      : q.stack.includes("flow_review_prioridade_enriquecer")
        ? "priority"
        : q.stack.some((s) =>
              /^(fr_approval_media_ensure_schema|pdf_approval_ensure_schema)$/.test(
                s,
              ),
            )
          ? "runtime_migration"
          : q.stack.includes("flow_review_historicos_lote")
            ? "shared_history"
            : /FROM sla_funcao/.test(q.sql)
              ? "sla"
              : "base";
    counts[k]++;
  }
  return counts;
}
const profiles = {
  broad: "broad",
  heavy: "restricted_heavy",
  small: "restricted_small",
  special: "restricted_special",
  function5: "function5",
};
const report = {
  environment:
    "PHP 8.3.8 local -> remote MySQL 8.0.46, 3 sequential samples/profile; no production HTTP endpoint called",
  profiles: {},
  equivalence: [],
  limitations: [
    "Frozen functional fixture uses MariaDB 10.4.32; production plans/performance measured on MySQL 8.0.46.",
    "No interactive end-to-end browser test or production migration/deployment.",
    "One unrelated pre-existing StartRequirementPolicyTest failure in PaginaPrincipal/scriptIndex.js.",
  ],
};
for (const [name, oldName] of Object.entries(profiles)) {
  const runs = [1, 2, 3].map((i) =>
    JSON.parse(
      fs.readFileSync(
        path.join(dir, "remote/optimized-" + name + "-" + i + ".json"),
      ),
    ),
  );
  assert(runs.every((r) => !r.error && r.blocked_writes === 0));
  const prior = old.scenarios[oldName];
  report.profiles[name] = {
    uid: runs[0].uid,
    cid: runs[0].cid,
    before_ms: prior.median_wall_ms,
    after_ms: median(runs.map((r) => r.wall_ms)),
    after_range_ms: [
      Math.min(...runs.map((r) => r.wall_ms)),
      Math.max(...runs.map((r) => r.wall_ms)),
    ],
    before_queries: prior.sql_count[0],
    after_queries: runs[0].sql_count,
    tasks: runs[0].tasks,
    before_blocks: blocks(
      JSON.parse(
        fs.readFileSync(
          path.join(
            root,
            "tmp/flow-review-diagnostic",
            prior.samples[1] + ".json",
          ),
        ),
      ),
    ),
    after_blocks: blocks(runs[1]),
    after_sql_ms: median(runs.map((r) => r.sql_execute_ms + r.sql_prepare_ms)),
    after_timing_ms: Object.fromEntries(
      ["base", "priority", "pending", "total"].map((k) => [
        k,
        median(runs.map((r) => r.server_timing_ms[k])),
      ]),
    ),
    requirement_evaluations:
      runs[0].helpers_ms.motor_requisitos_avaliar_funcao_imagem?.length || 0,
  };
}
for (const name of [
  "broad",
  "heavy",
  "small",
  "special",
  "function5",
  "direction",
]) {
  const read = (label) =>
    JSON.parse(
      fs.readFileSync(
        path.join(dir, "results", label + "-" + name + ".payload.json"),
      ),
    );
  for (const phase of ["stage1", "stage2", "stage3"])
    assert.deepStrictEqual(read(phase), read("baseline"), name + " " + phase);
  assert.deepStrictEqual(
    read("optimized-edge"),
    read("baseline-edge"),
    name + " edge",
  );
  report.equivalence.push({
    profile: name,
    stages: ["stage1", "stage2", "stage3", "edge"],
    result: "entire JSON identical with frozen clock; no ignored fields",
    tasks: read("optimized-edge").tarefas.length,
  });
}
fs.writeFileSync(
  path.join(dir, "comparison.json"),
  JSON.stringify(report, null, 2),
);
console.log(JSON.stringify(report, null, 2));
