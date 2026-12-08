const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");

const source = fs.readFileSync(
  path.join(__dirname, "../FlowReview/script.js"),
  "utf8",
);
function loadFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const end = source.indexOf("\n}", start) + 2;
  return source.slice(start, end);
}

function setup() {
  const elements = new Map();
  const buttons = ["pending", "all"].map((frView) => ({
    dataset: { frView },
    setAttribute(name, value) {
      this[name] = value;
    },
  }));
  const context = vm.createContext({
    document: {
      getElementById: (id) => elements.get(id),
      querySelectorAll: () => buttons,
    },
    funcaoImagemId: null,
    idusuario: 1,
    idcolaboradorLogado: 21,
    homeRenders: 0,
    obraRenders: [],
    applyHomeFilters() {
      context.homeRenders++;
    },
    filtrarTarefasPorObra(obra) {
      context.obraRenders.push(obra);
    },
  });
  vm.runInContext(
    'let flowReviewViewMode = "pending"; let flowReviewQueueContext = "home"; let dadosTarefas = [];',
    context,
  );
  for (const name of [
    "flowReviewMatchesView",
    "flowReviewSetViewMode",
    "flowReviewRenderEmpty",
    "flowReviewIsStatusAwaitingApproval",
    "flowReviewIsPendingApproval",
    "flowReviewCanApproveTask",
    "flowReviewGetHomeFilterValues",
    "flowReviewMatchesHomeFilters",
    "flowReviewGetSurfaceFilters",
    "flowReviewGetEligibleQueue",
    "flowReviewOrderTasks",
    "getTaskTipo",
    "flowReviewPendingCounts",
    "flowReviewWorkCountMarkup",
  ])
    vm.runInContext(loadFunction(name), context);
  return { context, elements, buttons };
}

const approval = {
  idfuncao_imagem: 1,
  nomenclatura: "A",
  status: "Em aprovação",
  status_novo: "Em aprovação",
  flow_review_pending_category: "approval",
};
const direction = {
  idfuncao_imagem: 2,
  nomenclatura: "B",
  status: "Aguardando Direção",
  pendente_direcao: true,
  flow_review_pending_category: "direction",
};
const resolved = {
  idfuncao_imagem: 3,
  nomenclatura: "C",
  status: "Ajuste",
  flow_review_pending_category: null,
};

test("inicia em pendências; obras com aprovação, direção, ambas e sem pendências", () => {
  const { context: c } = setup();
  const tasks = [
    approval,
    direction,
    resolved,
    { ...direction, nomenclatura: "A" },
  ];
  assert.deepEqual(
    tasks.filter(c.flowReviewMatchesView).map((t) => t.nomenclatura),
    ["A", "B", "A"],
  );
  c.flowReviewSetViewMode("all");
  assert.deepEqual(tasks.filter(c.flowReviewMatchesView), tasks);
  c.flowReviewSetViewMode("pending");
  assert.equal(c.flowReviewMatchesView(resolved), false);
});

test("alternância e navegação preservam filtros; um novo acesso reinicia", () => {
  const { context: c, elements, buttons } = setup();
  elements.set("fr-status-home", { value: "Ajuste" });
  c.flowReviewSetViewMode("all");
  elements.set("filtro_obra", { value: "A" });
  c.flowReviewSetViewMode("all");
  assert.deepEqual(c.obraRenders, ["A"]);
  elements.set("filtro_obra", { value: "" });
  c.flowReviewSetViewMode("all");
  assert.equal(c.flowReviewMatchesView(resolved), true);
  assert.equal(buttons[1]["aria-pressed"], "true");
  assert.equal(elements.get("fr-status-home").value, "Ajuste");
  assert.equal(setup().context.flowReviewMatchesView(resolved), false);
});

test("filtros laterais intersectam o modo; última resolução remove obra", () => {
  const { context: c, elements } = setup();
  elements.set("fr-obra-home", { value: "A" });
  const visible = (tasks) =>
    tasks.filter(
      (t) => c.flowReviewMatchesView(t) && c.flowReviewMatchesHomeFilters(t),
    );
  assert.deepEqual(visible([approval, direction, resolved]), [approval]);
  assert.deepEqual(
    visible([
      { ...approval, status: "Aprovado", flow_review_pending_category: null },
      direction,
      resolved,
    ]),
    [],
  );
  elements.set("fr-status-home", { value: "Ajuste" });
  assert.deepEqual(visible([approval, resolved]), []);
});

test("estado vazio distingue filtros de ausência total; botão alterna o modo", () => {
  const { context: c } = setup();
  let click;
  const container = {
    querySelector: () => ({
      addEventListener: (_, fn) => {
        click = fn;
      },
    }),
  };
  c.flowReviewRenderEmpty(container, [resolved]);
  assert.match(container.innerHTML, /Tudo em dia!/);
  assert.match(
    container.innerHTML,
    /Nenhuma pendência ativa de aprovação, ajuste ou direção no momento\./,
  );
  click();
  assert.equal(c.flowReviewMatchesView(resolved), true);
  c.flowReviewSetViewMode("pending");
  c.flowReviewRenderEmpty(container, [approval]);
  assert.doesNotMatch(container.innerHTML, /Tudo em dia!/);
  assert.match(container.innerHTML, /filtros selecionados/);
});

