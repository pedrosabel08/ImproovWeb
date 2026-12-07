const fs = require("node:fs");
const path = require("node:path");
const dir = path.resolve(process.argv[2] || "tmp/flow-review-diagnostic");
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const sum = (values) => values.reduce((a, b) => a + b, 0);
const groups = {
  broad: ["broad-2", "broad-3", "broad-4"],
  restricted_heavy: [
    "restricted-heavy-1",
    "restricted-heavy-2",
    "restricted-heavy-3",
  ],
  restricted_small: [
    "restricted-small-1",
    "restricted-small-2",
    "restricted-small-3",
  ],
  restricted_special: [
    "restricted-special-1",
    "restricted-special-2",
    "restricted-special-3",
  ],
  function5: ["function5-1", "function5-2", "function5-3"],
};
const summary = {
  methodology: {
    transport:
      "CLI PHP 8.3.8 local to remote MySQL 8.0.46, using real configured database",
    samples_per_scenario: 3,
    safety:
      "write SQL intercepted before dispatch; session TRANSACTION READ ONLY; original HTTP endpoint never called",
    timing_scope:
      "instrumented endpoint body + helper includes; excludes session bootstrap and connection (measured separately)",
    sql_duration:
      "client elapsed prepare and execute/query, includes network; not pure server execution time",
    maintenance:
      "blocked UPDATE duration unavailable; read-only candidate scan found zero matching rows",
    limitations: [
      "no production HTTP TTFB/HAR capture",
      "no production overlap frequency measured",
      "all returned tasks in these snapshots were images; animation load path unrepresented",
      "performance_schema denied with code 1142",
      "broad-1 excluded due to initial diagnostic counter/timer defects; no database or product code changes",
    ],
  },
  scenarios: {},
};
for (const [name, labels] of Object.entries(groups)) {
  const runs = labels.map((label) =>
    JSON.parse(fs.readFileSync(path.join(dir, label + ".json"))),
  );
  if (runs.some((r) => r.error || r.blocked_writes !== 1))
    throw new Error("Unexpected diagnostic outcome");
  const stat = (key) => median(runs.map((r) => r[key]));
  const helpers = {};
  for (const fn of Object.keys(runs[0].helpers_ms))
    helpers[fn] = {
      median_total_ms: median(runs.map((r) => sum(r.helpers_ms[fn] || []))),
      calls: runs.map((r) => (r.helpers_ms[fn] || []).length),
    };
  summary.scenarios[name] = {
    uid: runs[0].uid,
    cid: runs[0].cid,
    samples: labels,
    median_wall_ms: stat("wall_ms"),
    min_wall_ms: Math.min(...runs.map((r) => r.wall_ms)),
    max_wall_ms: Math.max(...runs.map((r) => r.wall_ms)),
    median_connect_ms: stat("connect_ms"),
    server_timing_median_ms: Object.fromEntries(
      ["base", "priority", "pending", "total"].map((k) => [
        k,
        median(runs.map((r) => r.server_timing_ms[k])),
      ]),
    ),
    sql_count: runs.map((r) => r.sql_count),
    median_sql_execute_ms: stat("sql_execute_ms"),
    median_sql_prepare_ms: stat("sql_prepare_ms"),
    median_sql_combined_ms: median(
      runs.map((r) => r.sql_execute_ms + r.sql_prepare_ms),
    ),
    tasks: runs.map((r) => r.tasks),
    json_bytes: runs.map((r) => r.json_bytes),
    gzip_bytes: runs.map((r) => r.json_gzip_bytes),
    helpers,
  };
}
const reference = JSON.parse(fs.readFileSync(path.join(dir, "broad-2.json")));
const queries = {};
for (const q of reference.trace) {
  if (q.blocked) continue;
  const key = q.sql.replace(/\s+/g, " ").trim();
  const g = (queries[key] ??= {
    sql: key,
    executions: 0,
    prepares: 0,
    execute_ms: 0,
    prepare_ms: 0,
    params: new Set(),
  });
  if (q.prepare_ms > 0) {
    g.prepares++;
    g.prepare_ms += q.prepare_ms;
  } else {
    g.executions++;
    g.execute_ms += q.ms;
    g.params.add(JSON.stringify(q.params));
  }
}
summary.repeated_queries = Object.values(queries)
  .filter((q) => q.executions > 1)
  .map((q) => ({
    ...q,
    params: undefined,
    distinct_parameter_sets: q.params.size,
    redundant_same_parameter_calls: q.executions - q.params.size,
    total_client_ms: q.execute_ms + q.prepare_ms,
  }))
  .sort((a, b) => b.total_client_ms - a.total_client_ms);
summary.exact_duplicate_calls = sum(
  summary.repeated_queries.map((q) => q.redundant_same_parameter_calls),
);
summary.http_isolated = {};
for (const scenario of ["broad", "restricted-small"]) {
  const transportPath = path.join(dir, "http-" + scenario + "-transport.json");
  if (!fs.existsSync(transportPath)) continue;
  const transport = JSON.parse(
    fs.readFileSync(transportPath, "utf8").replace(/^\uFEFF/, ""),
  );
  const headers = fs.readFileSync(
    path.join(dir, "http-" + scenario + ".headers"),
    "utf8",
  );
  const serverTiming = headers
    .split(/\r?\n/)
    .find((line) => line.startsWith("Server-Timing:"));
  summary.http_isolated[scenario] = {
    ...transport,
    server_timing_header: serverTiming,
    scope:
      "localhost PHP development server, instrumented read-only replica, simulated authorized user; not production HTTP",
  };
}
summary.metadata = JSON.parse(fs.readFileSync(path.join(dir, "metadata.json")));
summary.frontend_probe = JSON.parse(
  fs.readFileSync(path.join(dir, "frontend-probe.json")),
);
summary.query_stage_breakdown = {};
for (const q of reference.trace) {
  if (q.blocked) continue;
  const stage =
    q.stack.find((x) =>
      /flow_review_pending_enrich|flow_review_prioridade_enriquecer|fr_approval_media_ensure_schema|pdf_approval_ensure_schema/.test(
        x,
      ),
    ) || "base_other";
  const item = (summary.query_stage_breakdown[stage] ??= {
    count: 0,
    execute_ms: 0,
    prepare_ms: 0,
  });
  if (q.prepare_ms == 0) item.count++;
  item.execute_ms += q.ms;
  item.prepare_ms += q.prepare_ms;
}
fs.writeFileSync(
  path.join(dir, "summary.json"),
  JSON.stringify(summary, null, 2),
);
console.log(
  JSON.stringify(
    {
      scenarios: Object.fromEntries(
        Object.entries(summary.scenarios).map(([k, v]) => [
          k,
          {
            wall_ms: v.median_wall_ms,
            range: [v.min_wall_ms, v.max_wall_ms],
            timings: v.server_timing_median_ms,
            sql: v.sql_count,
            sql_ms: v.median_sql_combined_ms,
            tasks: v.tasks,
            bytes: v.json_bytes,
          },
        ]),
      ),
      repeated: summary.repeated_queries
        .slice(0, 8)
        .map((q) => ({
          sql: q.sql.slice(0, 95),
          count: q.executions,
          distinct: q.distinct_parameter_sets,
          ms: q.total_client_ms,
        })),
      duplicates: summary.exact_duplicate_calls,
    },
    null,
    2,
  ),
);
