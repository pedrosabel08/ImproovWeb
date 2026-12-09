const initialFlowParams = new URLSearchParams(window.location.search);
const focusedTaskColaborador = initialFlowParams.get("focus_task")
  ? Number(initialFlowParams.get("colaborador_id") || 0)
  : 0;
if (focusedTaskColaborador > 0) colaborador_id = focusedTaskColaborador;

const selectColaboradorKanban = document.getElementById("idcolab");
if (
  Array.from(selectColaboradorKanban.options).some(
    (option) => option.value === String(colaborador_id),
  )
) {
  selectColaboradorKanban.value = String(colaborador_id);
}

if (
  colaborador_id === 9 ||
  colaborador_id === 21 ||
  focusedTaskColaborador > 0
) {
  document.getElementById("idcolab").style.display = "flex"; // libera
} else {
  document.getElementById("idcolab").style.display = "none"; // esconde
}
// const idusuario = 1;

document.addEventListener(
  "keydown",
  (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k")
      return;

    const modalSelecaoImagens = document.getElementById(
      "modalSelecionarImagens",
    );
    if (modalSelecaoImagens?.classList.contains("is-open")) return;
    if (document.querySelector(".modal.is-open")) return;

    const input = document.getElementById("kanban-task-search");
    const barra = input?.closest(".kanban-searchbar");
    const quadro = document.getElementById("kanban-section");
    if (
      !input ||
      !barra ||
      !quadro ||
      window.getComputedStyle(barra).display === "none" ||
      window.getComputedStyle(quadro).display === "none"
    ) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
    input.focus();
  },
  true,
);

document.getElementById("idcolab").addEventListener("change", function () {
  const idcolab = parseInt(this.value, 10);
  const buscaKanban = document.getElementById("kanban-task-search");
  if (buscaKanban) buscaKanban.value = "";
  kanbanFiltroResultadoKey = "";
  definirLoadingBuscaKanban(false);
  window.clearTimeout(kanbanBuscaDebounce);
  kanbanBuscaSequencia += 1;
  if (kanbanBuscaXhr) kanbanBuscaXhr.abort();
  // Atualiza a variável global para que todos os carregarDados subsequentes
  // (após salvar tarefa, upload, etc.) usem o colaborador filtrado
  colaborador_id = idcolab || idColaborador;
  this.classList.toggle("colaborador-filtrado", !!this.value);
  carregarDados(colaborador_id);
});

// Converte um caminho SFTP/servidor para a URL pública onde os JPGs ficam acessíveis
// Ex: /mnt/clientes/2025/TES_TES/05.Exchange/01.Input/Angulo_definido/Fachada/IMG/teste2/file.jpg
// => https://improov.com.br/uploads/angulo_definido/Fachada/IMG/teste2/file.jpg
function sftpToPublicUrl(rawPath) {
  if (!rawPath) return null;
  // normaliza barras
  const p = rawPath.replace(/\\/g, "/");
  // Primeira tentativa: detectar caminho completo com nomenclatura
  // /mnt/clientes/<ano>/<nomenclatura>/05.Exchange/01.Input/<rest>
  const mFull = p.match(
    /\/mnt\/clientes\/\d+\/([^\/]+)\/05\.Exchange\/01\.Input\/(.*)/i,
  );
  if (mFull && mFull[1] && mFull[2]) {
    const nomen = mFull[1];
    const rest = mFull[2];
    // Monta com a nomenclatura logo após angulo_definido conforme solicitado
    return (
      "https://improov.com.br/flow/ImproovWeb/uploads/angulo_definido/" +
      nomen +
      "/" +
      rest
    );
  }
  // Segunda tentativa: localizar Angulo_definido no caminho e usar o que vem depois
  const m = p.match(/\/Angulo_definido\/(.*)/i);
  if (m && m[1]) {
    return (
      "https://improov.com.br/flow/ImproovWeb/uploads/angulo_definido/" + m[1]
    );
  }

  // Terceira tentativa: pega tudo depois de /05.Exchange/01.Input/
  const idx = p.indexOf("/05.Exchange/01.Input/");
  if (idx >= 0) {
    const after = p.substring(idx + "/05.Exchange/01.Input/".length);
    return "https://improov.com.br/flow/ImproovWeb/uploads/" + after;
  }

  return null;
}

const KANBAN_LOADING_DELAY = 250;
const KANBAN_MIN_LOADING_VISIBILITY = 180;
const KANBAN_FINALIZADOS_INICIAIS = 30;
const kanbanLoading = {
  hasRendered: false,
  sequence: 0,
  shownAt: 0,
  timer: null,
  state: "IDLE",
};
let kanbanBuscaDebounce = null;
let kanbanBuscaXhr = null;
let kanbanBuscaSequencia = 0;
let kanbanFinalizadosRenderizados = 0;
let kanbanFinalizadosEncontrados = 0;
let kanbanFiltroResultadoKey = "";
let kanbanLoadingOrbCanvas = null;
let kanbanLoadingOrbCleanup = null;

function normalizarTextoBuscaKanban(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .trim();
}

function obterBuscaKanban() {
  return normalizarTextoBuscaKanban(
    document.getElementById("kanban-task-search")?.value || "",
  );
}

function obterFiltrosSelecionadosKanban() {
  const selecionados = (seletor) =>
    Array.from(document.querySelectorAll(`${seletor} input:checked`))
      .map((input) => input.value)
      .filter(Boolean);
  const prazo = document.getElementById("prazoRange")?.value || "";
  const [prazoInicio = "", prazoFim = ""] = prazo.split(" to ");
  return {
    obras: selecionados("#filtroObra"),
    funcoes: selecionados("#filtroFuncao"),
    status: selecionados("#filtroStatus"),
    prazoInicio,
    prazoFim: prazoFim || prazoInicio,
  };
}

function filtrosKanbanEstaoAtivos(filtros = obterFiltrosSelecionadosKanban()) {
  return Boolean(
    filtros.obras.length ||
    filtros.funcoes.length ||
    filtros.status.length ||
    filtros.prazoInicio,
  );
}

function chaveFiltrosKanban(filtros = obterFiltrosSelecionadosKanban()) {
  return JSON.stringify(filtros);
}

function buscarNoKanban(item, tipo, termo) {
  if (!termo || termo.length < 2) return true;
  const nome = tipo === "imagem" ? item.imagem_nome : item.titulo;
  return normalizarTextoBuscaKanban(nome).includes(termo);
}

function definirLoadingBuscaKanban(loading) {
  const indicador = document.getElementById("kanban-search-loading");
  const input = document.getElementById("kanban-task-search");
  if (indicador) indicador.hidden = !loading;
  const orb = indicador?.querySelector("[data-thinking-orb]");
  if (loading && orb && !orb.__thinkingOrbDestroy && window.thinkingOrbs) {
    window.thinkingOrbs(indicador);
  } else if (!loading) {
    orb?.__thinkingOrbDestroy?.();
  }
  if (input) input.setAttribute("aria-busy", String(loading));
}

function configurarBuscaKanban() {
  const input = document.getElementById("kanban-task-search");
  if (!input || input.dataset.searchBound === "1") return;
  input.dataset.searchBound = "1";

  input.addEventListener("input", () => {
    window.clearTimeout(kanbanBuscaDebounce);
    kanbanBuscaDebounce = window.setTimeout(() => {
      const termo = obterBuscaKanban();
      const filtros = obterFiltrosSelecionadosKanban();
      if (termo.length >= 2) {
        buscarTarefasKanban(termo, filtros);
      } else if (filtrosKanbanEstaoAtivos(filtros)) {
        buscarTarefasKanban("", filtros);
      } else {
        kanbanBuscaSequencia += 1;
        if (kanbanBuscaXhr) kanbanBuscaXhr.abort();
        kanbanFiltroResultadoKey = "";
        definirLoadingBuscaKanban(false);
        processarDados(kanbanPayloadAtual);
      }
    }, 250);
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && input.value) {
      input.value = "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
}

let kanbanPayloadAtual = null;

function buscarTarefasKanban(
  termo,
  filtros = obterFiltrosSelecionadosKanban(),
) {
  window.clearTimeout(kanbanBuscaDebounce);
  const sequencia = ++kanbanBuscaSequencia;
  if (kanbanBuscaXhr) kanbanBuscaXhr.abort();

  definirLoadingBuscaKanban(true);

  const params = new URLSearchParams({
    colaborador_id: String(colaborador_id || idColaborador || ""),
    kanban: "1",
    busca: termo,
  });
  filtros.obras.forEach((obra) => params.append("filtro_obra[]", obra));
  filtros.funcoes.forEach((funcao) => params.append("filtro_funcao[]", funcao));
  filtros.status.forEach((status) => params.append("filtro_status[]", status));
  if (filtros.prazoInicio) {
    params.set("filtro_prazo_inicio", filtros.prazoInicio);
    params.set("filtro_prazo_fim", filtros.prazoFim || filtros.prazoInicio);
  }
  const xhr = new XMLHttpRequest();
  kanbanBuscaXhr = xhr;
  xhr.onreadystatechange = function () {
    if (xhr.readyState !== XMLHttpRequest.DONE) return;
    if (sequencia !== kanbanBuscaSequencia) return;
    kanbanBuscaXhr = null;
    if (xhr.status !== 200) {
      definirLoadingBuscaKanban(false);
      return;
    }
    try {
      if (obterBuscaKanban() !== normalizarTextoBuscaKanban(termo)) return;
      const filtrosAtuais = obterFiltrosSelecionadosKanban();
      if (chaveFiltrosKanban(filtrosAtuais) !== chaveFiltrosKanban(filtros))
        return;
      definirLoadingBuscaKanban(false);
      kanbanFiltroResultadoKey = filtrosKanbanEstaoAtivos(filtros)
        ? chaveFiltrosKanban(filtros)
        : "";
      processarDados(JSON.parse(xhr.responseText));
    } catch (error) {
      console.error("Erro ao buscar tarefas no Kanban:", error);
      definirLoadingBuscaKanban(false);
    }
  };
  xhr.onerror = function () {
    if (sequencia !== kanbanBuscaSequencia) return;
    kanbanBuscaXhr = null;
    definirLoadingBuscaKanban(false);
  };
  xhr.open(
    "GET",
    `PaginaPrincipal/getFuncoesPorColaborador.php?${params.toString()}`,
    true,
  );
  xhr.send();
}

function getKanbanBoard() {
  return document.getElementById("kanban-section");
}

function initializeKanbanLoadingOrb(signature) {
  const canvas = signature.querySelector("[data-thinking-orb]");
  if (!canvas || !window.thinkingOrbs) return;
  if (canvas === kanbanLoadingOrbCanvas && canvas.__thinkingOrbDestroy) return;

  kanbanLoadingOrbCleanup?.();
  kanbanLoadingOrbCanvas = canvas;
  kanbanLoadingOrbCleanup = window.thinkingOrbs(signature);
}

function ensureKanbanLoadingSignature() {
  const board = getKanbanBoard();
  if (!board) return null;
  let signature = board.querySelector(".kanban-loading-signature");
  if (signature) {
    initializeKanbanLoadingOrb(signature);
    return signature;
  }
  signature = document.createElement("div");
  signature.className = "kanban-loading-signature";
  signature.hidden = true;
  signature.setAttribute("role", "status");
  signature.setAttribute("aria-live", "polite");
  signature.setAttribute("aria-atomic", "true");
  signature.innerHTML = `<canvas data-thinking-orb data-orb-state="composing" data-orb-size="40" data-orb-speed="1" data-orb-theme="auto" aria-label="Carregando"></canvas><span class="kanban-loading-copy"><strong>Preparando seu quadro...</strong><small>Buscando suas tarefas e organizando prioridades.</small></span>`;
  board.appendChild(signature);
  initializeKanbanLoadingOrb(signature);
  return signature;
}

function updateKanbanLoadingSignature(stage, retry = false) {
  const signature = ensureKanbanLoadingSignature();
  if (!signature) return;
  const copy = signature.querySelector(".kanban-loading-copy");
  const messages = {
    loading: [
      "Preparando seu quadro...",
      "Buscando suas tarefas e organizando prioridades.",
    ],
    rendering: ["Organizando informações...", "Seu quadro está quase pronto."],
    refreshing: [
      "Atualizando quadro...",
      "Sincronizando as informações mais recentes.",
    ],
    error: [
      "Não foi possível carregar o quadro.",
      "Verifique sua conexão e tente novamente.",
    ],
  };
  const [title, detail] = messages[stage] || messages.loading;
  copy.innerHTML = `<strong>${title}</strong><small>${detail}</small>${retry ? '<button type="button" class="kanban-retry-load">Tentar novamente</button>' : ""}`;
  signature.hidden = false;
  signature
    .querySelector(".kanban-retry-load")
    ?.addEventListener("click", () => carregarDados(colaborador_id));
}

function setKanbanLoadingCounts() {
  document.querySelectorAll(".kanban-box .task-count").forEach((badge) => {
    badge.textContent = "";
    badge.classList.add("task-count--loading");
    badge.setAttribute("aria-label", "Carregando quantidade de tarefas");
  });
}

function setKanbanRefreshingCounts() {
  document
    .querySelectorAll(".kanban-box .task-count")
    .forEach((badge) => badge.classList.add("task-count--refreshing"));
}

function renderKanbanSkeletons() {
  const board = getKanbanBoard();
  if (!board) return;
  board.querySelectorAll(".kanban-box").forEach((box) => {
    const content = box.querySelector(".content");
    if (!content) return;
    const skeletons = box.classList.contains("kanban-box-pendencias") ? 3 : 2;
    content.innerHTML = Array.from(
      { length: skeletons },
      () =>
        `<div class="kanban-card-skeleton" aria-hidden="true"><span class="kanban-skeleton-line kanban-skeleton-line--eyebrow"></span><span class="kanban-skeleton-line kanban-skeleton-line--title"></span><span class="kanban-skeleton-line kanban-skeleton-line--subtitle"></span><span class="kanban-skeleton-meta"><i></i><i></i></span></div>`,
    ).join("");
  });
  setKanbanLoadingCounts();
}

function setKanbanLoadingState(state) {
  const board = getKanbanBoard();
  if (!board) return;
  kanbanLoading.state = state;
  board.dataset.loadState = state.toLowerCase();
  board.setAttribute(
    "aria-busy",
    ["LOADING", "RENDERING", "REFRESHING"].includes(state) ? "true" : "false",
  );
}

function showKanbanLoading(loadId, initial) {
  if (loadId !== kanbanLoading.sequence) return;
  kanbanLoading.shownAt = performance.now();
  const board = getKanbanBoard();
  if (!board) return;
  if (initial) {
    board.classList.add("kanban--loading");
    renderKanbanSkeletons();
    updateKanbanLoadingSignature("loading");
  } else {
    board.classList.add("kanban--refreshing");
    setKanbanRefreshingCounts();
    updateKanbanLoadingSignature("refreshing");
  }
}

function clearKanbanLoadingVisuals() {
  const board = getKanbanBoard();
  if (!board) return;
  board.classList.remove(
    "kanban--loading",
    "kanban--refreshing",
    "kanban--error",
  );
  const signature = board.querySelector(".kanban-loading-signature");
  if (signature) signature.hidden = true;
}

function showKanbanLoadError(loadId, initial, error) {
  if (loadId !== kanbanLoading.sequence) return;
  window.clearTimeout(kanbanLoading.timer);
  const board = getKanbanBoard();
  if (!board) return;
  console.error("Erro ao carregar o Kanban:", error);
  if (initial)
    board
      .querySelectorAll(".kanban-card-skeleton")
      .forEach((skeleton) => skeleton.remove());
  board.classList.remove("kanban--loading", "kanban--refreshing");
  board.classList.add("kanban--error");
  setKanbanLoadingState("ERROR");
  updateKanbanLoadingSignature("error", true);
}

function renderKanbanResponse(loadId, data) {
  if (loadId !== kanbanLoading.sequence) return;
  const elapsed = kanbanLoading.shownAt
    ? performance.now() - kanbanLoading.shownAt
    : KANBAN_MIN_LOADING_VISIBILITY;
  const waitForSkeleton = kanbanLoading.shownAt
    ? Math.max(0, KANBAN_MIN_LOADING_VISIBILITY - elapsed)
    : 0;
  window.setTimeout(() => {
    if (loadId !== kanbanLoading.sequence) return;
    setKanbanLoadingState("RENDERING");
    updateKanbanLoadingSignature("rendering");
    if (window.updateMiniCalendarWithData) {
      try {
        window.updateMiniCalendarWithData(data);
      } catch (error) {
        console.error("mini-calendar update error", error);
      }
    }
    kanbanPayloadAtual = data;
    window.dispatchEvent(
      new CustomEvent("flow:kanban-pending-data", { detail: data }),
    );
    configurarBuscaKanban();
    processarDados(data);
    kanbanLoading.hasRendered = true;
    window.setTimeout(() => {
      if (loadId !== kanbanLoading.sequence) return;
      clearKanbanLoadingVisuals();
      setKanbanLoadingState("READY");
    }, 220);
  }, waitForSkeleton);
}

function carregarDados(colaborador_id) {
  const url = `PaginaPrincipal/getFuncoesPorColaborador.php?colaborador_id=${colaborador_id}&kanban=1`;
  const loadId = ++kanbanLoading.sequence;
  const initial = !kanbanLoading.hasRendered;
  kanbanLoading.shownAt = 0;
  window.clearTimeout(kanbanLoading.timer);
  setKanbanLoadingState(initial ? "LOADING" : "REFRESHING");
  kanbanLoading.timer = window.setTimeout(
    () => showKanbanLoading(loadId, initial),
    KANBAN_LOADING_DELAY,
  );

  const xhr = new XMLHttpRequest();
  let settled = false;
  const fail = (error) => {
    if (settled) return;
    settled = true;
    showKanbanLoadError(loadId, initial, error);
  };
  xhr.onreadystatechange = function () {
    if (xhr.readyState !== XMLHttpRequest.DONE || settled) return;
    if (xhr.status !== 200)
      return fail(new Error(`Resposta HTTP ${xhr.status}`));
    try {
      window.clearTimeout(kanbanLoading.timer);
      const data = JSON.parse(xhr.responseText);
      settled = true;
      renderKanbanResponse(loadId, data);
    } catch (error) {
      fail(error);
    }
  };
  xhr.onerror = () => fail(new Error("Falha de rede"));
  xhr.ontimeout = () => fail(new Error("Tempo de resposta esgotado"));
  xhr.open("GET", url, true);
  xhr.send();
}

let ultimoResumoPendencia = "";

function escapeKanbanText(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function escapeCssIdentifier(value) {
  const text = String(value ?? "");
  if (window.CSS && typeof window.CSS.escape === "function") {
    return window.CSS.escape(text);
  }
  return text.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function formatarDataPlanejamento(data) {
  return data ? formatarData(data) : "Não definido pelo planejamento";
}

function resumoPlanejamentoKanban(contexto) {
  const prazo = contexto?.prazo_necessario;
  const temporal = contexto?.status_temporal || {};
  if (!prazo) {
    return `<div class="planning-card-summary is-empty"><span>Prazo necessário</span><strong>Não definido pelo planejamento</strong></div>`;
  }
  const status = String(temporal.codigo || "SEM_PRAZO").toLowerCase();
  const icon = status.includes("atras")
    ? "ri-alarm-warning-line"
    : status === "bloqueado"
      ? "ri-pause-circle-line"
      : status.includes("hoje") || status.includes("proximo")
        ? "ri-error-warning-line"
        : "ri-checkbox-circle-line";
  return `<div class="planning-card-summary is-${status}"><span><i class="ri-calendar-line"></i> Prazo necessário: ${formatarDataPlanejamento(prazo)}</span><strong><i class="${icon}"></i> ${escapeKanbanText(temporal.rotulo || "No prazo")}</strong></div>`;
}

function formatarDataHoraKanban(value) {
  if (!value) return "-";
  const normalized = String(value).replace(" ", "T");
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatarDuracaoPendencia(minutos) {
  const total = Number(minutos || 0);
  if (!total || total < 0) return "-";
  const dias = Math.floor(total / 1440);
  const horas = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  const partes = [];
  if (dias > 0) partes.push(`${dias}d`);
  if (horas > 0) partes.push(`${horas}h`);
  if (mins > 0 || partes.length === 0) partes.push(`${mins}min`);
  return partes.join(" ");
}

function abrirPendenciaFlowReview(item) {
  const idFuncao = item?.idfuncao_imagem;
  const nomeObra = item?.nomenclatura || "";
  if (!idFuncao) return;

  localStorage.setItem(
    "fr_goto",
    JSON.stringify({
      idfuncao_imagem: idFuncao,
      nome_obra: nomeObra,
    }),
  );

  const path = window.location.pathname;
  const idx = path.indexOf("/ImproovWeb");
  const base =
    idx !== -1
      ? window.location.origin + path.slice(0, idx + "/ImproovWeb".length)
      : "https://improov.com.br/flow/ImproovWeb";
  const url = nomeObra
    ? `${base}/FlowReview/index.php?obra_nome=${encodeURIComponent(nomeObra)}`
    : `${base}/FlowReview/index.php`;
  window.open(url, "_blank");
}

function getImproovBaseUrl() {
  const path = window.location.pathname;
  const idx = path.indexOf("/ImproovWeb");
  return idx !== -1
    ? window.location.origin + path.slice(0, idx + "/ImproovWeb".length)
    : `${window.location.origin}/ImproovWeb`;
}

function obterGrupoPendenciaAtencao(item) {
  const funcaoId = Number(item?.funcao_id || 0);
  const grupos = {
    1: {
      key: "caderno-assets",
      nome: "Caderno + Filtro de Assets",
      icon: "ri-book-open-line",
    },
    8: {
      key: "caderno-assets",
      nome: "Caderno + Filtro de Assets",
      icon: "ri-book-open-line",
    },
    2: { key: "modelagem", nome: "Modelagem", icon: "ri-box-3-line" },
    3: {
      key: "composicao",
      nome: "Composição",
      icon: "ri-layout-masonry-line",
    },
    4: {
      key: "finalizacao",
      nome: "Finalização",
      icon: "ri-checkbox-circle-line",
    },
    5: { key: "pos-producao", nome: "Pós-produção", icon: "ri-magic-line" },
    6: { key: "alteracao", nome: "Alteração", icon: "ri-edit-box-line" },
  };

  if (grupos[funcaoId]) return grupos[funcaoId];

  const nome = item?.nome_funcao || item?.tipo_pendencia || "Pendências";
  return {
    key: `funcao-${funcaoId || nome.toString().toLowerCase().replace(/\s+/g, "-")}`,
    nome,
    icon: "ri-inbox-archive-line",
  };
}

function obterCriticidadePendenciaAtencao(item) {
  const slaHoras = Number(item?.sla_limite_horas || 0);
  const minutosDecorridos = Number(item?.tempo_decorrido_minutos || 0);
  const slaMinutos = slaHoras * 60;

  if (!slaMinutos || minutosDecorridos <= slaMinutos) {
    return { nivel: "dentro", label: "Dentro do SLA", ratio: 0 };
  }

  const ratio = minutosDecorridos / slaMinutos;
  if (minutosDecorridos > slaMinutos * 2) {
    return { nivel: "critico", label: "SLA Crítico", ratio };
  }

  return { nivel: "estourado", label: "SLA Estourado", ratio };
}

function destacarPendenciasAtencao(key) {
  const colunaPendencias = document.getElementById("pendencias-flowreview");
  if (!colunaPendencias) return;

  colunaPendencias.style.display = "";
  const content = colunaPendencias.querySelector(".content");
  if (!content) return;

  let targetGroup = null;
  if (key !== "todas-criticas") {
    targetGroup = colunaPendencias.querySelector(
      `.pendencia-op-group[data-module="${escapeCssIdentifier(key)}"]`,
    );
    if (targetGroup) {
      targetGroup.parentElement
        ?.querySelectorAll(".pendencia-op-group")
        .forEach((sibling) => {
          const siblingSummary = sibling.querySelector(".pendencia-op-summary");
          const siblingList = sibling.querySelector(".pendencia-op-list");
          const shouldOpen = sibling === targetGroup;
          if (siblingSummary) {
            siblingSummary.setAttribute(
              "aria-expanded",
              shouldOpen ? "true" : "false",
            );
          }
          if (siblingList) siblingList.hidden = !shouldOpen;
        });
    }
  }

  const cards = Array.from(
    colunaPendencias.querySelectorAll(
      ".pendencia-flowreview-card, .pendencia-op-item, .pendencia-op-card",
    ),
  );

  cards.forEach((card) => {
    card.classList.remove(
      "pendencia-central-match",
      "pendencia-central-dimmed",
    );
  });

  const matches = cards.filter((card) => {
    if (key === "todas-criticas") {
      return ["estourado", "critico"].includes(card.dataset.slaCriticidade);
    }
    return (
      card.dataset.attentionKey === key ||
      card.closest("[data-module]")?.dataset.module === key
    );
  });

  if (matches.length) {
    cards.forEach((card) => card.classList.add("pendencia-central-dimmed"));

    matches.forEach((card) => {
      card.classList.remove("pendencia-central-dimmed");
      card.classList.add("pendencia-central-match");
    });

    const primeiroMatch = matches[0];
    const scrollTarget = targetGroup || primeiroMatch;

    content.scrollTo({
      top: scrollTarget.offsetTop - content.offsetTop - 12,
      behavior: "smooth",
    });
  }
}

function renderizarCentralAtencao(data) {
  const central = document.getElementById("central-atencao");
  const lista = document.getElementById("central-atencao-list");
  if (!central || !lista) return;

  const grupos = new Map();
  const modules = Array.isArray(data?.pendencias_operacionais)
    ? data.pendencias_operacionais
    : [];

  if (modules.length) {
    modules.forEach((module) => {
      const total =
        Number(module.critical_count || 0) + Number(module.overdue_count || 0);
      if (total <= 0) return;
      grupos.set(module.key, {
        key: module.key,
        nome: module.name,
        icon: module.icon || "ri-inbox-archive-line",
        total,
        criticas: Number(module.critical_count || 0),
        estouradas: Number(module.overdue_count || 0),
        maxRatio: 0,
      });
    });
  } else {
    const pendencias = Array.isArray(data?.pendencias_flowreview)
      ? data.pendencias_flowreview
      : [];

    pendencias.forEach((item) => {
      const criticidade = obterCriticidadePendenciaAtencao(item);
      if (!["estourado", "critico"].includes(criticidade.nivel)) return;

      const grupo = obterGrupoPendenciaAtencao(item);
      if (!grupos.has(grupo.key)) {
        grupos.set(grupo.key, {
          ...grupo,
          total: 0,
          criticas: 0,
          estouradas: 0,
          maxRatio: 0,
        });
      }

      const atual = grupos.get(grupo.key);
      atual.total += 1;
      atual.maxRatio = Math.max(atual.maxRatio, criticidade.ratio);
      if (criticidade.nivel === "critico") atual.criticas += 1;
      else atual.estouradas += 1;
    });
  }

  const itens = Array.from(grupos.values()).sort((a, b) => {
    const critA = a.criticas > 0 ? 1 : 0;
    const critB = b.criticas > 0 ? 1 : 0;
    if (critA !== critB) return critB - critA;
    if (b.total !== a.total) return b.total - a.total;
    return a.nome.localeCompare(b.nome, "pt-BR");
  });

  lista.innerHTML = "";
  central.hidden = itens.length === 0;
  if (!itens.length) return;

  itens.forEach((item) => {
    const nivel = item.criticas > 0 ? "critico" : "estourado";
    const textoQuantidade =
      item.total === 1
        ? "1 aprovação vencida"
        : `${item.total} aprovações vencidas`;

    const card = document.createElement("button");
    card.type = "button";
    card.className = `central-atencao-card central-atencao-card-${nivel}`;
    card.dataset.attentionKey = item.key;
    card.innerHTML = `
      <span class="central-atencao-icon"><i class="${item.icon}"></i></span>
      <span class="central-atencao-info">
        <strong>${escapeKanbanText(item.nome)}</strong>
        <span>${escapeKanbanText(textoQuantidade)}</span>
      </span>
      <span class="central-atencao-status">${nivel === "critico" ? "Crítico" : "Estourado"}</span>
    `;
    card.addEventListener("click", () => destacarPendenciasAtencao(item.key));
    lista.appendChild(card);
  });

  const totalVencidas = itens.reduce((acc, item) => acc + item.total, 0);
  const verTodas = document.createElement("button");
  verTodas.type = "button";
  verTodas.className = "central-atencao-card central-atencao-card-todas";
  verTodas.dataset.attentionKey = "todas-criticas";
  verTodas.innerHTML = `
    <span class="central-atencao-icon"><i class="ri-focus-3-line"></i></span>
    <span class="central-atencao-info">
      <strong>Ver todas as críticas</strong>
      <span>${totalVencidas === 1 ? "1 aprovação vencida" : `${totalVencidas} aprovações vencidas`}</span>
    </span>
    <span class="central-atencao-status">Todas</span>
  `;
  verTodas.addEventListener("click", () =>
    destacarPendenciasAtencao("todas-criticas"),
  );
  lista.appendChild(verTodas);
}

function criarCardPendenciaFlowReview(item) {
  const coluna = document
    .getElementById("pendencias-flowreview")
    ?.querySelector(".content");
  if (!coluna || !item) return;

  const card = document.createElement("div");
  card.className = "kanban-card pendencia-flowreview-card";
  card.setAttribute("role", "button");
  card.setAttribute("tabindex", "0");
  card.dataset.pendenciaId = String(item.idfuncao_imagem || "");
  card.dataset.obra_nome = item.nomenclatura || "";
  card.dataset.funcao_nome = item.nome_funcao || "";
  card.dataset.funcaoId = String(item.funcao_id || "");
  card.dataset.attentionKey = obterGrupoPendenciaAtencao(item).key;
  card.dataset.slaCriticidade = obterCriticidadePendenciaAtencao(item).nivel;
  card.dataset.status = "Pendências";
  card.dataset.prazo = (item.prazo_sla || item.data_postagem_flowreview || "")
    .toString()
    .slice(0, 10);

  const tipo =
    item.tipo_pendencia === "Aprovação"
      ? item.nome_funcao
      : item.tipo_pendencia || "Aprovação";
  const titulo = item.imagem_nome || "Tarefa sem nome";
  const obraNome = item.nomenclatura || item.nome_obra || "-";
  const responsavel = item.responsavel_nome || "-";
  const dataPostagem = formatarDataHoraKanban(item.data_postagem_flowreview);
  const tempo = formatarDuracaoPendencia(item.tempo_decorrido_minutos);
  const slaHoras = Number(item.sla_limite_horas || 0);
  const atrasada = Number(item.atrasada || 0) === 1;
  const prazoSla = item.prazo_sla
    ? formatarDataHoraKanban(item.prazo_sla)
    : "-";
  const comentarios = Number(item.comentarios_ultima_versao || 0);

  card.innerHTML = `
    <div class="header-kanban">
      <span class="funcao-badge pendencia-badge">${escapeKanbanText(tipo)}</span>
      <span class="pendencia-review-indicator" title="Abrir no Flow Review"><i class="ri-external-link-line"></i></span>
    </div>
    <h5>${escapeKanbanText(titulo)}</h5>
    <p class="pendencia-card-line"><i class="ri-building-2-line"></i>${escapeKanbanText(obraNome)}</p>
    <p class="pendencia-card-line"><i class="ri-user-3-line"></i>${escapeKanbanText(responsavel)}</p>
    <div class="card-footer pendencia-card-footer">
      <span class="date ${atrasada ? "atrasada" : ""}">
        <i class="fa-regular fa-calendar"></i>
        ${escapeKanbanText(prazoSla)}
      </span>
    </div>
    <div class="card-log pendencia-card-log">
      <span class="date ${atrasada ? "tempo-ruim" : ""}" title="Postada em ${escapeKanbanText(dataPostagem)}">
        <i class="ri-time-line"></i>
        ${escapeKanbanText(slaHoras ? `${tempo} / ${slaHoras}h` : tempo)}
      </span>
      <div class="comments">
        <span class="indice_envio"><i class="ri-file-line"></i> ${escapeKanbanText(item.indice_envio_atual || "-")} |</span>
        <span class="numero_comments"><i class="ri-chat-3-line"></i> ${comentarios}</span>
      </div>
    </div>
  `;

  card.addEventListener("click", () => abrirPendenciaFlowReview(item));
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      abrirPendenciaFlowReview(item);
    }
  });

  coluna.appendChild(card);
}

function obterResumoPendenciasOperacionais(data) {
  const modules = Array.isArray(data?.pendencias_operacionais)
    ? data.pendencias_operacionais
    : [];
  return modules.reduce(
    (acc, module) => {
      acc.total += Number(module.total || 0);
      acc.criticas += Number(module.critical_count || 0);
      acc.atrasadas +=
        Number(module.critical_count || 0) + Number(module.overdue_count || 0);
      acc.dentro += Number(module.within_sla_count || 0);
      return acc;
    },
    { total: 0, criticas: 0, atrasadas: 0, dentro: 0 },
  );
}

function criarPendenciaOperacionalItem(item, module) {
  const row = document.createElement("button");
  row.type = "button";
  row.className = `pendencia-op-item sla-${item.sla_status || "dentro"}`;
  row.dataset.sourceType = item.source_type || module.key || "";
  row.dataset.sourceId = String(item.source_id || "");
  row.dataset.slaCriticidade = item.sla_status || "dentro";
  row.dataset.attentionKey = module.key || "";

  const due = item.due_at ? formatarDataHoraKanban(item.due_at) : "-";
  const tempo = formatarDuracaoPendencia(item.tempo_decorrido_minutos);
  const slaMinutos = Number(item.sla_minutos || 0);
  const slaLabel = slaMinutos
    ? `${tempo} / ${Math.round(slaMinutos / 60)}h`
    : tempo;
  const meta = item.metadata || {};
  const countText =
    Number(item.comments_count || 0) > 0
      ? `<span><i class="ri-chat-3-line"></i>${Number(item.comments_count || 0)}</span>`
      : "";
  const extraText =
    Number(meta.total_itens || meta.total_items || 0) > 0
      ? `<span><i class="ri-file-list-3-line"></i>${Number(meta.total_itens || meta.total_items || 0)}</span>`
      : "";
  const holdText = item.operational_hold
    ? `<span class="pendencia-op-hold"><i class="ri-pause-circle-line"></i> HOLD · ${escapeKanbanText(item.operational_issue_code || "Issue")}</span>`
    : "";

  row.innerHTML = `
    <span class="pendencia-op-severity"></span>
    <span class="pendencia-op-main">
      <strong>${escapeKanbanText(item.title || "Pendencia")}</strong>
      <small>${escapeKanbanText(item.subtitle || module.description || "")}</small>
      <span class="pendencia-op-meta">
        <span><i class="ri-user-3-line"></i>${escapeKanbanText(item.responsavel_nome || "-")}</span>
        <span><i class="ri-calendar-line"></i>${escapeKanbanText(due)}</span>
        <span><i class="ri-time-line"></i>${escapeKanbanText(slaLabel)}</span>
        ${holdText}
        ${extraText}
        ${countText}
      </span>
    </span>
    <i class="ri-external-link-line pendencia-op-open"></i>
  `;

  row.addEventListener("click", () => abrirPendenciaOperacional(item, module));
  vincularMenuHoldPendencia(row, item, module);
  return row;
}

function criarGrupoPendenciaOperacional(module, index) {
  const group = document.createElement("article");
  group.className = "pendencia-op-group";
  group.dataset.module = module.key || "";
  group.style.setProperty("--module-color", module.color || "#7c3aed");

  const isOpen = index === 0;
  const items = Array.isArray(module.items) ? module.items : [];
  const previewLimit = 4;
  const hiddenCount = Math.max(0, items.length - previewLimit);

  group.innerHTML = `
    <button type="button" class="pendencia-op-summary" aria-expanded="${isOpen ? "true" : "false"}">
      <span class="pendencia-op-icon"><i class="${escapeKanbanText(module.icon || "ri-inbox-archive-line")}"></i></span>
      <span class="pendencia-op-title">
        <strong>${escapeKanbanText(module.name || "Pendencias")}</strong>
        <small>${escapeKanbanText(module.description || "")}</small>
      </span>
      <span class="pendencia-op-badges">
        ${Number(module.critical_count || 0) > 0 ? `<span class="badge-critical">${Number(module.critical_count || 0)}</span>` : ""}
        <span>${Number(module.total || 0)}</span>
      </span>
      <i class="ri-arrow-down-s-line pendencia-op-chevron"></i>
    </button>
    <div class="pendencia-op-list" ${isOpen ? "" : "hidden"}></div>
  `;

  const summary = group.querySelector(".pendencia-op-summary");
  const list = group.querySelector(".pendencia-op-list");
  items.slice(0, previewLimit).forEach((item) => {
    list.appendChild(criarPendenciaOperacionalItem(item, module));
  });

  if (hiddenCount > 0) {
    const more = document.createElement("button");
    more.type = "button";
    more.className = "pendencia-op-more";
    more.innerHTML = `<span>+${hiddenCount} pendencias</span><strong>Ver todas <i class="ri-arrow-right-line"></i></strong>`;
    more.addEventListener("click", () => abrirModuloPendencias(module));
    list.appendChild(more);
  }

  summary.addEventListener("click", () => {
    const expanded = summary.getAttribute("aria-expanded") === "true";
    if (!expanded) {
      group.parentElement
        ?.querySelectorAll(".pendencia-op-group")
        .forEach((sibling) => {
          if (sibling === group) return;
          const siblingSummary = sibling.querySelector(".pendencia-op-summary");
          const siblingList = sibling.querySelector(".pendencia-op-list");
          if (siblingSummary) {
            siblingSummary.setAttribute("aria-expanded", "false");
          }
          if (siblingList) siblingList.hidden = true;
        });
    }
    summary.setAttribute("aria-expanded", expanded ? "false" : "true");
    list.hidden = expanded;
  });

  return group;
}

function renderizarPendenciasOperacionaisEm(container, data) {
  if (!container) return;
  const modules = Array.isArray(data?.pendencias_operacionais)
    ? data.pendencias_operacionais
    : [];
  const resumo = obterResumoPendenciasOperacionais(data);
  container.innerHTML = "";

  if (resumo.total <= 0) {
    return resumo;
  }

  const header = document.createElement("div");
  header.className = "pendencia-op-overview";
  header.innerHTML = `
    <div><strong>${resumo.criticas}</strong><span>Criticas</span></div>
    <div><strong>${resumo.atrasadas}</strong><span>Em atraso</span></div>
    <div><strong>${resumo.dentro}</strong><span>Dentro do SLA</span></div>
  `;
  container.appendChild(header);

  modules.forEach((module, index) => {
    container.appendChild(criarGrupoPendenciaOperacional(module, index));
  });

  return resumo;
}

function renderizarPendenciasOperacionais(data) {
  const coluna = document
    .getElementById("pendencias-flowreview")
    ?.querySelector(".content");
  const box = document.getElementById("pendencias-flowreview");
  if (!coluna || !box) return;

  const resumo = renderizarPendenciasOperacionaisEm(coluna, data);
  box.dataset.totalPendencias = String(resumo?.total || 0);
}

// A Visão geral e a coluna do Kanban usam o mesmo renderizador para manter
// estrutura, interações, estilos e regras de checklist idênticos.
window.flowRenderOperationalPendingGroups = renderizarPendenciasOperacionaisEm;
window.setTimeout(
  () =>
    window.dispatchEvent(new Event("flow:operational-pending-renderer-ready")),
  0,
);

function obterLabelCriticidadePendencia(nivel) {
  const labels = {
    critico: "SLA Critico",
    estourado: "SLA Estourado",
    dentro: "Dentro do SLA",
  };
  return labels[nivel] || nivel || "-";
}

function obterCampoFiltroPendencia(item, module, campo) {
  const meta = item.metadata || {};
  switch (campo) {
    case "obra":
      return item.obra_nome || "";
    case "responsavel":
      return item.responsavel_nome || "";
    case "criticidade":
      return item.sla_status || "dentro";
    case "status":
      return meta.status || item.subtitle || item.sla_label || "";
    case "lote":
      return module.key === "cobranca_cliente"
        ? String(item.source_id || "")
        : "";
    case "prazo":
      return item.due_at ? String(item.due_at).slice(0, 10) : "";
    default:
      return "";
  }
}

function obterFiltrosModuloPendencias(module) {
  const common = [
    { key: "criticidade", label: "Criticidade" },
    { key: "obra", label: "Obra" },
  ];

  const byModule = {
    flow_review: [
      { key: "status", label: "Status" },
      { key: "responsavel", label: "Responsavel" },
      ...common,
      { key: "prazo", label: "Prazo" },
    ],
    cobranca_cliente: [
      { key: "status", label: "Status cobrança" },
      { key: "lote", label: "Lote" },
      ...common,
      { key: "prazo", label: "Prazo" },
    ],
    render: [
      { key: "status", label: "Status" },
      { key: "responsavel", label: "Responsavel" },
      ...common,
      { key: "prazo", label: "Prazo" },
    ],
    pre_alteracao: [
      { key: "status", label: "Status" },
      { key: "responsavel", label: "Responsavel" },
      ...common,
      { key: "prazo", label: "Prazo" },
    ],
    projeto: [
      { key: "responsavel", label: "Responsavel" },
      ...common,
      { key: "prazo", label: "Prazo" },
    ],
    imagem: [
      { key: "responsavel", label: "Responsavel" },
      ...common,
      { key: "prazo", label: "Prazo" },
    ],
  };

  return (
    byModule[module.key] || [
      { key: "status", label: "Status" },
      { key: "responsavel", label: "Responsavel" },
      ...common,
      { key: "prazo", label: "Prazo" },
    ]
  );
}

function obterOpcoesFiltroPendencias(items, module, filtro) {
  const values = new Map();
  items.forEach((item) => {
    const raw = obterCampoFiltroPendencia(item, module, filtro.key);
    if (!raw) return;
    const value = String(raw);
    const label =
      filtro.key === "criticidade"
        ? obterLabelCriticidadePendencia(value)
        : value;
    values.set(value, label);
  });

  return Array.from(values.entries())
    .map(([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

function itemPassaFiltrosPendencias(item, module, filtrosAtivos) {
  const busca = filtrosAtivos.busca.trim().toLowerCase();
  if (busca) {
    const meta = item.metadata || {};
    const haystack = [
      item.title,
      item.subtitle,
      item.obra_nome,
      item.responsavel_nome,
      item.sla_label,
      item.source_id,
      meta.status,
      meta.overdue_days,
      meta.total_items,
      meta.total_itens,
    ]
      .filter((value) => value !== undefined && value !== null)
      .join(" ")
      .toLowerCase();
    if (!haystack.includes(busca)) return false;
  }

  return filtrosAtivos.selects.every((filtro) => {
    if (!filtro.value) return true;
    return obterCampoFiltroPendencia(item, module, filtro.key) === filtro.value;
  });
}

function calcularContagensPendencias(items) {
  return items.reduce(
    (acc, item) => {
      acc.total += 1;
      const nivel = item.sla_status || "dentro";
      if (nivel === "critico") acc.criticas += 1;
      else if (nivel === "estourado") acc.atrasadas += 1;
      else acc.dentro += 1;
      return acc;
    },
    { total: 0, criticas: 0, atrasadas: 0, dentro: 0 },
  );
}

function abrirModuloPendencias(module) {
  Swal.fire({
    title: module.name || "Pendencias",
    html: `
      <div class="pendencia-op-modal" style="--module-color:${escapeKanbanText(module.color || "#7c3aed")}">
        <div class="pendencia-op-modal-counts"></div>
        <div class="pendencia-op-modal-filters"></div>
        <div class="pendencia-op-modal-list"></div>
      </div>
    `,
    width: 860,
    showConfirmButton: false,
    showCloseButton: true,
    customClass: {
      popup: "pendencia-op-modal-popup",
    },
    didOpen: (popup) => {
      const items = Array.isArray(module.items) ? module.items : [];
      const countsEl = popup.querySelector(".pendencia-op-modal-counts");
      const filtersEl = popup.querySelector(".pendencia-op-modal-filters");
      const listEl = popup.querySelector(".pendencia-op-modal-list");
      const filterConfigs = obterFiltrosModuloPendencias(module)
        .map((filtro) => ({
          ...filtro,
          options: obterOpcoesFiltroPendencias(items, module, filtro),
        }))
        .filter((filtro) => filtro.options.length > 1);

      filtersEl.innerHTML = `
        <label class="pendencia-op-filter pendencia-op-filter-search">
          <span>Buscar</span>
          <input type="search" data-filter-key="busca" placeholder="Obra, responsável, status...">
        </label>
        ${filterConfigs
          .map(
            (filtro) => `
              <label class="pendencia-op-filter">
                <span>${escapeKanbanText(filtro.label)}</span>
                <select data-filter-key="${escapeKanbanText(filtro.key)}">
                  <option value="">Todos</option>
                  ${filtro.options
                    .map(
                      (option) =>
                        `<option value="${escapeKanbanText(option.value)}">${escapeKanbanText(option.label)}</option>`,
                    )
                    .join("")}
                </select>
              </label>
            `,
          )
          .join("")}
      `;

      const render = () => {
        const busca =
          filtersEl.querySelector('[data-filter-key="busca"]')?.value || "";
        const selects = filterConfigs.map((filtro) => ({
          key: filtro.key,
          value:
            filtersEl.querySelector(`select[data-filter-key="${filtro.key}"]`)
              ?.value || "",
        }));
        const filtrados = items.filter((item) =>
          itemPassaFiltrosPendencias(item, module, { busca, selects }),
        );
        const contagens = calcularContagensPendencias(filtrados);

        countsEl.innerHTML = `
          <div><strong>${contagens.total}</strong><span>Total</span></div>
          <div><strong>${contagens.criticas}</strong><span>Críticas</span></div>
          <div><strong>${contagens.atrasadas}</strong><span>Em atraso</span></div>
          <div><strong>${contagens.dentro}</strong><span>Dentro do SLA</span></div>
        `;

        listEl.innerHTML = "";
        if (!filtrados.length) {
          const empty = document.createElement("div");
          empty.className = "pendencia-op-modal-empty";
          empty.innerHTML = `
            <i class="fa-solid fa-inbox"></i>
            <strong>Nenhuma pendência encontrada</strong>
            <span>Ajuste os filtros para ver outros itens.</span>
          `;
          listEl.appendChild(empty);
          return;
        }

        filtrados.forEach((item) => {
          listEl.appendChild(criarPendenciaOperacionalItem(item, module));
        });
      };

      filtersEl.addEventListener("input", render);
      filtersEl.addEventListener("change", render);
      render();
    },
  });
}

function abrirPendenciaOperacional(item, module) {
  if (item.source_type === "links") {
    const linkLabel = item.metadata?.link_label || "link";
    Swal.fire({
      icon: "info",
      title: "Link pendente",
      text: `Cadastre o ${linkLabel} na tela da obra para remover esta pendência.`,
    });
    return;
  }

  if (item.checklist_id) {
    abrirChecklistOperacionalModal(item);
    return;
  }

  abrirLinkPendenciaOperacional(item, module);
}

function abrirLinkPendenciaOperacional(item, module) {
  if (item.source_type === "flow_review" && item.metadata) {
    abrirPendenciaFlowReview(item.metadata);
    return;
  }

  const base = getImproovBaseUrl();
  const action = item.action_url || "";
  if (!action || action === "PaginaPrincipal") return;
  window.open(`${base}/${action.replace(/^\/+/, "")}`, "_blank");
}

const PENDENCIA_HOLD_MODULES = new Set([
  "projeto",
  "imagem",
  "fotografico",
  "pre_alteracao",
  "links",
]);
let pendenciaHoldContextMenu = null;

function pendenciaPermiteHold(item, module) {
  return PENDENCIA_HOLD_MODULES.has(
    String(item?.source_type || module?.key || ""),
  );
}

function fecharMenuHoldPendencia() {
  pendenciaHoldContextMenu?.remove();
  pendenciaHoldContextMenu = null;
}

function abrirMenuHoldPendencia(event, item, module) {
  if (!pendenciaPermiteHold(item, module)) return;
  event.preventDefault();
  event.stopPropagation();
  fecharMenuHoldPendencia();
  const menu = document.createElement("div");
  menu.className = "pendencia-op-context-menu";
  const hasIssue = Number(item.operational_issue_id || 0) > 0;
  menu.innerHTML = hasIssue
    ? `<button type="button"><i class="ri-forbid-2-line"></i> Abrir ${escapeKanbanText(item.operational_issue_code || "Issue")}</button>`
    : `<button type="button"><i class="ri-pause-circle-line"></i> Colocar em HOLD e registrar impedimento</button>`;
  const left = Math.min(event.clientX || 20, window.innerWidth - 340);
  const top = Math.min(event.clientY || 20, window.innerHeight - 70);
  menu.style.left = `${Math.max(8, left)}px`;
  menu.style.top = `${Math.max(8, top)}px`;
  menu.querySelector("button")?.addEventListener("click", () => {
    fecharMenuHoldPendencia();
    if (hasIssue) {
      window.open(
        `FlowBlock/issue.php?id=${encodeURIComponent(item.operational_issue_id)}`,
        "_blank",
      );
      return;
    }
    abrirFormularioHoldPendencia(item, module);
  });
  document.body.appendChild(menu);
  pendenciaHoldContextMenu = menu;
  setTimeout(
    () =>
      document.addEventListener("click", fecharMenuHoldPendencia, {
        once: true,
      }),
    0,
  );
}

function vincularMenuHoldPendencia(element, item, module) {
  if (!pendenciaPermiteHold(item, module)) return;
  element.addEventListener("contextmenu", (event) =>
    abrirMenuHoldPendencia(event, item, module),
  );
  let holdTimer = null;
  element.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") return;
    holdTimer = window.setTimeout(() => {
      abrirMenuHoldPendencia(event, item, module);
    }, 550);
  });
  ["pointerup", "pointercancel", "pointerleave"].forEach((name) =>
    element.addEventListener(name, () => {
      if (holdTimer) window.clearTimeout(holdTimer);
      holdTimer = null;
    }),
  );
}

async function abrirFormularioHoldPendencia(item, module) {
  const sourceType = String(item.source_type || module.key || "");
  const sourceId = Number(item.source_id || 0);
  if (!sourceId) return;
  let options;
  try {
    const response = await fetch("FlowBlock/api.php?action=options");
    options = await response.json();
    if (!response.ok || !options.ok)
      throw new Error(
        options.message || "Não foi possível carregar o formulário.",
      );
  } catch (error) {
    Toastify({
      text: error.message,
      duration: 3500,
      gravity: "top",
      backgroundColor: "#d94b4b",
    }).showToast();
    return;
  }
  const toOptions = (items) =>
    Object.fromEntries(
      (items || []).map((entry) => [
        String(Number(entry.id)),
        entry.nome || entry.codigo || "",
      ]),
    );
  const fields = [
    ...(sourceType === "fotografico"
      ? [
          {
            name: "hold_code",
            type: "select",
            label: "Classificação do HOLD",
            value: "INFORMACAO_INCOMPLETA",
            options: {
              CLIMA: "Condição climática",
              INFORMACAO_INCOMPLETA: "Informação incompleta",
              ALTERACAO_PLANO: "Alteração no plano",
              REAGENDAMENTO: "Reagendamento",
            },
          },
        ]
      : []),
    {
      name: "tipo_id",
      type: "select",
      label: "Tipo",
      placeholder: "Selecione o tipo",
      options: toOptions(options.types),
      required: true,
    },
    {
      name: "fila_id",
      type: "select",
      label: "Fila responsável",
      placeholder: "Selecione a fila",
      options: toOptions(options.queues),
      required: true,
    },
    {
      name: "responsavel_id",
      type: "select",
      label: "Responsável",
      placeholder: "Selecione o responsável",
      value: item.responsavel_id ? String(item.responsavel_id) : "",
      options: toOptions(options.collaborators),
      required: true,
    },
    {
      name: "urgencia",
      type: "select",
      label: "Urgência",
      value: "NORMAL",
      options: {
        NORMAL: "Normal",
        BAIXA: "Baixa",
        ALTA: "Alta",
        CRITICA: "Crítica",
      },
    },
    {
      name: "descricao",
      type: "textarea",
      label: "Observação",
      placeholder: "O que impede a continuidade?",
      rows: 4,
      required: true,
    },
  ];
  const result = await FlowAlert.form({
    title: "Colocar pendência em HOLD",
    message: `${item.title || "Pendência"}${item.obra_nome ? `\n${item.obra_nome}` : ""}`,
    fields,
    confirmText: "Criar impedimento",
    cancelText: "Cancelar",
    validate: (values) =>
      !values.tipo_id ||
      !values.fila_id ||
      !values.responsavel_id ||
      !values.descricao.trim()
        ? "Preencha tipo, fila, responsável e observação."
        : "",
    onSubmit: async (values) => {
      const payload = {
        source_type: sourceType,
        source_id: sourceId,
        tipo_id: Number(values.tipo_id),
        fila_id: Number(values.fila_id),
        responsavel_id: Number(values.responsavel_id),
        urgencia: values.urgencia || "NORMAL",
        descricao: values.descricao.trim(),
        hold_code: values.hold_code || "INFORMACAO_INCOMPLETA",
      };
      try {
        const response = await fetch(
          "FlowBlock/api.php?action=create_operational",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        const json = await response.json();
        if (!response.ok || !json.ok)
          throw new Error(
            json.message || "Não foi possível criar o impedimento.",
          );
        return json;
      } catch (error) {
        return error.message;
      }
    },
  });
  if (result.isConfirmed && result.value) {
    carregarDados(colaborador_id);
    window.open(
      `FlowBlock/issue.php?id=${encodeURIComponent(result.value.id)}`,
      "_blank",
    );
  }
}

async function salvarChecklistOperacional(checklistId, values) {
  const response = await fetch(
    "PaginaPrincipal/update_checklist_operacional.php",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ checklist_id: checklistId, items: values }),
    },
  );
  const json = await response.json();
  if (!response.ok || !json.success) {
    throw new Error(json.message || "Nao foi possivel atualizar o checklist.");
  }
  return json;
}

function pendenciaChecklistPossuiPendencias(items) {
  return (items || []).some(
    (item) => Number(item.required || 0) === 1 && Number(item.done || 0) !== 1,
  );
}

function pendenciaOperacionalEhAutomatica(check, module) {
  const itemKey = String(check?.item_key || "");
  return (
    String(check?.update_mode || "").toUpperCase() === "AUTOMATICO" ||
    (module?.key === "imagem" && itemKey === "subtipo_definido") ||
    // Compatibilidade para checklists de Projeto criados antes da migration.
    // Referências é a chave histórica do requisito automático de ALMA.
    (module?.key === "projeto" && itemKey === "referencias_mood")
  );
}

function pendenciaOperacionalLabel(check, module) {
  return module?.key === "projeto" && check?.item_key === "referencias_mood"
    ? "ALMA"
    : check?.label || check?.item_key || "";
}

function criarPendenciaOperacionalChecklistCard(item, module) {
  const card = document.createElement("article");
  card.className = `pendencia-op-card sla-${item.sla_status || "dentro"}`;
  card.dataset.sourceType = item.source_type || module.key || "";
  card.dataset.sourceId = String(item.source_id || "");
  card.dataset.checklistId = String(item.checklist_id || "");
  card.dataset.slaCriticidade = item.sla_status || "dentro";
  card.dataset.attentionKey = module.key || "";

  const due = item.due_at ? formatarDataHoraKanban(item.due_at) : "-";
  const tempo = formatarDuracaoPendencia(item.tempo_decorrido_minutos);
  const slaMinutos = Number(item.sla_minutos || 0);
  const slaLabel = slaMinutos
    ? `${tempo} / ${Math.round(slaMinutos / 60)}h`
    : tempo;
  const checklistItems = Array.isArray(item.checklist_items)
    ? item.checklist_items
    : [];
  const requiredItems = checklistItems.filter(
    (check) => Number(check.required || 0) === 1,
  );
  const pendingItems = requiredItems.filter(
    (check) => Number(check.done || 0) !== 1,
  );

  card.innerHTML = `
    <div class="pendencia-op-card-main" role="button" tabindex="0" aria-expanded="false">
      <span class="pendencia-op-severity"></span>
      <span class="pendencia-op-main">
        <strong>${escapeKanbanText(item.title || "Pendencia")}</strong>
        <small>${escapeKanbanText(item.subtitle || module.description || "")}</small>
        <span class="pendencia-op-meta">
          <span><i class="ri-user-3-line"></i>${escapeKanbanText(item.responsavel_nome || "-")}</span>
          <span><i class="ri-calendar-line"></i>${escapeKanbanText(due)}</span>
          <span><i class="ri-time-line"></i>${escapeKanbanText(slaLabel)}</span>
        </span>
      </span>
      <span class="pendencia-op-check-count">${Math.max(0, requiredItems.length - pendingItems.length)}/${requiredItems.length}</span>
      <button type="button" class="pendencia-op-open" title="Abrir origem" aria-label="Abrir origem">
        <i class="ri-external-link-line"></i>
      </button>
      <i class="ri-arrow-down-s-line pendencia-op-chevron"></i>
    </div>
    <div class="pendencia-op-check-accordion" hidden>
      <div class="pendencia-check-list">
        ${checklistItems
          .map((check) => {
            const itemKey = String(check.item_key || "");
            const isAutomatico = pendenciaOperacionalEhAutomatica(
              check,
              module,
            );
            const meta = isAutomatico
              ? "Automatico"
              : Number(check.required || 0) === 1
                ? "Obrigatorio"
                : "Opcional";
            return `
              <label class="pendencia-check-row ${isAutomatico ? "pendencia-check-row--locked" : ""}">
                <input
                  type="checkbox"
                  data-check-key="${escapeKanbanText(itemKey)}"
                  data-manual="${isAutomatico ? "0" : "1"}"
                  ${Number(check.done || 0) === 1 ? "checked" : ""}
                  ${isAutomatico ? "disabled" : ""}
                >
                <span>
                  <strong>${escapeKanbanText(pendenciaOperacionalLabel(check, module))}</strong>
                  <small>${escapeKanbanText(meta)}</small>
                </span>
              </label>`;
          })
          .join("")}
      </div>
      <div class="pendencia-op-check-actions">
        <button type="button" class="pendencia-op-check-save">Salvar checklist</button>
      </div>
    </div>
  `;

  const main = card.querySelector(".pendencia-op-card-main");
  const accordion = card.querySelector(".pendencia-op-check-accordion");
  const toggleAccordion = () => {
    const expanded = card.classList.toggle("is-open");
    main?.setAttribute("aria-expanded", expanded ? "true" : "false");
    if (accordion) accordion.hidden = !expanded;
  };

  main?.addEventListener("click", toggleAccordion);
  main?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    toggleAccordion();
  });

  card
    .querySelector(".pendencia-op-open")
    ?.addEventListener("click", (event) => {
      event.stopPropagation();
      abrirLinkPendenciaOperacional(item, module);
    });

  card
    .querySelector(".pendencia-op-check-save")
    ?.addEventListener("click", async (event) => {
      event.stopPropagation();
      const button = event.currentTarget;
      const values = {};
      card
        .querySelectorAll('.pendencia-check-row input[data-manual="1"]')
        .forEach((input) => {
          values[input.dataset.checkKey] = input.checked ? 1 : 0;
        });

      button.disabled = true;
      try {
        const result = await salvarChecklistOperacional(
          item.checklist_id,
          values,
        );
        item.checklist_items = result.items || [];
        const resolved =
          result.status === "concluido" &&
          !pendenciaChecklistPossuiPendencias(item.checklist_items);

        if (typeof Toastify === "function") {
          Toastify({
            text: resolved
              ? "Checklist concluido com sucesso."
              : "Checklist atualizado.",
            duration: 2400,
            gravity: "top",
            position: "right",
            backgroundColor: resolved ? "#16a34a" : "#2563eb",
          }).showToast();
        }

        if (resolved) {
          card.remove();
          if (
            !document.querySelector(
              "#pendenciaChecklistOverlay .pendencia-op-card",
            )
          ) {
            fecharChecklistOperacionalOverlay();
          }
          setTimeout(() => carregarDados(colaborador_id), 250);
          return;
        }

        const nextCard = criarPendenciaOperacionalChecklistCard(item, module);
        nextCard.classList.add("is-open");
        nextCard
          .querySelector(".pendencia-op-card-main")
          ?.setAttribute("aria-expanded", "true");
        const nextAccordion = nextCard.querySelector(
          ".pendencia-op-check-accordion",
        );
        if (nextAccordion) nextAccordion.hidden = false;
        card.replaceWith(nextCard);
      } catch (error) {
        if (typeof Swal !== "undefined" && Swal.fire) {
          Swal.fire({
            icon: "error",
            title: "Erro ao salvar",
            text: error.message || "Nao foi possivel atualizar o checklist.",
          });
        }
      } finally {
        button.disabled = false;
      }
    });

  return card;
}

function abrirChecklistOperacionalModalLegacySwal(item) {
  const checklistId = Number(
    item.checklist_id || item.imagem_checklist_id || 0,
  );
  const checklistItems =
    item.checklist_items || item.imagem_checklist_items || [];
  if (!checklistId || !Array.isArray(checklistItems)) return;

  FlowAlert.form({
    title: item.title || "Checklist operacional",
    fields: checklistItems.map((check, index) => {
      const key = String(check.item_key || `item${index}`);
      const automatic = pendenciaOperacionalEhAutomatica(check, {
        key: item.source_type || "",
      });
      return {
        name: key,
        type: "checkbox",
        label: automatic ? "Automático" : "",
        optionLabel: pendenciaOperacionalLabel(check, {
          key: item.source_type || "",
        }),
        checked: Number(check.done || 0) === 1,
        disabled: automatic,
      };
    }),
    confirmText: "Salvar",
    cancelText: "Cancelar",
    onSubmit: async (checkedValues) => {
      const values = Object.fromEntries(
        checklistItems
          .filter(
            (check) =>
              !pendenciaOperacionalEhAutomatica(check, {
                key: item.source_type || "",
              }),
          )
          .map((check, index) => {
            const key = String(check.item_key || `item${index}`);
            return [key, checkedValues[key] ? 1 : 0];
          }),
      );
      try {
        return await salvarChecklistOperacional(checklistId, values);
      } catch (error) {
        return error.message;
      }
    },
  }).then((result) => {
    if (result.isConfirmed) {
      carregarDados();
    }
  });
}

function garantirChecklistOperacionalOverlay() {
  let overlay = document.getElementById("pendenciaChecklistOverlay");
  if (overlay) return overlay;

  overlay = document.createElement("div");
  overlay.id = "pendenciaChecklistOverlay";
  overlay.className = "pendencia-check-overlay";
  overlay.hidden = true;
  overlay.innerHTML = `
    <div class="pendencia-check-dialog" role="dialog" aria-modal="true" aria-labelledby="pendenciaChecklistTitle">
      <div class="pendencia-check-dialog-header">
        <h2 id="pendenciaChecklistTitle">Checklist operacional</h2>
        <button type="button" class="pendencia-check-dialog-close" aria-label="Fechar">
          <i class="ri-close-line"></i>
        </button>
      </div>
      <div class="pendencia-check-dialog-body"></div>
    </div>
  `;
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) fecharChecklistOperacionalOverlay();
  });
  overlay
    .querySelector(".pendencia-check-dialog-close")
    ?.addEventListener("click", fecharChecklistOperacionalOverlay);
  document.body.appendChild(overlay);
  return overlay;
}

function fecharChecklistOperacionalOverlay() {
  const overlay = document.getElementById("pendenciaChecklistOverlay");
  if (overlay) overlay.hidden = true;
}

function abrirChecklistOperacionalModal(item) {
  const checklistId = Number(
    item.checklist_id || item.imagem_checklist_id || 0,
  );
  const checklistItems =
    item.checklist_items || item.imagem_checklist_items || [];
  if (!checklistId || !Array.isArray(checklistItems)) return;

  const overlay = garantirChecklistOperacionalOverlay();
  const body = overlay.querySelector(".pendencia-check-dialog-body");
  if (!body) return;

  const moduleKey =
    item.source_type || (item.imagem_checklist_id ? "imagem" : "projeto");
  const module = {
    key: moduleKey,
    description: "Checklist operacional",
    color: moduleKey === "imagem" ? "#16a34a" : "#f59e0b",
  };
  body.innerHTML = "";
  body.appendChild(
    criarPendenciaOperacionalChecklistCard(
      {
        ...item,
        checklist_id: checklistId,
        checklist_items: checklistItems,
        title: item.title || "Checklist operacional",
        subtitle: item.subtitle || "",
      },
      module,
    ),
  );
  const card = body.querySelector(".pendencia-op-card");
  card?.classList.add("is-open");
  card
    ?.querySelector(".pendencia-op-card-main")
    ?.setAttribute("aria-expanded", "true");
  const accordion = card?.querySelector(".pendencia-op-check-accordion");
  if (accordion) accordion.hidden = false;
  overlay.hidden = false;
}

function abrirModalUploadFinalPendente(card) {
  if (!card || !cardModal) return;

  cardSelecionado = card;
  idfuncao_imagem = card.getAttribute("data-id");
  idimagem = card.getAttribute("data-id-imagem");
  titulo = card.querySelector("h5")?.innerText || "";
  subtitulo = card.getAttribute("data-funcao_nome");
  obra = card.getAttribute("data-obra_nome");
  nome_status = card.getAttribute("data-nome_status");

  modalPrazo.value = card.dataset.prazo || "";
  modalObs.value = card.dataset.observacao || "";

  imagensSelecionadas = [];
  arquivosFinais = [];
  renderizarLista(imagensSelecionadas, "fileListPrevia");
  renderizarLista(arquivosFinais, "fileListFinal");

  document.querySelector(".modalPrazo").style.display = "none";
  document.querySelector(".modalObs").style.display = "none";
  document.querySelector(".modalUploads").style.display = "flex";
  document.querySelector(".buttons").style.display = "none";
  document.querySelector(".statusAnterior").style.display = "none";

  const etapaPreviaEl = document.getElementById("etapaPrevia");
  const etapaFinalEl = document.getElementById("etapaFinal");
  if (etapaPreviaEl) etapaPreviaEl.style.display = "none";
  if (etapaFinalEl) etapaFinalEl.style.display = "";

  configurarDropzone(
    "drop-area-previa",
    "fileElemPrevia",
    "fileListPrevia",
    imagensSelecionadas,
  );
  configurarDropzone(
    "drop-area-final",
    "fileElemFinal",
    "fileListFinal",
    arquivosFinais,
  );

  cardModal.classList.add("active");
  const _modalTitle = document.getElementById("modalCardTitle");
  if (_modalTitle) _modalTitle.textContent = titulo || "Editar Card";
  card.classList.add("selected");

  const modalWidth = cardModal.offsetWidth || 400;
  const modalHeight = cardModal.offsetHeight || 560;
  const left = Math.max(10, Math.round((window.innerWidth - modalWidth) / 2));
  const top = Math.max(10, Math.round((window.innerHeight - modalHeight) / 2));
  cardModal.style.left = `${left}px`;
  cardModal.style.top = `${top}px`;
}

function abrirFormularioFlowBlockHold(
  card,
  colunaOrigem,
  indiceOriginal,
  options = {},
) {
  if (!card || !cardModal) return;

  // O status só muda depois que a Issue for criada com sucesso.
  if (colunaOrigem) {
    const referencia = colunaOrigem.children[indiceOriginal] || null;
    colunaOrigem.insertBefore(card, referencia);
  }

  const conteudo = cardModal.querySelector(".modal-content");
  const modalTitle = document.getElementById("modalCardTitle");
  if (!conteudo || !modalTitle) return;

  const requirement = options.requirement || null;
  const permaneceNaoIniciado =
    String(card.dataset.status || "").trim() === "Não iniciado";
  const introducao = permaneceNaoIniciado
    ? "A tarefa permanecerá em Não iniciado. O impedimento será registrado no Flow Block sem mover a tarefa para HOLD."
    : "A tarefa ficará em HOLD automaticamente quando o Impedimento for criado.";
  const requirementContext =
    requirement?.flow_block?.context?.requirement_context || "";
  const origemTarefa = requirement?.origem_tarefa || null;
  const origemResponsavel =
    origemTarefa?.responsavel_nome ||
    requirement?.origem_responsavel_nome ||
    "";
  const origemTarefaTexto = origemTarefa?.nome
    ? `${origemTarefa.nome}${origemTarefa.imagem_nome ? ` · ${origemTarefa.imagem_nome}` : ""}`
    : "";
  const contextoRequisito = requirement
    ? `<div class="flow-block-hold-context">
         <strong>Contexto do requisito</strong>
         <dl>
           <div><dt>Requisito</dt><dd>${escapeKanbanText(requirement.label || "Requisito")}</dd></div>
           <div><dt>Código</dt><dd>${escapeKanbanText(requirement.codigo || "-")}</dd></div>
           <div><dt>Origem</dt><dd>${escapeKanbanText(requirement.tipo || "-")} · ${escapeKanbanText(requirement.origem || "-")}</dd></div>
           ${origemTarefaTexto ? `<div><dt>Tarefa anterior/origem</dt><dd>${escapeKanbanText(origemTarefaTexto)}</dd></div>` : ""}
           ${origemResponsavel ? `<div><dt>Responsável</dt><dd>${escapeKanbanText(origemResponsavel)}</dd></div>` : ""}
           <div><dt>Contexto</dt><dd>${escapeKanbanText(requirementContext)}</dd></div>
         </dl>
       </div>`
    : "";
  const descricaoInicial = requirement
    ? [
        `Requisito: ${requirement.label || "Requisito"}`,
        `Código: ${requirement.codigo || "-"}`,
        `Origem: ${requirement.tipo || "-"} · ${requirement.origem || "-"}`,
        origemTarefaTexto ? `Tarefa anterior/origem: ${origemTarefaTexto}` : "",
        origemResponsavel ? `Responsável: ${origemResponsavel}` : "",
        requirementContext,
      ]
        .filter(Boolean)
        .join("\n")
    : "";

  const isApprovalDependency =
    requirement?.codigo === "APROVACAO_ETAPA_ANTERIOR";
  if (isApprovalDependency) {
    const approval = requirement?.aprovacao || {};
    const approvers = Array.isArray(approval.aprovadores)
      ? approval.aprovadores.map((person) => person?.nome).filter(Boolean)
      : [];
    conteudo.querySelector("#flow-block-hold-form")?.remove();
    cardModal.classList.add("flow-block-hold-active");
    modalTitle.textContent = "Solicitar liberação";
    document.querySelector(".modalPrazo").style.display = "none";
    document.querySelector(".modalObs").style.display = "none";
    document.querySelector(".modalUploads").style.display = "none";
    document.querySelector(".statusAnterior").style.display = "none";
    document.querySelector(".buttons").style.display = "none";
    const form = document.createElement("section");
    form.id = "flow-block-hold-form";
    form.className = "flow-block-hold-form flow-block-approval-request";
    form.innerHTML = `
      <p class="flow-block-hold-intro">A tarefa permanecerá em Não iniciado. Esta solicitação apenas informa que a aprovação pendente está impedindo seu início.</p>
      <div class="flow-block-hold-context">
        <strong>Aprovação aguardada</strong>
        <dl>
          <div><dt>Etapa anterior</dt><dd>${escapeKanbanText(origemTarefaTexto || "Etapa anterior")}</dd></div>
          <div><dt>Situação</dt><dd>${escapeKanbanText(approval.status || "Em aprovação")}</dd></div>
          <div><dt>Próxima etapa</dt><dd>${escapeKanbanText(card.dataset.funcao_nome || "Tarefa atual")}</dd></div>
          <div><dt>Responsáveis pela aprovação</dt><dd>${escapeKanbanText(approvers.join(", ") || "Fila de aprovação")}</dd></div>
        </dl>
      </div>
      <p class="flow-block-approval-message">O Flow enviará uma solicitação contextual para a fila de aprovação.</p>
      <div class="flow-block-hold-actions"><button type="button" class="flow-block-cancel">Cancelar</button><button type="button" class="flow-block-create"><i class="ri-send-plane-line"></i> Solicitar liberação</button></div>
    `;
    conteudo.insertBefore(form, conteudo.querySelector(".buttons"));
    form.querySelector(".flow-block-cancel").addEventListener("click", () => {
      cardModal.classList.remove("active");
      form.remove();
      cardModal.classList.remove("flow-block-hold-active");
      card.classList.remove("selected");
    });
    form
      .querySelector(".flow-block-create")
      .addEventListener("click", async () => {
        const button = form.querySelector(".flow-block-create");
        button.disabled = true;
        button.textContent = "Solicitando…";
        try {
          const response = await fetch(
            "FlowBlock/api.php?action=create_approval_dependency",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                funcao_imagem_id: Number(card.dataset.id),
              }),
            },
          );
          const data = await response.json();
          if (!response.ok || !data.ok)
            throw new Error(
              data.message || "Não foi possível solicitar a liberação.",
            );
          cardModal.classList.remove("active");
          form.remove();
          carregarDados(colaborador_id);
          window.location.href = `FlowBlock/issue.php?id=${encodeURIComponent(data.id)}`;
        } catch (error) {
          button.disabled = false;
          button.innerHTML =
            '<i class="ri-send-plane-line"></i> Solicitar liberação';
          Toastify({
            text: error.message,
            duration: 4000,
            gravity: "top",
            position: "left",
            backgroundColor: "#d94b4b",
          }).showToast();
        }
      });
    cardModal.classList.add("active");
    card.classList.add("selected");
    return;
  }

  conteudo.querySelector("#flow-block-hold-form")?.remove();
  cardModal.classList.add("flow-block-hold-active");
  modalTitle.textContent = "Registrar Impedimento";
  document.querySelector(".modalPrazo").style.display = "none";
  document.querySelector(".modalObs").style.display = "none";
  document.querySelector(".modalUploads").style.display = "none";
  document.querySelector(".statusAnterior").style.display = "none";
  document.querySelector(".buttons").style.display = "none";
  ocultarPlanejamentoModal();

  const form = document.createElement("section");
  form.id = "flow-block-hold-form";
  form.className = "flow-block-hold-form";
  form.innerHTML = `
    <p class="flow-block-hold-intro">${escapeKanbanText(introducao)}</p>
    ${contextoRequisito}
    <label>Tipo <select data-field="tipo_id" required><option value="">Carregando tipos…</option></select></label>
    <div class="flow-block-hold-grid">
      <label>Fila responsável <select data-field="fila_id" required><option value="">Selecione a fila</option></select></label>
      <label>Responsável <select data-field="responsavel_id" required><option value="">Selecione o responsável</option></select></label>
      <label>Urgência <select data-field="urgencia"><option value="NORMAL">Normal</option><option value="BAIXA">Baixa</option><option value="ALTA">Alta</option><option value="CRITICA">Crítica</option></select></label>
    </div>
    <label>Observação <textarea data-field="descricao" rows="7" maxlength="5000" placeholder="O que impede a continuidade da tarefa?" required>${escapeKanbanText(descricaoInicial)}</textarea></label>
    <div class="flow-block-hold-actions"><button type="button" class="flow-block-cancel">Cancelar</button><button type="button" class="flow-block-create"><i class="ri-forbid-2-line"></i> Criar Impedimento</button></div>
  `;
  conteudo.insertBefore(form, conteudo.querySelector(".buttons"));

  const fillSelect = (
    field,
    items,
    firstLabel,
    suggestedValue = null,
    suggestedCode = "",
  ) => {
    const select = form.querySelector(`[data-field="${field}"]`);
    if (!select) return;
    select.innerHTML =
      `<option value="">${firstLabel}</option>` +
      items
        .map(
          (item) =>
            `<option value="${item.id}">${String(item.nome || "").replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[char])}</option>`,
        )
        .join("");
    const suggestedItem = suggestedCode
      ? items.find(
          (item) => String(item.codigo || "").toUpperCase() === suggestedCode,
        )
      : items.find((item) => Number(item.id) === Number(suggestedValue));
    if (suggestedItem) select.value = String(suggestedItem.id);
  };

  fetch("FlowBlock/api.php?action=options")
    .then((response) => response.json())
    .then((data) => {
      if (!data.ok)
        throw new Error(
          data.message || "Não foi possível carregar os campos do Impedimento.",
        );
      const sugestao = requirement?.flow_block_sugestao || {};
      fillSelect(
        "tipo_id",
        data.types || [],
        "Selecione o tipo",
        null,
        sugestao.tipo_codigo || "",
      );
      fillSelect(
        "fila_id",
        data.queues || [],
        "Selecione a fila",
        null,
        sugestao.fila_codigo || "",
      );
      fillSelect(
        "responsavel_id",
        data.collaborators || [],
        "Selecione o responsável",
        sugestao.responsavel_id || null,
      );
    })
    .catch((error) => {
      const select = form.querySelector('[data-field="tipo_id"]');
      if (select)
        select.innerHTML = `<option value="">${error.message}</option>`;
    });

  form.querySelector(".flow-block-cancel").addEventListener("click", () => {
    cardModal.classList.remove("active");
    form.remove();
    cardModal.classList.remove("flow-block-hold-active");
    card.classList.remove("selected");
  });

  form
    .querySelector(".flow-block-create")
    .addEventListener("click", async () => {
      const typeId = Number(form.querySelector('[data-field="tipo_id"]').value);
      const queueId = Number(
        form.querySelector('[data-field="fila_id"]').value,
      );
      const responsibleId = Number(
        form.querySelector('[data-field="responsavel_id"]').value,
      );
      const description = form
        .querySelector('[data-field="descricao"]')
        .value.trim();
      if (!typeId || !queueId || !responsibleId || !description) {
        Toastify({
          text: "Informe o tipo, a fila responsável, o responsável e a observação do Impedimento.",
          duration: 3000,
          gravity: "top",
          position: "left",
          backgroundColor: "#d94b4b",
        }).showToast();
        return;
      }
      const createButton = form.querySelector(".flow-block-create");
      createButton.disabled = true;
      createButton.textContent = "Criando…";
      try {
        const response = await fetch("FlowBlock/api.php?action=create", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            funcao_imagem_id: Number(card.dataset.id),
            tipo_id: typeId,
            fila_id: queueId,
            responsavel_id: responsibleId,
            urgencia: form.querySelector('[data-field="urgencia"]').value,
            descricao: description,
            requirement_code: requirement?.codigo || "",
            requirement_name: requirement?.label || "",
            requirement_origin: requirement?.origem || "",
            requirement_origin_id: Number(requirement?.origem_id || 0) || null,
            requirement_type: requirement?.tipo || "",
            requirement_source_url: requirement?.url_acao || "",
            requirement_context:
              requirement?.flow_block?.context?.requirement_context || "",
          }),
        });
        const data = await response.json();
        if (!response.ok || !data.ok)
          throw new Error(
            data.message || "Não foi possível criar o impedimento.",
          );
        cardModal.classList.remove("active");
        form.remove();
        carregarDados(colaborador_id);
        window.location.href = `FlowBlock/issue.php?id=${encodeURIComponent(data.id)}`;
      } catch (error) {
        createButton.disabled = false;
        createButton.innerHTML =
          '<i class="ri-forbid-2-line"></i> Criar Impedimento';
        Toastify({
          text: error.message,
          duration: 4000,
          gravity: "top",
          position: "left",
          backgroundColor: "#d94b4b",
        }).showToast();
      }
    });

  cardModal.classList.add("active");
  card.classList.add("selected");
  const modalWidth = cardModal.offsetWidth || 420;
  const modalHeight = cardModal.offsetHeight || 560;
  cardModal.style.left = `${Math.max(10, Math.round((window.innerWidth - modalWidth) / 2))}px`;
  cardModal.style.top = `${Math.max(10, Math.round((window.innerHeight - modalHeight) / 2))}px`;
}

function formatarTempoFlowBlock(data) {
  if (!data) return "";
  const inicio = new Date(String(data).replace(" ", "T"));
  if (Number.isNaN(inicio.getTime())) return "";
  const minutos = Math.max(
    0,
    Math.floor((Date.now() - inicio.getTime()) / 60000),
  );
  const dias = Math.floor(minutos / 1440);
  const horas = Math.floor((minutos % 1440) / 60);
  const mins = minutos % 60;
  if (dias) return `${dias}d ${horas}h`;
  if (horas) return `${horas}h ${mins}min`;
  return `${mins}min`;
}

function abrirReplanejamentoFlowBlock(card) {
  if (!card || !cardModal) return;
  const conteudo = cardModal.querySelector(".modal-content");
  const modalTitle = document.getElementById("modalCardTitle");
  if (!conteudo || !modalTitle) return;

  const prazoAnterior = String(card.dataset.prazo || "").slice(0, 10);
  const holdDesde = card.dataset.flowBlockHoldDesde || "";
  const prazoData = prazoAnterior
    ? new Date(`${prazoAnterior}T00:00:00`)
    : null;
  const prazoVencido =
    prazoData && prazoData.getTime() < new Date().setHours(0, 0, 0, 0);
  const contextoPrazo = prazoVencido
    ? `Prazo vencido há ${formatarTempoFlowBlock(prazoAnterior)}.`
    : prazoAnterior
      ? "O prazo anterior ainda não venceu, mas a continuidade exige replanejamento."
      : "A tarefa não possuía prazo definido.";
  const contextoHold = holdDesde
    ? `Em HOLD há ${formatarTempoFlowBlock(holdDesde)}.`
    : "";

  conteudo.querySelector("#flow-block-hold-form")?.remove();
  conteudo.querySelector("#flow-block-replan-form")?.remove();
  cardModal.classList.add("flow-block-replan-active");
  modalTitle.textContent = "Replanejar e continuar tarefa";
  document.querySelector(".modalPrazo").style.display = "none";
  document.querySelector(".modalObs").style.display = "none";
  document.querySelector(".modalUploads").style.display = "none";
  document.querySelector(".statusAnterior").style.display = "none";
  document.querySelector(".buttons").style.display = "none";

  const form = document.createElement("section");
  form.id = "flow-block-replan-form";
  form.className = "flow-block-replan-form";
  form.innerHTML = `
    <dl class="flow-block-replan-summary">
      <div><dt>Prazo anterior</dt><dd>${prazoAnterior ? formatarData(prazoAnterior) : "Não definido"}</dd></div>
      <div><dt>Situação do prazo</dt><dd>${contextoPrazo}</dd></div>
      ${contextoHold ? `<div><dt>Tempo em HOLD</dt><dd>${contextoHold}</dd></div>` : ""}
    </dl>
    <div class="flow-block-resume-window" data-field="window" aria-live="polite">
      <span>NOVA JANELA OPERACIONAL</span>
      <strong data-field="window-limit">Calculando...</strong>
      <small data-field="window-detail"></small>
    </div>
    <label>Novo prazo e previs&atilde;o de conclus&atilde;o <input data-field="prazo" type="date" required></label>
    <div class="flow-block-resume-evaluation" data-field="evaluation" aria-live="polite">Informe a nova data para avaliar a janela operacional.</div>
    <label data-field="reason-wrap" hidden>Motivo da exce&ccedil;&atilde;o <select data-field="reason"><option value="">Selecione um motivo</option></select></label>
    <label data-field="reason-text-wrap" hidden>Justificativa<textarea data-field="reason-text" rows="3" maxlength="500" placeholder="Explique o motivo da previs&atilde;o fora da janela, se necess&aacute;rio."></textarea><small data-field="reason-help">Detalhe a justificativa para prosseguir.</small></label>
    <label>Observação da reprogramação <textarea data-field="observacao" rows="3" maxlength="5000" placeholder="Opcional: contexto da nova previsão."></textarea></label>
    <div class="flow-block-hold-actions"><button type="button" class="flow-block-cancel">Cancelar</button><button type="button" class="flow-block-continue"><i class="ri-play-circle-line"></i> Confirmar e continuar</button></div>
  `;
  conteudo.insertBefore(form, conteudo.querySelector(".buttons"));

  const prazoInput = form.querySelector('[data-field="prazo"]');
  prazoInput.value = "";
  const windowLimit = form.querySelector('[data-field="window-limit"]');
  const windowBox = form.querySelector('[data-field="window"]');
  const windowDetail = form.querySelector('[data-field="window-detail"]');
  const evaluationBox = form.querySelector('[data-field="evaluation"]');
  const ocultarJanelaRetomada = () => {
    windowBox.style.display = "none";
    evaluationBox.style.display = "none";
  };
  if (card.dataset.r00Entregue === "1") ocultarJanelaRetomada();
  const reasonWrap = form.querySelector('[data-field="reason-wrap"]');
  const reasonSelect = form.querySelector('[data-field="reason"]');
  const reasonTextWrap = form.querySelector('[data-field="reason-text-wrap"]');
  const reasonText = form.querySelector('[data-field="reason-text"]');
  const reasonHelp = form.querySelector('[data-field="reason-help"]');
  const continueButton = form.querySelector(".flow-block-continue");
  let currentEvaluation = null;
  let previewRequest = 0;

  const updateReasonTextRequirement = () => {
    const requiresText =
      reasonSelect.selectedOptions[0]?.dataset.requiresText === "1";
    reasonText.required = requiresText;
    reasonHelp.textContent = requiresText
      ? "Descreva o motivo para prosseguir."
      : "Acrescente contexto, se necess\u00e1rio.";
  };

  const hojeIsoLocal = () => {
    const hoje = new Date();
    return `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  };

  const atualizarAvaliacaoRetomada = async ({
    projetarSemPrevisao = false,
  } = {}) => {
    const requestId = ++previewRequest;
    currentEvaluation = null;
    reasonWrap.hidden = true;
    reasonTextWrap.hidden = true;
    const temPrevisao = Boolean(prazoInput.value);
    if (!temPrevisao && !projetarSemPrevisao) {
      evaluationBox.textContent =
        "Informe a nova data para avaliar a janela operacional.";
      evaluationBox.className = "flow-block-resume-evaluation is-neutral";
      return false;
    }
    if (temPrevisao) {
      evaluationBox.textContent =
        "Calculando o prazo e a janela da retomada...";
      evaluationBox.className = "flow-block-resume-evaluation is-neutral";
    }
    try {
      const params = new URLSearchParams({
        funcao_imagem_id: String(card.dataset.id || ""),
        previsao: prazoInput.value || hojeIsoLocal(),
        retomada_hold: "1",
      });
      const response = await fetch(
        `PaginaPrincipal/avaliar_janela_operacional.php?${params.toString()}`,
        { headers: { Accept: "application/json" } },
      );
      const payload = await response.json();
      if (payload?.code === "JANELA_SCHEMA_INDISPONIVEL") {
        if (requestId !== previewRequest) return false;
        currentEvaluation = { tem_ciclo: false };
        windowLimit.textContent = "Sem ciclo operacional";
        windowDetail.textContent =
          "A nova data será aplicada ao prazo da tarefa.";
        if (temPrevisao) {
          evaluationBox.textContent =
            "Janela operacional indispon\u00edvel; a nova data ser\u00e1 aplicada ao prazo da tarefa.";
          evaluationBox.className = "flow-block-resume-evaluation is-neutral";
        }
        return true;
      }
      if (!response.ok || !payload?.success) {
        throw new Error(
          payload?.message || "N\u00e3o foi poss\u00edvel avaliar a retomada.",
        );
      }
      if (requestId !== previewRequest) return false;
      currentEvaluation = payload.evaluation || null;
      if (currentEvaluation?.r00_entregue) {
        ocultarJanelaRetomada();
        reasonSelect.value = "";
        reasonText.value = "";
        reasonText.required = false;
        return true;
      }
      if (!currentEvaluation?.tem_ciclo) {
        windowLimit.textContent = "Sem ciclo operacional";
        windowDetail.textContent =
          "A nova data será aplicada ao prazo da tarefa.";
        if (temPrevisao) {
          evaluationBox.textContent =
            "A tarefa n\u00e3o possui ciclo operacional ativo; a nova data ser\u00e1 aplicada ao prazo da tarefa.";
          evaluationBox.className = "flow-block-resume-evaluation is-neutral";
        }
        return true;
      }

      const avaliacao = currentEvaluation;
      windowLimit.textContent = avaliacao.limite_data
        ? `Até ${formatarData(avaliacao.limite_data)}`
        : "Sem limite operacional";
      windowDetail.textContent =
        avaliacao.situacao === "AGUARDANDO_INICIO"
          ? `${avaliacao.limite_dias_uteis || 0} dias úteis após o início da retomada.`
          : `${avaliacao.dias_uteis_hold || 0} dia(s) útil(eis) integral(is) em HOLD adicionados ao saldo restante.`;
      if (!temPrevisao) {
        evaluationBox.textContent =
          "Informe a nova data para avaliar a janela operacional.";
        evaluationBox.className = "flow-block-resume-evaluation is-neutral";
        return true;
      }
      if (avaliacao.estado === "NORMAL") {
        evaluationBox.textContent = avaliacao.limite_data
          ? `Dentro da janela operacional at\u00e9 ${formatarData(avaliacao.limite_data)}${avaliacao.prazo_necessario ? ` e do prazo necess\u00e1rio (${formatarData(avaliacao.prazo_necessario)})` : ""}.`
          : "Dentro do prazo necess\u00e1rio do planejamento.";
        evaluationBox.className = "flow-block-resume-evaluation is-ok";
      } else if (avaliacao.estado === "CONFLITO_PLANEJAMENTO") {
        const prazoNecessario = avaliacao.prazo_necessario
          ? formatarData(avaliacao.prazo_necessario)
          : "n\u00e3o definido";
        evaluationBox.textContent = `A previs\u00e3o ultrapassa o prazo necess\u00e1rio do planejamento (${prazoNecessario}).`;
        evaluationBox.className = "flow-block-resume-evaluation is-conflict";
      } else {
        const limiteRetomado = avaliacao.limite_data
          ? formatarData(avaliacao.limite_data)
          : "n\u00e3o definida";
        evaluationBox.textContent = `A previs\u00e3o ultrapassa a janela operacional retomada (${limiteRetomado}).`;
        evaluationBox.className = "flow-block-resume-evaluation is-risk";
      }

      if (avaliacao.exige_justificativa) {
        const selectedReason = reasonSelect.value;
        reasonSelect.replaceChildren(new Option("Selecione um motivo", ""));
        (payload.reasons || []).forEach((reason) => {
          const option = new Option(reason.label, reason.codigo);
          option.dataset.requiresText = reason.exige_texto ? "1" : "0";
          reasonSelect.appendChild(option);
        });
        reasonSelect.value = selectedReason;
        reasonWrap.hidden = false;
        reasonTextWrap.hidden = false;
        updateReasonTextRequirement();
      } else {
        reasonSelect.value = "";
        reasonText.value = "";
        reasonText.required = false;
      }
      return true;
    } catch (error) {
      if (requestId !== previewRequest) return false;
      evaluationBox.textContent =
        error.message || "Falha ao avaliar a nova data.";
      evaluationBox.className = "flow-block-resume-evaluation is-conflict";
      return false;
    }
  };

  prazoInput.addEventListener("change", atualizarAvaliacaoRetomada);
  reasonSelect.addEventListener("change", updateReasonTextRequirement);
  atualizarAvaliacaoRetomada({ projetarSemPrevisao: true });

  const close = () => {
    form.remove();
    ocultarPlanejamentoModal();
    cardModal.classList.remove("active", "flow-block-replan-active");
    card.classList.remove("selected");
  };
  form.querySelector(".flow-block-cancel").addEventListener("click", close);
  form
    .querySelector(".flow-block-continue")
    .addEventListener("click", async () => {
      const deadline = prazoInput.value;
      const note = form.querySelector('[data-field="observacao"]').value.trim();
      if (!deadline) {
        Toastify({
          text: "Informe o novo prazo para continuar a tarefa.",
          duration: 3000,
          gravity: "top",
          position: "left",
          backgroundColor: "#d94b4b",
        }).showToast();
        return;
      }
      continueButton.disabled = true;
      continueButton.textContent = "Reprogramando...";
      try {
        if (!(await atualizarAvaliacaoRetomada())) {
          throw new Error(
            evaluationBox.textContent ||
              "N\u00e3o foi poss\u00edvel avaliar a nova data.",
          );
        }
        if (currentEvaluation?.exige_justificativa && !reasonSelect.value) {
          throw new Error(
            "Selecione um motivo para a previs\u00e3o informada.",
          );
        }
        if (reasonText.required && !reasonText.value.trim()) {
          throw new Error("Detalhe a justificativa para o motivo selecionado.");
        }
        const response = await fetch("FlowBlock/api.php?action=continue_task", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            funcao_imagem_id: Number(card.dataset.id),
            prazo: deadline,
            observacao: note,
            motivo_codigo: reasonSelect.value || null,
            motivo_texto: reasonText.value.trim() || null,
          }),
        });
        const data = await response.json();
        if (!response.ok || !data.ok)
          throw new Error(
            data.message || "Não foi possível continuar a tarefa.",
          );
        close();
        carregarDados(colaborador_id);
        Toastify({
          text: "Tarefa reprogramada e movida para Em andamento.",
          duration: 3500,
          gravity: "top",
          position: "left",
          backgroundColor: "#129117",
        }).showToast();
      } catch (error) {
        continueButton.disabled = false;
        continueButton.innerHTML =
          '<i class="ri-play-circle-line"></i> Confirmar e continuar';
        Toastify({
          text: error.message,
          duration: 4000,
          gravity: "top",
          position: "left",
          backgroundColor: "#d94b4b",
        }).showToast();
      }
    });

  cardModal.classList.add("active");
  card.classList.add("selected");
  const modalWidth = cardModal.offsetWidth || 440;
  const modalHeight = cardModal.offsetHeight || 560;
  cardModal.style.left = `${Math.max(10, Math.round((window.innerWidth - modalWidth) / 2))}px`;
  cardModal.style.top = `${Math.max(10, Math.round((window.innerHeight - modalHeight) / 2))}px`;
}

const enviosPendentes = new Map();

function obterPendenciasKanban(data) {
  return (data?.funcoes || []).filter(
    (item) =>
      !item.is_animacao &&
      [
        item.requires_file_upload,
        item.requires_render_send,
        item.angulo_ciencia_pendente,
      ].some((flag) => Number(flag) === 1),
  );
}

const tiposPendenciaKanban = [
  {
    key: "arquivo",
    flag: "requires_file_upload",
    title: "Envio de arquivos",
    filter: "Arquivos",
    icon: "ri-image-line",
    notice: ["arquivo para enviar", "arquivos para enviar"],
  },
  {
    key: "render",
    flag: "requires_render_send",
    title: "Render para enviar",
    filter: "Renders",
    icon: "ri-box-3-line",
    notice: ["render para enviar", "renders para enviar"],
  },
  {
    key: "angulo",
    flag: "angulo_ciencia_pendente",
    title: "Ângulo aprovado",
    filter: "Ângulos",
    icon: "ri-focus-3-line",
    notice: ["ângulo aprovado", "ângulos aprovados"],
  },
];

function contarPendenciasKanban(itens) {
  return Object.fromEntries(
    tiposPendenciaKanban.map(({ key, flag }) => [
      key,
      itens.filter((item) => Number(item[flag]) === 1).length,
    ]),
  );
}

function abrirPendenciasKanban(itens) {
  if (!itens.length || document.getElementById("kanban-pending-dialog")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "kanban-pending-dialog";
  dialog.setAttribute("aria-labelledby", "kanban-pending-title");
  const counts = contarPendenciasKanban(itens);
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const tipos = tiposPendenciaKanban.filter(({ key }) => counts[key]);
  const opcoes = [
    {
      key: "todas",
      title: "Pendências",
      filter: "Todas",
      icon: "ri-hourglass-line",
    },
    ...tipos,
  ];
  const countOf = (key) => (key === "todas" ? total : counts[key]);
  const icon = (name) => `<i class="${name}" aria-hidden="true"></i>`;
  dialog.innerHTML = `
    <div class="kanban-pending-top">
      <header class="kanban-pending-header">
        <span class="kanban-pending-symbol">${icon("ri-image-circle-line")}</span>
        <div><h2 id="kanban-pending-title">Pendências do Kanban</h2>
          <p>Gerencie os arquivos, renders e ângulos das imagens.</p></div>
        <form method="dialog"><button type="submit" class="kanban-pending-close" aria-label="Fechar" autofocus>${icon("ri-close-line")}</button></form>
      </header>
      <div class="kanban-pending-metrics">
        ${opcoes
          .map(
            ({
              key,
              title,
              icon: glyph,
            }) => `<div class="kanban-pending-metric" data-kind="${key}">
          <span class="kanban-pending-symbol">${icon(glyph)}</span><div><strong>${countOf(key)}</strong><span>${title}</span></div>
        </div>`,
          )
          .join("")}
      </div>
      <div class="kanban-pending-tools">
        <label class="kanban-pending-search">${icon("ri-search-line")}
          <input type="search" placeholder="Buscar imagem, obra ou função..." aria-label="Buscar imagem, obra ou função">
        </label>
        <div class="kanban-pending-filters" role="group" aria-label="Filtrar pendências">
          ${opcoes.map(({ key, filter, icon: glyph }) => `<button type="button" data-filter="${key}" aria-pressed="${key === "todas"}">${icon(glyph)} ${filter} <span>${countOf(key)}</span></button>`).join("")}
        </div>
      </div>
    </div>
    <div class="kanban-pending-list"></div>
    <footer class="kanban-pending-footer">
      <div class="kanban-pending-progress">
        <div class="kanban-pending-summary" role="status"></div>
        <div class="kanban-pending-progress-line"><progress max="${total}" value="0" aria-label="Pendências resolvidas"></progress><span>0%</span></div>
      </div>
      <div class="kanban-pending-busy" hidden>
        <canvas data-thinking-orb data-orb-state="working" data-orb-size="24" aria-label="Enviando arquivos"></canvas>
        <span>Enviando arquivos</span>
      </div>
      <form method="dialog" class="kanban-pending-footer-actions">
        <button type="submit">Fechar</button>
        <button type="submit" class="kanban-pending-primary" disabled>${icon("ri-check-line")} Concluir enviadas</button>
      </form>
    </footer>`;
  const list = dialog.querySelector(".kanban-pending-list");
  const busy = dialog.querySelector(".kanban-pending-busy");
  const summary = dialog.querySelector(".kanban-pending-summary");
  const progress = dialog.querySelector("progress");
  const concluir = dialog.querySelector(".kanban-pending-primary");
  const search = dialog.querySelector('input[type="search"]');
  const grupos = new Map();
  const linhas = [];
  const colaborador = colaborador_id;
  const angulosLidos = new Set();
  let dadosRecentes;
  let filtro = "todas";
  let cleanupOrb;
  let closeTimer;
  let retornandoDoReview = false;

  function atualizarModal() {
    let resolvidas = 0;
    let enviados = 0;
    let enviando = false;
    for (const { id, tiposItem, acoes, atualizarArquivo } of linhas) {
      const envio = enviosPendentes.get(id);
      const atual = dadosRecentes?.get(id);
      for (const { key, flag } of tiposItem) {
        const resolvida =
          (key === "arquivo" && envio?.state === "done") ||
          (key === "angulo" && angulosLidos.has(id)) ||
          (atual && Number(atual[flag]) !== 1);
        if (resolvida) resolvidas++;
        if (key === "arquivo") {
          atualizarArquivo(resolvida ? { state: "done" } : envio);
          if (resolvida) enviados++;
          else if (["sending", "queued"].includes(envio?.state))
            enviando = true;
        } else {
          acoes.get(key).classList.toggle("is-resolved", Boolean(resolvida));
        }
      }
    }
    busy.hidden = !enviando;
    if (enviando && !cleanupOrb) cleanupOrb = window.thinkingOrbs?.(busy);
    if (!enviando && cleanupOrb) {
      cleanupOrb();
      cleanupOrb = null;
    }
    const arquivosEnviados = counts.arquivo > 0 && enviados === counts.arquivo;
    const mensagem = `${resolvidas} de ${total} ${total === 1 ? "pendência resolvida" : "pendências resolvidas"}`;
    const mensagemResumo = arquivosEnviados
      ? `${mensagem} · Arquivos enviados`
      : mensagem;
    if (summary.textContent !== mensagemResumo)
      summary.textContent = mensagemResumo;
    summary.classList.toggle(
      "is-complete",
      arquivosEnviados || resolvidas === total,
    );
    progress.value = resolvidas;
    progress.nextElementSibling.textContent = `${Math.round((resolvidas / total) * 100)}%`;
    concluir.disabled = !enviados || enviando;
    if (resolvidas === total)
      closeTimer ||= window.setTimeout(() => dialog.close(), 1600);
  }

  function filtrar() {
    const termo = normalizarBuscaPendencia(search.value);
    let visiveis = 0;
    for (const grupo of grupos.values()) {
      let count = 0;
      for (const linha of grupo.linhas) {
        const corresponde = linha.texto.includes(termo);
        let acoesVisiveis = 0;
        for (const [key, acao] of linha.acoes) {
          acao.hidden = !corresponde || (filtro !== "todas" && filtro !== key);
          if (!acao.hidden) acoesVisiveis++;
        }
        linha.row.hidden = !acoesVisiveis;
        count += acoesVisiveis;
      }
      grupo.element.hidden = !count;
      if (count && (termo || filtro !== "todas")) grupo.element.open = true;
      grupo.badge.textContent = rotuloPendenciasKanban(count);
      visiveis += count;
    }
    empty.hidden = Boolean(visiveis);
  }

  for (const item of itens) {
    const id = String(item.idfuncao_imagem);
    const tiposItem = tipos.filter(({ flag }) => Number(item[flag]) === 1);
    const codigoObra = item.nomenclatura || item.nome_obra || "Sem obra";
    const grupoKey = item.obra_id || codigoObra;
    if (!grupos.has(grupoKey)) {
      const element = document.createElement("details");
      element.className = "kanban-pending-group";
      element.open = !grupos.size;
      element.innerHTML = `<summary>${icon("ri-arrow-right-s-line")}<strong>${escapeKanbanText(codigoObra)}</strong><span class="kanban-pending-count"></span></summary>
        <div class="kanban-pending-row kanban-pending-labels"><span>Imagem e função</span><span>Ação</span></div>`;
      list.append(element);
      grupos.set(grupoKey, {
        element,
        badge: element.querySelector(".kanban-pending-count"),
        linhas: [],
      });
    }
    const grupo = grupos.get(grupoKey);
    const nome = item.imagem_nome || "Imagem";
    const funcao = [item.nome_funcao, item.nome_status]
      .filter(Boolean)
      .join(" · ");
    const comAjustes = /^aprovado[ _]com[ _]ajustes$/i.test(
      String(item.status).trim(),
    );
    const row = document.createElement("div");
    row.className = "kanban-pending-row";
    row.innerHTML = `
      <div class="kanban-pending-image">
        <span class="kanban-pending-thumb">${icon("ri-image-line")}</span>
        <div><strong>${escapeKanbanText(nome)}</strong><span>${escapeKanbanText(funcao)}</span></div>
        ${comAjustes || tiposItem.some(({ key }) => key === "render") ? `<span class="kanban-pending-approved">${icon("ri-send-plane-line")} ${comAjustes ? "Aprovado com ajustes" : "Imagem aprovada"}</span>` : ""}
      </div>
      <div class="kanban-pending-actions"></div>`;
    const thumb = row.querySelector(".kanban-pending-thumb");
    if (item.ultima_imagem) {
      const raw = String(item.ultima_imagem);
      const path = raw.startsWith("/mnt/clientes")
        ? sftpToPublicUrl(raw) || raw
        : raw;
      const img = document.createElement("img");
      img.alt = "";
      img.loading = "lazy";
      img.addEventListener("error", () => img.remove(), { once: true });
      img.src = /^https?:\/\//i.test(path)
        ? path
        : `thumb.php?path=${encodeURIComponent(path)}&w=180&q=70`;
      thumb.append(img);
    }

    const acoes = new Map();
    const linha = {
      id,
      tiposItem,
      row,
      acoes,
      texto: normalizarBuscaPendencia(
        [nome, funcao, codigoObra, item.nome_obra].join(" "),
      ),
    };
    for (const { key } of tiposItem) {
      const acao = document.createElement("div");
      acao.className = "kanban-pending-action";
      acao.dataset.kind = key;
      const rotulo = {
        arquivo: "Arquivo pendente",
        render: "Render pendente",
        angulo: "Ângulo aprovado",
      }[key];
      const glyph = {
        arquivo: "ri-file-warning-line",
        render: "ri-box-3-line",
        angulo: "ri-focus-3-line",
      }[key];
      acao.innerHTML = `<span class="kanban-pending-tag">${icon(glyph)} ${rotulo}</span>`;
      row.querySelector(".kanban-pending-actions").append(acao);
      acoes.set(key, acao);

      if (key === "arquivo") {
        linha.atualizarArquivo = configurarEnvioPendencia(
          acao,
          item,
          colaborador,
          icon,
        );
      } else {
        const url = new URL("FlowReview/index.php", location.href);
        url.searchParams.set("funcao_imagem_id", id);
        if (item.nomenclatura)
          url.searchParams.set("obra_nome", item.nomenclatura);
        const link = document.createElement("a");
        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener";
        link.innerHTML = `${icon("ri-external-link-line")} Abrir Flow Review`;
        if (key === "angulo") {
          acao.insertAdjacentHTML(
            "beforeend",
            '<span class="kanban-pending-action-note">Conferir ângulo</span>',
          );
        }
        acao.append(link);
        link.addEventListener("click", () => {
          retornandoDoReview = true;
          if (key === "angulo" && !angulosLidos.has(id)) {
            marcarCienciaAngulo(id, colaborador)
              .then((visualizado) => {
                if (!visualizado) return;
                angulosLidos.add(id);
                atualizarModal();
                if (colaborador === colaborador_id) carregarDados(colaborador);
              })
              .catch(() => {});
          }
        });
      }
    }
    linhas.push(linha);
    grupo.linhas.push(linha);
    grupo.element.append(row);
  }

  const empty = document.createElement("p");
  empty.className = "kanban-pending-empty";
  empty.textContent = "Nenhuma pendência encontrada.";
  list.append(empty);
  search.addEventListener("input", filtrar);
  for (const button of dialog.querySelectorAll("[data-filter]")) {
    button.addEventListener("click", () => {
      dialog
        .querySelector('[aria-pressed="true"]')
        .setAttribute("aria-pressed", "false");
      button.setAttribute("aria-pressed", "true");
      filtro = button.dataset.filter;
      filtrar();
    });
  }

  function atualizarDados({ detail }) {
    if (colaborador !== colaborador_id) return;
    dadosRecentes = new Map(
      (detail.funcoes || []).map((item) => [
        String(item.idfuncao_imagem),
        item,
      ]),
    );
    atualizarModal();
  }
  const recarregar = () => {
    if (!retornandoDoReview || colaborador !== colaborador_id) return;
    retornandoDoReview = false;
    carregarDados(colaborador);
  };

  document.body.append(dialog);
  dialog.addEventListener(
    "close",
    () => {
      clearTimeout(closeTimer);
      cleanupOrb?.();
      window.removeEventListener("flow:kanban-pending-upload", atualizarModal);
      window.removeEventListener("flow:kanban-pending-data", atualizarDados);
      window.removeEventListener("focus", recarregar);
      dialog.remove();
      limparEnviosConcluidos(kanbanPayloadAtual);
    },
    { once: true },
  );
  window.addEventListener("flow:kanban-pending-upload", atualizarModal);
  window.addEventListener("flow:kanban-pending-data", atualizarDados);
  window.addEventListener("focus", recarregar);
  dialog.showModal();
  filtrar();
  atualizarModal();
}

function normalizarBuscaPendencia(texto) {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
}

function rotuloPendenciasKanban(total) {
  return `${total} ${total === 1 ? "pendência" : "pendências"}`;
}

function configurarEnvioPendencia(acao, item, colaborador, icon) {
  const id = String(item.idfuncao_imagem);
  acao.insertAdjacentHTML(
    "beforeend",
    `
    <form class="kanban-pending-upload">
      <label class="kanban-pending-drop">
        <input type="file" aria-label="Selecionar arquivo para ${escapeKanbanText(item.imagem_nome || "imagem")}">
        ${icon("ri-upload-cloud-2-line")} <span>Arraste o arquivo aqui ou clique para selecionar</span>
      </label>
      <button type="submit" class="kanban-pending-send" aria-label="Enviar arquivo" title="Enviar arquivo" hidden>${icon("ri-send-plane-fill")}</button>
      <div class="kanban-pending-file-progress" hidden>
        <div><strong class="kanban-pending-file-name"></strong><span class="kanban-pending-file-percent" aria-hidden="true"></span></div>
        <progress max="100" aria-label="Progresso do arquivo para ${escapeKanbanText(item.imagem_nome || "imagem")}"></progress>
      </div>
      <div class="kanban-pending-file-status" role="status"></div>
    </form>`,
  );
  const form = acao.querySelector("form");
  const drop = form.querySelector("label");
  const input = form.querySelector("input");
  const submit = form.querySelector("button");
  const progresso = form.querySelector(".kanban-pending-file-progress");
  const barra = progresso.querySelector("progress");
  const nomeArquivo = progresso.querySelector(".kanban-pending-file-name");
  const percentual = progresso.querySelector(".kanban-pending-file-percent");
  const status = form.querySelector('[role="status"]');
  const tag = acao.querySelector(".kanban-pending-tag");
  let arquivo;
  function selecionar(file) {
    arquivo = file;
    drop.querySelector("span").textContent = file.name;
    submit.hidden = false;
  }
  input.addEventListener("change", () => {
    if (input.files[0]) selecionar(input.files[0]);
  });
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!input.disabled) drop.classList.add("is-dragging");
  });
  drop.addEventListener("dragleave", () =>
    drop.classList.remove("is-dragging"),
  );
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("is-dragging");
    const file = event.dataTransfer.files[0];
    if (!input.disabled && file) selecionar(file);
  });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const anterior = enviosPendentes.get(id);
    if (!arquivo || (anterior && anterior.state !== "error")) return;

    const atualizarEnvio = (state, message, percent = null) => {
      const anterior = enviosPendentes.get(id);
      if (
        anterior?.state === state &&
        anterior.message === message &&
        anterior.percent === percent
      )
        return;
      enviosPendentes.set(id, {
        state,
        message,
        percent,
        filename: arquivo.name,
      });
      window.dispatchEvent(new Event("flow:kanban-pending-upload"));
    };
    atualizarEnvio("sending", "Enviando arquivo…");
    enfileirarArquivoFinal(
      arquivo,
      {
        funcaoId: id,
        imagemId: item.imagem_id,
        funcao: item.nome_funcao,
        imagem: item.imagem_nome,
        nomenclatura: item.nomenclatura,
        colaborador,
      },
      {
        queued: () => {
          if (enviosPendentes.get(id)?.state === "sending") {
            atualizarEnvio("queued", "Na fila de transferência");
          }
        },
        uploadProgress: (percent) =>
          atualizarEnvio(
            "sending",
            percent === 100 ? "Confirmando recebimento…" : "Enviando arquivo…",
            percent,
          ),
        transferProgress: ({ status, progress }) => {
          const mensagens = {
            claimed: "Preparando transferência…",
            connecting: "Conectando ao destino…",
            retry: "Tentando transferir novamente…",
          };
          if (status === "uploading") {
            atualizarEnvio(
              "queued",
              progress === 100
                ? "Finalizando transferência…"
                : "Transferindo arquivo…",
              progress,
            );
          } else if (mensagens[status] || status === "queued") {
            atualizarEnvio(
              "queued",
              mensagens[status] || "Na fila de transferência",
            );
          }
        },
        done: () => {
          atualizarEnvio("done", "Arquivo enviado");
          if (colaborador === colaborador_id) carregarDados(colaborador);
        },
        error: (message) => atualizarEnvio("error", message),
      },
    );
  });

  return ({ state, message = "", percent = null, filename = "" } = {}) => {
    const mudouEstado = acao.dataset.uploadState !== (state || "");
    acao.dataset.uploadState = state || "";
    const done = state === "done";
    const ativo = state === "sending" || state === "queued";
    form.hidden = done;
    drop.hidden = input.disabled = submit.disabled = ativo || done;
    submit.hidden = !arquivo || ativo || done;
    progresso.hidden = !ativo;
    if (ativo) {
      nomeArquivo.textContent = filename;
      percentual.textContent = percent === null ? "" : `${percent}%`;
      if (percent === null) barra.removeAttribute("value");
      else barra.value = percent;
    }
    if (status.textContent !== message) status.textContent = message;
    if (mudouEstado) {
      tag.innerHTML = done
        ? `${icon("ri-check-line")} Arquivo enviado`
        : `${icon("ri-file-warning-line")} Arquivo pendente`;
    }
  };
}

function alertarPendenciasSeNecessario(data) {
  if (!document.getElementById("kanban-pending-dialog"))
    limparEnviosConcluidos(data);
  const pendentes = obterPendenciasKanban(data);
  const atalho = document.getElementById("kanban-pending-open");
  const abrirModal = () =>
    abrirPendenciasKanban(obterPendenciasKanban(kanbanPayloadAtual || data));
  if (atalho) {
    atalho.hidden = !pendentes.length;
    atalho.onclick = abrirModal;
  }

  const chave = pendentes.length
    ? `${colaborador_id}:${pendentes
        .map(
          (item) =>
            `${item.idfuncao_imagem}/${item.requires_file_upload}/${item.requires_render_send}/${item.angulo_ciencia_pendente}`,
        )
        .sort()
        .join(",")}`
    : "";
  if (ultimoResumoPendencia === chave) return;
  ultimoResumoPendencia = chave;
  if (!chave || document.getElementById("kanban-pending-dialog")?.open) return;

  const counts = contarPendenciasKanban(pendentes);
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const avisos = tiposPendenciaKanban
    .filter(({ key }) => counts[key])
    .map(
      ({ key, notice }) =>
        `${counts[key]} ${notice[counts[key] === 1 ? 0 : 1]}`,
    );
  window.FlowAlert.warning({
    mode: "notification",
    title: `${rotuloPendenciasKanban(total)} no Kanban`,
    message: `${avisos.join(" · ")}.`,
    action: { label: "Ver pendências", onClick: abrirModal },
    secondaryAction: { label: "Agora não" },
  });
}

function limparEnviosConcluidos(data) {
  for (const item of data?.funcoes || []) {
    if (item.is_animacao || Number(item.requires_file_upload) === 1) continue;
    const id = String(item.idfuncao_imagem);
    if (enviosPendentes.get(id)?.state === "done") enviosPendentes.delete(id);
  }
}

async function marcarCienciaAngulo(funcaoId, colaboradorId) {
  const response = await fetch(
    "PaginaPrincipal/marcarAnguloCienciaVisualizada.php",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        funcao_imagem_id: Number(funcaoId),
        colaborador_id: Number(colaboradorId),
      }),
    },
  );
  const payload = await response.json();
  return response.ok && payload?.success && payload.visualizado;
}

// extrai a lógica do fetch para uma função reutilizável
function processarDados(data) {
  const motionInitial = !processarDados.motionEntered;
  const termoBusca = obterBuscaKanban();
  const buscaAtiva = termoBusca.length >= 2;
  const filtrosAtivos = filtrosKanbanEstaoAtivos();
  const consultaAmpliada = buscaAtiva || filtrosAtivos;
  kanbanFinalizadosRenderizados = 0;
  kanbanFinalizadosEncontrados = 0;
  const statusMap = {
    "Não iniciado": "to-do",
    "Em andamento": "in-progress",
    "Em aprovação": "in-review",
    "Aguardando Direção": "aguardando-direcao",
    Ajuste: "ajuste",
    Aprovado: "aprovado",
    "Aprovado com ajustes": "aprovado-ajustes",
    Finalizado: "done",
    HOLD: "hold",
  };

  // Ensure standard columns are reset
  Object.values(statusMap).forEach((colId) => {
    const col = document.getElementById(colId);
    if (col) {
      col.style.display = "";
      col.querySelector(".content").innerHTML = "";
    }
  });
  const pendenciasCol = document.getElementById("pendencias-flowreview");
  const temPendenciasOperacionais =
    Array.isArray(data.pendencias_operacionais) &&
    data.pendencias_operacionais.length > 0;
  const deveMostrarPendencias = true;
  if (pendenciasCol) {
    pendenciasCol.style.display = deveMostrarPendencias ? "" : "none";
    pendenciasCol.querySelector(".content").innerHTML = "";
    pendenciasCol.dataset.totalPendencias = "0";
  }

  if (deveMostrarPendencias) {
    renderizarPendenciasOperacionais(data);
  }
  // Função auxiliar para criar cards
  function flowBlockDuration(value) {
    if (!value) return "agora";
    const startedAt = new Date(String(value).replace(" ", "T"));
    const minutes = Math.max(
      0,
      Math.floor((Date.now() - startedAt.getTime()) / 60000),
    );
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    if (days > 0) return `${days}d ${hours}h`;
    if (hours > 0) return `${hours}h`;
    return `${minutes}min`;
  }

  function flowBlockCommitment(value, overdue) {
    if (!value) return "SLA de atendimento pendente";
    const deadline = new Date(String(value).replace(" ", "T"));
    if (Number.isNaN(deadline.getTime())) return "SLA de atendimento pendente";
    if (overdue || deadline.getTime() < Date.now()) {
      return `SLA atrasado há ${flowBlockDuration(value)}`;
    }
    return `Próxima cobrança: ${deadline.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
    })} ${deadline.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  }

  function flowBlockShortDeadline(value) {
    if (!value) return "";
    const deadline = new Date(String(value).replace(" ", "T"));
    if (Number.isNaN(deadline.getTime())) return "";
    return `${deadline.toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "2-digit",
    })} ${deadline.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`;
  }

  function criarCard(item, tipo, media) {
    if (!buscarNoKanban(item, tipo, termoBusca)) return;

    // Define status real (mantemos 'Aprovado com ajustes' separado)
    // Normalize incoming status: trim and compare case-insensitively
    const rawStatus = (item.status || "Não iniciado").toString().trim();
    const s = rawStatus.toLowerCase();
    const temColunaAprovadoComAjustes = [4, 5, 6].includes(
      Number(item.funcao_id || item.funcaoId || 0),
    );
    let status = "Não iniciado";
    if (s === "ajuste") status = "Ajuste";
    else if (s === "em aprovação" || s === "em aprovacao")
      status = "Em aprovação";
    else if (
      s === "aguardando direção" ||
      s === "aguardando direcao" ||
      s === "aguardando-direcao"
    )
      status = "Aguardando Direção";
    else if (s === "em andamento" || s === "em-andamento")
      status = "Em andamento";
    else if (s === "aprovado") status = "Aprovado";
    else if (s === "aprovado com ajustes" || s === "aprovado_com_ajustes") {
      status =
        !temColunaAprovadoComAjustes && Number(item.requires_file_upload) === 0
          ? "Finalizado"
          : "Aprovado com ajustes";
    } else if (s === "finalizado") status = "Finalizado";
    else if (
      s === "não iniciado" ||
      s === "nao iniciado" ||
      s === "não-iniciado"
    )
      status = "Não iniciado";
    else if (s === "hold") status = "HOLD";
    else status = rawStatus || "Não iniciado";

    const colunaId =
      status === "Aprovado com ajustes" && !temColunaAprovadoComAjustes
        ? "aprovado"
        : statusMap[status];
    if (colunaId === "done") {
      kanbanFinalizadosEncontrados += 1;
      if (
        !consultaAmpliada &&
        kanbanFinalizadosRenderizados >= KANBAN_FINALIZADOS_INICIAIS
      ) {
        return;
      }
      kanbanFinalizadosRenderizados += 1;
    }
    // DEBUG: log status mapping for troubleshooting (use console.log to ensure visibility)
    try {
      const parentBox = document
        .getElementById(colunaId)
        ?.closest(".kanban-box");
      const parentId = parentBox ? parentBox.id : null;
      const parentTitle = parentBox
        ? parentBox.querySelector(".title span")?.textContent
        : null;
    } catch (e) {
      console.error("criarCard debug error", e);
    }
    const coluna = document.getElementById(colunaId)?.querySelector(".content");
    if (!coluna) return;

    // Se já existe um card com este id em outra coluna, remove-o antes
    try {
      if (item.idfuncao_imagem) {
        const existing = document.querySelector(
          `.kanban-card[data-id="${item.idfuncao_imagem}"]`,
        );
        if (existing) {
          existing.remove();
          console.log(
            "[criarCard] removed existing duplicate for idfuncao_imagem=",
            item.idfuncao_imagem,
          );
        }
      }
    } catch (e) {
      /* ignore */
    }

    // Define a classe da tarefa (criada ou imagem)
    const tipoClasse = tipo === "imagem" ? "tarefa-imagem" : "tarefa-criada";

    // Normaliza prioridade (número ou string)
    if (item.prioridade == 3 || item.prioridade === "baixa") {
      item.prioridade = "baixa";
    } else if (
      item.prioridade == 2 ||
      item.prioridade === "media" ||
      item.prioridade === "média"
    ) {
      item.prioridade = "media";
    } else {
      item.prioridade = "alta";
    }

    // Nome a exibir
    const titulo = tipo === "imagem" ? item.imagem_nome : item.titulo;
    let subtitulo = tipo === "imagem" ? item.nome_funcao : item.descricao;
    // Unified pair: compound label
    if (tipo === "imagem" && item.par_tipo === "caderno_filtro") {
      subtitulo = "Caderno + Filtro de Assets";
    }
    if (tipo === "imagem" && item.work_unit?.label) {
      subtitulo = item.work_unit.label;
    }

    function getTempoClass(tempo, media) {
      if (!tempo || tempo === 0) return ""; // sem tempo registrado

      if (tempo <= media) {
        return "tempo-bom"; // verde
      } else if (tempo <= media * 1.3) {
        return "tempo-atenção"; // amarelo
      } else {
        return "tempo-ruim"; // vermelho
      }
    }

    // Pega a média da função específica
    const mediaFuncao = media[item.funcao_id] || 0;

    let liberado =
      String(item.liberada) === "false" || Number(item.liberada) === 0
        ? "0"
        : "1";

    // Cria card
    const card = document.createElement("div");
    card.className = `kanban-card ${tipoClasse}`; // só a classe base
    card.setAttribute("data-motion-item", "");
    const hasPendingFile =
      tipo === "imagem" && Number(item.requires_file_upload || 0) === 1;
    const hasPendingRender =
      tipo === "imagem" && Number(item.requires_render_send || 0) === 1;
    const hasImageChecklist =
      tipo === "imagem" && Number(item.imagem_checklist_pendente || 0) === 1;
    let cardEmHold = false;
    let imagemEmHold = false;

    if (hasPendingFile) {
      card.classList.add("arquivo-pendente", "kanban-card--operational-file");
    }
    if (hasPendingRender) {
      card.classList.add("render-pendente", "kanban-card--operational-render");
    }
    if (hasImageChecklist) {
      card.classList.add("checklist-pendente");
    }

    if (tipo === "imagem") {
      // lógica específica para imagem
      const nomeStatusImagem = (item.nome_status || "")
        .toString()
        .trim()
        .toLowerCase();
      const imagemStatusId = Number(item.imagem_status_id || 0);
      imagemEmHold = nomeStatusImagem === "hold" || imagemStatusId === 7;

      if (imagemEmHold) {
        liberado = "0";
        cardEmHold = true;
      } else if (status === "Não iniciado") {
        const statusAnterior = item.status_funcao_anterior || "";
        if (
          ["Aprovado", "Finalizado", "Aprovado com ajustes"].includes(
            statusAnterior,
          )
        ) {
          liberado = "1";
        } else if (item.liberada) {
          liberado = "1";
        } else if (item.nome_funcao === "Filtro de assets") {
          liberado = "1";
        } else {
          liberado = "0";
        }
      }

      // store original previous status (comes from getFuncoesPorColaborador -> status_funcao_anterior)
      const statusAnteriorFull = item.status_funcao_anterior || "";
      const prazoFuncaoImagem =
        item.prazo && !["null", "undefined"].includes(String(item.prazo))
          ? String(item.prazo)
          : "";

      card.setAttribute("data-id", `${item.idfuncao_imagem}`);
      card.setAttribute("data-status-anterior", statusAnteriorFull);
      card.setAttribute("data-id-imagem", `${item.imagem_id}`);
      card.setAttribute("data-id-funcao", `${item.funcao_id}`);
      card.setAttribute("liberado", liberado);
      card.dataset.liberado = liberado;
      card.setAttribute("data-nome_status", `${item.nome_status}`); // para filtro
      card.setAttribute("data-prazo", prazoFuncaoImagem); // para filtro e fallback sem planejamento
      card.dataset.imagemEmHold = imagemEmHold ? "1" : "0";
      card.dataset.requiresFileUpload = String(
        Number(item.requires_file_upload || 0),
      );
      card.dataset.requiresRenderSend = String(
        Number(item.requires_render_send || 0),
      );
      card.dataset.imagemChecklistPendente = String(
        Number(item.imagem_checklist_pendente || 0),
      );
      card.dataset.imagemChecklistId = item.imagem_checklist_id || "";
      card.dataset.nomeObraReal = item.nome_obra || "";

      // Unified pair attributes
      if (item.par_tipo) {
        card.dataset.parTipo = item.par_tipo;
        card.dataset.idSecundaria = item.unified_with
          ? String(item.unified_with.idfuncao_imagem || "")
          : "";
        card.dataset.funcaoIdSecundaria = item.unified_with
          ? String(item.unified_with.funcao_id || "")
          : "";
        card.dataset.nomeSecundaria = item.unified_with
          ? item.unified_with.nome_funcao || ""
          : "";
        card.dataset.parRepresentative = item.par_representative || "primary";
      }
      if (item.work_unit?.id) {
        card.dataset.workUnitId = String(item.work_unit.id);
        card.dataset.workUnitType = item.work_unit.tipo || "";
        card.dataset.workUnitMembers = JSON.stringify(
          item.work_unit.membros || [],
        );
        card.classList.add("kanban-card--work-unit");
      }
      card.dataset.wipBlocked = item.wip_blocked_for_new_start ? "1" : "0";

      // Animação attributes
      if (item.is_animacao) {
        card.dataset.isAnimacao = "1";
        card.dataset.animacaoId = String(item.animacao_id || "");
        card.dataset.tipoAnimacao = item.tipo_animacao || "";
        card.classList.add("animacao-card");
      }
    } else {
      // lógica para tarefas criadas
      // 🟢 Lógica para tarefas criadas
      card.dataset.id = item.id; // apenas id simples
      card.dataset.titulo = item.titulo; // se precisar para modal
      card.dataset.descricao = item.descricao;
      card.dataset.prazo = item.prazo;
      card.dataset.status = item.status;
      card.dataset.prioridade = item.prioridade;
      card.setAttribute("liberado", "1"); // sempre liberado
      card.dataset.liberado = "1";
      card.dataset.imagemEmHold = "0";
      card.dataset.requiresFileUpload = "0";
      card.dataset.requiresRenderSend = "0";
    }

    const holdMovel = tipo === "imagem" && status === "HOLD" && !cardEmHold;

    // adiciona bloqueado se necessário
    if (liberado === "0" && !holdMovel) {
      card.classList.add("bloqueado");
    }

    // if (cardEmHold) {
    //   const holdMotivo = (
    //     item.hold_justificativa_recente ||
    //     item.descricao ||
    //     item.justificativa ||
    //     ""
    //   )
    //     .toString()
    //     .trim();
    //   const holdTexto = holdMotivo
    //     ? `Imagem em HOLD\nMotivo: ${holdMotivo}`
    //     : "Imagem em HOLD\nMotivo: não informado";

    //   card.addEventListener("mouseenter", (event) => {
    //     showHoldTooltip(event, holdTexto);
    //   });

    //   card.addEventListener("mousemove", (event) => {
    //     moveHoldTooltip(event);
    //   });

    //   card.addEventListener("mouseleave", () => {
    //     hideHoldTooltip();
    //   });
    // }

    function isAtrasada(prazoStr) {
      // Divide a string 'YYYY-MM-DD'
      const [ano, mes, dia] = prazoStr.split("-").map(Number);
      const prazo = new Date(ano, mes - 1, dia);

      const hoje = new Date();
      const hojeLimpo = new Date(
        hoje.getFullYear(),
        hoje.getMonth(),
        hoje.getDate(),
      );

      return prazo < hojeLimpo;
    }

    const planejamento = item.planejamento || {};

    // A urgência visível vem do prazo necessário. O prazo legado continua
    // disponível somente para fluxos sem correspondência no planejamento.
    const atrasada =
      tipo === "imagem" && planejamento?.planejamento_disponivel
        ? planejamento?.status_temporal?.codigo === "ATRASADO"
        : status === "Em andamento" && item.prazo
          ? isAtrasada(item.prazo)
          : false;

    // Normalize ultima_imagem: if it's an SFTP server path (/mnt/clientes/...), convert to public URL
    const ultimaImagemRaw = item.ultima_imagem || "";
    let ultimaImagemPublic = ultimaImagemRaw;
    try {
      if (
        typeof ultimaImagemPublic === "string" &&
        ultimaImagemPublic.startsWith("/mnt/clientes")
      ) {
        ultimaImagemPublic = sftpToPublicUrl(ultimaImagemPublic);
      }
    } catch (e) {
      // if conversion fails, fallback to raw path
      console.error("sftpToPublicUrl error for", ultimaImagemRaw, e);
      ultimaImagemPublic = ultimaImagemRaw;
    }

    // Decide image src: if we have an http(s) public URL, use it directly; otherwise use thumb.php to generate a thumbnail
    let imgSrc = "";

    // Special override: se for o colaborador Marcio (id 8) ou nome 'Marcio', usar a imagem local fixa
    try {
      // const nomeColl = String(item.nome_colaborador || '').trim();
      // if ((typeof colaborador_id !== 'undefined' && Number(colaborador_id) === 8) || nomeColl === 'Marcio') {
      //     imgSrc = 'assets/marcio_cafezinho.jpg';
      // } else {
      if (ultimaImagemPublic) {
        if (
          ultimaImagemPublic.startsWith("http://") ||
          ultimaImagemPublic.startsWith("https://")
        ) {
          imgSrc = ultimaImagemPublic;
        } else {
          imgSrc = `https://improov.com.br/flow/ImproovWeb/thumb.php?path=${encodeURIComponent(ultimaImagemPublic)}&w=360&q=70`;
        }
      } else {
        imgSrc = `https://improov.com.br/flow/ImproovWeb/${ultimaImagemPublic || ""}`;
      }
      // }
    } catch (e) {
      // fallback to original logic if anything falhar
      if (ultimaImagemPublic) {
        if (
          ultimaImagemPublic.startsWith("http://") ||
          ultimaImagemPublic.startsWith("https://")
        ) {
          imgSrc = ultimaImagemPublic;
        } else {
          imgSrc = `https://improov.com.br/flow/ImproovWeb/thumb.php?path=${encodeURIComponent(ultimaImagemPublic)}&w=360&q=70`;
        }
      } else {
        imgSrc = `https://improov.com.br/flow/ImproovWeb/${ultimaImagemPublic || ""}`;
      }
    }

    // Badge: para imagens mostra o nome da função com cor; para tarefas mantém prioridade

    // Unified pair: compound label
    if (tipo === "imagem" && item.par_tipo === "caderno_filtro") {
      subtitulo = "Caderno + Filtro de Assets";
      funcaoIdBadge = 1;
    } else if (tipo === "imagem" && item.work_unit?.id) {
      subtitulo = "MODELAGEM + COMPOSIÇÃO";
      funcaoIdBadge = 2;
    } else if (tipo === "imagem" && item.nome_funcao === "Escolha de Ângulos") {
      subtitulo = "Escolha de Ângulos";
      funcaoIdBadge = 11; // escolha um ID/classe para estilização
    } else {
      subtitulo = item.nome_funcao;
      funcaoIdBadge = item.funcao_id || 0;
    }

    const funcaoBadgeHTML =
      tipo === "imagem"
        ? `<span class="funcao-badge funcao-id-${funcaoIdBadge}">${subtitulo || ""}</span>`
        : `<span class="priority ${item.prioridade || "medium"}">${item.prioridade || "Medium"}</span>`;
    // const wipBlockedHTML =
    //   status === "Não iniciado" && item.wip_blocked_for_new_start
    //     ? `<div class="wip-card-warning" title="Conclua ou avance o trabalho que já aguarda sua ação."><i class="ri-lock-2-line"></i> WIP ocupado</div>`
    //     : "";

    if (item.wip_blocked_for_new_start) {
      card.classList.add("wip-blocked");
    }

    const tempoDisplay = item.tempo_calculado;

    const requisitos = item.requisitos || {};
    const pendenciasInicio = Array.isArray(requisitos.bloqueios)
      ? requisitos.bloqueios
      : [];
    const pendenciasProducaoInicio = Array.isArray(
      requisitos.bloqueios_producao,
    )
      ? requisitos.bloqueios_producao
      : pendenciasInicio.filter(
          (requisito) =>
            String(requisito?.tipo || "")
              .trim()
              .toUpperCase() === "PRODUCAO",
        );
    card.dataset.requirementBlockReasons = pendenciasInicio
      .map((requisito) => String(requisito.label || "Requisito"))
      .join("||");
    card.dataset.productionBlockReasons = pendenciasProducaoInicio
      .map((requisito) => String(requisito.label || "Pendência de Produção"))
      .join("||");
    const pendenciasAprovacaoInicio = pendenciasInicio.filter(
      (requisito) =>
        String(requisito?.tipo || "")
          .trim()
          .toUpperCase() === "APROVACAO",
    );
    card.dataset.approvalBlockReasons = pendenciasAprovacaoInicio
      .map((requisito) => String(requisito.label || "Pendência de aprovação"))
      .join("||");
    const resumoPendenciasInicio =
      status === "Não iniciado" && pendenciasInicio.length > 0
        ? `<div class="requirements-card-summary">
             <strong><i class="ri-forbid-2-line"></i> ${pendenciasInicio.length} ${pendenciasInicio.length === 1 ? "dependência impede" : "dependências impedem"} o início</strong>
             <button type="button" class="kanban-dependencies-toggle">Ver dependências <i class="ri-arrow-right-s-line"></i></button>
           </div>`
        : status === "Não iniciado" && liberado === "1"
          ? `<div class="requirements-card-summary is-ready"><strong><i class="ri-checkbox-circle-line"></i> Pronta para iniciar</strong></div>`
          : "";
    const diasDesvioPlanejamento = Number(
      planejamento?.status_temporal?.dias ?? 0,
    );
    const desvioPlanejamentoHtml =
      tipo === "imagem" &&
      status === "Não iniciado" &&
      planejamento?.prazo_necessario &&
      diasDesvioPlanejamento > 0
        ? `<strong class="kanban-planning-deviation">+${diasDesvioPlanejamento}d</strong>`
        : "";

    const flowBlockIssueCount = Number(item.flow_block_issues_abertas || 0);
    const flowBlockPrincipalStatus = String(
      item.flow_block_issue_principal_status || "",
    );
    const flowBlockAwaitingConfirmation =
      flowBlockPrincipalStatus === "RESOLVIDA";
    const flowBlockPaused = flowBlockPrincipalStatus === "PAUSADA";
    const flowBlockReadyToContinue =
      Number(item.flow_block_pronta_para_continuar || 0) === 1;
    const flowBlockIssueHtml = flowBlockReadyToContinue
      ? `<div class="flow-block-card-ready" title="Todas as Issues foram encerradas. Reprograme a tarefa para continuar.">
             <span><i class="ri-checkbox-circle-line"></i> Tudo resolvido</span>
             <small>Replanejamento obrigatório</small>
             <button type="button" class="flow-block-continue-task"><i class="ri-play-circle-line"></i> Continuar tarefa</button>
           </div>`
      : flowBlockIssueCount > 0
        ? `<button type="button" class="flow-block-card-type${flowBlockAwaitingConfirmation ? " is-resolved" : ""}${flowBlockPaused ? " is-paused" : ""}${Number(item.flow_block_cobranca_atrasada || 0) && !flowBlockAwaitingConfirmation ? " is-overdue" : ""}" data-issue-id="${item.flow_block_issue_principal_id || ""}" title="${flowBlockAwaitingConfirmation ? "Confirmar resposta da Issue" : "Abrir Issue principal"}">
             <span><i class="${flowBlockAwaitingConfirmation ? "ri-checkbox-circle-line" : "ri-error-warning-line"}"></i> ${flowBlockAwaitingConfirmation ? "Issue resolvida" : item.flow_block_motivo_principal || "Não classificada"}</span>
             ${flowBlockAwaitingConfirmation ? `<small>Confirmar resposta${item.flow_block_motivo_principal ? ` · ${item.flow_block_motivo_principal}` : ""}</small>` : flowBlockPaused ? `<small>Pausada${item.flow_block_proxima_cobranca_em ? ` até ${flowBlockShortDeadline(item.flow_block_proxima_cobranca_em)}` : ""}</small>` : flowBlockIssueCount > 1 ? `<small>+${flowBlockIssueCount - 1} impedimento${flowBlockIssueCount > 2 ? "s" : ""}</small>` : ""}
             <em>${flowBlockAwaitingConfirmation ? "Aguardando confirmação" : flowBlockCommitment(item.flow_block_proxima_cobranca_em, Number(item.flow_block_cobranca_atrasada || 0))}</em>
            </button>`
        : "";

    const tempoClass = getTempoClass(tempoDisplay, mediaFuncao);
    const isHold = status === "HOLD" || cardEmHold;
    const holdReason = (
      item.hold_justificativa_recente ||
      item.flow_block_motivo_principal ||
      item.descricao ||
      item.justificativa ||
      ""
    )
      .toString()
      .trim();

    if (isHold) {
      card.classList.add("kanban-card--hold", "kanban-card--operational-hold");
    }
    if (liberado === "0" && pendenciasInicio.length > 0) {
      card.classList.add("kanban-card--requirement-blocked");
    }
    if (atrasada) card.classList.add("kanban-card--overdue");
    if (tempoClass === "tempo-ruim")
      card.classList.add("kanban-card--sla-critical");
    if (tempoClass && tempoClass.includes("aten")) {
      card.classList.add("kanban-card--sla-warning");
    }

    const holdExceptionHtml = isHold
      ? `<div class="card-exception card-exception--hold" title="${escapeKanbanText(holdReason || "Tarefa em HOLD")}">
           <i class="ri-pause-circle-line"></i><span>HOLD${holdReason ? ` · ${escapeKanbanText(holdReason)}` : ""}</span>
         </div>`
      : "";
    if (tipo === "imagem" && imgSrc)
      card.classList.add("kanban-card--with-thumb");
    const responsavel = String(item.nome_colaborador || "").trim();
    const anguloCienciaPendente =
      Number(item.angulo_ciencia_pendente || 0) === 1;
    const colaboradorAnguloCienciaId = Number(
      colaborador_id || idColaborador || 0,
    );
    const initials = responsavel
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((name) => name.charAt(0).toUpperCase())
      .join("");

    card.innerHTML = `
                    ${hasPendingFile ? `<div class="pending-file-ribbon"><i class="ri-alert-line"></i> Arquivo pendente</div>` : ""}
                    ${hasPendingRender ? `<div class="pending-render-ribbon${hasPendingFile ? " below-file-ribbon" : ""}"><i class="ri-send-plane-line"></i> Enviar render</div>` : ""}
                    ${hasImageChecklist ? `<div class="pending-checklist-ribbon${hasPendingFile || hasPendingRender ? " below-file-ribbon" : ""}"><i class="ri-checkbox-line"></i> Checklist</div>` : ""}
                    ${anguloCienciaPendente ? '<div class="angle-science-ribbon"><i class="ri-checkbox-circle-line"></i> Ângulo escolhido</div>' : ""}
                    <div class="header-kanban">
                        ${funcaoBadgeHTML}
                        ${
                          item.notificacoes_nao_lidas &&
                          Number(item.notificacoes_nao_lidas) > 0
                            ? `
                            <span class="notif-icon" title="${item.notificacoes_nao_lidas} notificação(s)">
                                <i class="ri-notification-3-line"></i>
                                <small class="notif-count">${item.notificacoes_nao_lidas}</small>
                            </span>
                        `
                            : ""
                        }
                    </div>
                        <h5 title="${escapeKanbanText(titulo || "-")}">${titulo || "-"}</h5>
                        ${holdExceptionHtml}
                        ${resumoPendenciasInicio}
                        ${flowBlockIssueHtml}
                        <!-- Use server-side thumb generator to reduce weight for thumbnails -->
                        <img class="kanban-card-thumb" loading="lazy" src="${imgSrc}" alt="Miniatura da tarefa">
                    <div class="card-footer">
                        <span class="date ${atrasada ? "atrasada" : ""}">
                            <i class="fa-regular fa-calendar"></i>
                            ${tipo === "imagem" ? (planejamento.prazo_necessario ? formatarDataPlanejamento(planejamento.prazo_necessario) : item.prazo ? formatarDataPlanejamento(item.prazo) : "Sem prazo") : item.prazo ? formatarData(item.prazo) : "-"}
                        </span>
                        ${desvioPlanejamentoHtml}
                    </div>
                    <div class="card-log">
                    <div class="comments">
                        ${item.indice_envio_atual ? `<span class="indice_envio"><i class="ri-file-line"></i> ${item.indice_envio_atual} |</span>` : ""}
                        ${
                          item.indice_envio_atual
                            ? item.comentarios_ultima_versao > 0
                              ? `<span class="numero_comments"><i class="ri-chat-3-line"></i> ${item.comentarios_ultima_versao}</span>`
                              : `<span class="numero_comments">0</span>`
                            : ""
                        }
                    </div>

                    </div>
                `;

    const cardFooter = card.querySelector(".card-footer");
    const cardLog = card.querySelector(".card-log");
    if (cardFooter && cardLog) {
      const meta = document.createElement("div");
      meta.className = "kanban-card-meta";
      cardFooter.before(meta);
      meta.append(cardFooter, cardLog);
    }

    if (responsavel) {
      const owner = document.createElement("span");
      owner.className = "card-owner";
      owner.title = `Responsável: ${responsavel}`;
      owner.innerHTML = `<i class="ri-user-3-line"></i><span>${initials || responsavel}</span>`;
      card.querySelector(".card-log")?.appendChild(owner);
    }

    if (status === "Não iniciado") {
      card.querySelector(".card-log")?.remove();
      card.classList.remove("kanban-card--with-thumb");
      card.querySelector(".kanban-card-thumb")?.remove();
    }

    const cardThumbnail = card.querySelector(".kanban-card-thumb");
    if (cardThumbnail) {
      cardThumbnail.addEventListener("error", () => {
        cardThumbnail.remove();
        card.classList.remove("kanban-card--with-thumb");
      });
    }

    // Atributos para filtros
    card.dataset.obra_nome = item.nomenclatura || ""; // nome da obra
    card.dataset.funcao_nome = item.nome_funcao || ""; // nome da função
    card.dataset.status = status; // status normalizado
    card.dataset.r00Entregue = item.r00_entregue === true ? "1" : "0";
    card.dataset.planningAvailable = planejamento.planejamento_disponivel
      ? "1"
      : "0";
    card.dataset.planningRequiredDue = planejamento.prazo_necessario || "";
    const prazoFuncaoImagemFallback =
      tipo === "imagem" && !planejamento.planejamento_disponivel
        ? card.dataset.prazo || ""
        : "";
    card.dataset.planningPredictionFallback = prazoFuncaoImagemFallback;
    card.dataset.planningPrediction =
      planejamento.previsao_colaborador || prazoFuncaoImagemFallback;
    card.dataset.planningJustification =
      planejamento.justificativa_previsao || "";
    card.dataset.planningDifference =
      planejamento.diferenca_previsao_dias_uteis ?? "";
    card.dataset.flowBlockIssues = String(
      Number(item.flow_block_issues_abertas || 0),
    );
    card.dataset.flowBlockHoldDesde = item.flow_block_hold_desde || "";
    card.dataset.flowBlockReadyToContinue = flowBlockReadyToContinue
      ? "1"
      : "0";

    if (anguloCienciaPendente) {
      let marcacaoVisualizacaoEmAndamento = false;
      card.addEventListener(
        "click",
        () => {
          if (marcacaoVisualizacaoEmAndamento) return;
          marcacaoVisualizacaoEmAndamento = true;
          marcarCienciaAngulo(item.idfuncao_imagem, colaboradorAnguloCienciaId)
            .then((visualizado) => {
              if (!visualizado) {
                marcacaoVisualizacaoEmAndamento = false;
                return;
              }
              item.angulo_ciencia_pendente = 0;
              card.querySelector(".angle-science-ribbon")?.remove();
              alertarPendenciasSeNecessario(kanbanPayloadAtual);
            })
            .catch(() => {
              marcacaoVisualizacaoEmAndamento = false;
            });
        },
        { capture: true },
      );
    }

    card.addEventListener("click", () => {
      document
        .querySelectorAll(".kanban-card.selected")
        .forEach((c) => c.classList.remove("selected"));
      card.classList.add("selected");
      if (card.classList.contains("tarefa-criada")) {
        const idTarefa = card.dataset.id;
        abrirSidebarTarefaCriada(idTarefa);
      } else if (card.dataset.isAnimacao === "1") {
        // Cards de animação: abrir sidebar com o contexto de funcao_animacao
        const idFuncao = card.dataset.id;
        const idImagem = card.dataset.idImagem;
        abrirSidebar(idFuncao, idImagem, card.dataset.nomeObraReal || "", true);
      } else if (card.classList.contains("tarefa-imagem")) {
        if (Number(item.imagem_checklist_pendente || 0) === 1) {
          abrirChecklistOperacionalModal({
            title: titulo || "Checklist da imagem",
            checklist_id: item.imagem_checklist_id,
            checklist_items: item.imagem_checklist_items || [],
          });
          return;
        }
        if (card.dataset.requiresFileUpload === "1") {
          Swal.fire({
            icon: "warning",
            title: "Arquivo pendente",
            text: "Este card possui arquivo pendente. Deseja enviar o arquivo final agora?",
            showCancelButton: true,
            showDenyButton: true,
            confirmButtonText: "Enviar arquivo",
            denyButtonText: "Ver detalhes",
            cancelButtonText: "Fechar",
          }).then((result) => {
            if (result.isConfirmed) {
              abrirModalUploadFinalPendente(card);
              return;
            }
            if (result.isDenied) {
              const idFuncao = card.dataset.id;
              const idImagem = card.dataset.idImagem;
              abrirSidebar(idFuncao, idImagem, card.dataset.nomeObraReal || "");
            }
          });
          return;
        }
        const idFuncao = card.dataset.id;
        const idImagem = card.dataset.idImagem;
        abrirSidebar(
          idFuncao,
          idImagem,
          card.dataset.nomeObraReal || "",
          false,
        );
      }
    });

    const dependenciesToggle = card.querySelector(
      ".kanban-dependencies-toggle",
    );
    if (dependenciesToggle) {
      dependenciesToggle.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        abrirSidebar(
          card.dataset.id,
          card.dataset.idImagem,
          card.dataset.nomeObraReal || "",
          false,
          { focusDependencies: true },
        );
      });
    }

    const flowBlockIssue = card.querySelector(".flow-block-card-type");
    if (flowBlockIssue) {
      flowBlockIssue.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const issueId = flowBlockIssue.dataset.issueId;
        window.location.href = issueId
          ? `FlowBlock/issue.php?id=${encodeURIComponent(issueId)}`
          : `FlowBlock/index.php?new_task=${encodeURIComponent(item.idfuncao_imagem)}`;
      });
    }

    const flowBlockContinueTask = card.querySelector(
      ".flow-block-continue-task",
    );
    if (flowBlockContinueTask) {
      flowBlockContinueTask.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        abrirReplanejamentoFlowBlock(card);
      });
    }

    if (liberado === "1") {
      // Inserir no topo da coluna, antes dos bloqueados
      const primeiroBloqueado = coluna.querySelector(".kanban-card.bloqueado");
      if (primeiroBloqueado) {
        coluna.insertBefore(card, primeiroBloqueado);
      } else {
        coluna.appendChild(card);
      }
    } else {
      // Bloqueados vão no final
      coluna.appendChild(card);
    }
  }

  // Adiciona tarefas criadas
  if (data.tarefas) {
    data.tarefas.forEach((item) => criarCard(item, "criada", {}));
  }

  // Adiciona funções (tarefas de imagem)
  if (data.funcoes) {
    data.funcoes.forEach((item) =>
      criarCard(item, "imagem", data.media_tempo_em_andamento),
    );
  }

  document.querySelectorAll(".kanban-box .content").forEach((container) => {
    if (container.closest("#pendencias-flowreview")) {
      return;
    }
    if (!container.querySelector(".kanban-card")) {
      const empty = document.createElement("div");
      empty.className = "empty-state no-drag";
      empty.innerHTML = `
      <i class="fa-solid fa-inbox"></i>
      <span>Nenhum item</span>
    `;
      container.appendChild(empty);
    }
  });

  atualizarTaskCount();
  const contadorFinalizados = document.querySelector("#done .task-count");
  if (contadorFinalizados && !consultaAmpliada) {
    const totalFinalizados = Number(
      data?.kanban_meta?.finalizados_total ?? kanbanFinalizadosEncontrados,
    );
    contadorFinalizados.textContent =
      totalFinalizados > KANBAN_FINALIZADOS_INICIAIS
        ? `${kanbanFinalizadosRenderizados} - ${totalFinalizados}`
        : String(kanbanFinalizadosRenderizados);
    contadorFinalizados.setAttribute(
      "aria-label",
      `${kanbanFinalizadosEncontrados} tarefas finalizadas; ${kanbanFinalizadosRenderizados} exibidas`,
    );
  }
  definirLoadingBuscaKanban(false);

  // Mantém a carga leve mesmo em filas extensas: só os primeiros cards visíveis
  // de cada coluna recebem stagger; o restante entra sem trabalho extra.
  document.querySelectorAll(".kanban-box .content").forEach((column) => {
    Array.from(column.querySelectorAll(":scope > .kanban-card"))
      .slice(0, 8)
      .forEach((card, index) => {
        card.classList.remove("kanban-card--enter");
        card.style.setProperty(
          "--kanban-enter-delay",
          `${Math.min(index * 40, 280)}ms`,
        );
        requestAnimationFrame(() => card.classList.add("kanban-card--enter"));
      });
  });

  if (!buscaAtiva) preencherFiltros();
  alertarPendenciasSeNecessario(kanbanPayloadAtual || data);

  const kanban = document.getElementById("kanban-section");
  const cards = kanban
    ? kanban.querySelectorAll(".kanban-card[data-motion-item]")
    : [];
  if (window.FlowMotion && cards.length) {
    window.FlowMotion.enterItems(kanban, {
      items: cards,
      initial: motionInitial,
      preset: "card",
    });
    processarDados.motionEntered = true;
  }

  // Reaplica filtros ativos (obra, função, status, prazo) após recarregar os cards
  aplicarFiltros();
}

document.getElementById("modalDaily").style.display = "none";

// checkDailyAccess agora retorna uma Promise
function checkDailyAccess() {
  // A Home é apresentada no primeiro acesso diário e substitui o bloqueio do
  // formulário. O modal histórico é preservado, mas não interrompe mais o
  // fluxo normal do Kanban para exigir respostas.
  const modalDaily = document.getElementById("modalDaily");
  if (modalDaily) modalDaily.style.display = "none";
  return Promise.resolve();
}

function checkFuncoesSomentePrimeiroAcesso() {
  const hoje = new Date().toISOString().split("T")[0]; // ex: 2025-09-25
  const chave = "funcoes_visto_" + hoje;

  if (!localStorage.getItem(chave)) {
    // Primeira vez no dia → chama a verificação primeiro.
    // Só marca como visto após a verificação completar, assim falhas não impedem
    // novas tentativas durante o dia.
    if (typeof checkFuncoesEmAndamento === "function") {
      return checkFuncoesEmAndamento(idColaborador)
        .then(() => {
          try {
            // Remove chaves antigas antes de salvar a de hoje
            Object.keys(localStorage)
              .filter((k) => k.startsWith("funcoes_visto_") && k !== chave)
              .forEach((k) => localStorage.removeItem(k));
            localStorage.setItem(chave, "1");
          } catch (e) {
            console.error(
              "Não foi possível salvar funcoes_visto no localStorage:",
              e,
            );
          }
        })
        .catch((err) => {
          console.error("Erro ao checar funções em andamento:", err);
          // resolvemos para não travar a sequência principal
        });
    }

    // Se a função não existir, apenas resolve para seguir o fluxo
    return Promise.resolve();
  } else {
    // Já viu hoje → não faz nada
    return Promise.resolve();
  }
}

// checkRenderItems também retorna uma Promise
function checkRenderItems(idColaborador) {
  return new Promise((resolve, reject) => {
    fetch("verifica_render.php", {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: `idcolaborador=${idColaborador}`,
    })
      .then((response) => response.json())
      .then((data) => {
        if (data.total > 0) {
          Swal.fire({
            title: `Você tem ${data.total} item(ns) na sua lista de render!`,
            text: "Deseja ver agora ou depois?",
            icon: "info",
            showCancelButton: true,
            confirmButtonText: "Ver agora",
            cancelButtonText: "Ver depois",
          }).then((result) => {
            if (result.isConfirmed) {
              window.location.href = "./Render/";
            } else {
              resolve(); // segue o fluxo
            }
          });
        } else {
          resolve(); // segue o fluxo mesmo sem render
        }
      })
      .catch((error) => {
        console.error("Erro ao verificar itens de render:", error);
        reject();
      });
  });
}

function formatarDataComentario(data) {
  if (!data) return "";
  // Normalise MySQL 'YYYY-MM-DD HH:MM:SS' for iOS Safari (needs 'T' separator)
  const date = new Date(data.replace(" ", "T"));
  if (isNaN(date.getTime())) return data;
  const dia = String(date.getDate()).padStart(2, "0");
  const mes = String(date.getMonth() + 1).padStart(2, "0");
  const ano = date.getFullYear();
  const horas = String(date.getHours()).padStart(2, "0");
  const minutos = String(date.getMinutes()).padStart(2, "0");
  const segundos = String(date.getSeconds()).padStart(2, "0");
  return `${dia}/${mes}/${ano} ${horas}:${minutos}:${segundos}`;
}

// --- Resumo inteligente & nav toggles ---
function mostrarResumoInteligente() {
  return new Promise((resolve, reject) => {
    const resumoModal = document.getElementById("resumoModal");
    const resumoContent = document.getElementById("resumo-content");

    resumoContent.innerHTML = "<p>Carregando resumo...</p>";

    fetch("PaginaPrincipal/Overview/getResumo.php")
      .then((r) => (r.ok ? r.json() : Promise.reject("Erro na resposta")))
      .then((data) => {
        if (data.error) {
          resumoContent.innerHTML = `<p style="color:red">${data.error}</p>`;
          resumoModal.style.display = "flex";
          resolve();
          return;
        }

        const parts = [];

        // Tarefas do dia
        parts.push("<h3>Tarefas do dia</h3>");
        if (data.tarefasHoje && data.tarefasHoje.length) {
          parts.push("<ul>");
          data.tarefasHoje.forEach((t) => {
            parts.push(
              `<li><strong>${t.nome_funcao || "Função"}</strong> — ${t.imagem_nome || ""} <small style="color:#64748b">(${t.prazo ? t.prazo.split(" ")[0] : ""})</small></li>`,
            );
          });
          parts.push("</ul>");
        } else {
          parts.push("<p>Nenhuma tarefa com prazo para hoje.</p>");
        }

        // Tarefas atrasadas
        parts.push("<h3>Tarefas atrasadas</h3>");
        if (data.tarefasAtrasadas && data.tarefasAtrasadas.length) {
          parts.push("<ul>");
          data.tarefasAtrasadas.forEach((t) => {
            parts.push(
              `<li><strong>${t.nome_funcao || "Função"}</strong> — ${t.imagem_nome || ""} <span style="color:#ef4444">(${t.prazo ? t.prazo.split(" ")[0] : ""})</span></li>`,
            );
          });
          parts.push("</ul>");
        } else {
          parts.push("<p>Sem tarefas atrasadas.</p>");
        }

        // Tarefas próximas
        parts.push("<h3>Tarefas próximas (7 dias)</h3>");
        if (data.tarefasProximas && data.tarefasProximas.length) {
          parts.push("<ul>");
          data.tarefasProximas.forEach((t) => {
            parts.push(
              `<li><strong>${t.nome_funcao || "Função"}</strong> — ${t.imagem_nome || ""} <small style="color:#64748b">(${t.prazo ? t.prazo.split(" ")[0] : ""})</small></li>`,
            );
          });
          parts.push("</ul>");
        } else {
          parts.push("<p>Sem tarefas próximas nos próximos 7 dias.</p>");
        }

        // Últimos ajustes
        parts.push("<h3>Últimos ajustes</h3>");
        if (data.ultimosAjustes && data.ultimosAjustes.length) {
          parts.push("<ul>");
          data.ultimosAjustes.forEach((t) => {
            parts.push(
              `<li><strong>${t.nome_funcao || "Função"}</strong> — ${t.imagem_nome || ""} <small style="color:#64748b">${t.status || ""} ${t.updated_at ? "• " + t.updated_at.split(" ")[0] : ""}</small></li>`,
            );
          });
          parts.push("</ul>");
        } else {
          parts.push("<p>Sem ajustes recentes.</p>");
        }

        resumoContent.innerHTML = parts.join("");
        resumoModal.style.display = "flex";
        resolve();
      })
      .catch((err) => {
        console.error("Erro ao obter resumo:", err);
        resumoContent.innerHTML = "<p>Erro ao carregar resumo.</p>";
        resumoModal.style.display = "flex";
        resolve();
      });
  });
}

// Busca os dados do painel diário e exibe modal com as informações (se necessário)
function fetchDailyPanel() {
  // Ensure the user has answered the daily before showing the daily panel.
  // This is a safe double-check in case fetchDailyPanel() is called from elsewhere.
  try {
    fetch("verifica_respostas.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `idcolaborador=${idColaborador}`,
    })
      .then((r) => (r.ok ? r.json() : Promise.reject("Erro na resposta")))
      .then((resp) => {
        if (!resp || !resp.hasResponses) {
          // user hasn't answered the daily yet — do not show the daily panel
          return;
        }

        // user answered — proceed to fetch and show the daily panel
        fetch("PaginaPrincipal/get_daily_panel.php")
          .then((r) => (r.ok ? r.json() : Promise.reject("Erro na resposta")))
          .then((data) => {
            if (!data || data.error) return;
            if (!data.show) return; // não mostrar hoje

            // Preenche contadores
            document.getElementById("daily_renders").textContent =
              data.renders ?? 0;
            document.getElementById("daily_ajustes").textContent =
              data.ajustes ?? 0;
            document.getElementById("daily_atrasadas").textContent =
              data.atrasadas ?? 0;
            document.getElementById("daily_hoje").textContent = data.hoje ?? 0;

            // Preenche últimas páginas (apenas 3) como botões com o título
            const container = document.getElementById("daily_recent_pages");
            container.innerHTML = "";
            if (Array.isArray(data.recent_pages) && data.recent_pages.length) {
              data.recent_pages.slice(0, 3).forEach((p) => {
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = "recent-page-btn";

                let label = p.tela || p.url || "Página";
                try {
                  if (String(label).trim() === "Detalhes da Obra") {
                    const obraNome = localStorage.getItem("obraNome") || "";
                    if (obraNome) label = `${label} (${obraNome})`;
                  }
                } catch (e) {}

                const labelSpan = document.createElement("span");
                labelSpan.className = "recent-page-label";
                labelSpan.textContent = label;
                btn.appendChild(labelSpan);

                const icon = document.createElement("i");
                icon.className =
                  "fa-solid fa-circle-arrow-right recent-page-icon";
                btn.appendChild(icon);

                btn.addEventListener("click", () => {
                  const url = p.url || "#";
                  if (url === "#") return;
                  window.open(url, "_blank");
                });

                container.appendChild(btn);
              });
            } else {
              const span = document.createElement("span");
              span.textContent = "Nenhuma página registrada.";
              container.appendChild(span);
            }

            const modal = document.getElementById("dailyPanelModal");
            if (modal) modal.style.display = "flex";

            // Bind buttons (only once)
            const goTasks = document.getElementById("daily_go_tasks");

            function markSeenAndClose(redirect) {
              fetch("PaginaPrincipal/mark_daily_panel_seen.php", {
                method: "POST",
              })
                .then((r) => r.json())
                .finally(() => {
                  const m = document.getElementById("dailyPanelModal");
                  if (m) m.style.display = "none";
                });
            }

            if (goTasks) {
              goTasks.onclick = () => {
                markSeenAndClose(true);
                modal.style.display = "none";
              };
            }
          })
          .catch((err) => console.error("Erro ao buscar painel diário:", err));
      })
      .catch((err) =>
        console.error(
          "Erro ao verificar respostas antes do painel diário:",
          err,
        ),
      );
  } catch (e) {
    console.error("fetchDailyPanel unexpected error:", e);
  }
}

// Atalhos do resumo respeitam a separação entre Overview e Kanban.
document.getElementById("resumo-overview")?.addEventListener("click", () => {
  document.getElementById("resumoModal").style.display = "none";
  document.getElementById("overviewBtn")?.click();
});

document.getElementById("resumo-kanban")?.addEventListener("click", () => {
  document.getElementById("resumoModal").style.display = "none";
  document.getElementById("kanbanBtn")?.click();
});

document.getElementById("resumo-close")?.addEventListener("click", () => {
  document.getElementById("resumoModal").style.display = "none";
});

function parsePrimeiroAcessoPrazo(prazo) {
  if (!prazo) return null;
  const iso = String(prazo).split(" ")[0].trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const [ano, mes, dia] = iso.split("-").map(Number);
  return new Date(ano, mes - 1, dia);
}

function isPrazoAtrasadoOuAusente(prazo) {
  const prazoDate = parsePrimeiroAcessoPrazo(prazo);
  if (!prazoDate) return true;

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  prazoDate.setHours(0, 0, 0, 0);
  return prazoDate < hoje;
}

function getHojeIsoDate() {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, "0");
  const dia = String(hoje.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

function formatarPrazoPrimeiroAcesso(prazo) {
  if (!prazo) return "Sem prazo";
  const iso = String(prazo).split(" ")[0].trim();
  return formatarData(iso);
}

function checkFuncoesEmAndamento(idColaborador) {
  return new Promise((resolve, reject) => {
    fetch("getFuncoesEmAndamento.php", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `idcolaborador=${idColaborador}`,
    })
      .then((res) => res.json())
      .then((funcoes) => {
        if (!funcoes || funcoes.length === 0) {
          resolve();
          return;
        }

        const fields = funcoes.flatMap((f) => [
          {
            name: `status_${f.idfuncao_imagem}`,
            type: "radio",
            label: `${f.imagem_nome} · ${f.nome_funcao} · ${f.nomenclatura} · prazo ${formatarPrazoPrimeiroAcesso(f.prazo)}${isPrazoAtrasadoOuAusente(f.prazo) ? " · informe um novo prazo ao continuar" : ""}`,
            value: "continuar",
            options: { continuar: "Continuar", hold: "HOLD" },
          },
          {
            name: `obs_${f.idfuncao_imagem}`,
            type: "text",
            placeholder: `Motivo do HOLD para ${f.imagem_nome}`,
            visibleWhen: (values) =>
              values[`status_${f.idfuncao_imagem}`] === "hold",
          },
        ]);

        FlowAlert.form({
          title: "Tarefas em andamento",
          message: "Revise o status de cada tarefa.",
          fields,
          confirmText: "Confirmar",
          showCancel: false,
          dismissible: false,
          validate: (values) =>
            funcoes.some(
              (f) =>
                values[`status_${f.idfuncao_imagem}`] === "hold" &&
                !values[`obs_${f.idfuncao_imagem}`]?.trim(),
            )
              ? "Preencha a observação para todas as tarefas em HOLD."
              : "",
        }).then((formResult) => {
          const result = {
            ...formResult,
            value: funcoes.map((f) => {
              const status =
                formResult.value[`status_${f.idfuncao_imagem}`] || "continuar";
              return {
                idfuncao_imagem: f.idfuncao_imagem,
                status,
                obs: (
                  formResult.value[`obs_${f.idfuncao_imagem}`] || ""
                ).trim(),
                prazo: f.prazo || "",
                imagem_nome: f.imagem_nome,
                nome_funcao: f.nome_funcao,
                nomenclatura: f.nomenclatura,
                precisaNovoPrazo:
                  status === "continuar" && isPrazoAtrasadoOuAusente(f.prazo),
              };
            }),
          };
          if (!result.isConfirmed) {
            resolve();
            return;
          }

          const persistirAtualizacoes = (items) => {
            const itensParaPersistir = items.filter(
              (item) => item.status === "hold" || !!item.prazo_novo,
            );

            if (itensParaPersistir.length === 0) {
              resolve();
              return;
            }

            fetch("atualizarFuncoesEmAndamento.php", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ items: itensParaPersistir }),
            })
              .then(async (response) => ({
                ok: response.ok,
                data: await response.json(),
              }))
              .then(({ ok, data }) => {
                if (!ok || !data.success) {
                  throw new Error(
                    data.message || "Não foi possível atualizar as tarefas.",
                  );
                }

                carregarDados(idColaborador);
                resolve();
              })
              .catch((error) => {
                console.error("Erro ao atualizar funções em andamento:", error);
                Swal.fire({
                  icon: "error",
                  title: "Erro ao atualizar tarefas",
                  text:
                    error.message ||
                    "Não foi possível salvar as alterações das tarefas em andamento.",
                }).then(() => reject(error));
              });
          };

          const paraReplanejar = result.value.filter(
            (item) => item.status === "continuar" && item.precisaNovoPrazo,
          );

          if (paraReplanejar.length === 0) {
            persistirAtualizacoes(result.value);
            return;
          }

          const prazoFields = paraReplanejar.flatMap((item) => [
            {
              name: `prazo_${item.idfuncao_imagem}`,
              type: "date",
              label: `${item.imagem_nome} · ${item.nome_funcao} · ${item.nomenclatura} · prazo atual ${formatarPrazoPrimeiroAcesso(item.prazo)}`,
              min: hojeIso,
              value: hojeIso,
              required: true,
            },
            {
              name: `motivo_${item.idfuncao_imagem}`,
              type: "text",
              placeholder: `Motivo da reestimativa para ${item.imagem_nome} (opcional)`,
            },
          ]);

          FlowAlert.form({
            title: "Atualize o novo prazo estimado",
            message: "Informe o novo prazo estimado para cada tarefa.",
            fields: prazoFields,
            confirmText: "Salvar e continuar",
            showCancel: false,
            dismissible: false,
            validate: (values) =>
              paraReplanejar.find(
                (item) => !values[`prazo_${item.idfuncao_imagem}`],
              )
                ? `Informe o novo prazo para ${paraReplanejar.find((item) => !values[`prazo_${item.idfuncao_imagem}`]).imagem_nome}.`
                : "",
          }).then((prazoResult) => {
            if (!prazoResult.isConfirmed) {
              resolve();
              return;
            }

            const atualizados = result.value.map((item) =>
              item.precisaNovoPrazo
                ? {
                    ...item,
                    prazo_novo:
                      prazoResult.value[`prazo_${item.idfuncao_imagem}`],
                    motivo: (
                      prazoResult.value[`motivo_${item.idfuncao_imagem}`] || ""
                    ).trim(),
                  }
                : item,
            );
            persistirAtualizacoes(atualizados);
          });
        });
      })
      .catch((err) => {
        console.error("Erro ao verificar funções em andamento:", err);
        reject();
      });
  });
}

// const MODO_TESTE = true;

// if (MODO_TESTE) {
//     checkFuncoesEmAndamento(idColaborador);
// } else {
checkDailyAccess()
  .then(() => checkRenderItems(idColaborador))
  .then(() => checkFuncoesSomentePrimeiroAcesso()) // ✅ só na 1ª vez do dia
  .then(() => {
    buscarTarefas();
    mostrarChangelogSeNecessario();
    try {
      fetchDailyPanel();
    } catch (e) {
      console.error(e);
    }
    // mostrarResumoInteligente();
  })
  .catch(() => console.log("Fluxo interrompido"));

// }

carregarDados(colaborador_id);

// Atualiza lista automaticamente quando uma função for inserida/atualizada ou upload enfileirado (via WebSocket)
window.addEventListener("improov:funcaoAtualizada", () => {
  carregarDados(colaborador_id);
});

// Alterações no Flow Block (incluindo resolução aguardando confirmação) precisam
// atualizar o resumo da Issue e a posição do card sem recarregar a página.
window.addEventListener("improov:flowBlockUpdated", () => {
  carregarDados(colaborador_id);
});

// carregarEventosEntrega();

const data = new Date();

// Pega o mês abreviado em pt-BR (ex: set, out, nov...)
let mes = data.toLocaleDateString("pt-BR", { month: "short" });
mes = mes.charAt(0).toUpperCase() + mes.slice(1).replace(".", ""); // Capitaliza e remove ponto

const dia = data.getDate();
const ano = data.getFullYear();

const formatted = `${mes} ${dia}, ${ano}`;

document.querySelector("#date span").textContent = formatted;

// Inicializa mini FullCalendar (visão semanal) e integra com o calendário full (modal)
(function initMiniCalendar() {
  const miniEl = document.getElementById("mini-calendar");
  if (!miniEl || typeof FullCalendar === "undefined") return;

  const miniCalendar = new FullCalendar.Calendar(miniEl, {
    initialView: "dayGridWeek",
    headerToolbar: false,
    height: 110,
    locale: "pt-br",
    displayEventTime: false,
    selectable: false,
    events: [],
    dateClick: function (info) {
      // abre modal do calendário expandido e vai para o dia
      document.getElementById("calendarFullModal").style.display = "flex";
      openFullCalendar();
      setTimeout(() => {
        if (fullCalendar) {
          fullCalendar.gotoDate(info.date);
          fullCalendar.changeView("dayGridMonth");
        }
      }, 250);
    },
    eventClick: function (info) {
      // prevent the native click from bubbling to the global window handler
      // which would immediately hide the modal we open on this click
      try {
        info.jsEvent?.stopPropagation();
      } catch (e) {
        /* ignore */
      }

      const ev = info.event;
      if (ev.id && ev.id.startsWith("t_")) {
        abrirSidebarTarefaCriada(ev.id.replace("t_", ""));
      } else if (ev.id && ev.id.startsWith("f_")) {
        abrirSidebar(
          ev.id.replace("f_", ""),
          ev.extendedProps?.imagem_id || "",
        );
      }
    },
  });

  miniCalendar.render();
  window.miniCalendar = miniCalendar;

  // Atualizador a ser chamado por carregarDados (passando o JSON já parseado)
  window.updateMiniCalendarWithData = function (data) {
    try {
      const evs = [];
      if (data && data.funcoes) {
        data.funcoes.forEach((f) => {
          const date = f.prazo || f.imagem_prazo;
          if (date) {
            evs.push({
              id: `f_${f.idfuncao_imagem}`,
              title: `${f.nome_funcao} — ${f.imagem_nome}`,
              start: date,
              allDay: true,
              extendedProps: {
                tipo: "funcao",
                status: f.status,
                imagem_id: f.imagem_id,
              },
            });
          }
        });
      }
      if (data && data.tarefas) {
        data.tarefas.forEach((t) => {
          if (t.prazo) {
            evs.push({
              id: `t_${t.id}`,
              title: t.titulo,
              start: t.prazo,
              allDay: true,
              extendedProps: { tipo: "tarefa", status: t.status },
            });
          }
        });
      }

      // keep latest mini events available globally so fullCalendar can reuse them
      window.miniCalendarEvents = evs;

      miniCalendar.removeAllEvents();
      if (evs.length) miniCalendar.addEventSource(evs);

      // if the full calendar modal is open, refresh its events to include these
      if (typeof fullCalendar !== "undefined" && fullCalendar) {
        try {
          fullCalendar.removeAllEvents();
          if (Array.isArray(events) && events.length)
            fullCalendar.addEventSource(events);
          if (
            Array.isArray(window.miniCalendarEvents) &&
            window.miniCalendarEvents.length
          )
            fullCalendar.addEventSource(window.miniCalendarEvents);
        } catch (err) {
          console.error(
            "Erro ao atualizar fullCalendar com eventos do mini:",
            err,
          );
        }
      }
    } catch (e) {
      console.error("updateMiniCalendarWithData error", e);
    }
  };

  // Fechar modal do calendário full
  document
    .getElementById("closeFullCalendar")
    ?.addEventListener("click", function () {
      document.getElementById("calendarFullModal").style.display = "none";
    });
})();

let events = [];

// function carregarEventosEntrega() {
//   fetch(`./Dashboard/Calendario/getEventosEntrega.php`)
//     .then((res) => res.json())
//     .then((data) => {
//       console.log("Eventos de entrega:", data);

//       events = data.map((evento) => {
//         delete evento.eventDate;

//         const colors = getEventColors(evento); // 👈 adiciona o título

//         return {
//           id: evento.id,
//           title: evento.descricao,
//           start: evento.start,
//           end: evento.end && evento.end !== evento.start ? evento.end : null,
//           allDay: evento.end ? true : false,
//           tipo_evento: evento.tipo_evento,
//           backgroundColor: colors.backgroundColor,
//           color: colors.color,
//         };
//       });
//       if (!fullCalendar) {
//         openFullCalendar();
//       } else {
//         fullCalendar.removeAllEvents();
//         fullCalendar.addEventSource(events);
//       }

//       if (
//         colaborador_id === 1 ||
//         colaborador_id === 9 ||
//         colaborador_id === 21
//       ) {
//         notificarEventosDaSemana(events);
//       }
//     });
// }
// // 👇 Função que retorna eventos desta semana
// function notificarEventosDaSemana(eventos) {
//   const hoje = new Date();
//   const inicioSemana = new Date(hoje);
//   inicioSemana.setDate(hoje.getDate() - hoje.getDay()); // domingo
//   const fimSemana = new Date(inicioSemana);
//   fimSemana.setDate(inicioSemana.getDate() + 6); // sábado

//   const eventosSemana = eventos.filter((evento) => {
//     const startDate = new Date(evento.start);
//     return startDate >= inicioSemana && startDate <= fimSemana;
//   });

//   if (eventosSemana.length > 0) {
//     const listaEventos = eventosSemana
//       .map(
//         (ev) =>
//           `<li><strong>${ev.title}</strong> em ${new Date(ev.start).toLocaleDateString()}</li>`,
//       )
//       .join("");

//     Swal.fire({
//       icon: "info",
//       title: "Eventos desta semana",
//       html: `<ul style="text-align: left; padding: 0 20px">${listaEventos}</ul>`,
//       confirmButtonText: "Entendi",
//     });
//   }
// }

// Função para definir as cores com base no tipo_evento
function getEventColors(event) {
  // Only differentiate colors when the event is a 'funcao' or 'tarefa'
  // prefer extendedProps.tipo, fall back to tipo or tipo_evento if present
  const tipo =
    event?.extendedProps?.tipo || event?.tipo || event?.tipo_evento || "";

  if (String(tipo).toLowerCase() === "funcao") {
    return { backgroundColor: "#ff9f89", color: "#000000" };
  }

  if (String(tipo).toLowerCase() === "tarefa") {
    return { backgroundColor: "#90ee90", color: "#000000" };
  }

  // default: no special color
  return { backgroundColor: "#d3d3d3", color: "#000000" };
}

let fullCalendar;

function openFullCalendar() {
  if (!fullCalendar) {
    fullCalendar = new FullCalendar.Calendar(
      document.getElementById("calendarFull"),
      {
        initialView: "dayGridMonth",
        editable: true,
        selectable: true,
        locale: "pt-br",
        displayEventTime: false,
        events: [], // we'll add event sources after render (delivery events + mini events)
        eventDidMount: function (info) {
          // Pass the real event object so getEventColors can read extendedProps.tipo
          try {
            const colors = getEventColors(info.event);
            if (colors && colors.backgroundColor)
              info.el.style.backgroundColor = colors.backgroundColor;
            if (colors && colors.color) info.el.style.color = colors.color;
            info.el.style.borderColor = colors.backgroundColor || "";
          } catch (e) {
            console.error("eventDidMount color error", e);
          }
        },
        datesSet: function (info) {
          const tituloOriginal = info.view.title;
          const partes = tituloOriginal.replace("de ", "").split(" ");
          const mes = partes[0];
          const ano = partes[1];
          const mesCapitalizado = mes.charAt(0).toUpperCase() + mes.slice(1);
          document.querySelector(
            "#calendarFull .fc-toolbar-title",
          ).textContent = `${mesCapitalizado} ${ano}`;
        },

        dateClick: function (info) {
          const clickedDate = new Date(info.date);
          const formattedDate = clickedDate.toISOString().split("T")[0];

          // document.getElementById('eventId').value = '';
          // document.getElementById('eventTitle').value = '';
          // document.getElementById('eventDate').value = formattedDate;
          // document.getElementById('eventModal').style.display = 'flex';
        },

        eventClick: function (info) {
          // prevent the native click from bubbling to the global window handler
          // which would immediately hide the modal we open on this click
          try {
            info.jsEvent?.stopPropagation();
          } catch (e) {
            /* ignore */
          }

          // Show a simple detail modal on event click (Nome da função, Nome da imagem, Status, Prazo)
          try {
            showEventDetails(info.event, info.el);
          } catch (e) {
            console.error("Erro ao mostrar detalhes do evento:", e);
          }
        },

        eventDrop: function (info) {
          const event = info.event;
          updateEvent(event);
        },
      },
    );

    fullCalendar.render();

    // add both delivery events and mini-calendar events (if any)
    try {
      if (Array.isArray(events) && events.length)
        fullCalendar.addEventSource(events);
      if (
        Array.isArray(window.miniCalendarEvents) &&
        window.miniCalendarEvents.length
      )
        fullCalendar.addEventSource(window.miniCalendarEvents);
    } catch (err) {
      console.error("Erro ao adicionar fontes de evento ao fullCalendar:", err);
    }
  } else {
    // refresh event lists so both delivery events and mini events are present
    try {
      fullCalendar.removeAllEvents();
      if (Array.isArray(events) && events.length)
        fullCalendar.addEventSource(events);
      if (
        Array.isArray(window.miniCalendarEvents) &&
        window.miniCalendarEvents.length
      )
        fullCalendar.addEventSource(window.miniCalendarEvents);
    } catch (err) {
      console.error(
        "Erro ao atualizar eventos do fullCalendar existente:",
        err,
      );
      fullCalendar.refetchEvents();
    }
  }
}

function closeEventModal() {
  document.getElementById("eventModal").style.display = "none";
  carregarEventosEntrega();
}

function showToast(message, type = "success") {
  let backgroundColor;

  switch (type) {
    case "create":
      backgroundColor = "linear-gradient(to right, #00b09b, #96c93d)"; // verde limão
      break;
    case "update":
      backgroundColor = "linear-gradient(to right, #2193b0, #6dd5ed)"; // azul claro
      break;
    case "delete":
      backgroundColor = "linear-gradient(to right, #ff416c, #ff4b2b)"; // vermelho/rosa
      break;
    case "error":
      backgroundColor = "linear-gradient(to right, #e53935, #e35d5b)"; // vermelho
      break;
    default:
      backgroundColor = "linear-gradient(to right, #00b09b, #96c93d)"; // sucesso padrão
  }

  Toastify({
    text: message,
    duration: 3000,
    gravity: "top",
    position: "right",
    backgroundColor: backgroundColor,
    style: {
      borderRadius: "var(--radius-sm)",
      fontFamily: '"Inter", sans-serif',
      fontSize: "13px",
      fontWeight: "500",
    },
  }).showToast();
}

// document.getElementById('eventForm').addEventListener('submit', function (e) {
//     e.preventDefault();
//     const id = document.getElementById('eventId').value;
//     const title = document.getElementById('eventTitle').value;
//     const start = document.getElementById('eventDate').value;
//     const type = document.getElementById('eventType').value;
//     const obraId = document.getElementById('obra_calendar').value;

//     if (id) {
//         fetch('./Dashboard/Calendario/eventoController.php', {
//             method: 'PUT',
//             headers: { 'Content-Type': 'application/json' },
//             body: JSON.stringify({ id, title, start, type })
//         })
//             .then(res => res.json())
//             .then(res => {
//                 if (res.error) throw new Error(res.message);
//                 closeEventModal(); // ✅ fecha o modal após excluir
//                 showToast(res.message, 'update'); // para PUT
//             })
//             .catch(err => showToast(err.message, 'error'));
//     } else {
//         fetch('./Dashboard/Calendario/eventoController.php', {
//             method: 'POST',
//             headers: { 'Content-Type': 'application/json' },
//             body: JSON.stringify({ title, start, type, obra_id: obraId })
//         })
//             .then(res => res.json())
//             .then(res => {
//                 if (res.error) throw new Error(res.message);
//                 closeEventModal(); // ✅ fecha o modal após excluir
//                 showToast(res.message, 'create'); // para POST
//             })
//             .catch(err => showToast(err.message, 'error'));
//     }
// });

function deleteEvent() {
  const id = document.getElementById("eventId").value;
  if (!id) return;

  fetch("./Dashboard/Calendario/eventoController.php", {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id }),
  })
    .then((res) => res.json())
    .then((res) => {
      if (res.error) throw new Error(res.message);
      closeEventModal(); // ✅ fecha o modal após excluir

      showToast(res.message, "delete");
    })
    .catch((err) => showToast(err.message, "error"));
}

// Show a simple read-only detail view for a clicked event inside #eventModal
function showEventDetails(ev, el) {
  const modal = document.getElementById("eventModal");
  const detail = document.getElementById("eventDetail");
  const form = document.getElementById("eventForm");

  if (form) form.style.display = "none";
  if (detail) detail.style.display = "flex";

  const nomeFuncaoEl = document.getElementById("detailNomeFuncao");
  const nomeImagemEl = document.getElementById("detailNomeImagem");
  const statusEl = document.getElementById("detailStatus");
  const prazoEl = document.getElementById("detailPrazo");

  let nomeFuncao = "-";
  let nomeImagem = "-";
  let status =
    ev.extendedProps?.status ||
    ev.extendedProps?.tipo ||
    ev.tipo_evento ||
    ev.extendedProps?.tipo_evento ||
    "-";
  let prazo = ev.start
    ? new Date(ev.start).toISOString().split("T")[0]
    : ev.startStr || "-";

  if (ev.id && ev.id.startsWith("f_")) {
    if (ev.title && ev.title.includes("—")) {
      const parts = ev.title.split("—").map((s) => s.trim());
      nomeFuncao = parts[0] || "-";
      nomeImagem = parts[1] || "-";
    } else {
      nomeFuncao = ev.title || "-";
      nomeImagem = ev.extendedProps?.imagem_id
        ? String(ev.extendedProps.imagem_id)
        : "-";
    }
  } else if (ev.id && ev.id.startsWith("t_")) {
    nomeFuncao = ev.title || "-";
    nomeImagem = "-";
  } else {
    nomeFuncao = ev.title || "-";
    nomeImagem = ev.extendedProps?.obra_nome || "-";
  }

  nomeFuncaoEl.textContent = nomeFuncao;
  nomeImagemEl.textContent = nomeImagem;
  statusEl.textContent = status;
  prazoEl.textContent = prazo;

  // === posição dinâmica ===
  const rect = el.getBoundingClientRect();
  const offsetX = 10; // espaço entre evento e modal
  const offsetY = 0;

  // Ajusta posição (para ficar à direita do evento)
  modal.style.top = `${window.scrollY + rect.top + offsetY}px`;
  modal.style.left = `${window.scrollX + rect.right + offsetX}px`;

  modal.style.display = "block";
  modal.classList.add("show");

  // Fecha ao clicar no botão
  document.getElementById("closeEventDetail")?.addEventListener(
    "click",
    () => {
      modal.style.display = "none";
    },
    { once: true },
  );
}

const eventModal = document.getElementById("eventModal");

// Safe global handler: only attach if the modal exists and protect against missing children
if (eventModal) {
  ["click", "touchstart", "keydown"].forEach((eventType) => {
    window.addEventListener(eventType, function (event) {
      try {
        // If modal is not visible, ignore
        if (
          !eventModal.style ||
          !eventModal.style.display ||
          eventModal.style.display === "none"
        )
          return;

        const eventosDiv = eventModal.querySelector(".eventos");

        // Close on click/touch when clicking on overlay background (the modal element itself)
        // or when clicking outside the inner '.eventos' container (if it exists)
        if (eventType === "click" || eventType === "touchstart") {
          if (event.target === eventModal) {
            eventModal.style.display = "none";
            return;
          }

          if (eventosDiv && !eventosDiv.contains(event.target)) {
            eventModal.style.display = "none";
            return;
          }
        }

        // Close on Escape key
        if (eventType === "keydown" && event.key === "Escape") {
          eventModal.style.display = "none";
        }
      } catch (e) {
        console.error("modal global handler error", e);
      }
    });
  });
}

function updateEvent(event) {
  fetch("./Dashboard/Calendario/eventoController.php", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      id: event.id,
      title: event.title,
      start: event.start.toISOString().substring(0, 10),
      type: event.extendedProps?.tipo_evento, // 👈 forma segura de acessar
    }),
  })
    .then((res) => res.json())
    .then((res) => {
      if (res.error) throw new Error(res.message);
      showToast(res.message);
    })
    .catch((err) => showToast(err.message, false));
}

const statusMap = {
  "Não iniciado": "to-do",
  "Em andamento": "in-progress",
  "Em aprovação": "in-review",
  "Aguardando Direção": "aguardando-direcao",
  Ajuste: "ajuste",
  Finalizado: "done",
  HOLD: "hold",
  Aprovado: "aprovado",
  "Aprovado com ajustes": "aprovado",
};

// ===== Calendar: map event status to colors defined in CSS (styleCard.css) =====
function resolveEventStatusCode(event) {
  // Try common property names that might carry status code/value
  if (!event) return null;
  const candidates = [
    event.status_code,
    event.statusId,
    event.status_id,
    event.status,
    event.tipo_evento,
    event.tipo || event.type,
    event.className,
  ];
  for (const c of candidates) {
    if (!c) continue;
    const s = String(c).trim();
    // If already a short code like P00, R01, EF, return it
    const m = s.match(/^(P\d{2}|R\d{2}|EF|UNKNOWN|P00|R00|R01|R02|R03)$/i);
    if (m) return m[0].toUpperCase();
    // Try to find codes inside the string
    const m2 = s.match(/(P\d{2}|R\d{2}|EF)/i);
    if (m2) return m2[0].toUpperCase();
  }
  return null;
}

function getCssColorForStatusCode(code) {
  if (!code) return null;
  const varName = `--status-${code}`;
  try {
    const css = getComputedStyle(document.documentElement).getPropertyValue(
      varName,
    );
    if (css && css.trim()) return css.trim();
  } catch (e) {
    // ignore
  }
  // fallback to default
  try {
    const def = getComputedStyle(document.documentElement).getPropertyValue(
      "--status-default",
    );
    return def && def.trim() ? def.trim() : null;
  } catch (e) {
    return null;
  }
}

function applyColorsToEvents(arr) {
  if (!Array.isArray(arr)) return;
  for (const ev of arr) {
    const code =
      resolveEventStatusCode(ev) || ev.status_code || ev.status || ev.status_id;
    const color = getCssColorForStatusCode(code);
    if (color) {
      ev.backgroundColor = color;
      ev.borderColor = color;
      // pick appropriate text color (light text on dark backgrounds)
      ev.textColor = "#ffffff";
    }
  }
}

// Atualiza contagem de tarefas
function atualizarTaskCount() {
  const boxes = document.querySelectorAll(".kanban-box");
  boxes.forEach((box) => {
    const content = box.querySelector(".content");
    if (!content) return;

    const cards = Array.from(content.querySelectorAll(".kanban-card")).filter(
      (n) => {
        const style = window.getComputedStyle(n);
        // O Kanban pode estar temporariamente oculto pela aba Visão Geral;
        // isso não torna os cards transitórios vazios.
        return style.display !== "none";
      },
    );

    let count = cards.length;
    if (box.id === "pendencias-flowreview" && box.dataset.totalPendencias) {
      count = Number(box.dataset.totalPendencias || 0);
    }
    const badge = box.querySelector(".task-count");
    if (badge) {
      badge.classList.remove("task-count--loading");
      badge.classList.remove("task-count--refreshing");
      const buscaKanbanAtiva = obterBuscaKanban().length >= 2;
      const filtrosKanbanAtivos = filtrosKanbanEstaoAtivos();
      const totalFinalizadosKanban = Number(
        kanbanPayloadAtual?.kanban_meta?.finalizados_total || 0,
      );
      const finalizadosResumidos =
        box.id === "done" &&
        !buscaKanbanAtiva &&
        !filtrosKanbanAtivos &&
        totalFinalizadosKanban > KANBAN_FINALIZADOS_INICIAIS &&
        count >= KANBAN_FINALIZADOS_INICIAIS;
      badge.textContent = finalizadosResumidos
        ? `${count} - ${totalFinalizadosKanban}`
        : count;
      if (finalizadosResumidos) {
        badge.setAttribute(
          "aria-label",
          `${totalFinalizadosKanban} tarefas finalizadas; ${count} exibidas`,
        );
      } else {
        badge.removeAttribute("aria-label");
      }
    }

    // Esconder colunas vazias (ajuste, aprovado, aprovado-ajustes)
    if (
      ["ajuste", "aprovado", "aprovado-ajustes", "aguardando-direcao"].includes(
        box.id,
      )
    ) {
      box.style.display = count === 0 ? "none" : "";
    }
  });

  recalcularDensidadeKanban();
}

const KANBAN_DENSITY = {
  comfortable: { pendencias: 280, operational: 132 },
  compact: { pendencias: 240, operational: 108 },
};

function kanbanSpacingForMode(mode) {
  const viewport = window.innerWidth || 0;
  if (mode === "compact") {
    return {
      padding: Math.min(8, Math.max(4, viewport * 0.005)),
      gap: Math.min(4, Math.max(3, viewport * 0.003)),
    };
  }

  return {
    padding: Math.min(16, Math.max(8, viewport * 0.01)),
    gap: Math.min(8, Math.max(4, viewport * 0.0045)),
  };
}

function kanbanFitsMode(boardWidth, operationalColumns, mode) {
  const density = KANBAN_DENSITY[mode];
  const spacing = kanbanSpacingForMode(mode);
  const required =
    density.pendencias +
    operationalColumns * density.operational +
    operationalColumns * spacing.gap +
    2 * spacing.padding;

  return boardWidth >= required;
}

function recalcularDensidadeKanban() {
  const board = document.getElementById("kanban-section");
  if (!board) return;

  const operationalColumns = Array.from(
    board.querySelectorAll(".kanban-box:not(.kanban-box-pendencias)"),
  ).filter((column) => window.getComputedStyle(column).display !== "none");
  const count = Math.max(1, operationalColumns.length);
  board.style.setProperty("--visible-operational-columns", String(count));

  // A largura só é confiável quando o Kanban está visível. Enquanto outra aba
  // estiver aberta, preservamos o último modo calculado.
  if (board.offsetParent === null || board.clientWidth === 0) return;

  const width = board.clientWidth;
  const mode = kanbanFitsMode(width, count, "comfortable")
    ? "comfortable"
    : kanbanFitsMode(width, count, "compact")
      ? "compact"
      : "insufficient";

  board.classList.remove(
    "kanban--comfortable",
    "kanban--compact",
    "kanban--capacity-insufficient",
  );
  if (mode === "insufficient") {
    // Mantém os pisos do compacto para diagnóstico; não ativa fallback,
    // não esconde colunas e não reduz larguras abaixo do mínimo aprovado.
    board.classList.add("kanban--compact", "kanban--capacity-insufficient");
  } else {
    board.classList.add(`kanban--${mode}`);
  }
  board.dataset.kanbanDensity = mode;
  board.dataset.visibleOperationalColumns = String(count);
}

let kanbanDensityFrame = null;
let kanbanDensityTimer = null;
function agendarRecalculoDensidadeKanban() {
  if (kanbanDensityFrame) cancelAnimationFrame(kanbanDensityFrame);
  if (kanbanDensityTimer) clearTimeout(kanbanDensityTimer);
  kanbanDensityFrame = requestAnimationFrame(() => {
    kanbanDensityFrame = null;
    recalcularDensidadeKanban();
  });
  // Alguns navegadores atualizam a largura do container após o primeiro frame
  // de um redimensionamento. Uma segunda leitura curta evita manter o modo
  // anterior durante essa transição.
  kanbanDensityTimer = window.setTimeout(() => {
    kanbanDensityTimer = null;
    recalcularDensidadeKanban();
  }, 120);
}

window.addEventListener("resize", agendarRecalculoDensidadeKanban);
if (window.visualViewport) {
  window.visualViewport.addEventListener(
    "resize",
    agendarRecalculoDensidadeKanban,
  );
}
const kanbanBoardForDensity = document.getElementById("kanban-section");
if (kanbanBoardForDensity && typeof ResizeObserver !== "undefined") {
  new ResizeObserver(agendarRecalculoDensidadeKanban).observe(
    kanbanBoardForDensity,
  );
}

// Task Panel overlay
document.addEventListener("DOMContentLoaded", () => {
  const params = new URLSearchParams(location.search);
  if (params.get("embed_task") !== "1") return;
  const taskId = Number(params.get("focus_task")),
    imageId = Number(params.get("imagem_id"));
  if (
    !Number.isSafeInteger(taskId) ||
    taskId <= 0 ||
    !Number.isSafeInteger(imageId) ||
    imageId <= 0
  )
    return;
  openMindmapModal();
  abrirSidebar(taskId, imageId)
    .catch(() => {})
    .finally(() => {
      window.parent.postMessage({ type: "flow-task-ready" }, location.origin);
    });
});
const mindmapModal = document.getElementById("taskPanelOverlay");
const mindmapContent = document.getElementById("task-panel-content");

function openMindmapModal() {
  if (!mindmapModal) return;
  mindmapModal.classList.remove("tp-overlay-exit");
  mindmapModal.style.display = "flex";
  requestAnimationFrame(() => mindmapModal.classList.add("tp-overlay-enter"));
}

function resetMindmapModal() {
  if (!mindmapContent) return;
  mindmapContent.innerHTML = "";
}

function closeMindmapModal() {
  if (new URLSearchParams(location.search).get("embed_task") === "1") {
    window.parent.postMessage({ type: "flow-task-close" }, location.origin);
    return;
  }
  if (!mindmapModal) return;
  mindmapModal.classList.remove("tp-overlay-enter");
  mindmapModal.classList.add("tp-overlay-exit");
  const onAnimEnd = (e) => {
    if (e.animationName && e.animationName.includes("tpOverlayOut")) {
      mindmapModal.style.display = "none";
      mindmapModal.classList.remove("tp-overlay-exit");
      mindmapModal.removeEventListener("animationend", onAnimEnd);
      resetMindmapModal();
    }
  };
  mindmapModal.addEventListener("animationend", onAnimEnd);
}

// =====================
// PDF Viewer Modal (in-page)
// =====================
// Backward compatible:
// - openPdfViewerModal(idarquivo, titulo)
// - openPdfViewerModal({ rawUrl, downloadUrl, titulo })
function openPdfViewerModal(idarquivoOrOptions, titulo = "PDF") {
  const baseViewerUrl =
    "https://improov.com.br/flow/ImproovWeb/FlowDrive/visualizar_pdf.php";

  let rawUrl = "";
  let downloadUrl = "";
  let headerTitle = String(titulo || "PDF");

  if (idarquivoOrOptions && typeof idarquivoOrOptions === "object") {
    rawUrl = String(idarquivoOrOptions.rawUrl || "");
    downloadUrl = String(idarquivoOrOptions.downloadUrl || "");
    if (idarquivoOrOptions.titulo)
      headerTitle = String(idarquivoOrOptions.titulo);
  } else {
    const idarquivo = idarquivoOrOptions;
    if (!idarquivo) return;
    rawUrl = `${baseViewerUrl}?idarquivo=${encodeURIComponent(String(idarquivo))}&raw=1`;
    downloadUrl = `${baseViewerUrl}?idarquivo=${encodeURIComponent(String(idarquivo))}&raw=1&download=1`;
  }

  if (!rawUrl) return;

  let modal = document.getElementById("pdfViewerModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "pdfViewerModal";
    modal.className = "modal";
    modal.style.display = "none";
    modal.innerHTML = `
            <div class="modal-content pdf-modal-content">
                <div class="pdf-modal-header">
                    <div class="pdf-modal-title"></div>
                    <div class="pdf-modal-actions">
                        <a class="pdf-modal-btn secondary" data-action="download" href="#">Baixar</a>
                        <a class="pdf-modal-btn" data-action="newtab" href="#" target="_blank" rel="noopener">Abrir em nova aba</a>
                        <button type="button" class="pdf-modal-close" aria-label="Fechar">×</button>
                    </div>
                </div>
                <div class="pdf-modal-body">
                    <iframe class="pdf-modal-iframe" title="PDF" loading="lazy"></iframe>
                </div>
            </div>
        `;
    document.body.appendChild(modal);

    // Close handlers
    modal.addEventListener("click", (e) => {
      if (e.target === modal) closePdfViewerModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closePdfViewerModal();
    });

    modal
      .querySelector(".pdf-modal-close")
      ?.addEventListener("click", closePdfViewerModal);
  }

  const safeTitle = headerTitle;
  const titleEl = modal.querySelector(".pdf-modal-title");
  if (titleEl) titleEl.textContent = safeTitle;

  const iframe = modal.querySelector(".pdf-modal-iframe");
  if (iframe) iframe.src = rawUrl;

  const btnNewTab = modal.querySelector('[data-action="newtab"]');
  if (btnNewTab) btnNewTab.href = rawUrl;

  const btnDownload = modal.querySelector('[data-action="download"]');
  if (btnDownload) {
    btnDownload.href = downloadUrl || rawUrl;
    btnDownload.onclick = (e) => {
      // allow navigation for download but don't bubble to modal close
      e.stopPropagation();
    };
  }

  modal.style.display = "flex";
}

function closePdfViewerModal() {
  const modal = document.getElementById("pdfViewerModal");
  if (!modal) return;
  const iframe = modal.querySelector(".pdf-modal-iframe");
  if (iframe) iframe.src = "about:blank";
  modal.style.display = "none";
}

function abrirSidebarTarefaCriada(idTarefa) {
  fetch(`PaginaPrincipal/getInfosTarefaCriada.php?idtarefa=${idTarefa}`)
    .then((res) => res.json())
    .then((data) => {
      resetMindmapModal();

      // Acessa o primeiro item do array dentro de "tarefa"
      const t = data.tarefa && data.tarefa[0] ? data.tarefa[0] : {};

      const card = document.createElement("div");
      card.className = "mindmap-card mindmap-center simple";
      card.innerHTML = `
                <div class="mindmap-center-title">Detalhes da tarefa</div>
                <div class="mindmap-main">${t.titulo || "-"}</div>
                <div class="mindmap-meta">
                    <div><strong>Descrição:</strong> ${t.descricao || "-"}</div>
                    <div><strong>Prazo:</strong> ${t.prazo || "-"}</div>
                    <div><strong>Status:</strong> ${t.status || "-"}</div>
                    <div><strong>Prioridade:</strong> ${t.prioridade || "-"}</div>
                    <div><strong>Data de Criação:</strong> ${t.data_criacao || "-"}</div>
                </div>
            `;

      if (mindmapContent) {
        mindmapContent.innerHTML = "";
        mindmapContent.appendChild(card);
      }
      openMindmapModal();
    });
}

function abrirSidebar(
  idFuncao,
  idImagem,
  nomeObra = "",
  isAnimacao = false,
  options = {},
) {
  return fetch(
    `PaginaPrincipal/getInfosCard.php?idfuncao=${idFuncao}&imagem_id=${idImagem}&is_animacao=${isAnimacao ? 1 : 0}`,
  )
    .then((res) => {
      if (!res.ok) throw new Error("Network response was not ok");
      return res.json();
    })
    .then((data) => {
      resetMindmapModal();
      openMindmapModal();

      const funcao = data.funcoes && data.funcoes[0] ? data.funcoes[0] : {};
      const planejamento = data.planejamento || {};
      const prazoNecessario = planejamento.prazo_necessario || null;
      const planejamentoDisponivel =
        planejamento.planejamento_disponivel === true ||
        Number(planejamento.planejamento_disponivel || 0) === 1;
      const previsaoExibida =
        planejamento.previsao_colaborador ||
        (!planejamentoDisponivel ? funcao.prazo || null : null);
      const statusTemporal = planejamento.status_temporal || {};

      function getFuncaoStatusColor(status) {
        const s = String(status || "").toLowerCase();
        switch (s) {
          case "em aprovação":
          case "em aprovacao":
            return "#4a90e2";
          case "finalizado":
          case "aprovado":
            return "#28a745";
          case "aprovado com ajustes":
            return "#5e07ffff";
          case "não iniciado":
          case "nao iniciado":
            return "#6c757d";
          case "em andamento":
            return "#ff9800";
          case "ajuste":
          case "hold":
            return "#dc3545";
          default:
            return "#777";
        }
      }

      function getImagemStatusColor(status) {
        const s = String(status || "").toLowerCase();
        switch (s) {
          case "p00":
            return "#c2ff1cff";
          case "r00":
            return "#1cf4ff";
          case "r01":
            return "#ff9800";
          case "r02":
            return "#ff3c00";
          case "r03":
          case "r04":
          case "r05":
            return "#dc3545";
          case "ef":
            return "#0dff00";
          default:
            return "#777";
        }
      }

      // ===== Task Panel =====
      const nomeObraFinal = (funcao && funcao.nomenclatura) || nomeObra || "";
      const isAnimacaoCard =
        String(funcao.is_animacao || "0") === "1" ||
        String(funcao.is_animacao || "").toLowerCase() === "true";

      // Separate angulo_definido from other files
      const isAnguloDefinido = (it) => {
        const raw = `${it?.caminho || ""} ${it?.nome_interno || ""} ${it?.nome_arquivo || ""}`;
        return /angulo_definido/i.test(raw);
      };

      const arquivosImagemAll = Array.isArray(data.arquivos_imagem)
        ? data.arquivos_imagem
        : [];
      const arquivosTipoAll = Array.isArray(data.arquivos_tipo)
        ? data.arquivos_tipo
        : [];
      const anguloItems = [...arquivosImagemAll, ...arquivosTipoAll].filter(
        isAnguloDefinido,
      );
      const arquivosImagem = arquivosImagemAll.filter(
        (it) => !isAnguloDefinido(it),
      );
      const arquivosTipo = arquivosTipoAll.filter(
        (it) => !isAnguloDefinido(it),
      );

      // Preview image URL (first angulo_definido)
      let previewUrl = null;
      for (const it of anguloItems) {
        if (it.caminho) {
          try {
            previewUrl = sftpToPublicUrl(it.caminho);
          } catch (e) {}
          if (previewUrl) break;
        }
      }

      // Status badge class helper
      function getStatusBadgeClass(status) {
        return getUnifiedStatusClass(status, "etapa");
      }

      const mainTitle = isAnimacaoCard
        ? funcao.nome_animacao || "Animação"
        : funcao.imagem_nome || "-";

      const revisionName =
        data.status_imagem && data.status_imagem.nome_status
          ? data.status_imagem.nome_status
          : "";

      const lastLog =
        Array.isArray(data.log_alteracoes) && data.log_alteracoes.length > 0
          ? data.log_alteracoes[0]
          : null;
      const ultimaAtualizacao = lastLog
        ? formatarDataComentario(lastLog.data)
        : "-";

      // ── Build panel ──
      const panel = document.createElement("div");
      panel.className = "task-panel";

      // ─ Header ─
      const tpHeader = document.createElement("div");
      tpHeader.className = "tp-header";
      tpHeader.innerHTML = `
        <button class="tp-back-btn" id="tp-close-btn">
          <i class="fa-solid fa-arrow-left"></i> Voltar para tarefas
        </button>
        <div class="tp-header-main">
          <div class="tp-title-block">
            <div class="tp-title-row">
              <h2 class="tp-title">${mainTitle}</h2>
              ${revisionName ? `<span class="tp-status-badge ${getUnifiedStatusClass(revisionName)}">${revisionName}</span>` : ""}
            </div>
            <div class="tp-meta-row">
              <div class="tp-meta-item">
                <strong>Função</strong>
                <span class="funcao-badge funcao-id-${funcao.funcao_id}">${funcao.nome_funcao || "-"}</span>
              </div>
              <div class="tp-meta-sep"></div>
              <div class="tp-meta-item">
                <strong>Status</strong>
                <span class="tp-status-badge status-badge ${getStatusBadgeClass(funcao.status)}">${funcao.status || "-"}</span>
              </div>
              <div class="tp-meta-sep"></div>
              <div class="tp-meta-item">
                <strong>Prazo necessário</strong>
                <span>${formatarDataPlanejamento(prazoNecessario)}</span>
              </div>
            </div>
          </div>
          <div class="tp-actions">
            <button class="tp-btn-edit" id="tp-btn-edit">
              <i class="fa-solid fa-pen"></i> Editar tarefa
            </button>
            <button class="tp-btn-menu" title="Mais ações">⋯</button>
          </div>
        </div>
      `;
      // ─ Body ─
      const tpBody = document.createElement("div");
      tpBody.className = "tp-body";
      panel.appendChild(tpBody);

      // ─ Header (inside body, spans full width) ─
      tpBody.appendChild(tpHeader);

      // ─── Main Column ───
      const tpMain = document.createElement("div");
      tpMain.className = "tp-main";
      tpBody.appendChild(tpMain);

      const compromisso = document.createElement("section");
      compromisso.className = `tp-card tp-commitment-card is-${String(statusTemporal.codigo || "sem_prazo").toLowerCase()}`;
      const timelineItens = Array.isArray(planejamento.timeline)
        ? planejamento.timeline
        : [];
      const formatarDesvio = (desvio) => {
        if (desvio === null || desvio === undefined) return "";
        if (Number(desvio) === 0) return "0d";
        return Number(desvio) > 0 ? `+${desvio}d` : `${desvio}d`;
      };
      compromisso.innerHTML = `
        <div class="tp-commitment-header">
          <div><span class="tp-section-label"><i class="ri-calendar-check-line"></i> Compromisso da etapa</span><p>Seus prazos e o contexto do processo para esta etapa.</p></div>
          <strong class="tp-commitment-status"><i class="ri-time-line"></i> ${escapeKanbanText(statusTemporal.rotulo || "Prazo não definido")}</strong>
        </div>
        <div class="tp-commitment-grid">
          <div><span>Função atual</span><strong>${escapeKanbanText(planejamento.etapa_nome || funcao.nome_funcao || "Não definida")}</strong><small>Você está nesta etapa</small></div>
          <div><span>Janela da etapa</span><strong>${planejamento.janela_inicio && planejamento.janela_fim ? `${formatarData(planejamento.janela_inicio)} → ${formatarData(planejamento.janela_fim)}` : "Não definida"}</strong><small>${planejamento.plano_versao ? `Plano vigente v${planejamento.plano_versao}` : "Sem plano vigente"}</small></div>
          <div><span>Prazo necessário</span><strong class="tp-commitment-deadline">${formatarDataPlanejamento(prazoNecessario)}</strong><small>Definido pelo planejamento</small></div>
          <div><span>Sua previsão</span><strong class="tp-commitment-prediction">${previsaoExibida ? formatarData(String(previsaoExibida).slice(0, 10)) : "Não informada"}</strong><small>${planejamento.diferenca_previsao_dias_uteis > 0 ? `+${planejamento.diferenca_previsao_dias_uteis} dias úteis` : !planejamentoDisponivel && previsaoExibida ? "Prazo definido na função" : ""}</small></div>
        </div>
        ${
          timelineItens.length
            ? `<div class="tp-process-timeline is-animated">${timelineItens
                .map((etapa) => {
                  const concluida = etapa.estado === "CONCLUIDA";
                  const prazoEtapa = etapa.prazo
                    ? `Prazo: ${formatarData(etapa.prazo)}`
                    : "Prazo não definido";
                  const legenda = concluida
                    ? formatarDesvio(etapa.desvio)
                    : prazoEtapa;
                  const estado =
                    etapa.estado === "ATUAL"
                      ? "Você está aqui"
                      : concluida
                        ? "Concluída"
                        : etapa.estado === "BLOQUEADA"
                          ? "Bloqueada"
                          : "Próxima etapa";
                  return `<div class="tp-process-stage is-${String(etapa.estado || "proxima").toLowerCase()}"><i class="${concluida ? "ri-checkbox-circle-fill" : etapa.estado === "ATUAL" ? "ri-user-location-fill" : etapa.estado === "BLOQUEADA" ? "ri-pause-circle-line" : "ri-circle-line"}"></i><strong>${escapeKanbanText(etapa.nome || etapa.codigo)}</strong><span>${estado}</span><small>${legenda}</small></div>`;
                })
                .join("")}</div>`
            : ""
        }
        <div class="tp-commitment-message"><i class="ri-information-line"></i><span>${escapeKanbanText(planejamento.mensagem_contexto || "O planejamento ainda não definiu o contexto desta tarefa.")}</span></div>
      `;
      tpMain.appendChild(compromisso);

      // Em telas compactas, mantém a etapa atual visível sem deslocar a página.
      const processTimeline = compromisso.querySelector(".tp-process-timeline");
      const currentProcessStage = processTimeline?.querySelector(
        ".tp-process-stage.is-atual",
      );
      if (processTimeline && currentProcessStage) {
        requestAnimationFrame(() => {
          if (window.matchMedia("(max-width: 1279px)").matches) {
            const targetLeft =
              currentProcessStage.offsetLeft -
              (processTimeline.clientWidth - currentProcessStage.offsetWidth) /
                2;
            processTimeline.scrollLeft = Math.max(0, targetLeft);
          }
        });
      }

      // ─ Resumo da tarefa ─
      const summaryCard = document.createElement("div");
      summaryCard.className = "tp-card tp-summary-card";
      summaryCard.innerHTML = `
        <div class="tp-summary-text">
          <h4>Resumo da tarefa</h4>
          <p>${funcao.observacao || "Sem descrição disponível para esta tarefa."}</p>
          ${
            isAnimacaoCard
              ? `
            <div style="margin-top:12px;display:flex;flex-direction:column;gap:4px;">
              <div style="font-size:12px;color:#7d90aa;"><strong style="color:#aab5c8">Imagem:</strong> ${funcao.imagem_nome || "-"}</div>
              <div style="font-size:12px;color:#7d90aa;"><strong style="color:#aab5c8">Tipo:</strong> ${funcao.tipo_animacao || "-"}</div>
              <div style="font-size:12px;color:#7d90aa;"><strong style="color:#aab5c8">Duração:</strong> ${funcao.duracao || "-"}</div>
            </div>
          `
              : ""
          }
        </div>
        <div class="tp-preview-wrap" id="tp-preview-wrap">
          ${
            previewUrl
              ? `
            <img src="${encodeURI(previewUrl)}" alt="Preview" loading="lazy" />
            <div class="tp-preview-expand"><i class="fa-solid fa-expand"></i></div>
          `
              : `
            <div class="tp-preview-placeholder">
              <i class="fa-regular fa-image"></i>
              <span>Sem preview</span>
            </div>
          `
          }
        </div>
      `;
      const requisitosAvaliacao = data.requisitos || {};
      const requisitosDetalhe = Array.isArray(
        requisitosAvaliacao.requisitos_avaliados,
      )
        ? requisitosAvaliacao.requisitos_avaliados
        : [];
      const requisitosPendentes = requisitosDetalhe.filter(
        (requisito) => String(requisito.estado || "") === "NAO_ATENDIDO",
      );
      const aguardandoInicio = ["não iniciado", "nao iniciado", "ajuste"].includes(String(funcao.status || "").toLowerCase());
      if (
        requisitosAvaliacao.aplicavel &&
        (aguardandoInicio || requisitosDetalhe.some((item) => item.excecao?.liberacao))
      ) {
        const requisitosCard = document.createElement("section");
        requisitosCard.id = "tp-dependencies-section";
        requisitosCard.className = `tp-card tp-requirements-card ${
          requisitosPendentes.length ? "is-blocked" : "is-ready"
        }`;
        requisitosCard.innerHTML = `
          <div class="tp-requirements-header">
            <div>
              <span class="tp-section-label">Estado da tarefa</span>
              <h3><i class="${requisitosPendentes.length ? "ri-error-warning-line" : "ri-checkbox-circle-line"}"></i> ${aguardandoInicio ? (requisitosPendentes.length ? "Não pode iniciar" : "Pronta para iniciar") : "Requisitos da tarefa"}</h3>
              <p>${requisitosPendentes.length ? "Existem requisitos que ainda precisam ser resolvidos." : "Os requisitos estão atendidos ou liberados por exceção."}</p>
            </div>
            <strong>${requisitosPendentes.length}</span></strong>
          </div>
          <div class="tp-requirements-list">
            ${requisitosDetalhe
              .map((requisito, index) => {
                const estado = String(requisito.estado || "NAO_APLICAVEL");
                const icon =
                  estado === "ATENDIDO"
                    ? "ri-checkbox-circle-line"
                    : estado === "NAO_ATENDIDO"
                      ? "ri-error-warning-line"
                      : "ri-subtract-line";
                const flowBlockAction =
                  estado === "NAO_ATENDIDO" &&
                  requisito.flow_block?.action !== "disabled"
                    ? requisito.flow_block?.issue_url
                      ? `<a class="tp-requirement-action is-primary${requisito.flow_block?.contextual_approval ? " is-approval-request" : ""}" href="${escapeKanbanText(requisito.flow_block.issue_url)}"><i class="${requisito.flow_block?.contextual_approval ? "ri-send-plane-line" : "ri-forbid-2-line"}"></i> ${requisito.flow_block?.contextual_approval ? "Abrir solicitação" : "Abrir Flow Block"}</a>`
                      : `<button type="button" class="tp-requirement-action is-primary${requisito.flow_block?.contextual_approval ? " is-approval-request" : ""}" data-requirement-index="${index}"><i class="${requisito.flow_block?.contextual_approval ? "ri-send-plane-line" : "ri-forbid-2-line"}"></i> ${escapeKanbanText(requisito.flow_block?.action_label || "Registrar impedimento")}</button>`
                    : "";
                const sourceAction = requisito.url_acao
                  ? `<a class="tp-requirement-action is-secondary" href="${escapeKanbanText(requisito.url_acao)}"><i class="ri-external-link-line"></i> Abrir origem</a>`
                  : "";
                const exception = requisito.excecao;
                const release = exception?.liberacao;
                const exceptionAction = data.pode_gerir_excecoes && exception && (release || aguardandoInicio)
                  ? `<button type="button" class="tp-requirement-action is-secondary" data-exception-index="${index}" aria-label="${release ? "Revogar liberação excepcional" : "Liberar impedimento por exceção"}" title="${release ? "Revogar liberação excepcional" : "Liberar impedimento por exceção"}"><i class="${release ? "ri-lock-line" : "ri-lock-unlock-line"}"></i></button>`
                  : "";
                const statusLabel = release ? "Liberado por exceção" :
                  estado === "ATENDIDO"
                    ? "Concluído"
                    : estado === "NAO_ATENDIDO"
                      ? "Pendente"
                      : estado === "DISPENSADO"
                        ? "Dispensado"
                        : "Não aplicável";
                const origemTarefa = requisito.origem_tarefa || null;
                const origemDetalhe = origemTarefa?.nome
                  ? ` · ${origemTarefa.nome}${origemTarefa.responsavel_nome ? ` · ${origemTarefa.responsavel_nome}` : ""}`
                  : requisito.origem_responsavel_nome
                    ? ` · ${requisito.origem_responsavel_nome}`
                    : "";
                return `
                  <div class="tp-requirement-row state-${estado.toLowerCase()}">
                    <i class="${icon}"></i>
                    <span>
                      <strong>${escapeKanbanText(requisito.label || "Requisito")}</strong>
                      <small>${escapeKanbanText(requisito.tipo || "")} · ${escapeKanbanText(requisito.origem || "")}${escapeKanbanText(origemDetalhe)}</small>
                      ${release ? `<small>Por ${escapeKanbanText(release.gestor || "gestor")} · ${escapeKanbanText(release.liberado_em || "")} · ${escapeKanbanText(release.motivo || "")}</small>` : ""}
                    </span>
                    <em>${statusLabel}</em>
                    <div class="tp-requirement-actions">${flowBlockAction}${exceptionAction}</div>
                  </div>`;
              })
              .join("")}
          </div>
        `;
        tpMain.appendChild(requisitosCard);
        requisitosCard.querySelectorAll("[data-exception-index]").forEach((button) => {
          button.addEventListener("click", async () => {
            const requirement = requisitosDetalhe[Number(button.dataset.exceptionIndex)];
            const exception = requirement?.excecao;
            if (!exception) return;
            const action = exception.liberacao ? "revogar" : "liberar";
            const reason = window.prompt(action === "liberar" ? "Por que este impedimento pode ser liberado por exceção?" : "Por que esta liberação deve ser revogada?");
            if (reason === null) return;
            if (reason.trim().length < 5 || reason.trim().length > 2000) {
              window.alert("Informe um motivo entre 5 e 2000 caracteres.");
              return;
            }
            button.disabled = true;
            try {
              const response = await fetch("PaginaPrincipal/liberacao_dependencia.php", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tarefa_id: Number(idFuncao), predecessora_id: exception.predecessora_id, ajuste_historico_id: exception.ajuste_historico_id, acao: action, motivo: reason.trim() }),
              });
              const result = await response.json();
              if (!response.ok || !result.ok) throw new Error(result.message || "Não foi possível salvar a liberação.");
              await abrirSidebar(idFuncao, idImagem, nomeObra, isAnimacao, { focusDependencies: true });
            } catch (error) {
              window.alert(error.message || "Não foi possível salvar a liberação.");
              button.disabled = false;
            }
          });
        });
        if (options.focusDependencies) {
          requestAnimationFrame(() => {
            requisitosCard.scrollIntoView({
              behavior: "smooth",
              block: "center",
            });
            requisitosCard.classList.add("tp-dependencies-highlight");
            window.setTimeout(
              () =>
                requisitosCard.classList.remove("tp-dependencies-highlight"),
              1200,
            );
          });
        }
        requisitosCard
          .querySelectorAll("[data-requirement-index]")
          .forEach((button) => {
            button.addEventListener("click", (event) => {
              event.preventDefault();
              event.stopPropagation();
              const requisito =
                requisitosDetalhe[Number(button.dataset.requirementIndex)];
              const cardAtivo =
                document.querySelector(
                  `.kanban-card.selected[data-id="${String(idFuncao)}"]`,
                ) ||
                document.querySelector(
                  `.kanban-card[data-id="${String(idFuncao)}"]`,
                );
              if (!cardAtivo || !requisito) return;
              const coluna = cardAtivo.parentElement;
              abrirFormularioFlowBlockHold(
                cardAtivo,
                coluna,
                Array.from(coluna.children).indexOf(cardAtivo),
                { requirement: requisito },
              );
            });
          });
      }

      tpMain.appendChild(summaryCard);

      // Expand preview on click
      if (previewUrl) {
        const previewWrap = summaryCard.querySelector("#tp-preview-wrap");
        if (previewWrap) {
          previewWrap.addEventListener("click", () => {
            const overlay = document.createElement("div");
            overlay.style.cssText =
              "position:fixed;inset:0;background:rgba(0,0,0,0.92);z-index:9999;display:flex;align-items:center;justify-content:center;cursor:zoom-out;";
            const img = document.createElement("img");
            img.src = encodeURI(previewUrl);
            img.style.cssText =
              "max-width:96vw;max-height:96vh;object-fit:contain;border-radius:8px;";
            overlay.appendChild(img);
            overlay.addEventListener("click", () => overlay.remove());
            document.body.appendChild(overlay);
          });
        }
      }

      // ─ Informações principais ─
      const infoBlock = document.createElement("div");
      infoBlock.className = "tp-card";
      infoBlock.style.padding = "16px 20px";

      const colaboradoresList = Array.isArray(data.colaboradores)
        ? data.colaboradores
        : [];
      const MAX_AV = 5;
      const avatarsHtml = colaboradoresList
        .slice(0, MAX_AV)
        .map((col) => {
          const initials = (col.nome_colaborador || "?")
            .split(" ")
            .slice(0, 2)
            .map((w) => w[0])
            .join("")
            .toUpperCase();
          return `<div class="tp-avatar" title="${col.nome_colaborador}">${initials}</div>`;
        })
        .join("");
      const extraCount =
        colaboradoresList.length > MAX_AV
          ? `<span class="tp-avatar-more">+${colaboradoresList.length - MAX_AV}</span>`
          : "";

      const statusImgClass = getUnifiedStatusClass(revisionName, "substatus");

      infoBlock.innerHTML = `
        <div class="tp-section-label" style="margin-bottom:14px;">Informações principais</div>
        <div class="tp-info-grid">
          <div class="tp-info-item">
            <div class="tp-info-label">Empreendimento</div>
            <div class="tp-info-value">${funcao.nomenclatura || "-"}</div>
          </div>
          <div class="tp-info-item">
            <div class="tp-info-label">Subtipo</div>
            <div class="tp-info-value muted">${funcao.subtipo || "-"}</div>
          </div>
          <div class="tp-info-item">
            <div class="tp-info-label">Responsável</div>
            <div class="tp-info-value">${funcao.nome_colaborador || "-"}</div>
          </div>
          <div class="tp-info-item">
            <div class="tp-info-label">Etapa</div>
            <div class="tp-info-value">
              <span class="status-badge ${statusImgClass}">${revisionName || "-"}</span>
            </div>
          </div>
          <div class="tp-info-item">
            <div class="tp-info-label">Equipe</div>
            <div class="tp-info-value">
              <div style="display:flex;align-items:center;gap:2px;flex-wrap:wrap;">
                ${avatarsHtml}${extraCount}
              </div>
            </div>
          </div>
          <div class="tp-info-item">
            <div class="tp-info-label">Última atualização</div>
            <div class="tp-info-value muted">${ultimaAtualizacao}</div>
          </div>
          <div class="tp-info-item">
            <div class="tp-info-label">Tempo de produção</div>
            <div class="tp-info-value muted">${data.tempo_total_producao && data.tempo_total_producao.readable ? data.tempo_total_producao.readable : "-"}</div>
          </div>
        </div>
      `;
      tpMain.appendChild(infoBlock);

      // ─ Arquivos e Entregas ─
      function getFileIconClass(tipo) {
        const t = String(tipo || "").toLowerCase();
        if (t === "exr") return "exr";
        if (t === "rvt") return "rvt";
        if (t === "psd" || t === "psb") return "psd";
        if (t === "pdf") return "pdf";
        if (t === "dwg") return "dwg";
        if (t === "skp") return "skp";
        return "other";
      }

      function getFileIconSymbol(tipo) {
        const t = String(tipo || "").toLowerCase();
        if (t === "pdf") return '<i class="fa-solid fa-file-pdf"></i>';
        if (t === "dwg") return '<i class="fa-solid fa-drafting-compass"></i>';
        if (t === "rvt") return '<i class="fa-solid fa-cube"></i>';
        if (t === "skp") return '<i class="fa-solid fa-cube"></i>';
        if (t === "exr" || t === "psd" || t === "psb")
          return '<i class="fa-solid fa-layer-group"></i>';
        return '<i class="fa-solid fa-file"></i>';
      }

      const filesCard = document.createElement("div");
      filesCard.className = "tp-card";
      filesCard.style.padding = "16px 20px";

      const filesBlockDiv = document.createElement("div");
      filesBlockDiv.className = "tp-files-block";
      filesCard.appendChild(filesBlockDiv);

      // Left: main files
      const filesMainDiv = document.createElement("div");
      filesMainDiv.className = "tp-files-main";
      filesMainDiv.innerHTML = `<div class="tp-section-label">Arquivos principais da etapa</div>`;
      filesBlockDiv.appendChild(filesMainDiv);

      const PRIORITY_TYPES = ["DWG", "PDF", "SKP", "IMG"];
      const priorityFiles = arquivosImagem.filter((f) =>
        PRIORITY_TYPES.includes(String(f.tipo || "").toUpperCase()),
      );
      const otherMainFiles = arquivosImagem
        .filter(
          (f) => !PRIORITY_TYPES.includes(String(f.tipo || "").toUpperCase()),
        )
        .slice(0, 3);
      const mainFilesToShow = [...priorityFiles, ...otherMainFiles].slice(0, 8);

      const fileList = document.createElement("div");
      fileList.className = "tp-file-list";

      if (mainFilesToShow.length > 0) {
        mainFilesToShow.forEach((f) => {
          const nomeArq = f.nome_interno || f.nome_arquivo || "Arquivo";
          const tipo = String(f.tipo || "").toUpperCase();
          const row = document.createElement("div");
          row.className = "tp-file-row";
          const normalizedPath = f.caminho
            ? normalizePath(f.caminho, false)
            : "";
          let dataStr = "";
          const rawDate = f.recebido_em || f.data || "";
          if (rawDate) {
            const d = new Date(rawDate);
            if (!isNaN(d.getTime())) {
              dataStr = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
            }
          }

          const actionButtons = [];
          if (normalizedPath) {
            actionButtons.push(
              `<a class="tp-file-btn tp-copy-btn" href="#" title="Copiar caminho" data-copy-path="${normalizedPath.replace(/"/g, "&quot;")}"><i class="fa-regular fa-copy"></i></a>`,
            );
          }
          if (tipo === "PDF" && f.idarquivo) {
            actionButtons.push(
              `<a class="tp-file-btn tp-view-btn" href="#" title="Ver PDF"><i class="fa-solid fa-eye"></i></a>`,
            );
          }

          row.innerHTML = `
            <div class="tp-file-icon ${getFileIconClass(f.tipo)}">${getFileIconSymbol(f.tipo)}</div>
            <div class="tp-file-info">
              <div class="tp-file-name">${nomeArq}</div>
              <div class="tp-file-meta">${tipo}${dataStr ? " · " + dataStr : ""}${f.sufixo ? " · " + f.sufixo : ""}</div>
            </div>
            ${actionButtons.length ? `<div class="tp-file-action">${actionButtons.join("")}</div>` : ""}
          `;

          const copyBtn = row.querySelector(".tp-copy-btn");
          if (copyBtn) {
            copyBtn.addEventListener("click", async (e) => {
              e.preventDefault();
              e.stopPropagation();
              const pathToCopy = copyBtn.dataset.copyPath || "";
              if (!pathToCopy) return;
              try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                  await navigator.clipboard.writeText(pathToCopy);
                } else {
                  const tempInput = document.createElement("textarea");
                  tempInput.value = pathToCopy;
                  tempInput.setAttribute("readonly", "readonly");
                  tempInput.style.position = "fixed";
                  tempInput.style.opacity = "0";
                  document.body.appendChild(tempInput);
                  tempInput.select();
                  document.execCommand("copy");
                  document.body.removeChild(tempInput);
                }
                showToast("Caminho copiado", "update");
              } catch (err) {
                showToast("Não foi possível copiar o caminho", "error");
              }
            });
          }

          if (tipo === "PDF" && f.idarquivo) {
            const viewBtn = row.querySelector(".tp-view-btn");
            if (viewBtn) {
              viewBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                openPdfViewerModal(f.idarquivo, nomeArq);
              });
            }
          }
          fileList.appendChild(row);
        });
      } else {
        fileList.innerHTML = `<div class="tp-empty">Sem arquivos principais</div>`;
      }

      if (arquivosImagem.length > mainFilesToShow.length) {
        const moreDiv = document.createElement("div");
        moreDiv.style.cssText =
          "font-size:11px;color:#394558;margin-top:8px;cursor:pointer;padding-left:2px;";
        moreDiv.textContent = `+ ${arquivosImagem.length - mainFilesToShow.length} arquivos adicionais`;
        moreDiv.addEventListener("click", () =>
          openTpFilesModal("Arquivos da Imagem", arquivosImagem, false),
        );
        fileList.appendChild(moreDiv);
      }
      filesMainDiv.appendChild(fileList);

      // Right: Insumos
      const insumosDiv = document.createElement("div");
      insumosDiv.className = "tp-files-side";
      insumosDiv.innerHTML = `<div class="tp-section-label">Insumos e referências</div>`;
      filesBlockDiv.appendChild(insumosDiv);

      const insumosList = document.createElement("div");
      insumosList.className = "tp-insumos-list";
      insumosDiv.appendChild(insumosList);

      const insumosData = [
        {
          iconClass: "extern",
          icon: '<i class="fa-solid fa-folder-open"></i>',
          title: "Arquivos externos",
          arr: arquivosTipo,
          isTipoLevel: true,
        },
        {
          iconClass: "image",
          icon: '<i class="fa-solid fa-images"></i>',
          title: "Arquivos da imagem",
          arr: arquivosImagem,
          isTipoLevel: false,
        },
        {
          iconClass: "prev",
          icon: '<i class="fa-solid fa-clock-rotate-left"></i>',
          title: "Processos anteriores",
          arr: Array.isArray(data.arquivos_anteriores)
            ? data.arquivos_anteriores
            : [],
          isTipoLevel: false,
          isAnteriores: true,
        },
      ];

      insumosData.forEach(
        ({ iconClass, icon, title, arr, isTipoLevel, isAnteriores }) => {
          const count = arr ? arr.length : 0;
          let lastUpdated = "";
          if (arr && arr.length > 0) {
            const d = new Date(
              arr[0].recebido_em || arr[0].criado_em || arr[0].data || "",
            );
            if (!isNaN(d.getTime())) {
              lastUpdated = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
            }
          }
          const card = document.createElement("div");
          card.className = "tp-insumo-card";
          card.innerHTML = `
          <div class="tp-insumo-icon ${iconClass}">${icon}</div>
          <div class="tp-insumo-info">
            <div class="tp-insumo-title">${title}</div>
            <div class="tp-insumo-meta">${lastUpdated ? "Atualizado em " + lastUpdated : "Sem arquivos"}</div>
          </div>
          <span class="tp-insumo-count">${count}</span>
          <span class="tp-insumo-arrow"><i class="fa-solid fa-chevron-right"></i></span>
        `;
          card.addEventListener("click", () => {
            if (isAnteriores) {
              openTpFilesModal(title, arr, false, true);
            } else {
              openTpFilesModal(title, arr, isTipoLevel, false);
            }
          });
          insumosList.appendChild(card);
        },
      );

      // Third column: Logs
      const logsCard = document.createElement("div");
      logsCard.className = "tp-files-logs";
      filesBlockDiv.appendChild(logsCard);

      const logAlts = Array.isArray(data.log_alteracoes)
        ? data.log_alteracoes
        : [];
      const LOGS_VISIBLE = 5;

      function buildTpLogEntry(log) {
        const dataFormatada = formatarDataComentario(log.data);
        const parts = dataFormatada.split(" ");
        const datePart = parts[0] || "";
        const timePart = parts[1] || "";
        const statusAnterior =
          !log.status_anterior ||
          log.status_anterior === "null" ||
          log.status_anterior === "Tarefa criada"
            ? "Tarefa criada"
            : log.status_anterior;
        const statusNovoClass = getUnifiedStatusClass(log.status_novo, "etapa");
        const actionText =
          statusAnterior === "Tarefa criada"
            ? `Tarefa criada → <em>${log.status_novo}</em>`
            : `${statusAnterior} → <em class="tp-status-badge status-badge ${statusNovoClass}">${log.status_novo}</em>`;
        const imgStatus = log.imagem_status_at_update
          ? ` <span style="opacity:.45;font-size:10px;">(${log.imagem_status_at_update})</span>`
          : "";
        const div = document.createElement("div");
        div.className = "tp-log-entry";
        div.innerHTML = `
          <div class="tp-log-date">${datePart}<br><span style="font-size:10px;">${timePart}</span></div>
          <div class="tp-log-right">
            <div class="tp-log-actor">${log.responsavel || "?"}</div>
            <div class="tp-log-action">${actionText}${imgStatus}</div>
          </div>
        `;
        return div;
      }

      const logsTitle = document.createElement("div");
      logsTitle.className = "tp-logs-title";
      logsTitle.innerHTML = `
        <span style="text-transform:uppercase;letter-spacing:0.5px;">Logs</span>
        ${logAlts.length > LOGS_VISIBLE ? `<span class="tp-see-all" id="tp-see-all-logs">Ver todos (${logAlts.length})</span>` : ""}
      `;
      logsCard.appendChild(logsTitle);

      const timeline = document.createElement("div");
      timeline.className = "tp-log-timeline";
      timeline.id = "tp-log-timeline";
      logsCard.appendChild(timeline);

      if (logAlts.length > 0) {
        logAlts
          .slice(0, LOGS_VISIBLE)
          .forEach((log) => timeline.appendChild(buildTpLogEntry(log)));
      } else {
        timeline.innerHTML = `<div class="tp-empty">Sem logs disponíveis</div>`;
      }

      const seeAllLogs = logsTitle.querySelector("#tp-see-all-logs");
      if (seeAllLogs) {
        seeAllLogs.addEventListener("click", () => {
          const isExpanded = seeAllLogs.dataset.expanded === "1";
          timeline.innerHTML = "";
          const slice = isExpanded ? logAlts.slice(0, LOGS_VISIBLE) : logAlts;
          slice.forEach((log) => timeline.appendChild(buildTpLogEntry(log)));
          seeAllLogs.textContent = isExpanded
            ? `Ver todos (${logAlts.length})`
            : "Ver menos";
          seeAllLogs.dataset.expanded = isExpanded ? "0" : "1";
        });
      }

      tpMain.appendChild(filesCard);

      // ─── Sidebar ───
      const tpSidebar = document.createElement("div");
      tpSidebar.className = "tp-sidebar";
      tpBody.appendChild(tpSidebar);

      // ─ Direção Visual (ALMA) ─
      // Carrega em uma requisição separada para não aumentar o tempo crítico de
      // abertura da tarefa. A fonte é sempre imagem_id, nunca funcao_imagem.
      const almaBlock = document.createElement("section");
      almaBlock.className = "tp-sidebar-block tp-alma-card is-loading";
      almaBlock.innerHTML = `
        <div class="tp-sidebar-block-title">
          <span>Direção Visual (ALMA)</span>
          <span class="tp-alma-status">Carregando</span>
        </div>
        <div class="tp-alma-loading"><i class="ri-loader-4-line"></i> Consultando direção da imagem...</div>
      `;
      tpSidebar.appendChild(almaBlock);

      // O resumo permanece somente leitura; o link leva diretamente à imagem
      // corrente na página completa do ALMA quando o obra_id estiver disponível.
      const buildAlmaUrl = (obraId = null) => {
        const params = new URLSearchParams();
        if (Number(obraId) > 0) params.set("obra_id", String(Number(obraId)));
        params.set("imagem_id", String(idImagem));
        return `ALMA/?${params.toString()}`;
      };

      fetch(
        `ALMA/api.php?action=resumo&imagem_id=${encodeURIComponent(String(idImagem))}`,
        { headers: { Accept: "application/json" } },
      )
        .then((response) => {
          if (!response.ok) throw new Error("ALMA indisponível");
          return response.json();
        })
        .then((alma) => {
          const possuiAlma = alma?.possui_alma === true;
          const pilares = Array.isArray(alma?.pilares) ? alma.pilares : [];
          const statusLabel =
            {
              NAO_INICIADO: "NÃO INICIADO",
              PARCIAL: "PARCIAL",
              COMPLETO: "COMPLETO",
            }[alma?.status] || "NÃO INICIADO";
          const intention = String(alma?.intencao_geral || "").trim();
          const almaUrl = buildAlmaUrl(alma?.obra_id);
          almaBlock.classList.remove("is-loading");
          almaBlock.classList.toggle("is-empty", !possuiAlma);
          almaBlock.innerHTML = `
            <div class="tp-sidebar-block-title">
              <span>Direção Visual (ALMA)</span>
              <span class="tp-alma-status is-${String(alma?.status || "NAO_INICIADO").toLowerCase()}">${escapeKanbanText(statusLabel)}</span>
            </div>
            ${
              possuiAlma
                ? `${intention ? `<p class="tp-alma-intention">${escapeKanbanText(intention)}</p>` : ""}<dl class="tp-alma-summary">${pilares
                    .map(
                      (pilar) =>
                        `<div><dt>${escapeKanbanText(pilar.nome || "")}</dt><dd>${escapeKanbanText(pilar.resumo || "Não definido")}</dd></div>`,
                    )
                    .join("")}</dl>`
                : '<p class="tp-alma-empty-text">Direção visual ainda não definida para esta imagem.</p>'
            }
            <a class="tp-alma-open" href="${almaUrl}">
              <i class="ri-compass-3-line"></i>
              <span>Abrir Direção Visual</span>
              <i class="ri-arrow-right-line"></i>
            </a>
          `;
        })
        .catch(() => {
          almaBlock.classList.remove("is-loading");
          almaBlock.classList.add("is-unavailable");
          almaBlock.innerHTML = `
            <div class="tp-sidebar-block-title"><span>Direção Visual (ALMA)</span><span class="tp-alma-status">INDISPONÍVEL</span></div>
            <p class="tp-alma-empty-text">Direção indisponível no momento.</p>
            <a class="tp-alma-open" href="${buildAlmaUrl()}">
              <span>Abrir Direção Visual</span><i class="ri-arrow-right-line"></i>
            </a>
          `;
        });

      // ─ Notificações ─
      const notifBlock = document.createElement("div");
      notifBlock.className = "tp-sidebar-block tp-sidebar-block--notifications";
      const notificacoes = Array.isArray(data.notificacoes)
        ? data.notificacoes
        : [];
      const unreadCount = notificacoes.length;
      notifBlock.innerHTML = `
        <div class="tp-sidebar-block-title">
          Notificações
          ${unreadCount > 0 ? `<span class="count">${unreadCount}</span>` : ""}
        </div>
        ${unreadCount === 0 ? '<div class="tp-empty">Nenhuma notificação pendente</div>' : ""}
        <div class="tp-notif-list" id="tp-notif-list"></div>
      `;
      if (unreadCount > 0) {
        const notifList = notifBlock.querySelector("#tp-notif-list");
        notificacoes.forEach((notif) => {
          const item = document.createElement("div");
          item.className = "tp-notif-item unread";
          item.dataset.notId = notif.id;
          const mensagem = notif.mensagem || "Notificação";
          const hora = notif.data
            ? (notif.data.split(" ")[1] || "").substring(0, 5)
            : "";
          item.innerHTML = `
            <div class="tp-notif-icon-wrap"><i class="fa-solid fa-bell"></i></div>
            <div class="tp-notif-content">
              <div class="tp-notif-title">${mensagem}</div>
              <div class="tp-notif-sub">${hora}</div>
            </div>
            <div class="tp-notif-dot"></div>
          `;
          item.addEventListener("click", () => {
            const id = item.dataset.notId;
            fetch("PaginaPrincipal/markNotificacao.php", {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: `id=${encodeURIComponent(id)}`,
            })
              .then((r) => r.json())
              .then((res) => {
                if (res && res.success) {
                  item.style.opacity = "0.38";
                  item.style.pointerEvents = "none";
                  const dot = item.querySelector(".tp-notif-dot");
                  if (dot) dot.style.display = "none";
                  showToast("Notificação marcada como lida", "update");
                }
              })
              .catch(() => showToast("Erro ao marcar notificação", "error"));
          });
          notifList.appendChild(item);
        });
      }
      tpSidebar.appendChild(notifBlock);

      // ─ Informações da Obra ─
      const obraBlock = document.createElement("div");
      obraBlock.className = "tp-sidebar-block tp-sidebar-block--project";
      const BRIEFING_LABELS = {
        nivel: "Nível",
        conceito: "Conceito",
        valor_media: "Valor médio",
        outro_padrao: "Ref. padrão",
        vidro: "Vidro",
        esquadria: "Esquadria",
        soleira: "Soleira",
        acab_calcadas: "Calçadas",
        assets: "Assets",
        comp_planta: "Comp. planta",
      };
      const br = data.briefing_obra || {};
      const briefingEntries = Object.entries(BRIEFING_LABELS).filter(
        ([k]) => br[k] && String(br[k]).trim(),
      );
      const MAX_CHIPS = 6;

      const obraBlockTitle = document.createElement("div");
      obraBlockTitle.className = "tp-sidebar-block-title";
      obraBlockTitle.textContent = "Informações da Obra";
      obraBlock.appendChild(obraBlockTitle);

      const chipsContainer = document.createElement("div");
      chipsContainer.className = "tp-briefing-chips";
      chipsContainer.id = "tp-briefing-chips";
      obraBlock.appendChild(chipsContainer);

      function renderBriefingChips(entries) {
        chipsContainer.innerHTML =
          entries
            .map(([k, label]) => {
              const val = String(br[k]);
              const display =
                val.length > 32 ? val.substring(0, 30) + "…" : val;
              return `<span class="tp-briefing-chip" title="${label}: ${val}"><strong>${label}:</strong> ${display}</span>`;
            })
            .join("") || '<div class="tp-empty">Sem briefing preenchido</div>';
      }

      renderBriefingChips(briefingEntries.slice(0, MAX_CHIPS));

      if (briefingEntries.length > MAX_CHIPS) {
        const seeAllBriefing = document.createElement("button");
        seeAllBriefing.className = "tp-see-all-btn";
        seeAllBriefing.textContent = `Ver todas (${briefingEntries.length})`;
        seeAllBriefing.addEventListener("click", () => {
          const isExpanded = seeAllBriefing.dataset.expanded === "1";
          renderBriefingChips(
            isExpanded ? briefingEntries.slice(0, MAX_CHIPS) : briefingEntries,
          );
          seeAllBriefing.textContent = isExpanded
            ? `Ver todas (${briefingEntries.length})`
            : "Ver menos";
          seeAllBriefing.dataset.expanded = isExpanded ? "0" : "1";
        });
        obraBlock.appendChild(seeAllBriefing);
      }
      tpSidebar.appendChild(obraBlock);

      // ─ Observações ─
      const obs = Array.isArray(data.observacoes_obra)
        ? data.observacoes_obra
        : [];
      if (obs.length > 0) {
        const obsBlock = document.createElement("div");
        obsBlock.className = "tp-sidebar-block tp-sidebar-block--observations";
        const obsText = obs
          .map((o) => o.descricao || "")
          .filter(Boolean)
          .join("\n\n");
        obsBlock.innerHTML = `
          <div class="tp-sidebar-block-title">Observações</div>
          <div class="tp-obs-text" style="white-space:pre-line">${obsText}</div>
        `;
        tpSidebar.appendChild(obsBlock);
      }

      // ─ Acesso Rápido ─
      const quickBlock = document.createElement("div");
      quickBlock.className = "tp-sidebar-block tp-sidebar-block--quick";

      const quickTitle = document.createElement("div");
      quickTitle.className = "tp-sidebar-block-title";
      quickTitle.textContent = "Acesso rápido";
      quickBlock.appendChild(quickTitle);

      const colabsRow = document.createElement("div");
      colabsRow.className = "tp-colabs-row";
      colaboradoresList.slice(0, 6).forEach((col) => {
        const initials = (col.nome_colaborador || "?")
          .split(" ")
          .slice(0, 2)
          .map((w) => w[0])
          .join("")
          .toUpperCase();
        const av = document.createElement("div");
        av.className = "tp-colab-avatar";
        av.title =
          col.nome_colaborador + (col.funcoes ? " (" + col.funcoes + ")" : "");
        av.textContent = initials;
        colabsRow.appendChild(av);
      });
      if (colaboradoresList.length > 0) {
        const countSpan = document.createElement("span");
        countSpan.className = "tp-colab-count";
        const extra =
          colaboradoresList.length > 6
            ? `+${colaboradoresList.length - 6} `
            : "";
        countSpan.textContent = `${extra}${colaboradoresList.length} membro${colaboradoresList.length !== 1 ? "s" : ""}`;
        colabsRow.appendChild(countSpan);
      }
      quickBlock.appendChild(colabsRow);

      const quickLinksDiv = document.createElement("div");
      quickLinksDiv.className = "tp-quick-links";

      const links = data.obra_links || {};
      const linkDefs = [
        {
          label: "Flow Review",
          iconClass: "review",
          icon: "fa-solid fa-eye",
          action: () => {
            localStorage.setItem(
              "fr_goto",
              JSON.stringify({
                idfuncao_imagem: idFuncao,
                nome_obra: nomeObraFinal,
              }),
            );
            const _p = window.location.pathname;
            const _si = _p.indexOf("/ImproovWeb");
            const _base =
              _si !== -1
                ? window.location.origin +
                  _p.slice(0, _si + "/ImproovWeb".length)
                : "https://improov.com.br/flow/ImproovWeb";
            const url = nomeObraFinal
              ? `${_base}/FlowReview/index.php?obra_nome=${encodeURIComponent(nomeObraFinal)}`
              : `${_base}/FlowReview/index.php`;
            window.open(url, "_blank");
          },
        },
        links.link_review
          ? {
              label: "Review Studio",
              iconClass: "studio",
              icon: "fa-solid fa-desktop",
              href: links.link_review,
            }
          : null,
        links.fotografico
          ? {
              label: "Fotográfico",
              iconClass: "photo",
              icon: "fa-solid fa-camera",
              href: links.fotografico,
            }
          : null,
        links.link_drive
          ? {
              label: "Drive",
              iconClass: "drive",
              icon: "fa-solid fa-hard-drive",
              href: links.link_drive,
            }
          : null,
      ].filter(Boolean);

      linkDefs.forEach(({ label, iconClass, icon, href, action }) => {
        const el = href
          ? document.createElement("a")
          : document.createElement("div");
        el.className = "tp-quick-link";
        if (href) {
          el.href = href;
          el.target = "_blank";
          el.rel = "noopener noreferrer";
        }
        el.innerHTML = `
          <div class="tp-quick-link-icon ${iconClass}"><i class="${icon}"></i></div>
          <span>${label}</span>
          <span class="tp-quick-link-arrow"><i class="fa-solid fa-chevron-right"></i></span>
        `;
        if (action) {
          el.addEventListener("click", (e) => {
            e.preventDefault();
            action();
          });
        }
        quickLinksDiv.appendChild(el);
      });
      quickBlock.appendChild(quickLinksDiv);
      tpSidebar.appendChild(quickBlock);

      // ─── Files Detail Modal helper ───
      function normalizePath(rawPath, isTipoLevel = false) {
        if (!rawPath) return "";
        let p = rawPath;
        p = p.replace(/^\/\/*mnt\/clientes/i, "Z:");
        p = p.replace(/\//g, "\\");
        p = p.replace(/\\+$/g, "");
        const parts = p.split("\\").filter(Boolean);
        if (parts.length === 0) return p;
        const TYPES = ["IMG", "DWG", "PDF", "Outros", "SKP"];
        let idx = -1;
        for (let i = 0; i < parts.length; i++) {
          if (TYPES.includes(parts[i].toUpperCase())) {
            idx = i;
            break;
          }
        }
        if (idx >= 0) {
          if (isTipoLevel) return parts.slice(0, idx + 1).join("\\");
          if (idx + 1 < parts.length) return parts.slice(0, idx + 2).join("\\");
          return parts.slice(0, idx + 1).join("\\");
        }
        const last = parts[parts.length - 1];
        if (/\.[A-Za-z0-9]{1,6}$/.test(last))
          return parts.slice(0, -1).join("\\");
        return parts.join("\\");
      }

      function groupArquivos(arr) {
        const grouped = {};
        arr.forEach((a) => {
          const cat = a.categoria_nome || "Sem categoria";
          const tipo =
            a.tipo ||
            a.nome_interno?.split(".").pop()?.toUpperCase() ||
            "Outros";
          if (!grouped[cat]) grouped[cat] = {};
          if (!grouped[cat][tipo]) grouped[cat][tipo] = [];
          grouped[cat][tipo].push(a);
        });
        return grouped;
      }

      function renderGroupedArquivos(
        title,
        arr,
        isTipoLevel = false,
        target = null,
      ) {
        if (!arr || arr.length === 0) return null;
        const section = document.createElement("div");
        section.classList.add("arquivos-section");
        const grouped = groupArquivos(arr);
        Object.keys(grouped).forEach((cat) => {
          const catDiv = document.createElement("div");
          catDiv.classList.add("arquivos-categoria");
          const totalCat = Object.values(grouped[cat]).reduce(
            (s, a) => s + a.length,
            0,
          );
          const catHeader = document.createElement("div");
          catHeader.classList.add("cat-header");
          catHeader.textContent = `${cat} (${totalCat})`;
          catDiv.appendChild(catHeader);
          Object.keys(grouped[cat]).forEach((tipo) => {
            const tipoArr = grouped[cat][tipo];
            const tipoDiv = document.createElement("div");
            tipoDiv.classList.add("arquivos-tipo");
            const otherItems = tipoArr.filter(
              (it) => parseInt(it.categoria_id, 10) !== 7,
            );
            const jpgItems = tipoArr.filter(
              (it) => parseInt(it.categoria_id, 10) === 7,
            );
            const rawPaths = Array.from(
              new Set(otherItems.map((it) => it.caminho).filter(Boolean)),
            );
            const uniquePaths = Array.from(
              new Set(rawPaths.map((p) => normalizePath(p, isTipoLevel))),
            );
            const infoDiv = document.createElement("div");
            infoDiv.classList.add("tipo-info");
            if (uniquePaths.length > 0) {
              uniquePaths.forEach((p) => {
                const pDiv = document.createElement("div");
                pDiv.classList.add("path");
                pDiv.innerHTML = `📂 ${p}`;
                infoDiv.appendChild(pDiv);
                const filesForPath = otherItems.filter(
                  (it) => normalizePath(it.caminho, isTipoLevel) === p,
                );
                if (filesForPath.length > 0) {
                  const listDiv = document.createElement("div");
                  listDiv.classList.add("path-files");
                  filesForPath.forEach((it) => {
                    const nome = it.nome_interno || it.nome_arquivo || "—";
                    const fileEntry = document.createElement("div");
                    fileEntry.classList.add("file-entry");
                    const titleDiv = document.createElement("div");
                    titleDiv.classList.add("file-title");
                    titleDiv.textContent = `↳ ${nome}`;
                    const tipoArq = String(it.tipo || "").toUpperCase();
                    const idarquivo = it.idarquivo ? String(it.idarquivo) : "";
                    if (tipoArq === "PDF" && idarquivo) {
                      const link = document.createElement("a");
                      link.classList.add("btn-view-pdf");
                      link.href = "#";
                      link.innerHTML = '<i class="fa-solid fa-file-pdf"></i>';
                      link.addEventListener("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        openPdfViewerModal(idarquivo, nome);
                      });
                      titleDiv.appendChild(link);
                    }
                    const metaDiv = document.createElement("div");
                    metaDiv.classList.add("file-meta");
                    const partes = [];
                    const rawDate = it.recebido_em || it.data || "";
                    if (rawDate) {
                      const d = new Date(rawDate);
                      if (!isNaN(d.getTime()))
                        partes.push(
                          `📅 ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`,
                        );
                    }
                    if (it.sufixo) partes.push(`📝 ${it.sufixo}`);
                    if (it.descricao) partes.push(`⚠️ ${it.descricao}`);
                    if (partes.length > 0) {
                      metaDiv.textContent = partes.join(" | ");
                    }
                    fileEntry.appendChild(titleDiv);
                    fileEntry.appendChild(metaDiv);
                    listDiv.appendChild(fileEntry);
                  });
                  infoDiv.appendChild(listDiv);
                }
              });
            }
            jpgItems.forEach((it) => {
              const pDiv = document.createElement("div");
              pDiv.classList.add("path", "jpg-entry");
              let filename = it.nome_interno || "";
              if (!filename && it.caminho) {
                const pts = it.caminho.split(/[\\\/]/).filter(Boolean);
                filename = pts.length ? pts[pts.length - 1] : it.caminho;
              }
              const url = it.caminho ? sftpToPublicUrl(it.caminho) : null;
              if (url) {
                const img = document.createElement("img");
                img.src = encodeURI(url);
                img.alt = filename;
                img.title = filename;
                img.classList.add("thumb");
                const filenameSpan = document.createElement("span");
                filenameSpan.textContent = filename;
                pDiv.appendChild(filenameSpan);
                pDiv.appendChild(img);
              } else {
                pDiv.textContent = `🖼️ ${filename}`;
              }
              if (it.descricao) {
                const descDiv = document.createElement("div");
                descDiv.classList.add("arquivo-descricao");
                descDiv.textContent = `⚠️ ${it.descricao}`;
                pDiv.appendChild(descDiv);
              }
              infoDiv.appendChild(pDiv);
            });
            tipoDiv.appendChild(infoDiv);
            catDiv.appendChild(tipoDiv);
          });
          section.appendChild(catDiv);
        });
        if (target) target.appendChild(section);
        return section;
      }

      function renderArquivosAnteriores(title, arr, target = null) {
        if (!arr || arr.length === 0) return null;
        const section = document.createElement("div");
        section.classList.add("arquivos-section");
        const groupedByFunc = {};
        arr.forEach((a) => {
          const func = a.nome_funcao || "Sem função";
          const tipo =
            a.tipo ||
            a.nome_arquivo?.split(".").pop()?.toUpperCase() ||
            "Outros";
          if (!groupedByFunc[func]) groupedByFunc[func] = {};
          if (!groupedByFunc[func][tipo]) groupedByFunc[func][tipo] = [];
          groupedByFunc[func][tipo].push(a);
        });
        Object.keys(groupedByFunc).forEach((funcName) => {
          const catDiv = document.createElement("div");
          catDiv.classList.add("arquivos-categoria");
          const totalFunc = Object.values(groupedByFunc[funcName]).reduce(
            (s, a) => s + a.length,
            0,
          );
          const catHeader = document.createElement("div");
          catHeader.classList.add("cat-header");
          catHeader.textContent = `${funcName} (${totalFunc})`;
          catDiv.appendChild(catHeader);
          Object.keys(groupedByFunc[funcName]).forEach((tipo) => {
            const tipoArr = groupedByFunc[funcName][tipo];
            const tipoDiv = document.createElement("div");
            tipoDiv.classList.add("arquivos-tipo");
            const rawPaths = Array.from(
              new Set(tipoArr.map((it) => it.caminho).filter(Boolean)),
            );
            const uniquePaths = Array.from(
              new Set(rawPaths.map((p) => normalizePath(p, false))),
            );
            const infoDiv = document.createElement("div");
            infoDiv.classList.add("tipo-info");
            if (uniquePaths.length > 0) {
              uniquePaths.forEach((p) => {
                const pDiv = document.createElement("div");
                pDiv.classList.add("path");
                pDiv.innerHTML = `📂 ${p}`;
                infoDiv.appendChild(pDiv);
                const filesForPath = tipoArr.filter(
                  (it) => normalizePath(it.caminho, false) === p,
                );
                if (filesForPath.length > 0) {
                  const listDiv = document.createElement("div");
                  listDiv.classList.add("path-files");
                  filesForPath.forEach((it) => {
                    let nomeArquivo = it.nome_arquivo || it.nome_interno || "";
                    if (!nomeArquivo && it.caminho) {
                      const pts = String(it.caminho)
                        .split(/[\\/]/)
                        .filter(Boolean);
                      nomeArquivo = pts.length
                        ? pts[pts.length - 1]
                        : String(it.caminho);
                    }
                    if (!nomeArquivo) nomeArquivo = "—";
                    const fileEntry = document.createElement("div");
                    fileEntry.classList.add("file-entry");
                    const titleDiv = document.createElement("div");
                    titleDiv.classList.add("file-title");
                    titleDiv.textContent = `↳ ${nomeArquivo}`;
                    const tipoArq = String(it.tipo || "").toUpperCase();
                    const idlog = it.id ? String(it.id) : "";
                    if (tipoArq === "PDF" && idlog) {
                      const link = document.createElement("a");
                      link.classList.add("btn-view-pdf");
                      link.href = "#";
                      link.innerHTML = '<i class="fa-solid fa-file-pdf"></i>';
                      link.addEventListener("click", (e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const base =
                          "https://improov.com.br/flow/ImproovWeb/FlowDrive/visualizar_pdf_log.php";
                        openPdfViewerModal({
                          rawUrl: `${base}?idlog=${encodeURIComponent(idlog)}&raw=1`,
                          downloadUrl: `${base}?idlog=${encodeURIComponent(idlog)}&raw=1&download=1`,
                          titulo: nomeArquivo,
                        });
                      });
                      titleDiv.appendChild(link);
                    }
                    fileEntry.appendChild(titleDiv);
                    listDiv.appendChild(fileEntry);
                  });
                  infoDiv.appendChild(listDiv);
                }
              });
            } else {
              const noneDiv = document.createElement("div");
              noneDiv.classList.add("path");
              noneDiv.textContent = "Sem caminho";
              infoDiv.appendChild(noneDiv);
            }
            tipoDiv.appendChild(infoDiv);
            catDiv.appendChild(tipoDiv);
          });
          section.appendChild(catDiv);
        });
        if (target) target.appendChild(section);
        return section;
      }

      function openTpFilesModal(title, arr, isTipoLevel, isAnteriores) {
        const existing = document.getElementById("tp-files-modal");
        if (existing) existing.remove();
        const modal = document.createElement("div");
        modal.id = "tp-files-modal";
        modal.className = "tp-files-modal open";
        modal.innerHTML = `
          <div class="tp-files-modal-content">
            <div class="tp-files-modal-header">
              <h3>${title}</h3>
              <button class="tp-files-modal-close">&times;</button>
            </div>
            <div class="tp-files-modal-body" id="tp-files-modal-body"></div>
          </div>
        `;
        modal.addEventListener("click", (e) => {
          if (e.target === modal) modal.remove();
        });
        modal
          .querySelector(".tp-files-modal-close")
          .addEventListener("click", () => modal.remove());
        document.addEventListener("keydown", function onKey(e) {
          if (e.key === "Escape") {
            modal.remove();
            document.removeEventListener("keydown", onKey);
          }
        });
        const bodyDiv = modal.querySelector("#tp-files-modal-body");
        if (!arr || arr.length === 0) {
          bodyDiv.innerHTML =
            '<div style="padding:20px;text-align:center;color:#394558;">Sem arquivos disponíveis</div>';
        } else if (isAnteriores) {
          renderArquivosAnteriores(title, arr, bodyDiv);
        } else {
          renderGroupedArquivos(title, arr, isTipoLevel, bodyDiv);
        }
        document.body.appendChild(modal);
      }

      // ─ Close button ─
      const tpCloseBtn = panel.querySelector("#tp-close-btn");
      if (tpCloseBtn) {
        tpCloseBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          closeMindmapModal();
        });
      }

      // ─ Append panel ─
      if (mindmapContent) {
        mindmapContent.style.height = "100vh";
        mindmapContent.appendChild(panel);
      }

      return data; // expose fetched data to caller
    })
    .catch((error) => {
      console.error("Erro ao abrir painel da tarefa:", error);
      if (mindmapContent) {
        mindmapContent.innerHTML = `<div class="tp-card" style="margin:24px;max-width:640px;"><h3>Não foi possível abrir a tarefa</h3><p>${escapeKanbanText(error?.message || "Ocorreu um erro ao carregar os detalhes.")}</p></div>`;
      }
      throw error;
    });
}

function formatarDuracao(minutos) {
  if (!minutos || minutos < 0) return "-";

  const dias = Math.floor(minutos / 1440); // 1440 = 60*24
  const horas = Math.floor((minutos % 1440) / 60);
  const mins = minutos % 60;

  let partes = [];
  if (dias > 0) partes.push(`${dias}d`);
  if (horas > 0) partes.push(`${horas}h`);
  if (mins > 0) partes.push(`${mins}min`);

  return partes.join(" ");
}

// Preenche os filtros dinâmicos
function preencherFiltros() {
  const obras = new Set();
  const funcoes = new Set();
  const statuses = new Set();

  document.querySelectorAll(".kanban-card").forEach((card) => {
    if (card.dataset.obra_nome) {
      obras.add(card.dataset.obra_nome);
    }

    if (card.dataset.funcao_nome) {
      funcoes.add(card.dataset.funcao_nome);
    }

    if (card.dataset.status) {
      statuses.add(card.dataset.status);
    }
  });

  const opcoesFinalizados =
    kanbanPayloadAtual?.kanban_meta?.filter_options || {};
  (opcoesFinalizados.obras || []).forEach((obra) => obras.add(obra));
  (opcoesFinalizados.funcoes || []).forEach((funcao) => funcoes.add(funcao));
  (opcoesFinalizados.status || []).forEach((status) => statuses.add(status));

  const filtroObra = document.getElementById("filtroObra");
  const filtroFuncao = document.getElementById("filtroFuncao");
  const filtroStatus = document.getElementById("filtroStatus");

  if (!filtroObra || !filtroFuncao || !filtroStatus) {
    return;
  }

  // Salva as seleções atuais antes de reconstruir os filtros
  const obrasSelecionadas = new Set(
    Array.from(filtroObra.querySelectorAll("input:checked"))
      .map((input) => input.value)
      .filter(Boolean),
  );

  const funcoesSelecionadas = new Set(
    Array.from(filtroFuncao.querySelectorAll("input:checked"))
      .map((input) => input.value)
      .filter(Boolean),
  );

  const statusSelecionados = new Set(
    Array.from(filtroStatus.querySelectorAll("input:checked"))
      .map((input) => input.value)
      .filter(Boolean),
  );

  // Limpa e recria as opções gerais
  filtroObra.innerHTML =
    '<label><input type="checkbox" value=""> Todas as obras</label>';

  filtroFuncao.innerHTML =
    '<label><input type="checkbox" value=""> Todas as funções</label>';

  filtroStatus.innerHTML =
    '<label><input type="checkbox" value=""> Todos os status</label>';

  // Obras em ordem alfabética
  [...obras]
    .sort((a, b) =>
      a.localeCompare(b, "pt-BR", {
        sensitivity: "base",
        numeric: true,
      }),
    )
    .forEach((obra) => {
      filtroObra.innerHTML += `
        <label>
          <input type="checkbox" value="${escapeKanbanText(obra)}">
          ${escapeKanbanText(obra)}
        </label>
      `;
    });

  // Funções em ordem alfabética
  [...funcoes]
    .sort((a, b) =>
      a.localeCompare(b, "pt-BR", {
        sensitivity: "base",
        numeric: true,
      }),
    )
    .forEach((funcao) => {
      filtroFuncao.innerHTML += `
        <label>
          <input type="checkbox" value="${escapeKanbanText(funcao)}">
          ${escapeKanbanText(funcao)}
        </label>
      `;
    });

  // Status em ordem operacional definida
  const ordemStatus = [
    "Não iniciado",
    "HOLD",
    "Em andamento",
    "Em aprovação",
    "Aguardando Direção",
    "Ajuste",
    "Aprovado com ajustes",
    "Aprovado",
    "Finalizado",
  ];

  [...statuses]
    .sort((a, b) => {
      const posicaoA = ordemStatus.indexOf(a);
      const posicaoB = ordemStatus.indexOf(b);

      const ordemA = posicaoA === -1 ? ordemStatus.length : posicaoA;

      const ordemB = posicaoB === -1 ? ordemStatus.length : posicaoB;

      return (
        ordemA - ordemB ||
        a.localeCompare(b, "pt-BR", {
          sensitivity: "base",
          numeric: true,
        })
      );
    })
    .forEach((status) => {
      filtroStatus.innerHTML += `
        <label>
          <input type="checkbox" value="${escapeKanbanText(status)}">
          ${escapeKanbanText(status)}
        </label>
      `;
    });

  // Restaura as seleções anteriores
  filtroObra.querySelectorAll('input[type="checkbox"]').forEach((checkbox) => {
    if (checkbox.value && obrasSelecionadas.has(checkbox.value)) {
      checkbox.checked = true;
    }
  });

  filtroFuncao
    .querySelectorAll('input[type="checkbox"]')
    .forEach((checkbox) => {
      if (checkbox.value && funcoesSelecionadas.has(checkbox.value)) {
        checkbox.checked = true;
      }
    });

  filtroStatus
    .querySelectorAll('input[type="checkbox"]')
    .forEach((checkbox) => {
      if (checkbox.value && statusSelecionados.has(checkbox.value)) {
        checkbox.checked = true;
      }
    });

  // Reaplica os eventos de filtro
  document
    .querySelectorAll(
      "#filtroObra input, #filtroFuncao input, #filtroStatus input",
    )
    .forEach((checkbox) => {
      checkbox.addEventListener("change", aplicarFiltros);
    });
}

const statusMapInvertido = {
  "to-do": "Não iniciado",
  "in-progress": "Em andamento",
  "in-review": "Em aprovação",
  "aguardando-direcao": "Aguardando Direção",
  ajuste: "Ajuste",
  aprovado: "Aprovado",
  "aprovado-ajustes": "Aprovado com ajustes",
  done: "Finalizado",
};

flatpickr("#prazoRange", {
  mode: "range",
  dateFormat: "Y-m-d",
  onChange: aplicarFiltros, // Chama a função de filtro sempre que mudar
});

const prazoInput = document.getElementById("prazoRange");
const resetBtn = document.getElementById("resetPrazo");

// Inicialmente esconde o botão
resetBtn.style.display = "none";

// Mostra/esconde o botão conforme o valor do input
prazoInput.addEventListener("input", () => {
  resetBtn.style.display = prazoInput.value ? "inline-block" : "none";
});

// Também mantém o botão escondido quando clicamos para resetar
resetBtn.addEventListener("click", () => {
  prazoInput.value = "";
  resetBtn.style.display = "none";
  aplicarFiltros(); // reaplica os filtros sem considerar o prazo
});

// Aplica os filtros selecionados
function aplicarFiltros() {
  const filtrosSelecionados = obterFiltrosSelecionadosKanban();
  const obrasSelecionadas = filtrosSelecionados.obras;
  const funcoesSelecionadas = filtrosSelecionados.funcoes;
  const statusSelecionados = filtrosSelecionados.status;

  const prazoRange = document.getElementById("prazoRange").value.split(" to "); // Flatpickr usa "to" para range
  const prazoInicio = prazoRange[0] ? new Date(prazoRange[0]) : null;
  const prazoFim = prazoRange[1] ? new Date(prazoRange[1]) : prazoInicio;

  const termoBusca = obterBuscaKanban();
  const filtrosAtivos = filtrosKanbanEstaoAtivos(filtrosSelecionados);
  if (
    filtrosAtivos &&
    chaveFiltrosKanban(filtrosSelecionados) !== kanbanFiltroResultadoKey
  ) {
    buscarTarefasKanban(termoBusca, filtrosSelecionados);
  } else if (!filtrosAtivos && kanbanFiltroResultadoKey) {
    if (termoBusca.length >= 2) {
      buscarTarefasKanban(termoBusca, filtrosSelecionados);
    } else {
      kanbanBuscaSequencia += 1;
      if (kanbanBuscaXhr) kanbanBuscaXhr.abort();
      kanbanFiltroResultadoKey = "";
      definirLoadingBuscaKanban(false);
      processarDados(kanbanPayloadAtual);
    }
  }

  document.querySelectorAll(".kanban-card").forEach((card) => {
    let mostrar = true;

    if (
      obrasSelecionadas.length &&
      !obrasSelecionadas.includes(card.dataset.obra_nome)
    )
      mostrar = false;
    if (
      funcoesSelecionadas.length &&
      !funcoesSelecionadas.includes(card.dataset.funcao_nome)
    )
      mostrar = false;
    if (
      statusSelecionados.length &&
      !statusSelecionados.includes(card.dataset.status)
    )
      mostrar = false;

    if (prazoInicio) {
      const prazoCard = card.dataset.prazo || "";
      const cardPrazo = prazoCard ? new Date(prazoCard) : null;
      if (
        !cardPrazo ||
        Number.isNaN(cardPrazo.getTime()) ||
        cardPrazo < prazoInicio ||
        cardPrazo > prazoFim
      ) {
        mostrar = false;
      }
    }

    // O card Ã© um contÃªiner flex; preservar esse display evita quebrar a
    // hierarquia vertical de tÃ­tulo, miniatura e metadados apÃ³s um filtro.
    card.style.display = mostrar ? "flex" : "none";
  });

  atualizarTaskCount();

  // ── Indicadores visuais de filtros ativos ──────────────────────────────
  const btnFilter = document.getElementById("filter");

  // Dropbtns: highlight se o grupo tem algum item selecionado
  const gruposFiltro = [
    { id: "filtroObra", lista: obrasSelecionadas },
    { id: "filtroFuncao", lista: funcoesSelecionadas },
    { id: "filtroStatus", lista: statusSelecionados },
  ];
  gruposFiltro.forEach(({ id, lista }) => {
    const container = document.getElementById(id);
    if (!container) return;
    const btn = container.closest(".dropdown")?.querySelector(".dropbtn");
    if (btn) btn.classList.toggle("tem-filtro", lista.length > 0);
  });

  // Destaca o botão prazo se houver range selecionado
  const prazoContainer = document
    .getElementById("prazoRange")
    ?.closest(".dropdown");
  const prazoBtn = prazoContainer?.querySelector(".dropbtn");
  if (prazoBtn) prazoBtn.classList.toggle("tem-filtro", !!prazoInicio);

  // Botão #filter: ativo se qualquer filtro estiver em uso
  const qualquerFiltroAtivo =
    obrasSelecionadas.length > 0 ||
    funcoesSelecionadas.length > 0 ||
    statusSelecionados.length > 0 ||
    !!prazoInicio;
  if (btnFilter)
    btnFilter.classList.toggle("filtro-ativo", qualquerFiltroAtivo);

  // ── Barra de tags de filtros ativos ────────────────────────────────────
  atualizarTagsFiltro(
    obrasSelecionadas,
    funcoesSelecionadas,
    statusSelecionados,
    prazoInicio,
    prazoFim,
  );
}

// Vincula eventos de mudança dos selects
["filtroObra", "filtroFuncao", "filtroStatus"].forEach((id) => {
  document.getElementById(id)?.addEventListener("change", aplicarFiltros);
});

// ── Barra de tags de filtros ativos ────────────────────────────────────────
function atualizarTagsFiltro(obras, funcoes, statuses, prazoInicio, prazoFim) {
  const bar = document.getElementById("filtros-ativos-bar");
  if (!bar) return;

  bar.innerHTML = "";

  const tags = [];

  obras.forEach((v) => tags.push({ label: v, grupo: "obra", valor: v }));
  funcoes.forEach((v) => tags.push({ label: v, grupo: "funcao", valor: v }));
  statuses.forEach((v) => tags.push({ label: v, grupo: "status", valor: v }));

  if (prazoInicio) {
    const fmt = (d) => d.toLocaleDateString("pt-BR");
    const label =
      prazoFim && prazoFim.getTime() !== prazoInicio.getTime()
        ? `${fmt(prazoInicio)} – ${fmt(prazoFim)}`
        : fmt(prazoInicio);
    tags.push({ label: `Prazo: ${label}`, grupo: "prazo", valor: null });
  }

  if (tags.length === 0) return;

  tags.forEach(({ label, grupo, valor }) => {
    const tag = document.createElement("span");
    tag.className = "filtro-tag";
    tag.innerHTML = `${label}<button class="remove-filtro" title="Remover filtro"><i class="ri-close-line"></i></button>`;
    tag.querySelector(".remove-filtro").addEventListener("click", () => {
      removerFiltro(grupo, valor);
    });
    bar.appendChild(tag);
  });

  const btnLimpar = document.createElement("button");
  btnLimpar.className = "limpar-todos";
  btnLimpar.textContent = "Limpar tudo";
  btnLimpar.addEventListener("click", limparTodosFiltros);
  bar.appendChild(btnLimpar);
}

function removerFiltro(grupo, valor) {
  if (grupo === "prazo") {
    const input = document.getElementById("prazoRange");
    if (input && input._flatpickr) input._flatpickr.clear();
    else if (input) input.value = "";
  } else {
    const groupMap = {
      obra: "filtroObra",
      funcao: "filtroFuncao",
      status: "filtroStatus",
    };
    const container = document.getElementById(groupMap[grupo]);
    if (container) {
      const cb = Array.from(
        container.querySelectorAll("input[type=checkbox]"),
      ).find((el) => el.value === valor);
      if (cb) cb.checked = false;
    }
  }
  aplicarFiltros();
}

function limparTodosFiltros() {
  ["filtroObra", "filtroFuncao", "filtroStatus"].forEach((id) => {
    document.querySelectorAll(`#${id} input[type=checkbox]`).forEach((cb) => {
      cb.checked = false;
    });
  });
  const prazoInput = document.getElementById("prazoRange");
  if (prazoInput) {
    if (prazoInput._flatpickr) prazoInput._flatpickr.clear();
    else prazoInput.value = "";
  }
  aplicarFiltros();
}

function formatarData(data) {
  const partes = data.split("-");
  const dataFormatada = `${partes[2]}/${partes[1]}/${partes[0]}`;
  return dataFormatada;
}

const buttons = document.querySelectorAll(".nav-left button");

buttons.forEach((btn) => {
  btn.addEventListener("click", () => {
    // Remove active de todos
    buttons.forEach((b) => b.classList.remove("active"));
    // Adiciona active no botão clicado
    btn.classList.add("active");
  });
});

const add_task = document.getElementById("add-task");
if (add_task) {
  add_task.addEventListener("click", () => {
    const modal = document.getElementById("task-modal");
    if (!modal) return;
    modal.style.display = "flex";
    modal.classList.add("active");

    // pega id do colaborador no localStorage
    const selectColab = document.getElementById("task-colab");
    console.log("colab id:", colaborador_id);
    if (!selectColab) return;
    if (Number(colaborador_id) === 9 || Number(colaborador_id) === 21) {
      selectColab.disabled = false; // libera
    } else {
      selectColab.disabled = true; // bloqueia
      selectColab.classList.add("hidden");
    }
  });
}

const form = document.getElementById("task-form");
const modal = document.getElementById("task-modal");
const closeBtn = document.getElementById("close-modal");

// Fecha o modal
closeBtn.addEventListener("click", () => {
  modal.style.display = "none";
});

// Submit AJAX
form.addEventListener("submit", (e) => {
  e.preventDefault();

  const formData = new FormData(form);

  fetch("PaginaPrincipal/addTask.php", {
    method: "POST",
    body: formData,
  })
    .then((res) => res.json())
    .then((response) => {
      if (response.success) {
        alert("✅ Tarefa adicionada com sucesso!");
        form.reset();
        modal.style.display = "none";
        // aqui você pode recarregar o Kanban
        carregarDados(colaborador_id);
      } else {
        alert("❌ Erro: " + response.message);
      }
    })
    .catch((err) => {
      console.error("Erro no fetch:", err);
      alert("Erro ao enviar tarefa.");
    });
});

const cardModal = document.getElementById("cardModal");
const modalPrazo = document.getElementById("modalPrazo");
const modalObs = document.getElementById("modalObs");
const modalPlanejamento = document.getElementById("modalPlanejamento");
const modalPrevisaoConclusao = document.getElementById(
  "modalPrevisaoConclusao",
);
const modalPrazoNecessario = document.getElementById("modalPrazoNecessario");
const modalPrevisaoFeedback = document.getElementById("modalPrevisaoFeedback");
const modalJanelaOperacional = document.getElementById(
  "modalJanelaOperacional",
);
const modalLimiteOperacional = document.getElementById(
  "modalLimiteOperacional",
);
const modalLimiteOperacionalAjuda = document.getElementById(
  "modalLimiteOperacionalAjuda",
);
const modalMotivoWrap = document.getElementById("modalMotivoWrap");
const modalMotivo = document.getElementById("modalMotivo");
const modalJustificativaWrap = document.getElementById(
  "modalJustificativaWrap",
);
const modalJustificativa = document.getElementById("modalJustificativa");
const modalJustificativaObrigatoria = document.getElementById(
  "modalJustificativaObrigatoria",
);
const modalJustificativaAjuda = document.getElementById(
  "modalJustificativaAjuda",
);
let cardSelecionado = null;
let janelaPreviewRequest = 0;

function ocultarPlanejamentoModal() {
  if (!modalPlanejamento) return;
  janelaPreviewRequest++;
  modalPlanejamento.hidden = true;
  modalPlanejamento.dataset.taskId = "";
  modalPlanejamento.dataset.cycleId = "";
  modalPlanejamento.dataset.operationalState = "";
  modalPlanejamento.dataset.r00Entregue = "";
  if (modalPrevisaoConclusao) {
    modalPrevisaoConclusao.value = "";
    modalPrevisaoConclusao.disabled = false;
  }
  if (modalPrevisaoFeedback) modalPrevisaoFeedback.textContent = "";
  if (modalJanelaOperacional) modalJanelaOperacional.hidden = true;
  if (modalMotivoWrap) modalMotivoWrap.hidden = true;
  if (modalMotivo) modalMotivo.value = "";
  if (modalJustificativaWrap) modalJustificativaWrap.hidden = true;
}

function renderizarFeedbackPrevisao(resultado) {
  if (!modalPrevisaoFeedback || !modalJustificativaWrap) return;
  const avaliacao = resultado?.evaluation || resultado || {};
  const aplicaRegra = avaliacao.aplica_regra === true;
  const estado = avaliacao.estado || "NORMAL";
  modalPlanejamento.dataset.cycleId = avaliacao.ciclo_id || "";
  modalPlanejamento.dataset.operationalState = estado;
  if (avaliacao.r00_entregue) {
    modalPlanejamento.dataset.r00Entregue = "1";
    modalJanelaOperacional.hidden = true;
    modalMotivoWrap.hidden = true;
    modalJustificativaWrap.hidden = true;
    modalMotivo.value = "";
    modalJustificativa.value = "";
    return;
  }
  if (modalPrazoNecessario) {
    modalPrazoNecessario.textContent = formatarDataPlanejamento(
      avaliacao.prazo_necessario || "",
    );
  }
  if (modalJanelaOperacional) modalJanelaOperacional.hidden = !aplicaRegra;
  if (aplicaRegra && modalLimiteOperacional) {
    modalLimiteOperacional.textContent = `Até ${formatarDataPlanejamento(avaliacao.limite_data || "")}`;
    modalLimiteOperacionalAjuda.textContent = `${avaliacao.limite_dias_uteis} ${Number(avaliacao.limite_dias_uteis) === 1 ? "dia útil" : "dias úteis"} após o início`;
  }
  const exigeJustificativa = avaliacao.exige_justificativa === true;
  if (modalMotivoWrap) modalMotivoWrap.hidden = !exigeJustificativa;
  modalJustificativaWrap.hidden = !exigeJustificativa;

  if (!aplicaRegra) {
    if (estado === "CONFLITO_PLANEJAMENTO") {
      modalPrevisaoFeedback.innerHTML = `<i class="ri-error-warning-line"></i> Sua previsão ultrapassa o prazo necessário do planejamento.<br><small>Prazo necessário: ${formatarDataPlanejamento(avaliacao.prazo_necessario || "")} · Sua previsão: ${formatarDataPlanejamento(avaliacao.previsao || "")}</small>`;
      modalPrevisaoFeedback.className = "modal-planning-feedback is-conflict";
    } else if (avaliacao.prazo_necessario) {
      modalPrevisaoFeedback.innerHTML =
        '<i class="ri-checkbox-circle-line"></i> Dentro do prazo necessário';
      modalPrevisaoFeedback.className = "modal-planning-feedback is-ok";
    } else {
      modalPrevisaoFeedback.textContent =
        "O planejamento ainda não definiu um prazo necessário para esta tarefa.";
      modalPrevisaoFeedback.className = "modal-planning-feedback is-neutral";
    }
    return;
  }
  if (estado === "NORMAL") {
    modalPrevisaoFeedback.innerHTML = avaliacao.prazo_necessario
      ? '<i class="ri-checkbox-circle-line"></i> Dentro da janela operacional e do prazo necessário'
      : '<i class="ri-checkbox-circle-line"></i> Dentro da janela operacional';
    modalPrevisaoFeedback.className = "modal-planning-feedback is-ok";
    return;
  }
  if (estado === "CONFLITO_PLANEJAMENTO") {
    modalPrevisaoFeedback.innerHTML = `<i class="ri-error-warning-line"></i> Sua previsão ultrapassa o prazo necessário do planejamento.<br><small>Prazo necessário: ${formatarDataPlanejamento(avaliacao.prazo_necessario || "")} · Sua previsão: ${formatarDataPlanejamento(avaliacao.previsao || "")}</small>`;
    modalPrevisaoFeedback.className = "modal-planning-feedback is-conflict";
    return;
  }
  modalPrevisaoFeedback.innerHTML = `<i class="ri-error-warning-line"></i> Sua previsão ultrapassa a janela operacional desta tarefa.<br><small>Janela: até ${formatarDataPlanejamento(avaliacao.limite_data || "")} · Sua previsão: ${formatarDataPlanejamento(avaliacao.previsao || "")}</small>`;
  modalPrevisaoFeedback.className = "modal-planning-feedback is-risk";
}

function preencherMotivosJanela(motivos) {
  if (!modalMotivo || !Array.isArray(motivos)) return;
  const selecionado = modalMotivo.value;
  modalMotivo.innerHTML = '<option value="">Selecione um motivo</option>';
  motivos.forEach((motivo) => {
    const option = document.createElement("option");
    option.value = motivo.codigo;
    option.textContent = motivo.label;
    option.dataset.requiresText = motivo.exige_texto ? "1" : "0";
    modalMotivo.appendChild(option);
  });
  if (selecionado) modalMotivo.value = selecionado;
  atualizarObrigatoriedadeJustificativa();
}

function atualizarObrigatoriedadeJustificativa() {
  const option = modalMotivo?.selectedOptions?.[0];
  const obrigatoria = option?.dataset.requiresText === "1";
  if (modalJustificativaObrigatoria)
    modalJustificativaObrigatoria.hidden = !obrigatoria;
  if (modalJustificativaAjuda) {
    modalJustificativaAjuda.textContent = obrigatoria
      ? "Descreva o motivo para prosseguir."
      : "Acrescente um contexto, se necessário.";
  }
}

async function atualizarFeedbackPrevisao() {
  const taskId = modalPlanejamento?.dataset.taskId;
  const previsao = modalPrevisaoConclusao?.value;
  if (!taskId || !previsao) return;
  const requestId = ++janelaPreviewRequest;
  modalPlanejamento.setAttribute("aria-busy", "true");
  modalPrevisaoFeedback.textContent = "Recalculando janela e prazo…";
  modalPrevisaoFeedback.className = "modal-planning-feedback is-neutral";
  try {
    const response = await fetch(
      `PaginaPrincipal/avaliar_janela_operacional.php?funcao_imagem_id=${encodeURIComponent(taskId)}&previsao=${encodeURIComponent(previsao)}`,
    );
    const resultado = await response.json();
    if (requestId !== janelaPreviewRequest) return;
    if (resultado?.success) {
      preencherMotivosJanela(resultado.reasons || []);
      renderizarFeedbackPrevisao(resultado);
    } else {
      throw new Error(resultado?.message || "Falha ao calcular a prévia.");
    }
  } catch (_) {
    if (requestId !== janelaPreviewRequest) return;
    modalPrevisaoFeedback.textContent =
      "Não foi possível calcular a prévia. O servidor validará novamente ao salvar.";
    modalPrevisaoFeedback.className = "modal-planning-feedback is-neutral";
  } finally {
    if (requestId === janelaPreviewRequest) {
      modalPlanejamento.removeAttribute("aria-busy");
    }
  }
}

function configurarModalPlanejamento(card) {
  if (!modalPlanejamento || !card || card.classList.contains("tarefa-criada")) {
    ocultarPlanejamentoModal();
    return false;
  }
  const disponivel = card.dataset.planningAvailable === "1";
  const modalPrazoWrap = document.querySelector(".modalPrazo");
  const prazoFallback =
    card.dataset.planningPredictionFallback || card.dataset.prazo || "";
  if (modalPrazoWrap) modalPrazoWrap.style.display = "none";
  modalPlanejamento.hidden = false;
  modalPlanejamento.dataset.taskId = card.dataset.id || "";
  modalPlanejamento.dataset.cycleId = "";
  modalPlanejamento.dataset.operationalState = "";
  modalPlanejamento.dataset.r00Entregue = card.dataset.r00Entregue || "";
  modalPrazoNecessario.textContent = formatarDataPlanejamento(
    card.dataset.planningRequiredDue || "",
  );
  modalPrevisaoConclusao.value =
    card.dataset.planningPrediction ||
    (!disponivel || card.dataset.r00Entregue === "1" ? prazoFallback : "");
  modalPrevisaoConclusao.disabled = false;
  modalJustificativa.value =
    card.dataset.r00Entregue === "1"
      ? ""
      : card.dataset.planningJustification || "";
  if (modalMotivo) modalMotivo.value = "";
  const salvarButton = document.getElementById("salvarModal");
  if (salvarButton) {
    const destinoPorColuna = {
      "to-do": "Não iniciado",
      hold: "HOLD",
      "in-progress": "Em andamento",
      "in-review": "Em aprovação",
      "aguardando-direcao": "Aguardando Direção",
      ajuste: "Ajuste",
      aprovado: "Aprovado",
      "aprovado-ajustes": "Aprovado com ajustes",
      done: "Finalizado",
    };
    const destino = destinoPorColuna[card.closest(".kanban-box")?.id] || "";
    const primeiroInicio =
      card.dataset.status === "Não iniciado" && destino === "Em andamento";
    const reabertura =
      destino === "Em andamento" &&
      ["Aprovado", "Aprovado com ajustes", "Finalizado"].includes(
        card.dataset.status,
      );
    salvarButton.textContent = primeiroInicio
      ? "Salvar previsão e iniciar"
      : reabertura
        ? "Salvar previsão e reabrir"
        : destino === card.dataset.status
          ? "Atualizar previsão"
          : "Salvar alterações";
  }
  if (modalPrevisaoConclusao.value) {
    atualizarFeedbackPrevisao();
  } else {
    modalPrevisaoFeedback.textContent =
      "Informe sua previsão para confirmar o compromisso com esta etapa.";
    modalPrevisaoFeedback.className = "modal-planning-feedback is-neutral";
    modalJustificativaWrap.hidden = true;
  }
  return true;
}

async function salvarPrevisaoPlanejamento(card) {
  if (!card || card.classList.contains("tarefa-criada")) return true;
  // Na finalização, o modal de planejamento fica oculto e o único campo
  // disponível é o prazo de entrega. Para esta etapa, ele representa a
  // previsão do colaborador e deve ser usado na mesma persistência.
  const previsaoPlanejamento = modalPrevisaoConclusao?.value?.trim() || "";
  const prazoVisivel =
    modalPrazo && modalPrazo.offsetParent !== null
      ? modalPrazo.value?.trim() || ""
      : "";
  const planejamentoVisivel =
    modalPlanejamento &&
    !modalPlanejamento.hidden &&
    modalPlanejamento.offsetParent !== null;
  // Se o prazo de entrega estiver visível, ele é a fonte da previsão desta
  // operação. Isso também evita reutilizar um valor antigo do campo oculto.
  const previsao =
    prazoVisivel || (planejamentoVisivel ? previsaoPlanejamento : "");

  if (card.dataset.planningAvailable !== "1" && !previsao) return true;
  if (!previsao && !planejamentoVisivel) return true;
  if (!previsao) {
    throw new Error("Informe sua previsão de conclusão.");
  }
  const cicloAtivo = modalPlanejamento?.dataset.cycleId;
  if (cicloAtivo) {
    if (previsao === (card.dataset.planningPrediction || "")) return true;
    const response = await fetch(
      "PaginaPrincipal/atualizar_previsao_operacional.php",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          funcao_imagem_id: Number(card.dataset.id || 0),
          previsao,
          motivo_codigo: modalMotivo?.value || null,
          motivo_texto: modalJustificativa?.value.trim() || null,
        }),
      },
    );
    const payload = await response.json();
    if (!response.ok || !payload?.success) {
      throw new Error(
        payload?.message || "Não foi possível atualizar sua previsão.",
      );
    }
    card.dataset.planningPrediction = previsao;
    return true;
  }
  if (card.dataset.planningAvailable !== "1") return true;
  const body = new URLSearchParams({
    funcao_imagem_id: card.dataset.id || "",
    previsao_conclusao: previsao,
    justificativa: modalJustificativa?.value.trim() || "",
  });
  const response = await fetch(
    "PaginaPrincipal/salvar_previsao_conclusao.php",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    },
  );
  const payload = await response.json();
  if (!response.ok || !payload?.success) {
    throw new Error(
      payload?.message || "Não foi possível salvar sua previsão.",
    );
  }
  const contexto = payload.planejamento || {};
  card.dataset.planningPrediction = contexto.previsao_colaborador || previsao;
  card.dataset.planningJustification = contexto.justificativa_previsao || "";
  card.dataset.planningDifference =
    contexto.diferenca_previsao_dias_uteis ?? "";
  return true;
}

modalPrevisaoConclusao?.addEventListener("change", atualizarFeedbackPrevisao);
modalMotivo?.addEventListener("change", atualizarObrigatoriedadeJustificativa);

function restaurarCardModalPadrao() {
  if (!cardModal) return;
  delete cardModal.dataset.confirmarPendencias;
  cardModal.querySelector("#flow-block-hold-form")?.remove();
  cardModal.querySelector("#flow-block-replan-form")?.remove();
  cardModal.classList.remove(
    "flow-block-hold-active",
    "flow-block-replan-active",
  );
}

window.flowOpenTaskModal = function (taskId) {
  const id = String(taskId || "");
  if (!id) return false;
  const card = Array.from(document.querySelectorAll(".kanban-card")).find(
    (item) => String(item.dataset.id || "") === id,
  );
  if (!card) return false;
  // Reutiliza o mesmo fluxo do cartão do Kanban (painel de detalhes, checklist
  // e validações), mas sem trocar de visão ou recarregar a página.
  card.click();
  return true;
};

function mensagemConfirmacaoPendencias(avaliacao) {
  const pendencias = Array.isArray(avaliacao?.bloqueios)
    ? avaliacao.bloqueios.map((item) => item?.label).filter(Boolean)
    : [];
  const detalhes = pendencias.length
    ? `\n\nPendências: ${pendencias.join(", ")}.`
    : "";
  return `Esta tarefa possui pendências ativas.${detalhes}\n\nDeseja continuar e colocá-la em andamento?`;
}

function bloqueiosProducao(avaliacao) {
  const bloqueios = Array.isArray(avaliacao?.bloqueios_producao)
    ? avaliacao.bloqueios_producao
    : Array.isArray(avaliacao?.bloqueios)
      ? avaliacao.bloqueios.filter(
          (item) =>
            String(item?.tipo || "")
              .trim()
              .toUpperCase() === "PRODUCAO",
        )
      : [];
  return bloqueios.map((item) => item?.label).filter(Boolean);
}

function bloqueiosAprovacao(avaliacao) {
  const bloqueios = Array.isArray(avaliacao?.bloqueios)
    ? avaliacao.bloqueios.filter(
        (item) =>
          String(item?.tipo || "")
            .trim()
            .toUpperCase() === "APROVACAO",
      )
    : [];
  return bloqueios.map((item) => item?.label).filter(Boolean);
}

function mostrarBloqueioProducao(motivos) {
  const itens = motivos
    .map((motivo) => `<li>${escapeKanbanText(motivo)}</li>`)
    .join("");
  return Swal.fire({
    icon: "error",
    title: "Início bloqueado",
    html: `
      <p>Finalize todas as pendências de Produção antes de colocar a tarefa em andamento.</p>
      ${itens ? `<ul style="text-align:left; margin:10px 0 0 20px;">${itens}</ul>` : ""}
    `,
    confirmButtonText: "Entendi",
    confirmButtonColor: "#3085d6",
  });
}

function mostrarBloqueioAprovacao(motivos) {
  const itens = motivos
    .map((motivo) => `<li>${escapeKanbanText(motivo)}</li>`)
    .join("");
  return Swal.fire({
    icon: "warning",
    title: "Aprovação pendente",
    html: `
      <p>Resolva as pendências de aprovação antes de colocar a tarefa em andamento.</p>
      ${itens ? `<ul style="text-align:left; margin:10px 0 0 20px;">${itens}</ul>` : ""}
    `,
    confirmButtonText: "Entendi",
    confirmButtonColor: "#3085d6",
  });
}

async function avaliarInicioConjuntoModelagem(modelagemId) {
  const response = await fetch(
    `PaginaPrincipal/avaliarInicioConjunto.php?modelagem_id=${encodeURIComponent(modelagemId)}`,
    { headers: { Accept: "application/json" } },
  );
  const payload = await response.json();
  if (!response.ok || payload.success === false) {
    throw new Error(
      payload.message || "Não foi possível avaliar o início conjunto.",
    );
  }
  return payload;
}

async function iniciarOperacaoAtomica(card, dados, iniciarConjunto = false) {
  const response = await fetch("PaginaPrincipal/iniciar_operacao.php", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      funcao_imagem_id: Number(card.dataset.id || 0),
      previsao: modalPrevisaoConclusao?.value?.trim() || dados.prazo || "",
      observacao: modalObs?.value || "",
      motivo_codigo: modalMotivo?.value || null,
      motivo_texto: modalJustificativa?.value.trim() || null,
      confirmar_pendencias: dados.confirmar_pendencias === 1,
      iniciar_modelagem_composicao: iniciarConjunto,
      origem_acionamento: "KANBAN",
    }),
  });
  const payload = await response.json();
  if (!response.ok || payload?.success === false) {
    const error = new Error(
      payload?.message || "Não foi possível iniciar a tarefa.",
    );
    error.payload = payload;
    throw error;
  }
  return payload;
}

// Fechar modal
document.getElementById("fecharModal").addEventListener("click", () => {
  cardModal.classList.remove("active");
  restaurarCardModalPadrao();
  cardSelecionado = null;
});

// Salvar alterações
document.getElementById("salvarModal").addEventListener("click", async () => {
  if (!cardSelecionado) return;

  const statusMap = {
    "to-do": "Não iniciado",
    hold: "HOLD",
    "in-progress": "Em andamento",
    "in-review": "Em aprovação",
    "aguardando-direcao": "Aguardando Direção",
    ajuste: "Ajuste",
    aprovado: "Aprovado",
    "aprovado-ajustes": "Aprovado com ajustes",
    done: "Finalizado",
  };
  const statusDestino =
    statusMap[cardSelecionado.closest(".kanban-box")?.id] || null;
  const statusOrigem = cardSelecionado.dataset.status || "";
  const isAnimacao = cardSelecionado.dataset.isAnimacao === "1";
  const inicioOuReaberturaAtomica =
    !cardSelecionado.classList.contains("tarefa-criada") &&
    !isAnimacao &&
    statusDestino === "Em andamento" &&
    [
      "Não iniciado",
      "Ajuste",
      "Aprovado",
      "Aprovado com ajustes",
      "Finalizado",
    ].includes(statusOrigem);
  const envioAjusteFallback =
    !cardSelecionado.classList.contains("tarefa-criada") &&
    !isAnimacao &&
    statusOrigem === "Ajuste" &&
    statusDestino === "Em aprovação";

  // Verifica se o prazo está vazio
  if (modalPrazo.offsetParent !== null && !modalPrazo.value) {
    Toastify({
      text: "Por favor, preencha o prazo antes de salvar.",
      duration: 3000,
      close: true,
      gravity: "top",
      position: "left",
      backgroundColor: "red",
    }).showToast();

    return; // interrompe o envio
  }

  if (
    !cardSelecionado.classList.contains("tarefa-criada") &&
    !inicioOuReaberturaAtomica &&
    !envioAjusteFallback
  ) {
    try {
      await salvarPrevisaoPlanejamento(cardSelecionado);
    } catch (error) {
      Toastify({
        text: error?.message || "Não foi possível salvar sua previsão.",
        duration: 4000,
        close: true,
        gravity: "top",
        position: "left",
        backgroundColor: "red",
      }).showToast();
      return;
    }
  }

  cardSelecionado.dataset.prazo = modalPrazo.value;
  cardSelecionado.dataset.observacao = modalObs.value;

  if (cardSelecionado.classList.contains("tarefa-criada")) {
    // Se for tarefa criada, atualiza via outro script
    const dadosTarefa = {
      tarefa_id: cardSelecionado.dataset.id, // ou outro atributo se necessário
      prazo: modalPrazo.value,
      observacao: modalObs.value,
      status: statusMap[cardSelecionado.closest(".kanban-box").id] || null,
    };

    $.ajax({
      type: "POST",
      url: "PaginaPrincipal/atualizaTarefa.php",
      data: dadosTarefa,
      success: function (response) {
        Toastify({
          text: "Tarefa atualizada com sucesso!",
          duration: 3000,
          close: true,
          gravity: "top",
          position: "left",
          backgroundColor: "green",
          stopOnFocus: true,
        }).showToast();
        cardModal.classList.remove("active");
        cardSelecionado = null;
        carregarDados(colaborador_id); // Recarrega o Kanban para refletir mudanças
      },
      error: function (jqXHR, textStatus, errorThrown) {
        console.error("Erro ao atualizar tarefa: " + textStatus, errorThrown);
        Toastify({
          text: "Erro ao atualizar tarefa.",
          duration: 3000,
          close: true,
          gravity: "top",
          position: "left",
          backgroundColor: "red",
          stopOnFocus: true,
        }).showToast();
      },
    });
  } else {
    // capture the original previous status from the card (provided by server as status_funcao_anterior)
    const previousStatus = (
      cardSelecionado.getAttribute("data-status-anterior") ||
      cardSelecionado.getAttribute("data-nome_status") ||
      cardSelecionado.dataset.status ||
      ""
    ).toString();

    const prazoFuncaoImagem =
      cardSelecionado.dataset.isAnimacao !== "1" &&
      modalPlanejamento &&
      !modalPlanejamento.hidden
        ? modalPrevisaoConclusao?.value?.trim() || ""
        : modalPrazo.value;
    if (envioAjusteFallback && !prazoFuncaoImagem) {
      Toastify({
        text: "Informe a previsão do ajuste antes de enviar para aprovação.",
        duration: 4000,
        close: true,
        gravity: "top",
        position: "left",
        backgroundColor: "red",
      }).showToast();
      return;
    }
    const dados = {
      imagem_id: cardSelecionado.dataset.idImagem,
      funcao_id: cardSelecionado.dataset.idFuncao,
      cardId: cardSelecionado.dataset.id,
      animacao_id: cardSelecionado.dataset.animacaoId || "",
      status: statusMap[cardSelecionado.closest(".kanban-box").id] || null,
      // Mantém a sincronização legada de funcao_imagem.prazo; a janela
      // operacional e o prazo necessário são resolvidos separadamente.
      prazo: prazoFuncaoImagem,
      observacao: modalObs.value,
      confirmar_pendencias:
        cardModal.dataset.confirmarPendencias === "1" ? 1 : 0,
    };

    const isAnimacaoCard = cardSelecionado.dataset.isAnimacao === "1";
    const saveUrl = isAnimacaoCard
      ? "PaginaPrincipal/atualizaFuncaoAnimacao.php"
      : "insereFuncao.php";

    const isNewModelagemStart =
      !isAnimacaoCard &&
      Number(dados.funcao_id) === 2 &&
      dados.status === "Em andamento" &&
      cardSelecionado.dataset.status === "Não iniciado" &&
      !cardSelecionado.dataset.workUnitId;
    if (inicioOuReaberturaAtomica) {
      const salvarButton = document.getElementById("salvarModal");
      const salvarButtonLabel = salvarButton?.textContent || "";
      let iniciarConjunto = false;
      try {
        if (isNewModelagemStart) {
          const joint = await avaliarInicioConjuntoModelagem(dados.cardId);
          if (joint.joint_start_available) {
            const choice = await Swal.fire({
              icon: "question",
              title: "Iniciar Modelagem e Composição juntas?",
              text:
                cardSelecionado.dataset.r00Entregue === "1"
                  ? "As duas tarefas serão iniciadas com a mesma previsão."
                  : "A unidade conjunta terá uma única janela operacional de 4 dias úteis.",
              showCancelButton: true,
              showDenyButton: true,
              confirmButtonText: "Iniciar juntas",
              denyButtonText: "Somente Modelagem",
              cancelButtonText: "Cancelar",
              reverseButtons: true,
            });
            if (choice.isDismissed) return;
            iniciarConjunto = choice.isConfirmed;
          }
        }
        if (salvarButton) {
          salvarButton.disabled = true;
          salvarButton.classList.add("is-loading");
          salvarButton.textContent = "Salvando e iniciando…";
        }
        const result = await iniciarOperacaoAtomica(
          cardSelecionado,
          dados,
          iniciarConjunto,
        );
        delete cardModal.dataset.confirmarPendencias;
        cardModal.classList.remove("active");
        cardSelecionado = null;
        carregarDados(colaborador_id);
        Toastify({
          text: result.message || "Previsão salva e tarefa iniciada.",
          duration: 4000,
          close: true,
          gravity: "top",
          position: "left",
          backgroundColor: "green",
        }).showToast();
        return;
      } catch (error) {
        const pendenciasProducao = bloqueiosProducao(error?.payload?.avaliacao);
        const pendenciasAprovacao = bloqueiosAprovacao(
          error?.payload?.avaliacao,
        );
        if (pendenciasAprovacao.length) {
          await mostrarBloqueioAprovacao(pendenciasAprovacao);
        } else if (pendenciasProducao.length) {
          await mostrarBloqueioProducao(pendenciasProducao);
        } else if (error?.message?.includes("pendencias de Aprovacao")) {
          await mostrarBloqueioAprovacao(["Aprovação da etapa anterior"]);
        } else {
          Toastify({
            text: error?.message || "Não foi possível iniciar a tarefa.",
            duration: 4500,
            close: true,
            gravity: "top",
            position: "left",
            backgroundColor: "red",
          }).showToast();
        }
        carregarDados(colaborador_id);
        return;
      } finally {
        if (salvarButton) {
          salvarButton.disabled = false;
          salvarButton.classList.remove("is-loading");
          salvarButton.textContent = salvarButtonLabel;
        }
      }
    }
    $.ajax({
      type: "POST",
      url: saveUrl,
      data: dados,
      success: function (response) {
        let payload = response;
        if (typeof payload === "string") {
          try {
            payload = JSON.parse(payload);
          } catch (e) {
            payload = { success: true };
          }
        }

        if (payload && (payload.error || payload.success === false)) {
          Toastify({
            text: payload.message || "Não foi possível atualizar o status.",
            duration: 4500,
            close: true,
            gravity: "top",
            position: "left",
            backgroundColor: "red",
            stopOnFocus: true,
          }).showToast();
          cardModal.classList.remove("active");
          cardSelecionado = null;
          carregarDados(colaborador_id);
          return;
        }

        Toastify({
          text: "Dados salvos com sucesso!",
          duration: 3000,
          close: true,
          gravity: "top",
          position: "left",
          backgroundColor: "green",
          stopOnFocus: true,
        }).showToast();
        delete cardModal.dataset.confirmarPendencias;
        cardModal.classList.remove("active");

        // ==== UNIFIED PAIR: also update secondary function (only when primary is representative) ====
        if (
          cardSelecionado &&
          cardSelecionado.dataset.parTipo &&
          cardSelecionado.dataset.funcaoIdSecundaria &&
          dados.status !== null &&
          (cardSelecionado.dataset.parRepresentative || "primary") === "primary"
        ) {
          $.ajax({
            type: "POST",
            url: "insereFuncao.php",
            data: {
              imagem_id: cardSelecionado.dataset.idImagem,
              funcao_id: cardSelecionado.dataset.funcaoIdSecundaria,
              status: dados.status,
              prazo: dados.prazo || "",
              confirmar_pendencias: dados.confirmar_pendencias,
            },
          });
        }
        // ==== END UNIFIED PAIR ====

        cardSelecionado = null;
        carregarDados(colaborador_id); // Recarrega o Kanban para refletir mudanças

        try {
          const novo = (dados.status || "").toString().toLowerCase();
          const prev = (previousStatus || "").toString().toLowerCase();
          if (novo === "em andamento" && prev === "aprovado com ajustes") {
            // open mind map and get data so we can show the previous function name
            abrirSidebar(dados.cardId, dados.imagem_id, "", isAnimacaoCard)
              .then((data) => {
                // ensure notifications container exists
                let notificacoesDiv = mindmapContent?.querySelector(
                  ".notificacoes-container",
                );
                if (!notificacoesDiv) {
                  notificacoesDiv = document.createElement("div");
                  notificacoesDiv.className = "notificacoes-container";
                  notificacoesDiv.innerHTML = `<h3>Notificações</h3>`;
                  const topSlot = mindmapContent?.querySelector(
                    ".slot-top .slot-inner",
                  );
                  if (topSlot) {
                    let notifBody = topSlot.querySelector(
                      ".mindmap-notifications-card .mindmap-node-body",
                    );
                    if (!notifBody) {
                      const card = document.createElement("div");
                      card.className =
                        "mindmap-card mindmap-node mindmap-notifications-card mindmap-notifications-focus";
                      const header = document.createElement("div");
                      header.className = "mindmap-node-title";
                      header.textContent = "Notificações";
                      const body = document.createElement("div");
                      body.className = "mindmap-node-body";
                      card.appendChild(header);
                      card.appendChild(body);
                      topSlot.appendChild(card);
                      notifBody = body;
                    }
                    notifBody.appendChild(notificacoesDiv);
                  }
                }

                // blur other cards while notifications exist
                if (mindmapContent)
                  mindmapContent.classList.add("mindmap-has-notifications");

                // build reminder message using function name from fetched data if available
                const funcName =
                  data &&
                  data.funcoes &&
                  data.funcoes[0] &&
                  data.funcoes[0].nome_funcao
                    ? data.funcoes[0].nome_funcao
                    : "";
                const prevReadable = previousStatus || "Aprovado com Ajustes";
                const mensagem = funcName
                  ? `Lembrete: Função "${funcName}" veio de \"${prevReadable}\". Verifique comentários/ajustes anteriores.`
                  : `Lembrete: Função veio de \"${prevReadable}\". Verifique comentários/ajustes anteriores.`;

                const reminder = document.createElement("div");
                reminder.className = "func-notif reminder";
                reminder.dataset.notId = "client-reminder-" + Date.now();

                const msgSpan = document.createElement("div");
                msgSpan.className = "msg";
                msgSpan.textContent = mensagem;

                const rightDiv = document.createElement("div");
                rightDiv.style.display = "flex";
                rightDiv.style.alignItems = "center";

                const dataSpan = document.createElement("div");
                dataSpan.className = "data";
                dataSpan.textContent = new Date().toISOString().split("T")[0];

                const markBtn = document.createElement("button");
                markBtn.className = "mark-btn";
                markBtn.textContent = "Fechar";

                function dismissReminder() {
                  try {
                    reminder.remove();
                    if (!notificacoesDiv.querySelector(".func-notif")) {
                      if (mindmapContent)
                        mindmapContent.classList.remove(
                          "mindmap-has-notifications",
                        );
                      notificacoesDiv.remove();
                    }
                  } catch (e) {
                    console.error("Erro ao remover lembrete:", e);
                  }
                }

                reminder.addEventListener("click", function (e) {
                  if (e.target === markBtn) return;
                  dismissReminder();
                });
                markBtn.addEventListener("click", function (e) {
                  e.stopPropagation();
                  dismissReminder();
                });

                rightDiv.appendChild(dataSpan);
                rightDiv.appendChild(markBtn);
                reminder.appendChild(msgSpan);
                reminder.appendChild(rightDiv);

                notificacoesDiv.insertBefore(
                  reminder,
                  notificacoesDiv.querySelector(".func-notif") || null,
                );

                // update card UI counter if present
                try {
                  const card = document.querySelector(
                    `.kanban-card[data-id="${dados.cardId}"]`,
                  );
                  if (card) {
                    let countEl = card.querySelector(".notif-count");
                    if (!countEl) {
                      const icon = document.createElement("span");
                      icon.className = "notif-icon";
                      icon.innerHTML = `<i class="ri-notification-3-line"></i><small class="notif-count">1</small>`;
                      card.querySelector(".header-kanban")?.appendChild(icon);
                    } else {
                      let n = Number(countEl.textContent || 0);
                      countEl.textContent = String(n + 1);
                    }
                  }
                } catch (e) {
                  console.error(
                    "Erro ao atualizar contador de notificação no card:",
                    e,
                  );
                }
              })
              .catch((err) =>
                console.error(
                  "Erro ao abrir sidebar para mostrar lembrete:",
                  err,
                ),
              );
          }
        } catch (e) {
          console.error("Erro na lógica pós-salvar:", e);
        }
      },
      error: async function (jqXHR, textStatus, errorThrown) {
        const payload = jqXHR.responseJSON || {};
        const pendenciasProducao = bloqueiosProducao(payload.avaliacao);
        const pendenciasAprovacao = bloqueiosAprovacao(payload.avaliacao);

        if (pendenciasAprovacao.length) {
          await mostrarBloqueioAprovacao(pendenciasAprovacao);
          return;
        }

        if (pendenciasProducao.length) {
          await mostrarBloqueioProducao(pendenciasProducao);
          return;
        }

        if (payload.avaliacao && dados.confirmar_pendencias !== 1) {
          const result = await Swal.fire({
            icon: "warning",
            title: "Pendências encontradas",
            html: mensagemConfirmacaoPendencias(payload.avaliacao).replace(
              /\n/g,
              "<br>",
            ),
            showCancelButton: true,
            confirmButtonText: "Continuar",
            cancelButtonText: "Cancelar",
            confirmButtonColor: "#3085d6",
            cancelButtonColor: "#d33",
            reverseButtons: true,
          });

          if (result.isConfirmed) {
            cardModal.dataset.confirmarPendencias = "1";
            document.getElementById("salvarModal").click();
            return;
          }
        }

        console.error("Erro ao salvar dados:", textStatus, errorThrown);

        Toastify({
          text: payload.message || payload.error || "Erro ao salvar dados.",
          duration: 3000,
          close: true,
          gravity: "top",
          position: "left",
          backgroundColor: "red",
          stopOnFocus: true,
        }).showToast();
      },
    });
  }
});

function configurarDropzone(areaId, inputId, listaId, arquivosArray) {
  const dropArea = document.getElementById(areaId);
  const fileInput = document.getElementById(inputId);

  // Funções nomeadas para poder remover depois
  function handleDrop(e) {
    e.preventDefault();
    dropArea.classList.remove("highlight");
    for (let file of e.dataTransfer.files) arquivosArray.push(file);
    renderizarLista(arquivosArray, listaId);
  }
  function handleChange() {
    for (let file of fileInput.files) arquivosArray.push(file);
    renderizarLista(arquivosArray, listaId);
  }
  function handleClick() {
    fileInput.click();
  }
  function handleDragOver(e) {
    e.preventDefault();
    dropArea.classList.add("highlight");
  }
  function handleDragLeave() {
    dropArea.classList.remove("highlight");
  }

  // Remove listeners antigos
  dropArea.removeEventListener("click", dropArea._handleClick);
  dropArea.removeEventListener("dragover", dropArea._handleDragOver);
  dropArea.removeEventListener("dragleave", dropArea._handleDragLeave);
  dropArea.removeEventListener("drop", dropArea._handleDrop);
  fileInput.removeEventListener("change", fileInput._handleChange);

  // Adiciona listeners e guarda referência para remover depois
  dropArea.addEventListener("click", handleClick);
  dropArea.addEventListener("dragover", handleDragOver);
  dropArea.addEventListener("dragleave", handleDragLeave);
  dropArea.addEventListener("drop", handleDrop);
  fileInput.addEventListener("change", handleChange);

  // Guarda referência
  dropArea._handleClick = handleClick;
  dropArea._handleDragOver = handleDragOver;
  dropArea._handleDragLeave = handleDragLeave;
  dropArea._handleDrop = handleDrop;
  fileInput._handleChange = handleChange;
}

function renderizarLista(array, listaId) {
  const lista = document.getElementById(listaId);
  lista.innerHTML = "";
  array.forEach((file, i) => {
    // Calcula o tamanho em B, KB, MB ou GB
    let tamanho = file.size;
    let tamanhoStr = "";
    if (tamanho < 1024) {
      tamanhoStr = `${tamanho} B`;
    } else if (tamanho < 1024 * 1024) {
      tamanhoStr = `${(tamanho / 1024).toFixed(1)} KB`;
    } else if (tamanho < 1024 * 1024 * 1024) {
      tamanhoStr = `${(tamanho / (1024 * 1024)).toFixed(2)} MB`;
    } else {
      tamanhoStr = `${(tamanho / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    }

    const li = document.createElement("li");
    li.innerHTML = `<div class="file-info">
            <span>${file.name} <small style="color:#888;">(${tamanhoStr})</small></span>
            <span onclick="removerArquivo(${i}, '${listaId}')" style="cursor:pointer;color: #c00;font-weight: bold;font-size: 1.2em;">×</span>
        </div>`;
    lista.appendChild(li);
  });
}

function removerArquivo(index, listaId) {
  if (listaId === "fileListPrevia") {
    imagensSelecionadas.splice(index, 1);
    renderizarLista(imagensSelecionadas, listaId);
  } else {
    arquivosFinais.splice(index, 1);
    renderizarLista(arquivosFinais, listaId);
  }
}

var idfuncao_imagem = null;
var titulo = null;
var subtitulo = null;
var obra = null;
var idimagem = null;
var nome_status = null;
var statusAnterior = null;
const dropArea = document.getElementById("drop-area");
const fileInput = document.getElementById("fileElem");
const fileList = document.getElementById("fileList");
let arquivosFinais = [];
let dataIdFuncoes = [];
let imagensSelecionadas = [];

// Inicializa Sortable nas colunas
const colunas = document.querySelectorAll(
  ".kanban-box:not(.kanban-box-pendencias) .content",
);
// A ausência temporária da biblioteca (por exemplo, CDN indisponível) não pode
// impedir a abertura/navegação do Kanban. Sem ela os cards continuam clicáveis;
// apenas o arrastar e soltar fica indisponível até o carregamento normal.
if (typeof Sortable !== "undefined") {
  colunas.forEach((col) => {
    new Sortable(col, {
      group: "kanban",
      animation: 150,
      ghostClass: "sortable-ghost",
      filter: ".no-drag",
      preventOnFilter: false,
      touchStartThreshold: 10, // move 10px antes de iniciar o drag
      onMove: function (evt) {
        const fromId = evt.from.closest(".kanban-box")?.id;
        const toId = evt.to.closest(".kanban-box")?.id;
        const dragged = evt.dragged;
        if (
          fromId === "pendencias-flowreview" ||
          toId === "pendencias-flowreview" ||
          dragged?.classList?.contains("pendencia-flowreview-card")
        ) {
          return false;
        }
        const imagemEmHold = dragged?.dataset?.imagemEmHold === "1";
        const requiresFileUpload = dragged?.dataset?.requiresFileUpload === "1";
        const holdMovel = fromId === "hold" && !imagemEmHold;

        if (imagemEmHold) return false;
        if (
          fromId === "hold" &&
          Number(dragged?.dataset?.flowBlockIssues || 0) > 0
        )
          return false;

        if (toId === "in-progress" && requiresFileUpload) return false;

        // A tarefa continua navegável e pode ser reorganizada. Requisitos
        // pendentes só são barrados na tentativa de iniciar a execução.
        if (
          toId === "in-progress" &&
          dragged?.dataset?.liberado === "0" &&
          String(dragged?.dataset?.productionBlockReasons || "").trim() !==
            "" &&
          !holdMovel
        )
          return false;

        if (
          toId === "in-progress" &&
          dragged?.dataset?.liberado === "0" &&
          !holdMovel
        )
          return true;

        if (toId === "ajuste") return false;

        if (toId === "to-do" && fromId !== "to-do") return false;

        if (fromId === "em-andamento" && toId === "to-do") return false;

        return true; // caso contrário, libera o movimento
      },
      onEnd: async function (evt) {
        const card = evt.item;
        const deColuna = evt.from.closest(".kanban-box");
        const novaColuna = evt.to.closest(".kanban-box");
        const novoIndex = evt.newIndex;
        const imagemEmHold = card?.dataset?.imagemEmHold === "1";
        const requiresFileUpload = card?.dataset?.requiresFileUpload === "1";
        const holdMovel = deColuna?.id === "hold" && !imagemEmHold;
        delete cardModal.dataset.confirmarPendencias;

        const motivosAprovacao = String(card.dataset.approvalBlockReasons || "")
          .split("||")
          .map((motivo) => motivo.trim())
          .filter(Boolean);
        if (
          deColuna?.id !== novaColuna?.id &&
          novaColuna?.id === "in-progress" &&
          motivosAprovacao.length > 0
        ) {
          evt.from.appendChild(card);
          await mostrarBloqueioAprovacao(motivosAprovacao);
          return;
        }

        if (imagemEmHold) {
          evt.from.appendChild(card);

          Swal.fire({
            icon: "warning",
            title: "Movimentação bloqueada",
            text: "Esta função não pode ser movida porque a imagem está em HOLD.",
            confirmButtonText: "OK",
            confirmButtonColor: "#3085d6",
          });

          return;
        }

        if (
          deColuna?.id !== novaColuna?.id &&
          novaColuna?.id === "in-progress" &&
          card.querySelector(".flow-block-continue-task")
        ) {
          const proximoCard = evt.from.children[evt.oldIndex] || null;
          evt.from.insertBefore(card, proximoCard);
          abrirReplanejamentoFlowBlock(card);
          return;
        }

        if (novaColuna?.id === "in-progress" && !holdMovel) {
          if (card.dataset.wipBlocked === "1") {
            evt.from.appendChild(card);
            await Swal.fire({
              icon: "info",
              title: "Conclua o trabalho atual",
              text: "Você já possui trabalho iniciado aguardando sua ação. Conclua ou avance essas tarefas antes de iniciar uma nova.",
              confirmButtonText: "Entendi",
            });
            return;
          }
          const motivosProducao = String(
            card.dataset.productionBlockReasons || "",
          )
            .split("||")
            .map((motivo) => motivo.trim())
            .filter(Boolean);

          if (motivosProducao.length > 0) {
            evt.from.appendChild(card);
            await mostrarBloqueioProducao(motivosProducao);
            return;
          }

          const motivos = String(card.dataset.requirementBlockReasons || "")
            .split("||")
            .map((motivo) => motivo.trim())
            .filter(Boolean);

          if (requiresFileUpload) {
            motivos.push("Arquivo pendente da etapa anterior");
          }

          if (motivos.length > 0) {
            const result = await Swal.fire({
              icon: "warning",
              title: "Pendências ativas",
              html: `
        <p>Esta tarefa possui as seguintes pendências:</p>
        <ul style="text-align:left; margin:10px 0 0 20px;">
          ${motivos.map((m) => `<li>${m}</li>`).join("")}
        </ul>
        <p style="margin-top:15px;">Deseja continuar e colocá-la em andamento?</p>
      `,
              showCancelButton: true,
              confirmButtonText: "Sim, continuar",
              cancelButtonText: "Cancelar",
              confirmButtonColor: "#3085d6",
              cancelButtonColor: "#d33",
            });

            if (!result.isConfirmed) {
              evt.from.appendChild(card);
              return;
            }

            cardModal.dataset.confirmarPendencias = "1";
          }
        }

        if (novaColuna?.id === "hold" && deColuna?.id !== "hold") {
          abrirFormularioFlowBlockHold(card, evt.from, evt.oldIndex);
          return;
        }

        console.log(
          `Card movido de ${deColuna.id} para ${novaColuna.id}, índice: ${novoIndex}`,
        );

        // O modal permite revisar prazo e observação antes de confirmar o novo status.
        if (deColuna.id !== novaColuna.id) {
          cardSelecionado = card;

          // Armazena coluna de origem para uso em enviarImagens (bloqueio de comentários)
          window._cardVeioDe = deColuna.id || "";

          idfuncao_imagem = card.getAttribute("data-id");
          idimagem = card.getAttribute("data-id-imagem");
          titulo = card.querySelector("h5")?.innerText || "";
          subtitulo = card.getAttribute("data-funcao_nome");
          obra = card.getAttribute("data-obra_nome");
          nome_status = card.getAttribute("data-nome_status");
          statusAnterior = card.getAttribute("data-status-anterior");

          const avisoStatusAnterior = cardModal.querySelector(
            ".modal-item.statusAnterior",
          );

          if (avisoStatusAnterior) {
            avisoStatusAnterior.hidden =
              statusAnterior !== "Aprovado com ajustes";
          }
          console.log(statusAnterior, avisoStatusAnterior?.style.display);

          // Preenche os campos comuns
          modalPrazo.value = card.dataset.prazo || "";
          modalObs.value = card.dataset.observacao || "";

          // ==== UNIFIED PAIR HANDLING ====
          const _parTipo = card.dataset.parTipo || "";
          const _idSecundaria = card.dataset.idSecundaria || "";
          const _funcaoIdSecundaria = card.dataset.funcaoIdSecundaria || "";
          const _nomeSecundaria = card.dataset.nomeSecundaria || "";
          const _parRepresentative =
            card.dataset.parRepresentative || "primary";

          // Em pares unificados, o arquivo é enviado pela tarefa de Filtro
          // de assets. Quando o cartão ainda representa o Caderno, conclui o
          // Caderno e direciona o upload para o Filtro.
          if (
            _parTipo &&
            novaColuna.id === "in-review" &&
            _parRepresentative === "primary"
          ) {
            $.ajax({
              type: "POST",
              url: "insereFuncao.php",
              data: {
                imagem_id: card.dataset.idImagem,
                funcao_id: card.dataset.idFuncao,
                status: "Finalizado",
              },
            });
            idfuncao_imagem = _idSecundaria || idfuncao_imagem;
            subtitulo = _nomeSecundaria || subtitulo;
          }

          // ==== END UNIFIED PAIR HANDLING ====

          // Reset modal: mostra tudo inicialmente
          restaurarCardModalPadrao();
          document.querySelector(".modalPrazo").style.display = "flex";
          document.querySelector(".modalObs").style.display = "flex";
          document.querySelector(".modalUploads").style.display = "flex";
          document.querySelector(".buttons").style.display = "flex";

          // Limpa listas de arquivos ao abrir o modal
          imagensSelecionadas = [];
          arquivosFinais = [];
          renderizarLista(imagensSelecionadas, "fileListPrevia");
          renderizarLista(arquivosFinais, "fileListFinal");

          // Ativar modal
          cardModal.classList.add("active");

          cardSelecionado.classList.add("selected");
          configurarDropzone(
            "drop-area-previa",
            "fileElemPrevia",
            "fileListPrevia",
            imagensSelecionadas,
          );
          configurarDropzone(
            "drop-area-final",
            "fileElemFinal",
            "fileListFinal",
            arquivosFinais,
          );
          // Garantir que as sub-etapas (prévia / arquivo final) estejam visíveis por padrão
          const etapaPreviaEl = document.getElementById("etapaPrevia");
          const etapaFinalEl = document.getElementById("etapaFinal");
          if (etapaPreviaEl) etapaPreviaEl.style.display = "";
          if (etapaFinalEl) etapaFinalEl.style.display = "";

          // Ajusta modal de acordo com a coluna de destino
          switch (novaColuna.id) {
            case "hold":
              // Apenas observação e botões
              document.querySelector(".modalPrazo").style.display = "none";
              document.querySelector(".modalUploads").style.display = "none";
              break;
            case "in-progress":
              // Apenas observação e botões
              document.querySelector(".modalUploads").style.display = "none";
              break;
            case "in-review": // "Em aprovação"
              // Mostra ambos inputs de arquivo (prévia e arquivo final)
              document.querySelector(".modalPrazo").style.display = "none";
              document.querySelector(".modalObs").style.display = "none";
              document.querySelector(".modalUploads").style.display = "flex";
              document.querySelector(".buttons").style.display = "none";
              // // Em aprovação: somente envio de PRÉVIA (esconde envio de arquivo final)
              // if (etapaPreviaEl) etapaPreviaEl.style.display = '';
              // if (etapaFinalEl) etapaFinalEl.style.display = 'none';
              break;
            case "aguardando-direcao":
              document.querySelector(".modalUploads").style.display = "none";
              break;
            case "done": // "Finalizado"
              // Mostra prazo, observação e botões
              document.querySelector(".modalPrazo").style.display = "flex";
              document.querySelector(".modalObs").style.display = "flex";
              document.querySelector(".modalUploads").style.display = "flex";
              // // Finalizado: somente envio do ARQUIVO FINAL (esconde prévias)
              // if (etapaPreviaEl) etapaPreviaEl.style.display = 'none';
              // if (etapaFinalEl) etapaFinalEl.style.display = '';
              break;
            default:
              // padrão: tudo visível
              break;
          }

          if (
            !card.classList.contains("tarefa-criada") &&
            (novaColuna.id === "in-progress" ||
              (novaColuna.id === "in-review" &&
                card.dataset.status === "Ajuste"))
          ) {
            configurarModalPlanejamento(card);
            if (
              novaColuna.id === "in-review" &&
              card.dataset.status === "Ajuste"
            ) {
              modalPrevisaoConclusao.value = "";
              modalPrevisaoFeedback.textContent =
                "Informe a previsão deste ajuste para enviá-lo à aprovação.";
              document.getElementById("salvarModal").textContent =
                "Salvar previsão e enviar";
            }
          } else {
            ocultarPlanejamentoModal();
          }

          // ✅ Sobrescreve se for tarefa-criada (regra final)
          if (card.classList.contains("tarefa-criada")) {
            document.querySelector(".modalPrazo").style.display = "flex";
            document.querySelector(".modalObs").style.display = "flex";
            document.querySelector(".buttons").style.display = "flex";
            document.querySelector(".modalUploads").style.display = "none";
            document.querySelector(".statusAnterior").style.display = "none";
          }

          // Atualiza título do modal: nome da imagem quando há uploads, senão "Editar Card"
          const _modalTitleDrag = document.getElementById("modalCardTitle");
          if (_modalTitleDrag) {
            _modalTitleDrag.textContent = card.classList.contains(
              "tarefa-criada",
            )
              ? "Editar Card"
              : titulo || "Editar Card";
          }

          // Posicionar modal ao lado da coluna de destino
          const rect = novaColuna.getBoundingClientRect();
          const modalWidth = cardModal.offsetWidth;
          const modalHeight = cardModal.offsetHeight;

          let left = rect.right + 10;
          let top = rect.top - 120; // sobe 120px

          if (left + modalWidth > window.innerWidth) {
            left = rect.left - modalWidth - 10;
          }

          if (top < 10) {
            top = 10;
          }

          if (top + modalHeight > window.innerHeight) {
            top = window.innerHeight - modalHeight - 10;
          }

          cardModal.style.left = `${left}px`;
          cardModal.style.top = `${top}px`;
        }
      },
    });
  });
} else {
  console.warn(
    "Sortable não foi carregado; o arrastar e soltar está indisponível.",
  );
}

function enviarImagens() {
  if (imagensSelecionadas.length === 0) {
    Toastify({
      text: "Selecione pelo menos uma imagem para enviar a prévia.",
      duration: 3000,
      gravity: "top",
      backgroundColor: "#f44336",
    }).showToast();
    return;
  }

  // Bloqueia reenvio quando há comentários pendentes (status Ajuste)
  // Verifica de forma assíncrona; se houver pendentes exibe alerta e aborta.
  const _doEnviar = () => {
    const formData = new FormData();
    const isAnimacaoCard = cardSelecionado?.dataset?.isAnimacao === "1";
    const tipoAnimacaoCard = cardSelecionado?.dataset?.tipoAnimacao || "";

    imagensSelecionadas.forEach((file) => formData.append("imagens[]", file));
    formData.append("tipo_tarefa", isAnimacaoCard ? "animacao" : "imagem");
    formData.append("dataIdFuncoes", idfuncao_imagem);
    if (isAnimacaoCard) {
      formData.append("funcao_animacao_id", idfuncao_imagem || "");
      formData.append(
        "animacao_id",
        cardSelecionado?.dataset?.animacaoId || "",
      );
      formData.append("tipo_animacao", tipoAnimacaoCard);
    }
    formData.append("idimagem", idimagem);
    formData.append("nome_funcao", subtitulo);
    formData.append("nome_imagem", titulo);

    const numeroImagem = titulo.match(/^\d+/)?.[0] || "";
    formData.append("numeroImagem", numeroImagem);
    formData.append("nomenclatura", obra);

    // Extrai a primeira palavra da descrição (depois da nomenclatura)
    // aceita letras maiúsculas, underscores e dígitos na nomenclatura (ex: MEN_991)
    const descricaoMatch = titulo.match(/^\d+\.\s*[A-Z0-9_]+\s+([^\s]+)/i);
    const primeiraPalavra = descricaoMatch ? descricaoMatch[1] : "";
    formData.append("primeiraPalavra", primeiraPalavra);

    const badgeId = "prev_" + Date.now();
    const _totalBytes = imagensSelecionadas.reduce((acc, f) => acc + f.size, 0);
    const _displayName =
      imagensSelecionadas.length === 1
        ? imagensSelecionadas[0].name
        : imagensSelecionadas.length + " imagens";

    const xhr = new XMLHttpRequest();
    let uploadCancelado = false;

    if (window.UploadBadge)
      window.UploadBadge.add(badgeId, _displayName, _totalBytes, xhr);

    xhr.open("POST", "uploadArquivos.php");

    xhr.upload.addEventListener("progress", (e) => {
      if (e.lengthComputable && window.UploadBadge) {
        const percent = (e.loaded / e.total) * 100;
        window.UploadBadge.phase1Progress(badgeId, percent, e.loaded, e.total);
      }
    });

    xhr.onabort = () => {
      uploadCancelado = true;
    };

    xhr.onreadystatechange = () => {
      if (xhr.readyState === 4 && !uploadCancelado) {
        try {
          const res = JSON.parse(xhr.responseText);

          if (res.error) {
            if (window.UploadBadge)
              window.UploadBadge.error(badgeId, "Erro: " + res.error);
            Toastify({
              text: "Erro: " + res.error,
              duration: 3000,
              gravity: "top",
              backgroundColor: "#f44336",
            }).showToast();
          } else {
            if (window.UploadBadge) window.UploadBadge.complete(badgeId);
            Toastify({
              text: "Prévia enviada com sucesso!",
              duration: 3000,
              gravity: "top",
              backgroundColor: "#10b981",
            }).showToast();
            carregarDados(colaborador_id);
          }
        } catch (err) {
          if (window.UploadBadge)
            window.UploadBadge.error(badgeId, "Erro ao processar resposta");
          Toastify({
            text: "Erro ao processar resposta do servidor",
            duration: 3000,
            gravity: "top",
            backgroundColor: "#f44336",
          }).showToast();
          console.error(err);
        }
      }
    };

    xhr.onerror = () => {
      if (!uploadCancelado) {
        if (window.UploadBadge)
          window.UploadBadge.error(badgeId, "Erro ao enviar prévia");
        Toastify({
          text: "Erro ao enviar prévia",
          duration: 3000,
          gravity: "top",
          backgroundColor: "#f44336",
        }).showToast();
      }
    };

    xhr.send(formData);
  }; // fim _doEnviar

  // Se a tarefa está em "Ajuste", verifica comentários pendentes no Flow Review
  if (idfuncao_imagem && window._cardVeioDe === "ajuste") {
    fetch(
      `FlowReview/verificar_comentarios_pendentes.php?funcao_imagem_id=${encodeURIComponent(idfuncao_imagem)}`,
    )
      .then((r) => r.json())
      .then((data) => {
        if (data && data.tem_pendentes) {
          Swal.fire({
            icon: "warning",
            title: "Comentários pendentes",
            html: `Existem <strong>${data.pendentes}</strong> comentário(s) não concluído(s).<br>
                   Acesse o <strong>Flow Review</strong> e marque todos os ajustes como concluídos antes de enviar uma nova versão.`,
            showCancelButton: true,
            confirmButtonText: "Ir para o Flow Review",
            cancelButtonText: "Entendido",
            confirmButtonColor: "#2563eb",
            cancelButtonColor: "#f59e0b",
          }).then((result) => {
            if (!result.isConfirmed) return;

            const nomeObraFinal = obra || "";
            localStorage.setItem(
              "fr_goto",
              JSON.stringify({
                idfuncao_imagem: idfuncao_imagem,
                nome_obra: nomeObraFinal,
              }),
            );

            // Derive ImproovWeb base dynamically so it works on both local and production
            const _p = window.location.pathname;
            const _si = _p.indexOf("/ImproovWeb");
            const _imBase =
              _si !== -1
                ? window.location.origin +
                  _p.slice(0, _si + "/ImproovWeb".length)
                : "https://improov.com.br/flow/ImproovWeb";
            const base = `${_imBase}/FlowReview/index.php`;
            const url = nomeObraFinal
              ? `${base}?obra_nome=${encodeURIComponent(nomeObraFinal)}`
              : base;
            window.open(url, "_blank");
          });
        } else {
          _doEnviar();
        }
      })
      .catch(() => _doEnviar()); // falha silenciosa: não bloqueia
  } else {
    _doEnviar();
  }
}

function enviarArquivo() {
  if (arquivosFinais.length === 0) {
    Toastify({
      text: "Selecione pelo menos um arquivo para enviar o final.",
      duration: 3000,
      gravity: "top",
      backgroundColor: "#f44336",
    }).showToast();
    return;
  }

  enfileirarArquivoFinal(
    arquivosFinais[0],
    {
      funcaoId: idfuncao_imagem,
      imagemId: idimagem,
      funcao: subtitulo,
      imagem: titulo,
      nomenclatura: obra,
      colaborador: colaborador_id,
      isAnimacao: cardSelecionado?.dataset?.isAnimacao === "1",
      animacaoId: cardSelecionado?.dataset?.animacaoId,
      tipoAnimacao: cardSelecionado?.dataset?.tipoAnimacao,
    },
    {
      queued: () => {
        cardModal.classList.remove("active");
        cardSelecionado = null;
        carregarDados(colaborador_id);
      },
      error: (message) =>
        Toastify({
          text: message,
          duration: 6000,
          gravity: "top",
          backgroundColor: "#f44336",
        }).showToast(),
    },
  );
}

function enfileirarArquivoFinal(file, tarefa, callbacks) {
  const formData = new FormData();
  formData.append("arquivo_final", file);
  formData.append("tipo_tarefa", tarefa.isAnimacao ? "animacao" : "imagem");
  if (tarefa.isAnimacao) {
    formData.append("funcao_animacao_id", tarefa.funcaoId || "");
    formData.append("animacao_id", tarefa.animacaoId || "");
    formData.append("tipo_animacao", tarefa.tipoAnimacao || "");
    formData.append("caminho_base_upload", "04.Finalizacao/Anima");
  } else {
    formData.append("dataIdFuncoes", JSON.stringify([tarefa.funcaoId]));
  }
  formData.append("idimagem", tarefa.imagemId);
  formData.append("nome_funcao", tarefa.funcao || "");
  const campoNomeImagem = tarefa.imagem || "";
  formData.append("nome_imagem", campoNomeImagem);
  formData.append("nome_imagem_original", campoNomeImagem);

  const numeroImagem = campoNomeImagem.match(/^\d+/)?.[0] || "";
  formData.append("numeroImagem", numeroImagem);
  formData.append("nomenclatura", tarefa.nomenclatura || "");
  const descricaoMatch = campoNomeImagem.match(
    /^\d+\.\s*[A-Z0-9_]+\s+([^\s]+)/i,
  );
  const primeiraPalavra = descricaoMatch ? descricaoMatch[1] : "";
  formData.append("primeiraPalavra", primeiraPalavra);
  formData.append("idcolaborador", tarefa.colaborador);

  // Gerar e persistir client_id para rastreio via WebSocket (Fase 2)
  const clientId =
    "upl_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
  try {
    localStorage.setItem("improov_client_id", clientId);
  } catch (e) {}
  formData.append("client_id", clientId);

  const xhr = new XMLHttpRequest();
  let terminal = false;
  const falhar = (message, updateBadge = true) => {
    if (terminal) return;
    terminal = true;
    window.removeEventListener("improov:uploadProgress", acompanhar);
    if (updateBadge) window.UploadBadge?.error(clientId, message);
    callbacks.error(message);
  };
  const acompanhar = ({ detail }) => {
    if (String(detail?.id) !== clientId || terminal) return;
    if (detail.status === "failed" || detail.status === "error") {
      falhar(
        detail.message || "Falha na transferência. Tente novamente.",
        false,
      );
    } else if (
      detail.status === "done" ||
      detail.status === "awaiting_approval"
    ) {
      terminal = true;
      window.removeEventListener("improov:uploadProgress", acompanhar);
      callbacks.done();
    } else {
      callbacks.transferProgress?.(detail);
    }
  };
  if (callbacks.done)
    window.addEventListener("improov:uploadProgress", acompanhar);

  if (window.UploadBadge)
    window.UploadBadge.add(clientId, file.name, file.size, xhr);
  window.improovUploadWS?.subscribe(clientId);

  const _enqueueUrl = window.IMPROOV_APP_BASE
    ? window.location.origin + window.IMPROOV_APP_BASE + "/upload_enqueue.php"
    : "upload_enqueue.php";
  xhr.open("POST", _enqueueUrl);
  xhr.setRequestHeader("X-Requested-With", "XMLHttpRequest");

  xhr.upload.addEventListener("progress", (e) => {
    if (e.lengthComputable && e.total > 0) {
      const percent = (e.loaded / e.total) * 100;
      window.UploadBadge?.phase1Progress(clientId, percent, e.loaded, e.total);
      callbacks.uploadProgress?.(Math.floor(percent));
    }
  });

  xhr.onabort = () => falhar("Envio cancelado.", false);

  xhr.onload = () => {
    if (terminal) return;
    let resultado;
    try {
      resultado = JSON.parse(xhr.responseText)?.[0];
    } catch {}

    if (
      xhr.status >= 200 &&
      xhr.status < 300 &&
      resultado?.status === "enfileirado"
    ) {
      // Fase 1 concluída — badge entra em modo "Na fila"
      // Fase 2 (transferência remota) é atualizada automaticamente via WebSocket (upload-ws.js → upload-badge.js)
      if (window.UploadBadge)
        window.UploadBadge.phase2Progress(
          clientId,
          0,
          "Na fila — aguardando transferência...",
        );
      window.improovUploadWS?.subscribe(clientId);
      callbacks.queued();
    } else {
      falhar(
        xhr.status === 413
          ? "O arquivo excede o limite de envio."
          : "Não foi possível receber o arquivo. Tente novamente.",
      );
    }
  };

  xhr.onerror = () =>
    falhar("Falha na conexão durante o envio. Tente novamente.");

  xhr.send(formData);
}

function posicionarModal() {
  const btnRect = btnFilter.getBoundingClientRect();
  const modalRect = modalFilter.getBoundingClientRect();

  const margin = 10;
  const offsetX = 20;
  const offsetY = 5;

  let left = btnRect.left + btnRect.width / 2 - modalRect.width / 2 - offsetX;

  let top = btnRect.bottom + offsetY;

  left = Math.max(
    margin,
    Math.min(left, window.innerWidth - modalRect.width - margin),
  );

  if (top + modalRect.height > window.innerHeight - margin) {
    top = btnRect.top - modalRect.height - offsetY;
  }

  top = Math.max(
    margin,
    Math.min(top, window.innerHeight - modalRect.height - margin),
  );

  modalFilter.style.left = `${left}px`;
  modalFilter.style.top = `${top}px`;
}

const btnFilter = document.getElementById("filter");
const modalFilter = document.getElementById("modalFilter");

btnFilter.addEventListener("click", function (e) {
  e.stopPropagation();

  modalFilter.classList.toggle("active");

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      posicionarModal();
    });
  });
});

// Fecha modal ao clicar fora ou pressionar Esc
document.addEventListener("click", function (e) {
  if (
    modalFilter.classList.contains("active") &&
    !modalFilter.contains(e.target) &&
    e.target !== btnFilter
  ) {
    modalFilter.classList.remove("active");
    // remove seleção dos outros
    document.querySelectorAll(".dropdown-content.show").forEach((c) => {
      c.classList.remove("show");
    });
  }
});

["click", "touchstart", "keydown"].forEach((eventType) => {
  window.addEventListener(eventType, function (event) {
    // Fecha os modais ao clicar fora ou pressionar Esc
    if (eventType === "keydown" && event.key !== "Escape") return;

    // if (event.target == cardModal || (eventType === 'keydown' && event.key === 'Escape')) {
    //     cardModal.classList.remove('active');
    // }
    // if (!cardModal.querySelector('.modal-content').contains(event.target)) {
    //     cardModal.classList.remove('active');
    // }
  });
});

document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") {
    if (modalFilter.classList.contains("active")) {
      modalFilter.classList.remove("active");
    }
    if (cardModal.classList.contains("active")) {
      cardModal.classList.remove("active");
      restaurarCardModalPadrao();
    }
  }
});

document.querySelectorAll(".dropbtn").forEach((btn) => {
  btn.addEventListener("click", function (e) {
    e.stopPropagation();

    const dropdown =
      this.closest(".dropdown").querySelector(".dropdown-content");

    const estavaAberto = dropdown.classList.contains("show");

    // Fecha todos
    document.querySelectorAll(".dropdown-content").forEach((dc) => {
      dc.classList.remove("show");
    });

    // Só abre se anteriormente estava fechado
    if (!estavaAberto) {
      dropdown.classList.add("show");
    }
  });
});

// Alterna entre Vis?o Geral e Kanban.
(function () {
  const btnOverview = document.getElementById("overviewBtn");
  const btnKanban = document.getElementById("kanbanBtn");
  const overviewSec = document.getElementById("overview-section");
  const kanbanSec = document.getElementById("kanban-section");
  const searchBar = document.querySelector(".kanban-searchbar");
  const navRight = document.querySelector("main header .nav-right");
  if (!btnOverview || !btnKanban || !overviewSec || !kanbanSec) return;

  function clearViews() {
    document.body.classList.remove("overview-active");
    if (navRight) {
      navRight.style.removeProperty("display");
      navRight.style.removeProperty("visibility");
    }
    overviewSec.style.display = "none";
    kanbanSec.style.display = "none";
    if (searchBar) searchBar.style.display = "none";
    btnOverview.classList.remove("active");
    btnKanban.classList.remove("active");
  }

  function showOverview() {
    clearViews();
    document.body.classList.add("overview-active");
    overviewSec.style.display = "block";
    btnOverview.classList.add("active");
    if (navRight) navRight.style.display = "none";
    window.FlowOverviewV1?.open?.();
  }

  function showKanban() {
    clearViews();
    kanbanSec.style.display = "grid";
    if (searchBar) searchBar.style.display = "flex";
    btnKanban.classList.add("active");
    atualizarTaskCount();
    agendarRecalculoDensidadeKanban();
  }

  const params = new URLSearchParams(window.location.search);
  if (params.get("focus_task")) showKanban();
  else showOverview();

  btnOverview.addEventListener("click", showOverview);
  btnKanban.addEventListener("click", showKanban);
  window.FlowHomeViews = { showOverview, showKanban };

  const focusTask = params.get("focus_task");
  if (focusTask && params.get("embed_task") !== "1") {
    const escaped = window.CSS?.escape
      ? window.CSS.escape(focusTask)
      : focusTask.replace(/[^0-9]/g, "");
    const focusCard = () => {
      const card = document.querySelector(`.kanban-card[data-id="${escaped}"]`);
      if (!card) return false;
      showKanban();
      card.scrollIntoView({
        behavior: "smooth",
        block: "center",
        inline: "center",
      });
      window.setTimeout(() => card.click(), 180);
      return true;
    };
    if (!focusCard()) {
      const observer = new MutationObserver(() => {
        if (focusCard()) observer.disconnect();
      });
      observer.observe(kanbanSec, { childList: true, subtree: true });
      window.setTimeout(() => observer.disconnect(), 12000);
    }
  }
})();

// -------------------------
// Modal de Imagens da Obra — réplica fiel da tabela de obra.php
// -------------------------
let currentObraId = null;
let modalDadosImagens = []; // armazena dados para filtros

// --- Tooltip compartilhado ---
const modalTooltip = (() => {
  let el = document.getElementById("modal-obra-tooltip");
  if (!el) {
    el = document.createElement("div");
    el.id = "modal-obra-tooltip";
    el.style.cssText =
      "position:fixed;z-index:9999;background:#333;color:#fff;padding:4px 8px;border-radius:4px;font-size:11px;pointer-events:none;display:none;max-width:300px;white-space:pre-wrap;";
    document.body.appendChild(el);
  }
  return el;
})();

// --- Helpers (replicados do scriptObra.js) ---
function modalFormatarDataDiaMes(data) {
  if (!data && data !== 0) return "-";
  try {
    const s = String(data).trim();
    if (s.indexOf("/") !== -1) {
      const parts = s.split("/");
      return parts.length >= 2 ? parts[0] + "/" + parts[1] : s;
    }
    const partes = s.split("-");
    if (partes.length < 3) return s;
    return partes[2] + "/" + partes[1];
  } catch (e) {
    return "-";
  }
}

function modalDisplayImageName(name) {
  if (!name && name !== 0) return "";
  const s = String(name);
  const firstSpace = s.indexOf(" ");
  if (firstSpace === -1) return s;
  const left = s.slice(0, firstSpace);
  const right = s.slice(firstSpace + 1).replace(/_/g, "/");
  return left + " " + right;
}

function modalNormalizeFilterValue(value) {
  if (value === null || value === undefined) return "";
  return String(value).trim().toLowerCase();
}

function getUnifiedStatusClass(status, scope = "auto") {
  const raw = String(status || "").trim();
  const upper = raw.toUpperCase();
  const normalized = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

  const substatusMap = {
    P00: "si-p00",
    R00: "si-r00",
    R01: "si-r01",
    R02: "si-r02",
    R03: "si-r03",
    R04: "si-r04",
    R05: "si-r05",
    EF: "si-ef",
    HOLD: "si-hold",
    TEA: "si-tea",
    REN: "si-ren",
    APR: "si-apr",
    APP: "si-app",
    RVW: "si-rvw",
    OK: "si-ok",
    "TO-DO": "si-to-do",
    FIN: "si-fin",
    DRV: "si-drv",
    RVW_DONE: "si-rvw-done",
    PRE_ALT: "si-pre-alt",
    READY_FOR_PLANNING: "si-ready-for-planning",
  };

  const etapaMap = {
    "nao iniciado": "si-to-do",
    "em andamento": "si-tea",
    "em aprovacao": "si-apr",
    "aguardando direcao": "si-drv",
    finalizado: "si-fin",
    aprovado: "si-fin",
    "aprovado com ajustes": "si-app",
    ajuste: "si-ajuste",
    hold: "si-hold",
    reprovado: "si-ajuste",
    refazendo: "si-ren",
  };

  if (scope === "substatus") return substatusMap[upper] || "si-outro";
  if (scope === "etapa") return etapaMap[normalized] || "si-outro";
  return substatusMap[upper] || etapaMap[normalized] || "si-outro";
}

// --- Status colors (imagem) ---
function modalApplyStatusImagem(cell, status, descricao) {
  const cls = getUnifiedStatusClass(status, "substatus");
  if (cls) cell.classList.add(cls);
  if (status === "HOLD") {
    cell.addEventListener("mouseenter", (event) => {
      modalTooltip.textContent =
        descricao && String(descricao).trim()
          ? descricao
          : "HOLD sem justificativa cadastrada.";
      modalTooltip.style.display = "block";
      modalTooltip.style.left = event.clientX + "px";
      modalTooltip.style.top = event.clientY - 30 + "px";
    });
    cell.addEventListener("mouseleave", () => {
      modalTooltip.style.display = "none";
    });
    cell.addEventListener("mousemove", (event) => {
      modalTooltip.style.left = event.clientX + "px";
      modalTooltip.style.top = event.clientY - 30 + "px";
    });
  }
}

// --- Status colors (funções) ---
function modalApplyStatusStyle(cell, status, colaborador) {
  if (colaborador === "Não se aplica") return;
  const cls = getUnifiedStatusClass(status, "etapa");
  cell.classList.remove(
    "si-p00",
    "si-r00",
    "si-r01",
    "si-r02",
    "si-r03",
    "si-r04",
    "si-r05",
    "si-ef",
    "si-hold",
    "si-tea",
    "si-ren",
    "si-apr",
    "si-app",
    "si-rvw",
    "si-ok",
    "si-to-do",
    "si-fin",
    "si-drv",
    "si-rvw-done",
    "si-pre-alt",
    "si-ready-for-planning",
    "si-ajuste",
    "si-outro",
  );
  cell.classList.add(cls);
}

function modalApplyStyleNone(cell, cell2, nome) {
  if (nome === "Não se aplica") {
    if (cell) {
      cell.style.backgroundColor = "#b4b4b4";
      cell.style.color = "black";
    }
    if (cell2) {
      cell2.style.backgroundColor = "#b4b4b4";
      cell2.style.color = "black";
    }
  }
}

// --- Fetch data ---
async function fetchImagesForObra(obraId) {
  try {
    const url = `Dashboard/infosObra.php?obraId=${encodeURIComponent(obraId)}`;
    const res = await fetch(url);
    const json = await res.json();
    if (!json) return [];
    return Array.isArray(json.imagens) ? json.imagens : [];
  } catch (e) {
    console.error("Erro ao buscar imagens da obra (infosObra):", e);
    return [];
  }
}

// --- Open modal ---
async function openObraImagesModal(obraId, obraNome, etapaInicial) {
  currentObraId = obraId;
  const modal = document.getElementById("obraImagesModal");
  const title = document.getElementById("obraImagesTitle");
  const expandBtn = document.getElementById("obraImagesExpand");
  const closeBtn = document.getElementById("obraImagesClose");

  if (!modal) return;
  if (title) title.textContent = `Imagens — ${obraNome || obraId}`;

  if (expandBtn) {
    expandBtn.onclick = function () {
      try {
        localStorage.setItem("obraId", String(currentObraId));
      } catch (e) {}
      window.location.href = "Dashboard/obra.php";
    };
  }

  if (closeBtn)
    closeBtn.onclick = () => {
      modal.style.display = "none";
      modalCloseFuncFilterMenu();
    };

  // Clear filters on open
  modalColaboradorFilters = {};
  modalStatusFilters = {};

  // Reset global filter selects
  [
    "modal_tipo_imagem",
    "modal_antecipada",
    "modal_status_etapa",
    "modal_status_imagem",
  ].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.selectedIndex = 0;
  });

  modal.style.display = "flex";
  await loadObraImages(obraId, etapaInicial || "");
}

// --- Colaborador / status filters per function ---
let modalColaboradorFilters = {};
let modalStatusFilters = {};
const __modalFuncFilterUI = {
  menuEl: null,
  activeFunc: null,
  activeHeader: null,
};

// --- Build table rows ---
async function loadObraImages(obraId, etapaInicial) {
  const tbody = document.querySelector("#modal-tabela-obra tbody");
  if (!tbody) return;

  tbody.innerHTML =
    '<tr><td colspan="11" style="padding:20px;text-align:center;color:#666">Carregando imagens...</td></tr>';

  const imagens = await fetchImagesForObra(obraId);
  modalDadosImagens = imagens;
  tbody.innerHTML = "";

  if (!imagens || imagens.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="11" style="padding:20px;text-align:center;color:#666">Sem imagens para exibir</td></tr>';
    return;
  }

  // Coleta valores únicos para filtros
  const statusEtapaUnicos = new Set();
  const statusUnicos = new Set();
  const tipoImagemUnicos = new Set();

  const colunas = [
    { col: "caderno", label: "Caderno" },
    { col: "filtro", label: "Filtro" },
    { col: "modelagem", label: "Modelagem" },
    { col: "composicao", label: "Composição" },
    { col: "finalizacao", label: "Finalização" },
    { col: "pos_producao", label: "Pós Produção" },
    { col: "alteracao", label: "Alteração" },
  ];

  imagens.forEach(function (item) {
    const row = document.createElement("tr");
    row.classList.add("linha-tabela");
    row.setAttribute("data-id", item.imagem_id);
    row.setAttribute("tipo-imagem", item.tipo_imagem);
    row.setAttribute("status", item.imagem_status);
    const holdMotivo = item.hold_justificativa_recente || item.descricao || "";

    // Etapa (status etapa)
    const cellStatus = document.createElement("td");
    cellStatus.textContent = item.imagem_status;
    cellStatus.setAttribute("data-field", "status_etapa");
    row.appendChild(cellStatus);
    if (!(item.imagem_status === "EF" && item.imagem_sub_status === "EF")) {
      modalApplyStatusImagem(cellStatus, item.imagem_status, holdMotivo);
    }

    // Imagem (nome)
    const cellNome = document.createElement("td");
    cellNome.textContent = modalDisplayImageName(item.imagem_nome);
    cellNome.setAttribute("antecipada", item.antecipada);
    cellNome.setAttribute("data-field", "nome_imagem");
    row.appendChild(cellNome);

    cellNome.addEventListener("mouseenter", (event) => {
      modalTooltip.textContent = modalDisplayImageName(item.imagem_nome);
      modalTooltip.style.display = "block";
      modalTooltip.style.left = event.clientX + "px";
      modalTooltip.style.top = event.clientY - 30 + "px";
    });
    cellNome.addEventListener("mouseleave", () => {
      modalTooltip.style.display = "none";
    });
    cellNome.addEventListener("mousemove", (event) => {
      modalTooltip.style.left = event.clientX + "px";
      modalTooltip.style.top = event.clientY - 30 + "px";
    });

    if (Boolean(parseInt(item.antecipada))) {
      cellNome.style.backgroundColor = "#ff9d00";
    }

    // Status (sub_status)
    const cellSubStatus = document.createElement("td");
    cellSubStatus.textContent = item.imagem_sub_status;
    cellSubStatus.setAttribute("data-field", "status_imagem");
    row.appendChild(cellSubStatus);
    if (!(item.imagem_status === "EF" && item.imagem_sub_status === "EF")) {
      modalApplyStatusImagem(cellSubStatus, item.imagem_sub_status, holdMotivo);
    }

    cellSubStatus.addEventListener("mouseenter", (event) => {
      const isHold =
        String(item.imagem_sub_status || "")
          .trim()
          .toUpperCase() === "HOLD";
      if (isHold) {
        modalTooltip.textContent =
          holdMotivo && String(holdMotivo).trim()
            ? `Motivo: ${holdMotivo}`
            : "Motivo do HOLD não informado.";
      } else {
        modalTooltip.textContent = item.nome_completo || "";
      }
      modalTooltip.style.display = "block";
      modalTooltip.style.left = event.clientX + "px";
      modalTooltip.style.top = event.clientY - 30 + "px";
    });
    cellSubStatus.addEventListener("mouseleave", () => {
      modalTooltip.style.display = "none";
    });
    cellSubStatus.addEventListener("mousemove", (event) => {
      modalTooltip.style.left = event.clientX + "px";
      modalTooltip.style.top = event.clientY - 30 + "px";
    });

    statusEtapaUnicos.add(item.imagem_status);
    statusUnicos.add(item.imagem_sub_status);
    tipoImagemUnicos.add(item.tipo_imagem);

    // Prazo
    const cellPrazo = document.createElement("td");
    let prazoText = "-";
    if (
      item.prazo &&
      typeof item.prazo === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(item.prazo)
    ) {
      prazoText = modalFormatarDataDiaMes(item.prazo);
    }
    cellPrazo.textContent = prazoText;
    cellPrazo.setAttribute("data-field", "prazo");
    row.appendChild(cellPrazo);

    // Determine unification for this row
    const cfUnificado = item.caderno_filtro_unificado == 1;

    // Colunas de funções (with pair merging)
    let ci = 0;
    while (ci < colunas.length) {
      const coluna = colunas[ci];
      const isCadernoUnif = coluna.col === "caderno" && cfUnificado;

      if (isCadernoUnif) {
        // Merge two adjacent columns into one colspan=2 cell
        const nextColuna = colunas[ci + 1];
        const colaborador = item[`${coluna.col}_colaborador`] || "-";
        const statusPrim = item[`${coluna.col}_status`] || "-";
        const statusSec = item[`${nextColuna.col}_status`] || "-";
        // Representative status: when Caderno=Finalizado, show Filtro's actual status
        const repStatus = statusPrim === "Finalizado" ? statusSec : statusPrim;

        const cellMerged = document.createElement("td");
        cellMerged.setAttribute("colspan", "2");
        cellMerged.setAttribute("data-status", repStatus);
        cellMerged.setAttribute("data-funcao", coluna.col);
        cellMerged.classList.add(
          "func-cell",
          `func-${coluna.col}`,
          "func-pair-unified",
        );
        cellMerged.innerHTML = `${colaborador} <span title="Funções unificadas" style="opacity:.7">🔗</span><br><small style="font-size:10px;opacity:.8">${statusPrim} / ${statusSec}</small>`;

        cellMerged.addEventListener("mouseenter", (event) => {
          modalTooltip.textContent = `${colaborador} — Caderno: ${statusPrim} | Filtro: ${statusSec}`;
          modalTooltip.style.display = "block";
          modalTooltip.style.left = event.clientX + "px";
          modalTooltip.style.top = event.clientY - 30 + "px";
        });
        cellMerged.addEventListener("mouseleave", () => {
          modalTooltip.style.display = "none";
        });
        cellMerged.addEventListener("mousemove", (event) => {
          modalTooltip.style.left = event.clientX + "px";
          modalTooltip.style.top = event.clientY - 30 + "px";
        });

        row.appendChild(cellMerged);
        modalApplyStyleNone(cellMerged, null, colaborador);
        if (!(item.imagem_status === "EF" && item.imagem_sub_status === "EF")) {
          modalApplyStatusStyle(cellMerged, repStatus, colaborador);
        }
        ci += 2; // skip both columns
      } else {
        // Normal single cell
        const colaborador = item[`${coluna.col}_colaborador`] || "-";
        const status = item[`${coluna.col}_status`] || "-";

        const cellColab = document.createElement("td");
        cellColab.textContent = colaborador;
        cellColab.setAttribute("data-status", status);
        cellColab.setAttribute("data-funcao", coluna.col);
        cellColab.classList.add("func-cell", `func-${coluna.col}`);

        cellColab.addEventListener("mouseenter", (event) => {
          modalTooltip.textContent =
            colaborador + (status ? " — " + status : "");
          modalTooltip.style.display = "block";
          modalTooltip.style.left = event.clientX + "px";
          modalTooltip.style.top = event.clientY - 30 + "px";
        });
        cellColab.addEventListener("mouseleave", () => {
          modalTooltip.style.display = "none";
        });
        cellColab.addEventListener("mousemove", (event) => {
          modalTooltip.style.left = event.clientX + "px";
          modalTooltip.style.top = event.clientY - 30 + "px";
        });

        row.appendChild(cellColab);
        modalApplyStyleNone(cellColab, null, colaborador);
        if (!(item.imagem_status === "EF" && item.imagem_sub_status === "EF")) {
          modalApplyStatusStyle(cellColab, status, colaborador);
        } else {
          cellColab.style.backgroundColor = "";
          cellColab.style.color = "";
        }
        ci += 1;
      }
    }

    if (item.imagem_status === "EF" && item.imagem_sub_status === "EF") {
      row.classList.add("linha-ef");
    }

    tbody.appendChild(row);
  });

  // Popula selects de filtro
  const tipoSel = document.getElementById("modal_tipo_imagem");
  const statusEtapaSel = document.getElementById("modal_status_etapa");
  const statusSel = document.getElementById("modal_status_imagem");

  if (tipoSel) {
    tipoSel.innerHTML = '<option value="0">Tipo imagem</option>';
    tipoImagemUnicos.forEach((t) => {
      const o = document.createElement("option");
      o.value = t;
      o.textContent = t;
      tipoSel.appendChild(o);
    });
  }
  if (statusEtapaSel) {
    statusEtapaSel.innerHTML = '<option value="">Etapa</option>';
    statusEtapaUnicos.forEach((s) => {
      const o = document.createElement("option");
      o.value = s;
      o.textContent = s;
      statusEtapaSel.appendChild(o);
    });
    // Pré-seleciona a etapa se fornecida (ex: "R00" vindo do banner/calendário)
    if (etapaInicial) {
      const match = Array.from(statusEtapaSel.options).find(
        (o) => o.value === etapaInicial,
      );
      if (match) statusEtapaSel.value = etapaInicial;
    }
  }
  if (statusSel) {
    statusSel.innerHTML = '<option value="">Status</option>';
    statusUnicos.forEach((s) => {
      const o = document.createElement("option");
      o.value = s;
      o.textContent = s;
      statusSel.appendChild(o);
    });
  }

  // Inicializa listeners de filtros (apenas uma vez)
  initModalFilters();
  initModalFuncHeaderFilters();
  modalFiltrarTabela();
}

// --- Global filters ---
let __modalFiltersInitialized = false;

function initModalFilters() {
  if (__modalFiltersInitialized) return;
  __modalFiltersInitialized = true;

  const ids = [
    "modal_tipo_imagem",
    "modal_antecipada",
    "modal_status_etapa",
    "modal_status_imagem",
  ];
  ids.forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("change", () => modalFiltrarTabela());
  });

  const clearBtn = document.getElementById("modalClearFilters");
  if (clearBtn) {
    clearBtn.addEventListener("click", () => {
      ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.selectedIndex = 0;
      });
      modalColaboradorFilters = {};
      modalStatusFilters = {};
      modalFiltrarTabela();
      modalUpdateFuncHeaderIndicators();
    });
  }
}

function modalReadGlobalFilters() {
  const getValue = (id) => {
    const el = document.getElementById(id);
    if (!el) return [];
    return el.value ? [el.value] : [];
  };
  return {
    tipoImagemFiltro: getValue("modal_tipo_imagem"),
    antecipadaFiltro: getValue("modal_antecipada"),
    statusEtapaImagemFiltro: getValue("modal_status_etapa"),
    statusImagemFiltro: getValue("modal_status_imagem"),
  };
}

function modalRowMatchesGlobalFilters(row, globals) {
  const tipoImagem = modalNormalizeFilterValue(
    row.getAttribute("tipo-imagem") || "",
  );
  const antecipadaTd = row.querySelector("td[antecipada]");
  const isAntecipada = antecipadaTd
    ? antecipadaTd.getAttribute("antecipada") === "1"
    : false;
  const statusEtapa =
    row.querySelector('td[data-field="status_etapa"]')?.textContent.trim() ||
    "";
  const statusImagem =
    row.querySelector('td[data-field="status_imagem"]')?.textContent.trim() ||
    "";

  if (
    globals.tipoImagemFiltro.length > 0 &&
    !globals.tipoImagemFiltro.includes("0")
  ) {
    if (
      !tipoImagem ||
      !globals.tipoImagemFiltro.some(
        (v) => modalNormalizeFilterValue(v) === tipoImagem,
      )
    )
      return false;
  }
  if (
    globals.antecipadaFiltro.length > 0 &&
    !globals.antecipadaFiltro.includes("")
  ) {
    if (
      !globals.antecipadaFiltro.some(
        (v) => (v === "1" && isAntecipada) || (v !== "1" && !isAntecipada),
      )
    )
      return false;
  }
  if (
    globals.statusImagemFiltro.length > 0 &&
    !globals.statusImagemFiltro.includes("")
  ) {
    if (!globals.statusImagemFiltro.some((v) => v === statusImagem))
      return false;
  }
  if (
    globals.statusEtapaImagemFiltro.length > 0 &&
    !globals.statusEtapaImagemFiltro.includes("")
  ) {
    if (!globals.statusEtapaImagemFiltro.some((v) => v === statusEtapa))
      return false;
  }
  return true;
}

function modalGetFuncCell(row, funcao) {
  return row.querySelector(`td[data-funcao="${funcao}"]`);
}

function modalRowMatchesFuncFilters(row, opts = {}) {
  const ignoreStatusFunc = opts.ignoreStatusFunc || null;
  for (const func of Object.keys(modalColaboradorFilters)) {
    const sel = modalColaboradorFilters[func];
    if (!sel) continue;
    const cell = modalGetFuncCell(row, func);
    const nome = cell ? cell.textContent.trim() : "";
    if (nome !== sel) return false;
  }
  for (const func of Object.keys(modalStatusFilters)) {
    if (ignoreStatusFunc && func === ignoreStatusFunc) continue;
    const selected = Array.isArray(modalStatusFilters[func])
      ? modalStatusFilters[func]
      : [];
    if (!selected.length) continue;
    const cell = modalGetFuncCell(row, func);
    const st = modalNormalizeFilterValue(
      cell ? cell.getAttribute("data-status") : "",
    );
    if (!st || !selected.includes(st)) return false;
  }
  return true;
}

function modalRowMatchesAllFilters(row, globals, opts = {}) {
  return (
    modalRowMatchesGlobalFilters(row, globals) &&
    modalRowMatchesFuncFilters(row, opts)
  );
}

function modalFiltrarTabela() {
  const tabela = document.getElementById("modal-tabela-obra");
  if (!tabela) return;
  const tbody = tabela.querySelector("tbody");
  if (!tbody) return;
  const linhas = tbody.querySelectorAll("tr.linha-tabela");
  const globals = modalReadGlobalFilters();

  let total = 0;
  linhas.forEach((row) => {
    const mostrar = modalRowMatchesAllFilters(row, globals);
    row.style.display = mostrar ? "" : "none";
    if (mostrar) total++;
  });

  const counter = document.getElementById("modal-imagens-totais");
  if (counter) counter.textContent = `Total: ${total}`;

  modalUpdateFuncHeaderIndicators();

  // Se menu de função aberto, atualiza
  if (
    __modalFuncFilterUI.activeFunc &&
    __modalFuncFilterUI.menuEl &&
    __modalFuncFilterUI.menuEl.style.display !== "none"
  ) {
    modalRenderFuncFilterMenu(__modalFuncFilterUI.activeFunc);
    modalPositionFuncFilterMenu();
  }
}

// --- Function header filter menus ---
function modalGetFuncHeaders() {
  return Array.from(
    document.querySelectorAll("#modal-tabela-obra thead th.modal-func-header"),
  );
}

function modalGetFuncHeaderByFunc(funcao) {
  return (
    modalGetFuncHeaders().find((th) => th.dataset.funcao === funcao) || null
  );
}

function modalGetFuncRows() {
  return Array.from(
    document.querySelectorAll("#modal-tabela-obra tbody tr.linha-tabela"),
  );
}

function modalUpdateFuncHeaderIndicators() {
  modalGetFuncHeaders().forEach((th) => {
    const func = th.dataset.funcao;
    const hasColab = !!modalColaboradorFilters[func];
    const hasStatus =
      Array.isArray(modalStatusFilters[func]) &&
      modalStatusFilters[func].length > 0;
    th.classList.toggle("func-filter-active", hasColab || hasStatus);
  });
}

function modalGetCollabOptions(funcao) {
  const set = new Set();
  modalGetFuncRows().forEach((row) => {
    const cell = modalGetFuncCell(row, funcao);
    const nome = cell ? cell.textContent.trim() : "";
    if (
      !nome ||
      nome === "-" ||
      modalNormalizeFilterValue(nome) === "não se aplica"
    )
      return;
    set.add(nome);
  });
  return Array.from(set).sort((a, b) => a.localeCompare(b, "pt-BR"));
}

function modalGetStatusOptions(funcao) {
  const map = new Map();
  modalGetFuncRows().forEach((row) => {
    const cell = modalGetFuncCell(row, funcao);
    const raw = cell
      ? String(cell.getAttribute("data-status") || "").trim()
      : "";
    const key = modalNormalizeFilterValue(raw);
    if (!key || key === "-" || key === "não se aplica") return;
    if (!map.has(key)) map.set(key, raw);
  });
  return Array.from(map.entries())
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

function modalGetStatusCounts(funcao) {
  const counts = {};
  const globals = modalReadGlobalFilters();
  modalGetFuncRows().forEach((row) => {
    if (!modalRowMatchesAllFilters(row, globals, { ignoreStatusFunc: funcao }))
      return;
    const cell = modalGetFuncCell(row, funcao);
    const key = modalNormalizeFilterValue(
      cell ? cell.getAttribute("data-status") || "" : "",
    );
    if (!key || key === "-" || key === "não se aplica") return;
    counts[key] = (counts[key] || 0) + 1;
  });
  return counts;
}

function modalEnsureFuncFilterMenu() {
  if (__modalFuncFilterUI.menuEl) return __modalFuncFilterUI.menuEl;
  const menu = document.createElement("div");
  menu.id = "modalFuncFilterMenu";
  menu.className = "modal-func-filter-menu";
  menu.style.display = "none";
  document.body.appendChild(menu);
  __modalFuncFilterUI.menuEl = menu;
  return menu;
}

function modalPositionFuncFilterMenu() {
  const menu = __modalFuncFilterUI.menuEl;
  const header = __modalFuncFilterUI.activeHeader;
  if (!menu || !header || menu.style.display === "none") return;
  const rect = header.getBoundingClientRect();
  const margin = 8;
  const preferredWidth = Math.max(400, Math.min(520, window.innerWidth - 24));
  menu.style.width = preferredWidth + "px";
  const menuRect = menu.getBoundingClientRect();
  let left = rect.left;
  if (left + menuRect.width > window.innerWidth - margin)
    left = window.innerWidth - menuRect.width - margin;
  if (left < margin) left = margin;
  let top = rect.bottom + 6;
  if (top + menuRect.height > window.innerHeight - margin)
    top = Math.max(margin, rect.top - menuRect.height - 6);
  menu.style.left = left + "px";
  menu.style.top = top + "px";
}

function modalCloseFuncFilterMenu() {
  if (!__modalFuncFilterUI.menuEl) return;
  __modalFuncFilterUI.menuEl.style.display = "none";
  if (__modalFuncFilterUI.activeHeader)
    __modalFuncFilterUI.activeHeader.classList.remove("func-filter-open");
  __modalFuncFilterUI.activeHeader = null;
  __modalFuncFilterUI.activeFunc = null;
}

function modalRenderFuncFilterMenu(funcao) {
  const menu = modalEnsureFuncFilterMenu();
  menu.innerHTML = "";
  const header = modalGetFuncHeaderByFunc(funcao);
  const title = header ? header.textContent.trim() : funcao;
  const collaborators = modalGetCollabOptions(funcao);
  const statusOptions = modalGetStatusOptions(funcao);
  const statusCounts = modalGetStatusCounts(funcao);
  const selectedColab = modalColaboradorFilters[funcao] || "";
  const selectedStatus = new Set(
    Array.isArray(modalStatusFilters[funcao]) ? modalStatusFilters[funcao] : [],
  );

  const topEl = document.createElement("div");
  topEl.className = "func-filter-menu-top";
  topEl.textContent = title;
  menu.appendChild(topEl);

  const body = document.createElement("div");
  body.className = "func-filter-menu-body";

  // Left: collaborators
  const left = document.createElement("div");
  left.className = "func-filter-col";
  const leftTitle = document.createElement("div");
  leftTitle.className = "func-filter-col-title";
  leftTitle.textContent = "Colaboradores";
  left.appendChild(leftTitle);

  const allColab = document.createElement("label");
  allColab.className = "func-filter-item";
  allColab.innerHTML = `<input type="radio" name="modal-func-colab-${funcao}" value="" ${!selectedColab ? "checked" : ""}> <span>Todos</span>`;
  left.appendChild(allColab);

  collaborators.forEach((nome) => {
    const item = document.createElement("label");
    item.className = "func-filter-item";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = `modal-func-colab-${funcao}`;
    input.value = nome;
    input.checked = selectedColab === nome;
    const span = document.createElement("span");
    span.textContent = nome;
    item.appendChild(input);
    item.appendChild(span);
    left.appendChild(item);
  });

  // Right: statuses
  const right = document.createElement("div");
  right.className = "func-filter-col";
  const rightTitle = document.createElement("div");
  rightTitle.className = "func-filter-col-title";
  rightTitle.textContent = "Status";
  right.appendChild(rightTitle);

  const allStatus = document.createElement("label");
  allStatus.className = "func-filter-item";
  allStatus.innerHTML = `<input type="checkbox" value="__all__" ${selectedStatus.size === 0 ? "checked" : ""}> <span>Todos</span>`;
  right.appendChild(allStatus);

  statusOptions.forEach((status) => {
    const item = document.createElement("label");
    item.className = "func-filter-item";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = status.key;
    input.checked = selectedStatus.has(status.key);
    const text = document.createElement("span");
    text.className = "func-filter-label";
    text.textContent = status.label;
    const count = document.createElement("span");
    count.className = "func-filter-count";
    count.textContent = String(statusCounts[status.key] || 0);
    item.appendChild(input);
    item.appendChild(text);
    item.appendChild(count);
    right.appendChild(item);
  });

  body.appendChild(left);
  body.appendChild(right);
  menu.appendChild(body);

  // Footer: clear
  const footer = document.createElement("div");
  footer.className = "func-filter-menu-footer";
  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "func-filter-clear";
  clearBtn.textContent = "Limpar";
  clearBtn.addEventListener("click", () => {
    delete modalColaboradorFilters[funcao];
    delete modalStatusFilters[funcao];
    modalFiltrarTabela();
    modalRenderFuncFilterMenu(funcao);
    modalUpdateFuncHeaderIndicators();
    modalPositionFuncFilterMenu();
  });
  footer.appendChild(clearBtn);
  menu.appendChild(footer);

  // Collaborator radio events
  menu
    .querySelectorAll(`input[name="modal-func-colab-${funcao}"]`)
    .forEach((input) => {
      input.addEventListener("change", () => {
        const val = input.value || "";
        if (!val) delete modalColaboradorFilters[funcao];
        else modalColaboradorFilters[funcao] = val;
        modalFiltrarTabela();
        modalRenderFuncFilterMenu(funcao);
        modalUpdateFuncHeaderIndicators();
        modalPositionFuncFilterMenu();
      });
    });

  // Status checkbox events
  right.querySelectorAll('input[type="checkbox"]').forEach((input) => {
    input.addEventListener("change", () => {
      if (input.value === "__all__") {
        delete modalStatusFilters[funcao];
      } else {
        const sel = new Set(
          Array.isArray(modalStatusFilters[funcao])
            ? modalStatusFilters[funcao]
            : [],
        );
        if (input.checked) sel.add(input.value);
        else sel.delete(input.value);
        if (sel.size > 0) modalStatusFilters[funcao] = Array.from(sel);
        else delete modalStatusFilters[funcao];
      }
      modalFiltrarTabela();
      modalRenderFuncFilterMenu(funcao);
      modalUpdateFuncHeaderIndicators();
      modalPositionFuncFilterMenu();
    });
  });
}

function modalOpenFuncFilterMenu(funcao, anchorHeader) {
  const header = anchorHeader || modalGetFuncHeaderByFunc(funcao);
  if (!header) return;
  modalEnsureFuncFilterMenu();
  if (
    __modalFuncFilterUI.activeFunc === funcao &&
    __modalFuncFilterUI.menuEl.style.display !== "none"
  ) {
    modalCloseFuncFilterMenu();
    return;
  }
  if (__modalFuncFilterUI.activeHeader)
    __modalFuncFilterUI.activeHeader.classList.remove("func-filter-open");
  __modalFuncFilterUI.activeFunc = funcao;
  __modalFuncFilterUI.activeHeader = header;
  header.classList.add("func-filter-open");
  modalRenderFuncFilterMenu(funcao);
  __modalFuncFilterUI.menuEl.style.display = "block";
  modalPositionFuncFilterMenu();
}

let __modalFuncFiltersInitialized = false;

function initModalFuncHeaderFilters() {
  if (__modalFuncFiltersInitialized) return;
  __modalFuncFiltersInitialized = true;

  modalGetFuncHeaders().forEach((th) => {
    th.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const func = th.dataset.funcao;
      if (!func) return;
      modalOpenFuncFilterMenu(func, th);
    });
  });

  // Close on outside click
  document.addEventListener("click", (ev) => {
    const menu = __modalFuncFilterUI.menuEl;
    if (!menu || menu.style.display === "none") return;
    const inMenu = menu.contains(ev.target);
    const inHeader =
      __modalFuncFilterUI.activeHeader &&
      __modalFuncFilterUI.activeHeader.contains(ev.target);
    if (!inMenu && !inHeader) modalCloseFuncFilterMenu();
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") modalCloseFuncFilterMenu();
  });

  // Reposition on scroll inside modal wrap
  const wrap = document.getElementById("obraImagesTableWrap");
  if (wrap)
    wrap.addEventListener("scroll", modalPositionFuncFilterMenu, {
      passive: true,
    });
  window.addEventListener("resize", modalPositionFuncFilterMenu);
}

// Expor para uso por outras partes
window.openObraImagesModal = openObraImagesModal;