test("fila mantém elegibilidade e permissões em ambos os modos, inclusive HOLD e direção", () => {
  const { context: c } = setup();
  c.tasks = [
    { ...approval },
    { ...direction },
    { ...resolved },
    { ...approval, idfuncao_imagem: 4, flow_review_hold_approval: true },
  ];
  vm.runInContext("dadosTarefas = tasks", c);
  const ids = () =>
    Array.from(c.flowReviewGetEligibleQueue("home"), (t) => t.idfuncao_imagem);
  assert.deepEqual(ids(), [1]);
  c.flowReviewSetViewMode("all");
  assert.deepEqual(ids(), [1]);
  c.idusuario = 5;
  assert.deepEqual(ids(), []);
  c.idusuario = 8;
  c.tasks[0].colaborador_id = 23;
  assert.deepEqual(ids(), [1]);
  c.tasks[0].colaborador_id = 99;
  assert.deepEqual(ids(), []);
});

test("listagem real da obra reaplica o modo após atualização sem perder filtros", () => {
  const { context: c, elements } = setup();
  for (const id of [
    "filtro_obra",
    "filtro_colaborador",
    "filtro_status",
    "fr-search-funcao",
  ]) {
    elements.set(id, { value: "" });
  }
  elements.set("nome_funcao", { value: "Todos" });
  c.document.querySelectorAll = () => [];
  c.atualizarFiltrosDinamicos = () => {};
  c.loadKpis = () => {};
  c.exibirTarefas = (visible, complete) => {
    c.visible = Array.from(visible);
    c.complete = Array.from(complete);
  };
  vm.runInContext(
    "let funcaoGlobalSelecionada = null; let colaboradorGlobalSelecionado = null; let statusGlobalSelecionado = null;",
    c,
  );
  vm.runInContext(loadFunction("filtrarTarefasPorObra"), c);
  c.tasks = [
    { ...approval },
    { ...direction, nomenclatura: "A" },
    { ...resolved, nomenclatura: "A" },
  ];
  vm.runInContext("dadosTarefas = tasks", c);
  c.filtrarTarefasPorObra("A");
  assert.deepEqual(
    c.visible.map((t) => t.idfuncao_imagem),
    [1, 2],
  );
  assert.equal(
    c.complete.length,
    3,
    "opções laterais conservam todas as tarefas",
  );
  c.flowReviewSetViewMode("all");
  assert.equal(c.visible.length, 3);
  elements.get("filtro_status").value = "Ajuste";
  c.flowReviewSetViewMode("pending");
  assert.equal(c.visible.length, 0);
  assert.equal(elements.get("filtro_status").value, "Ajuste");
  elements.get("filtro_status").value = "";
  c.tasks[0].status = "Aprovado";
  c.tasks[0].flow_review_pending_category = null;
  c.tasks[1].pendente_direcao = false;
  c.tasks[1].flow_review_pending_category = null;
  c.filtrarTarefasPorObra("A");
  assert.equal(
    c.visible.length,
    0,
    "última pendência resolvida sai da listagem",
  );
});

test("categorias do backend são exclusivas; contadores não duplicam histórico nem animação", () => {
  const { context: c } = setup();
  const adjustment = {
    ...resolved,
    flow_review_pending_category: "adjustment",
    status_novo: "Aprovado com ajustes",
  };
  const counts = c.flowReviewPendingCounts([
    approval,
    direction,
    adjustment,
    adjustment,
    {
      ...approval,
      tipo_tarefa: "animacao",
      flow_review_pending_category: "adjustment",
    },
  ]);
  assert.equal(counts.approval, 1);
  assert.equal(counts.direction, 1);
  assert.equal(counts.adjustment, 2);
  const markup = c.flowReviewWorkCountMarkup([adjustment], 12);
  assert.match(markup, /1 em ajuste/);
  assert.match(markup, /12 no fluxo/);
  assert.doesNotMatch(markup, /para aprovar|aguardando direção/);
  assert.equal(c.flowReviewMatchesView(adjustment), true);
  assert.equal(c.flowReviewIsPendingApproval(adjustment), false);
});

test("novas pendências de ajuste e direção não ampliam Revisar próxima", () => {
  const { context: c } = setup();
  c.tasks = [
    { ...approval },
    {
      ...direction,
      status: "Em aprovação",
      status_novo: "Aguardando Direção",
      diretor_pode_aprovar: true,
    },
    { ...resolved, flow_review_pending_category: "adjustment" },
    {
      ...resolved,
      idfuncao_imagem: 4,
      status: "Aprovado com ajustes",
      flow_review_pending_category: "adjustment",
    },
  ];
  vm.runInContext("dadosTarefas = tasks", c);
  const queue = () =>
    Array.from(
      c.flowReviewGetEligibleQueue("home"),
      (task) => task.idfuncao_imagem,
    );
  assert.deepEqual(queue(), [1]);
  c.flowReviewSetViewMode("all");
  assert.deepEqual(queue(), [1]);
});

test("eventos operacionais agrupam atualizações e reutilizam o snapshot existente", async () => {
  let callback;
  let cancelled = 0;
  let refreshes = 0;
  let generation = 0;
  let refreshedVersion;
  const c = vm.createContext({
    setTimeout: (fn) => {
      callback = fn;
      return 1;
    },
    clearTimeout: () => {
      cancelled++;
    },
    flowReviewInvalidateSnapshot: () => ++generation,
    flowReviewRefreshPriorityData: async (options) => {
      refreshes++;
      refreshedVersion = options.minimumVersion;
    },
    console,
  });
  vm.runInContext(
    "let flowReviewOperationalRefreshTimer = null; let flowReviewRealtimeQueue = Promise.resolve();",
    c,
  );
  vm.runInContext(loadFunction("flowReviewScheduleOperationalRefresh"), c);
  c.flowReviewScheduleOperationalRefresh();
  c.flowReviewScheduleOperationalRefresh();
  assert.equal(cancelled, 2);
  callback();
  await vm.runInContext("flowReviewRealtimeQueue", c);
  assert.equal(refreshes, 1);
  assert.equal(refreshedVersion, 2);
});
