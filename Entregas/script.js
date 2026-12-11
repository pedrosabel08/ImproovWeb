// Determine the directory where this script is hosted so we can build
// absolute paths to the PHP endpoints. This allows the same script to be
// included from `/Entregas/...` or from `/Dashboard/...` without broken
// relative fetch calls.
const BASE = (function () {
  try {
    let src = "";
    if (document.currentScript && document.currentScript.src)
      src = document.currentScript.src;
    else {
      const scripts = document.getElementsByTagName("script");
      src =
        (scripts[scripts.length - 1] && scripts[scripts.length - 1].src) || "";
    }
    if (!src) return "./";
    const u = new URL(src, window.location.href);
    u.pathname = u.pathname.replace(/\\/g, "/").replace(/\/[^/]*$/, "/");
    return u.origin + u.pathname;
  } catch (e) {
    return "./";
  }
})();

const ENTREGAS_KPI_DEFAULT_DAYS = 30;
let entregasMotionInitial = true;

function formatarData(data) {
  if (!data) return "-";
  const partes = String(data).split("-");
  if (partes.length !== 3) return String(data);
  const dataFormatada = `${partes[2]}/${partes[1]}/${partes[0]}`;
  return dataFormatada;
}

function formatarDataHora(dataHora) {
  if (!dataHora) return "-";

  const raw = String(dataHora).trim();
  const [datePart, timePart = ""] = raw.split(" ");
  if (!datePart || !datePart.includes("-")) return raw;

  const [year, month, day] = datePart.split("-");
  const timeLabel = timePart ? ` ${timePart.slice(0, 5)}` : "";
  return `${day}/${month}/${year}${timeLabel}`;
}

function getTodayLocalDate() {
  const now = new Date();
  const tzOffset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - tzOffset).toISOString().slice(0, 10);
}

document.addEventListener("DOMContentLoaded", () => {
  const columns = document.querySelectorAll(".column");
  const modalEntrega = document.getElementById("entregaModal");
  const modalTitle = document.getElementById("modalTitulo");
  const modalEtapa = document.getElementById("modalEtapa");
  const modalPrazo = document.getElementById("modalPrazo");
  const modalProgresso = document.getElementById("modalProgresso");
  const modalReviewBatches = document.getElementById("modalReviewBatches");
  const modalCaminhoTexto = document.getElementById("modalCaminhoTexto");
  const modalImagens = document.getElementById("modalImagens");

  // global store of fetched entregas so we can filter client-side
  let entregasAll = [];
  const entregasKpiState = {
    mode: "quick",
    days: ENTREGAS_KPI_DEFAULT_DAYS,
    from: "",
    to: "",
  };

  function toInputDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function getQuickRange(days) {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - (days - 1));
    return {
      from: toInputDate(start),
      to: toInputDate(end),
    };
  }

  function formatKpiDate(dateValue) {
    if (!dateValue || !dateValue.includes("-")) return "";
    const [year, month, day] = dateValue.split("-");
    return `${day}/${month}/${year}`;
  }

  function updateEntregasKpiPeriodLabel(period) {
    if (!period || !period.current) return;
    setText(
      "entregasKpiPeriodo",
      `${formatKpiDate(period.current.from)} a ${formatKpiDate(period.current.to)}`,
    );
    if (period.previous) {
      setText(
        "entregasKpiComparacao",
        `${formatKpiDate(period.previous.from)} a ${formatKpiDate(period.previous.to)}`,
      );
    }
  }

  function setEntregasKpiLoading(isLoading) {
    const panel = document.querySelector(".kpi-panel");
    if (panel) panel.classList.toggle("is-loading", !!isLoading);
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  }

  function formatKpiNumber(value) {
    const num = Number(value || 0);
    return Number.isInteger(num)
      ? String(num)
      : num.toLocaleString("pt-BR", {
          minimumFractionDigits: 1,
          maximumFractionDigits: 1,
        });
  }

  function formatSigned(value, suffix) {
    const num = Number(value || 0);
    const sign = num > 0 ? "+" : "";
    return `${sign}${formatKpiNumber(num)}${suffix || ""}`;
  }

  function renderSparkline(id, series) {
    const svg = document.getElementById(id);
    if (!svg) return;
    const values =
      Array.isArray(series) && series.length
        ? series.map((item) => Number(item || 0))
        : [0, 0];
    const width = 120;
    const height = 34;
    const max = Math.max(...values);
    const min = Math.min(...values);
    const range = max - min || 1;
    const step = values.length > 1 ? width / (values.length - 1) : width;
    const points = values
      .map((value, index) => {
        const x = index * step;
        const y = height - ((value - min) / range) * (height - 6) - 3;
        return `${x.toFixed(2)},${y.toFixed(2)}`;
      })
      .join(" ");
    svg.innerHTML = `<polyline points="${points}" vector-effect="non-scaling-stroke"></polyline>`;
  }

  function updateKpiCard(cardKey, metric, config) {
    if (!metric) return;
    const card = document.querySelector(`[data-kpi-card="${cardKey}"]`);
    if (card) {
      card.classList.remove("is-positive", "is-negative", "is-neutral");
      card.classList.add(`is-${metric.sentiment || "neutral"}`);
    }

    const value = config.percent
      ? `${formatKpiNumber(metric.current)}%`
      : formatKpiNumber(metric.current);
    setText(config.valueId, value);

    const arrow =
      metric.trend === "up" ? "▲" : metric.trend === "down" ? "▼" : "•";
    const changeSuffix = config.percent ? " p.p." : "%";
    const changeText = config.percent
      ? formatSigned(metric.change, changeSuffix)
      : formatSigned(metric.change, changeSuffix);
    const diffText = config.percent
      ? ""
      : `${formatSigned(metric.diff, "")} ${Math.abs(Number(metric.diff || 0)) === 1 ? config.singular : config.plural}`;
    const delta = document.getElementById(config.deltaId);
    if (delta) {
      delta.innerHTML = diffText
        ? `<span>${arrow} ${changeText}</span><small>${diffText}</small>`
        : `<span>${arrow} ${changeText}</span>`;
    }

    setText(config.diffId, "vs periodo anterior");
    renderSparkline(config.sparkId, metric.series);
  }

  function buildEntregasKpiParams() {
    const params = new URLSearchParams();
    if (entregasKpiState.mode === "custom") {
      params.set("from", entregasKpiState.from);
      params.set("to", entregasKpiState.to);
    } else {
      params.set("days", String(entregasKpiState.days));
    }
    return params;
  }

  async function carregarEntregasKpis() {
    const grid = document.getElementById("entregasKpiGrid");
    if (!grid) return;

    try {
      setEntregasKpiLoading(true);
      const res = await fetch(
        BASE + "kpis_entregas.php?" + buildEntregasKpiParams().toString(),
      );
      const data = await res.json();
      if (!data || !data.success)
        throw new Error(
          data && data.error ? data.error : "Falha ao carregar KPIs",
        );

      const metrics = data.metrics || {};
      updateKpiCard("total", metrics.total, {
        valueId: "entregasKpiTotal",
        deltaId: "entregasKpiTotalDelta",
        diffId: "entregasKpiTotalDiff",
        sparkId: "entregasKpiTotalSpark",
        singular: "entrega",
        plural: "entregas",
      });
      updateKpiCard("no_prazo", metrics.no_prazo, {
        valueId: "entregasKpiNoPrazo",
        deltaId: "entregasKpiNoPrazoDelta",
        diffId: "entregasKpiNoPrazoDiff",
        sparkId: "entregasKpiNoPrazoSpark",
        singular: "entrega",
        plural: "entregas",
      });
      updateKpiCard("com_atraso", metrics.com_atraso, {
        valueId: "entregasKpiAtraso",
        deltaId: "entregasKpiAtrasoDelta",
        diffId: "entregasKpiAtrasoDiff",
        sparkId: "entregasKpiAtrasoSpark",
        singular: "entrega",
        plural: "entregas",
      });
      updateKpiCard("antecipadas", metrics.antecipadas, {
        valueId: "entregasKpiAntecipadas",
        deltaId: "entregasKpiAntecipadasDelta",
        diffId: "entregasKpiAntecipadasDiff",
        sparkId: "entregasKpiAntecipadasSpark",
        singular: "entrega",
        plural: "entregas",
      });
      updateKpiCard("pontualidade", metrics.pontualidade, {
        valueId: "entregasKpiPontualidade",
        deltaId: "entregasKpiPontualidadeDelta",
        diffId: "entregasKpiPontualidadeDiff",
        sparkId: "entregasKpiPontualidadeSpark",
        percent: true,
      });
      updateEntregasKpiPeriodLabel(data.period);
      window.FlowDeliveryCentral?.setKpis(data);
    } catch (err) {
      console.error("Erro ao carregar KPIs de entregas:", err);
    } finally {
      setEntregasKpiLoading(false);
    }
  }

  function initEntregasKpis() {
    const controls = document.querySelector('[data-kpi-controls="entregas"]');
    const customRange = document.getElementById("entregasKpiCustomRange");
    const fromInput = document.getElementById("entregasKpiDateFrom");
    const toInput = document.getElementById("entregasKpiDateTo");
    const defaultRange = getQuickRange(ENTREGAS_KPI_DEFAULT_DAYS);
    if (fromInput) fromInput.value = defaultRange.from;
    if (toInput) toInput.value = defaultRange.to;

    if (!controls) {
      carregarEntregasKpis();
      return;
    }

    controls.querySelectorAll(".kpi-period-btn").forEach((btn) => {
      btn.classList.toggle(
        "active",
        btn.dataset.days === String(ENTREGAS_KPI_DEFAULT_DAYS),
      );
    });

    controls.querySelectorAll(".kpi-period-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        controls
          .querySelectorAll(".kpi-period-btn")
          .forEach((item) => item.classList.remove("active"));
        btn.classList.add("active");

        if (btn.dataset.custom === "1") {
          entregasKpiState.mode = "custom";
          entregasKpiState.from = fromInput
            ? fromInput.value
            : defaultRange.from;
          entregasKpiState.to = toInput ? toInput.value : defaultRange.to;
          if (customRange) customRange.classList.add("is-open");
        } else {
          entregasKpiState.mode = "quick";
          entregasKpiState.days = parseInt(
            btn.dataset.days || String(ENTREGAS_KPI_DEFAULT_DAYS),
            10,
          );
          if (customRange) customRange.classList.remove("is-open");
        }

        carregarEntregasKpis();
      });
    });

    [fromInput, toInput].forEach((input) => {
      if (!input) return;
      input.addEventListener("change", () => {
        entregasKpiState.mode = "custom";
        entregasKpiState.from = fromInput ? fromInput.value : defaultRange.from;
        entregasKpiState.to = toInput ? toInput.value : defaultRange.to;
        controls.querySelectorAll(".kpi-period-btn").forEach((item) => {
          item.classList.toggle("active", item.dataset.custom === "1");
        });
        if (customRange) customRange.classList.add("is-open");
        if (entregasKpiState.from && entregasKpiState.to)
          carregarEntregasKpis();
      });
    });

    carregarEntregasKpis();
  }

  // Helper: create card element for a entrega
  function createCard(entrega) {
    if (window.FlowDeliveryCentral)
      return window.FlowDeliveryCentral.card(entrega, "tile");
    const card = document.createElement("div");
    card.classList.add("card-entrega");
    card.dataset.id = entrega.id;

    // add status-based class (use nome_etapa as canonical status)
    const statusRaw = String(
      entrega.nome_etapa ||
        entrega.kanban_status ||
        entrega.status ||
        "UNKNOWN",
    );
    const statusCode =
      statusRaw
        .trim()
        .replace(/\s+/g, "-")
        .replace(/[^\w-]/g, "")
        .toUpperCase() || "UNKNOWN";
    card.classList.add("status-" + statusCode);

    // Store extra metadata for context menu
    card.dataset.kanbanStatus = entrega.kanban_status || "";
    card.dataset.arquivada = entrega.arquivada ? "1" : "0";
    card.dataset.canUnarchive = entrega.can_unarchive ? "1" : "0";
    card.dataset.dataPrevista = entrega.data_prevista || "";
    card.dataset.statusId = entrega.status_id || "0";
    card.dataset.emHold = entrega.em_hold ? "1" : "0";
    card.dataset.motivoHold = entrega.motivo_hold || "";
    card.dataset.observacoes = entrega.observacoes || "";

    if (entrega.em_hold) card.classList.add("card-hold");

    const progress = window.FlowDeliveryModel.progress(entrega);
    const readyCount = progress.ready;
    const reviewOverdueCount = parseInt(
      entrega.review_batches_overdue || 0,
      10,
    );
    const reviewBadgeSeverity = String(
      entrega.review_badge_severity || "none",
    ).toLowerCase();
    const isConcluida = (entrega.kanban_status || "") === "concluida";
    const isHold = !!entrega.em_hold;
    const observacoes = String(entrega.observacoes || "").trim();
    const cardBadges = [];

    if (readyCount > 0 && !isHold) {
      cardBadges.push(window.FlowDeliveryCardUI.readyIndicator(progress));
    }

    if (reviewOverdueCount > 0 && !isHold) {
      const reviewTitle = `${reviewOverdueCount} lote${reviewOverdueCount > 1 ? "s" : ""} de review vencido${reviewOverdueCount > 1 ? "s" : ""}`;
      cardBadges.push(`
        <div class="review-batch-badge severity-${reviewBadgeSeverity}" title="${reviewTitle}">
          <i class="fa-solid fa-bell"></i>
          <span>${reviewOverdueCount}</span>
        </div>
      `);
    }

    card.innerHTML = `
                <div class="card-checkbox"></div>
                <div class="card-header">
                    <h4>${entrega.nomenclatura || ""} - ${entrega.nome_etapa || ""}</h4>
                    <div class="card-header-right">
                      ${isHold ? `<div class="hold-badge" title="${entrega.motivo_hold ? "Motivo: " + entrega.motivo_hold : "Em HOLD"}"><i class="fa-solid fa-pause"></i> HOLD</div>` : ""}
                      ${cardBadges.length ? `<div class="card-badges">${cardBadges.join("")}</div>` : ""}
                    </div>
                </div>
                <p><strong>Status:</strong> ${entrega.nome_etapa || entrega.status || entrega.kanban_status || ""}</p>
                <p><strong>Prazo:</strong> ${entrega.data_prevista ? formatarData(entrega.data_prevista) : "-"}</p>
                ${
                  observacoes
                    ? `<div class="observacao-badge" title="${escapeHtml(observacoes)}">
                        <i class="fa-solid fa-note-sticky"></i>
                        <span>${escapeHtml(observacoes)}</span>
                      </div>`
                    : ""
                }
                <div style="display:flex;justify-content:space-between;align-items:center;">
                    <small>${progress.delivered}/${progress.total} imagens entregues</small>
                    <strong>${progress.pct.toLocaleString("pt-BR")}%</strong>
                </div>
                ${window.FlowDeliveryCardUI.progressMarkup(progress)}
              `;

    // ${!isConcluida ? `<button class="btn-cronograma-card" title="Gerar cronograma para esta entrega"><i class="fa-solid fa-calendar-days"></i> Cronograma</button>` : ""}
    window.FlowDeliveryCardUI.animateProgress(card, progress, entrega.id);
    return card;
  }

  // Render a list of entregas into the columns
  function renderEntregas(list) {
    window.FlowDeliveryCardUI?.hideTooltip();
    const columnData = Array.from(columns, (col) => ({
      col,
      target: col.querySelector(".column-cards") || col,
      statuses: (col.dataset.status || "")
        .split(",")
        .map((s) => s.trim().toLowerCase()),
      cards: document.createDocumentFragment(),
      count: 0,
    }));

    list.forEach((entrega) => {
      const status = String(
        entrega.kanban_status || entrega.status || entrega.nome_etapa || "",
      )
        .trim()
        .toLowerCase();
      const column = columnData.find(
        (item) => status && item.statuses.includes(status),
      );
      if (!column) return;
      column.cards.appendChild(createCard(entrega));
      column.count++;
    });

    // Update column count badges and hide empty HOLD column
    columnData.forEach(({ col, target, statuses, cards, count }) => {
      target.querySelectorAll(".card-entrega").forEach((card) => card.remove());
      target.appendChild(cards);

      const statusKey = statuses[0] || "";

      const countEl = document.getElementById("count-" + statusKey);
      if (countEl) countEl.textContent = count;

      const isHoldColumn = statuses.includes("hold");

      if (isHoldColumn) {
        col.classList.toggle("is-hidden", count === 0);
      }
    });

    const board = document.getElementById("kanban");
    const cards = board ? board.querySelectorAll(".card-entrega") : [];
    if (window.FlowMotion && cards.length && cards.length <= 30) {
      window.FlowMotion.enterItems(board, {
        items: cards,
        initial: entregasMotionInitial,
        preset: "card",
      });
    }
    entregasMotionInitial = false;
  }
  // Populate filter selects (obra/status) from the fetched entregas
  function populateFiltersFrom(entregas) {
    try {
      const obraSelect = document.getElementById("filterObra");
      const statusSelect = document.getElementById("filterStatus");
      if (!obraSelect || !statusSelect) return;
      const selectedObra = obraSelect.value || "";
      const selectedStatus = statusSelect.value || "";

      // derive unique obras and statuses present in entregas
      const obras = new Map();
      const statuses = new Map();
      entregas.forEach((e) => {
        const obraId = e.obra_id || e.obraId || e.id_obra || null;
        const obraLabel = e.nomenclatura || (obraId ? `Obra ${obraId}` : "");
        if (obraId) obras.set(String(obraId), obraLabel);

        // derive status code from the same fields used in filtering/rendering
        const st = String(e.nome_etapa || "").trim();
        if (st) statuses.set(st, st);
      });

      // clear and fill obra select (keep first option) - sort by label ascending
      const obraDefault = obraSelect.querySelector("option");
      obraSelect.innerHTML = "";
      obraSelect.appendChild(obraDefault.cloneNode(true));
      // convert map to array and sort by label
      const obraArr = Array.from(obras.entries()).sort((a, b) =>
        a[1].localeCompare(b[1], "pt", { sensitivity: "base" }),
      );
      obraArr.forEach(([id, label]) => {
        const opt = document.createElement("option");
        opt.value = id;
        opt.textContent = label;
        obraSelect.appendChild(opt);
      });
      if (
        selectedObra &&
        Array.from(obraSelect.options).some((opt) => opt.value === selectedObra)
      ) {
        obraSelect.value = selectedObra;
      }

      // clear and fill status select - sort alphabetically
      const statusDefault = statusSelect.querySelector("option");
      statusSelect.innerHTML = "";
      statusSelect.appendChild(statusDefault.cloneNode(true));
      const statusArr = Array.from(statuses.values()).sort((a, b) =>
        a.localeCompare(b, "pt", { sensitivity: "base" }),
      );
      statusArr.forEach((label) => {
        const opt = document.createElement("option");
        opt.value = label;
        opt.textContent = label;
        statusSelect.appendChild(opt);
      });
      if (
        selectedStatus &&
        Array.from(statusSelect.options).some(
          (opt) => opt.value === selectedStatus,
        )
      ) {
        statusSelect.value = selectedStatus;
      }
    } catch (err) {
      console.error("Erro ao popular filtros:", err);
    }
  }

  // Apply current filter selections to the global entregasAll and render
  function applyFilters() {
    if (window.FlowDeliveryCentral) {
      window.FlowDeliveryCentral.render(entregasAll);
      return;
    }
    const obraVal = (document.getElementById("filterObra") || {}).value || "";
    const statusVal =
      (document.getElementById("filterStatus") || {}).value || "";

    const hasFilter = obraVal || statusVal;
    const btnLimpar = document.getElementById("btnLimparFiltros");
    if (btnLimpar) btnLimpar.style.display = hasFilter ? "inline-flex" : "none";

    const filtered = entregasAll.filter((e) => {
      let okObra = true;
      let okStatus = true;

      if (obraVal) {
        const oid = String(e.obra_id || e.obraId || e.id_obra || "");
        okObra = oid === String(obraVal);
      }
      if (statusVal) {
        const st = String(
          e.nome_etapa || e.kanban_status || e.status || "",
        ).trim();
        // compare normalized (case-insensitive)
        okStatus = st.toLowerCase() === String(statusVal).trim().toLowerCase();
      }
      return okObra && okStatus;
    });

    renderEntregas(filtered);
  }

  const btnLimparFiltros = document.getElementById("btnLimparFiltros");
  if (btnLimparFiltros) {
    btnLimparFiltros.addEventListener("click", () => {
      clearFilters();
      btnLimparFiltros.style.display = "none";
    });
  }

  // Clear filters UI and render all
  function clearFilters() {
    if (window.FlowDeliveryCentral) {
      window.FlowDeliveryCentral.clear();
      return;
    }
    const obraSelect = document.getElementById("filterObra");
    const statusSelect = document.getElementById("filterStatus");
    if (obraSelect) obraSelect.value = "";
    if (statusSelect) statusSelect.value = "";
    renderEntregas(entregasAll);
  }

  // Conjuntos de classificação de status/substatus (normalizados em lowercase)
  const STATUS_PENDENTE = new Set(["entrega pendente"]);
  const STATUS_ENTREGUE = new Set([
    "entregue no prazo",
    "entrega antecipada",
    "entregue com atraso",
  ]);
  const SUBSTATUS_PENDENTE = new Set(["rvw", "drv"]);

  // botão de registrar entrega
  const btnRegistrarEntrega = document.createElement("button");
  btnRegistrarEntrega.textContent = "Registrar Entrega";
  btnRegistrarEntrega.classList.add("btn-action", "btn-primary");
  modalEntrega.querySelector(".modal-footer").appendChild(btnRegistrarEntrega);

  let entregaAtualId = null;
  let entregaDados = null; // guarda dados retornados por get_entrega_item.php para uso posterior
  let reviewActionBusy = false;
  let deliveryDetailsRequest = 0;
  let deliveryPathRequest = null;
  let destroyDeliveryPathOrb = null;
  const deliveryStageIcons = {
    CADERNO_FILTRO: "fa-filter",
    MODELAGEM: "fa-cube",
    COMPOSICAO: "fa-layer-group",
    FINALIZACAO: "fa-wand-magic-sparkles",
    RENDER: "fa-server",
    POS_PRODUCAO: "fa-paintbrush",
    INDEFINIDA: "fa-circle-question",
  };

  const detailFilters = document.createElement("div");
  detailFilters.className = "delivery-detail-controls";
  detailFilters.innerHTML = `
    <div class="delivery-image-filters" role="group" aria-label="Filtros das imagens da entrega">
      <label class="delivery-filter-search">Buscar imagem<span class="delivery-search-field"><i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i><input type="search" data-image-filter="busca" placeholder="Nome ou número" autocomplete="off"></span></label>
      <label>Tipo de imagem<select data-image-filter="tipo"><option value="">Todos os tipos</option></select></label>
      <label>Etapa de produção<select data-image-filter="etapa"><option value="">Todas as etapas</option></select></label>
    </div>
    <div class="delivery-image-filters delivery-extra-filters" id="deliveryExtraFilters" hidden>
      <label>Situação da produção<select data-image-filter="situacao"><option value="">Todas as situações</option></select></label>
      <label>Status da imagem<select data-image-filter="status"><option value="">Todos os status</option></select></label>
      <label>Responsável atual<select data-image-filter="responsavel"><option value="">Todos os responsáveis</option></select></label>
    </div>
    <div class="delivery-filter-summary"><span data-image-count role="status" aria-live="polite"></span>
      <div class="delivery-filter-actions"><button type="button" class="btn-action btn-secondary" data-more-image-filters aria-expanded="false" aria-controls="deliveryExtraFilters"><i class="fa-solid fa-sliders" aria-hidden="true"></i> Mais filtros<span data-extra-filter-count></span></button>
      <button type="button" class="btn-action btn-secondary" data-clear-image-filters>Limpar filtros</button></div></div>`;
  const imagesScroll = modalImagens.closest(".delivery-images-scroll");
  (imagesScroll || modalImagens).before(detailFilters);
  const detailEmpty = document.createElement("p");
  detailEmpty.className = "delivery-filter-empty";
  detailEmpty.textContent = "Nenhuma imagem encontrada com estes filtros.";
  detailEmpty.hidden = true;
  modalImagens.after(detailEmpty);
  const normalizeImageSearch = (value) =>
    String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  const detailRows = () =>
    Array.from(
      modalImagens.querySelectorAll(".modal-imagem-item:not(.select-all-item)"),
    );
  const visibleSelectableImages = () =>
    detailRows()
      .filter((row) => !row.hidden)
      .map((row) => row.querySelector(".entrega-item-checkbox"))
      .filter((cb) => cb && !cb.disabled);

  function syncDeliveryMaster() {
    const master = document.getElementById("selectAllImagens");
    if (!master) return;
    const selectable = visibleSelectableImages();
    const checked = selectable.filter((cb) => cb.checked).length;
    master.disabled = !selectable.length;
    master.checked = selectable.length > 0 && checked === selectable.length;
    master.indeterminate = checked > 0 && checked < selectable.length;
  }

  function applyDeliveryImageFilters(clearSelection = true) {
    const values = Object.fromEntries(
      Array.from(detailFilters.querySelectorAll("[data-image-filter]")).map(
        (el) => [el.dataset.imageFilter, el.value],
      ),
    );
    const rows = detailRows();
    rows.forEach((row) => {
      const img = entregaDados?.itens?.find(
        (i) => String(i.id) === row.dataset.itemId,
      );
      if (!img) return;
      const stages = img.producao?.simultaneas || [];
      const matchStage =
        (!values.etapa && !values.situacao && !values.responsavel) ||
        stages.some(
          (stage) =>
            (!values.etapa || stage.codigo === values.etapa) &&
            (!values.situacao || stage.situacao === values.situacao) &&
            (!values.responsavel ||
              (stage.responsaveis || [{ id: stage.responsavel_id }]).some(
                (r) => String(r.id || "sem") === values.responsavel,
              )),
        );
      const status =
        row.dataset.substatusNome === "rvw_done" && row.dataset.renderEfAtendido !== "1"
          ? "RVW_DONE"
          : row.dataset.deliveryStatus;
      row.hidden = !(
        normalizeImageSearch(`${img.nome} ${img.imagem_nome || ""}`).includes(
          normalizeImageSearch(values.busca),
        ) &&
        (!values.tipo || (img.tipo_imagem || "Sem tipo") === values.tipo) &&
        (!values.status || status === values.status) &&
        matchStage
      );
      const cb = row.querySelector(".entrega-item-checkbox");
      if (clearSelection && cb && !cb.disabled) cb.checked = false;
    });
    const visible = rows.filter((row) => !row.hidden).length;
    detailFilters.querySelector("[data-image-count]").textContent =
      `Mostrando ${visible} de ${rows.length} imagens`;
    const extraCount = ["situacao", "status", "responsavel"].filter(
      (name) => values[name],
    ).length;
    detailFilters.querySelector("[data-extra-filter-count]").textContent =
      extraCount ? ` (${extraCount})` : "";
    detailEmpty.hidden = visible !== 0;
    syncDeliveryMaster();
    updateRvwBatchBar();
  }

  function initDeliveryImageFilters(reset = true) {
    const previous = Object.fromEntries(
      Array.from(detailFilters.querySelectorAll("[data-image-filter]")).map(
        (el) => [el.dataset.imageFilter, el.value],
      ),
    );
    const options = {
      tipo: new Map(),
      etapa: new Map(),
      situacao: new Map(),
      status: new Map(),
      responsavel: new Map(),
    };
    detailRows().forEach((row) => {
      const img = entregaDados.itens.find(
        (i) => String(i.id) === row.dataset.itemId,
      );
      if (!img) return;
      options.tipo.set(
        img.tipo_imagem || "Sem tipo",
        img.tipo_imagem || "Sem tipo",
      );
      const status =
        row.dataset.substatusNome === "rvw_done" && row.dataset.renderEfAtendido !== "1"
          ? "RVW_DONE"
          : row.dataset.deliveryStatus;
      options.status.set(status, status);
      (img.producao?.simultaneas || []).forEach((e) => {
        options.etapa.set(e.codigo, e.nome);
        options.situacao.set(e.situacao, e.situacao_nome);
        (
          e.responsaveis || [{ id: e.responsavel_id, nome: e.responsavel_nome }]
        ).forEach((r) =>
          options.responsavel.set(
            String(r.id || "sem"),
            r.nome || "Sem responsável",
          ),
        );
      });
    });
    detailFilters.querySelector('[data-image-filter="busca"]').value = "";
    Object.entries(options).forEach(([name, entries]) => {
      const select = detailFilters.querySelector(
        `[data-image-filter="${name}"]`,
      );
      const placeholder = select.options[0].text;
      select.replaceChildren(new Option(placeholder, ""));
      [...entries]
        .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"))
        .forEach(([value, label]) => select.add(new Option(label, value)));
      if (!reset && entries.has(previous[name])) select.value = previous[name];
    });
    if (!reset)
      detailFilters.querySelector('[data-image-filter="busca"]').value =
        previous.busca;
    if (reset) {
      detailFilters.querySelector(".delivery-extra-filters").hidden = true;
      detailFilters
        .querySelector("[data-more-image-filters]")
        .setAttribute("aria-expanded", "false");
    }
    applyDeliveryImageFilters();
  }
  detailFilters
    .querySelector("[data-more-image-filters]")
    .addEventListener("click", (event) => {
      const extra = detailFilters.querySelector(".delivery-extra-filters");
      extra.hidden = !extra.hidden;
      event.currentTarget.setAttribute("aria-expanded", String(!extra.hidden));
    });
  detailFilters.addEventListener("input", () => applyDeliveryImageFilters());
  detailFilters
    .querySelector("[data-clear-image-filters]")
    .addEventListener("click", () => {
      detailFilters.querySelectorAll("[data-image-filter]").forEach((el) => {
        el.value = "";
      });
      applyDeliveryImageFilters();
    });

  async function loadDeliveryPath(id) {
    if (!modalCaminhoTexto) return;
    deliveryPathRequest?.abort();
    destroyDeliveryPathOrb?.();
    const controller = new AbortController();
    deliveryPathRequest = controller;
    const copy = document.getElementById("btnCopiarCaminho");
    if (copy) copy.disabled = true;
    modalCaminhoTexto.dataset.path = "";
    modalCaminhoTexto.textContent = "Buscando pasta da obra";
    let orb = document.getElementById("deliveryPathOrb");
    if (!orb) {
      orb = document.createElement("canvas");
      orb.id = "deliveryPathOrb";
      orb.className = "delivery-path-orb";
      orb.setAttribute("data-thinking-orb", "");
      orb.setAttribute("data-orb-state", "composing");
      orb.setAttribute("aria-label", "Buscando pasta da obra");
      orb.setAttribute("role", "img");
      modalCaminhoTexto.before(orb);
    }
    orb.hidden = false;
    const destroy = window.thinkingOrbs?.(orb);
    destroyDeliveryPathOrb = destroy;
    try {
      const res = await fetch(
        BASE + `get_caminho_entrega.php?id=${encodeURIComponent(id)}`,
        { signal: controller.signal },
      );
      const data = await res.json();
      if (
        controller !== deliveryPathRequest ||
        String(entregaAtualId) !== String(id)
      )
        return;
      const path = res.ok ? data.caminho_entrega : null;
      modalCaminhoTexto.dataset.path = path || "";
      modalCaminhoTexto.textContent =
        path || data.mensagem || "Caminho não identificado";
      modalCaminhoTexto.title = modalCaminhoTexto.textContent;
      if (copy) copy.disabled = !path;
    } catch (error) {
      if (error.name !== "AbortError" && controller === deliveryPathRequest)
        modalCaminhoTexto.textContent = "Caminho não identificado";
    } finally {
      if (controller === deliveryPathRequest) {
        destroy?.();
        orb.hidden = true;
      }
    }
  }

  modalImagens.addEventListener("click", (event) => {
    const label = event.target.closest("label.imagem_nome");
    if (!label) return;
    const img = entregaDados?.itens?.find(
      (i) =>
        String(i.id) === label.closest(".modal-imagem-item")?.dataset.itemId,
    );
    const e = img?.producao?.atual;
    showMiniImagePanel(
      e
        ? {
            nome_funcao: e.nome,
            status: e.situacao_nome,
            nome_colaborador: e.responsavel_nome,
            prazo: e.prazo,
            producao: img.producao,
          }
        : null,
      label.dataset.imagemId,
      label,
    );
  });
  modalImagens.addEventListener("keydown", (event) => {
    if (
      event.target.matches("label.imagem_nome") &&
      ["Enter", " "].includes(event.key)
    ) {
      event.preventDefault();
      event.target.click();
    }
  });

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => {
      switch (char) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        case "'":
          return "&#039;";
        default:
          return char;
      }
    });
  }

  function summarizeReviewBatches(batches) {
    const summary = {
      total: Array.isArray(batches) ? batches.length : 0,
      overdue: 0,
      pending: 0,
      snoozed: 0,
    };

    (batches || []).forEach((batch) => {
      const status = String(batch.billing_status || batch.batch_status || "")
        .trim()
        .toUpperCase();

      if (status === "PENDING") summary.pending += 1;
      if (status === "SNOOZED") summary.snoozed += 1;
      if (status === "OVERDUE" || status === "NOTIFIED") summary.overdue += 1;
    });

    return summary;
  }

  function getReviewBatchSeverity(batch) {
    const status = String(batch.billing_status || batch.batch_status || "")
      .trim()
      .toUpperCase();
    const overdueDays = parseInt(batch.overdue_days || 0, 10);

    if (status === "OVERDUE" || status === "NOTIFIED") {
      return overdueDays >= 7 ? "critical" : "warning";
    }

    if (status === "PENDING" || status === "SNOOZED") {
      return "pending";
    }

    return "none";
  }

  function getReviewBatchStatusLabel(status) {
    const normalized = String(status || "")
      .trim()
      .toUpperCase();
    const labels = {
      PENDING: "Dentro do SLA",
      OVERDUE: "Vencido",
      NOTIFIED: "Cobrado",
      SNOOZED: "Pausado",
      RESOLVED: "Resolvido",
      IGNORED: "Ignorado",
      OPEN: "Aberto",
    };

    return labels[normalized] || normalized || "—";
  }

  function getReviewBatchActionMeta(action) {
    const meta = {
      notify: {
        label: "Cobrar",
        icon: "fa-bell",
        className: "is-notify",
      },
      snooze: {
        label: "Snooze",
        icon: "fa-clock",
        className: "is-snooze",
      },
      resolve: {
        label: "Resolver",
        icon: "fa-check",
        className: "is-resolve",
      },
      ignore: {
        label: "Ignorar",
        icon: "fa-ban",
        className: "is-ignore",
      },
    };

    return meta[action] || null;
  }

  function normalizeReviewBatchItems(batch) {
    const items = Array.isArray(batch?.items) ? batch.items : [];
    const seen = new Set();

    return items.filter((item) => {
      const imageId = Number(item?.imagem_id || 0);
      const key = imageId > 0 ? `img:${imageId}` : `row:${item?.id || ""}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function getReviewBatchImageCount(batch) {
    const items = normalizeReviewBatchItems(batch);
    if (items.length > 0) return items.length;
    return Math.max(parseInt(batch?.total_items || 0, 10) || 0, 0);
  }

  function getReviewBatchItemState(item) {
    const statusText = String(
      item?.nome_substatus ||
        item?.nome_status ||
        item?.entrega_item_status ||
        "",
    ).trim();
    const normalized = statusText
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

    if (
      !item?.is_active ||
      /aprov|finaliz|conclu|entregue|resolvid/.test(normalized)
    ) {
      return { label: statusText || "Finalizada", className: "is-done" };
    }

    if (/andamento|progresso|rvw|drv|review|revis/.test(normalized)) {
      return { label: statusText || "Em andamento", className: "is-progress" };
    }

    return {
      label: statusText || "Em andamento",
      className: item?.is_active ? "is-progress" : "is-muted",
    };
  }

  function renderReviewBatchImagesBlock(batch) {
    const items = normalizeReviewBatchItems(batch);
    const batchId = Number(batch?.id || 0);
    const listHtml = items.length
      ? items
          .map((item) => {
            const state = getReviewBatchItemState(item);
            const itemName =
              item?.nome || item?.item_nome || item?.imagem_nome || "Imagem";
            const imageCode = item?.imagem_id ? `#${item.imagem_id}` : "";
            const title = imageCode ? `${imageCode} - ${itemName}` : itemName;

            return `
              <li class="review-batch-image-item">
                <span class="review-batch-image-name">${escapeHtml(title)}</span>
                <span class="review-batch-image-state ${state.className}">
                  <span class="review-batch-image-dot"></span>
                  ${escapeHtml(state.label)}
                </span>
              </li>
            `;
          })
          .join("")
      : `<li class="review-batch-image-item is-empty">Nenhuma imagem vinculada.</li>`;

    return `
      <div class="review-batch-images">
        <button class="btn-review-images-toggle" type="button" data-review-batch-id="${batchId}" aria-expanded="false">
          <i class="fa-solid fa-chevron-down"></i>
          <span>Ver imagens</span>
        </button>
        <div class="review-batch-images-panel" hidden>
          <ul class="review-batch-images-list">${listHtml}</ul>
        </div>
      </div>
    `;
  }

  function renderReviewBatchPanel(data) {
    if (!modalReviewBatches) return;

    if (!data || data.review_batches_enabled === false) {
      modalReviewBatches.innerHTML = "";
      modalReviewBatches.style.display = "none";
      return;
    }

    const batches = Array.isArray(data.review_batches)
      ? data.review_batches
      : [];
    const isEfEntrega = Number(data.status_id || 0) === 6;
    const deliveryPreAltButton =
      isEfEntrega && !batches.length
        ? `
          <button class="btn-action btn-review-pre-alt" data-delivery-pre-alt="1" type="button">
            <i class="fa-solid fa-code-branch"></i> Adicionar entrega à Pré-Alteração
          </button>
        `
        : "";
    const summary =
      data.review_batches_summary || summarizeReviewBatches(batches);

    modalReviewBatches.style.display = "block";

    const summaryHtml = `
      <div class="review-batches-summary">
        <span class="review-summary-pill">${summary.total || 0} lote${summary.total === 1 ? "" : "s"}</span>
        <span class="review-summary-pill is-warning">${summary.overdue || 0} vencido${summary.overdue === 1 ? "" : "s"}</span>
        <span class="review-summary-pill is-accent">${summary.pending || 0} no SLA</span>
        <span class="review-summary-pill is-muted">${summary.snoozed || 0} pausado${summary.snoozed === 1 ? "" : "s"}</span>
      </div>
    `;

    const listHtml = batches.length
      ? batches
          .map((batch) => {
            const severity = getReviewBatchSeverity(batch);
            const status = String(
              batch.billing_status || batch.batch_status || "PENDING",
            )
              .trim()
              .toUpperCase();
            const statusLabel = getReviewBatchStatusLabel(status);
            const allowedActions = Array.isArray(batch.allowed_actions)
              ? batch.allowed_actions
              : [];
            const actionButtons = allowedActions
              .map((action) => {
                const meta = getReviewBatchActionMeta(action);
                if (!meta) return "";
                return `
                  <button class="btn-action btn-review-action ${meta.className}" data-action="${action}" data-review-batch-id="${batch.id}">
                    <i class="fa-solid ${meta.icon}"></i> ${meta.label}
                  </button>
                `;
              })
              .join("");
            const preAltButton = isEfEntrega
              ? `
                  <button class="btn-action btn-review-pre-alt" data-review-batch-id="${batch.id}" type="button">
                    <i class="fa-solid fa-code-branch"></i> Adicionar à Pré-Alteração
                  </button>
                `
              : "";

            const noteText = batch.last_action_note
              ? `<div class="review-batch-note">${escapeHtml(batch.last_action_note)}</div>`
              : "";
            const resolvedText = batch.resolved_reason
              ? `<div class="review-batch-note">Motivo: ${escapeHtml(batch.resolved_reason)}</div>`
              : "";
            const imageCount = getReviewBatchImageCount(batch);
            const imageLabel = `${imageCount} ${imageCount === 1 ? "imagem" : "imagens"}`;
            const overdueText =
              parseInt(batch.overdue_days || 0, 10) > 0
                ? `${batch.overdue_days} dia(s) sem resposta`
                : `SLA até ${formatarDataHora(batch.due_at)}`;

            return `
              <div class="review-batch-card severity-${severity}" data-review-batch-id="${batch.id}">
                <div class="review-batch-main">
                  <div class="review-batch-title-row">
                    <div class="review-batch-title">${escapeHtml(formatarData(batch.data_entrega_lote))}</div>
                    <span class="review-batch-status status-${status.toLowerCase()}">${statusLabel}</span>
                  </div>
                  <div class="review-batch-meta">
                    <span><i class="fa-solid fa-camera"></i> ${imageLabel}</span>
                    <span><i class="fa-solid fa-hourglass-half"></i> ${overdueText}</span>
                    <span><i class="fa-solid fa-bell"></i> ${batch.notification_count || 0} cobrança(s)</span>
                    <span><i class="fa-solid fa-calendar-day"></i> Entregue em ${formatarData(batch.data_entrega_lote)}</span>
                  </div>
                  ${renderReviewBatchImagesBlock(batch)}
                  ${batch.snooze_until ? `<div class="review-batch-note">Snooze até ${formatarDataHora(batch.snooze_until)}</div>` : ""}
                  ${batch.last_notification_at ? `<div class="review-batch-note">Última cobrança em ${formatarDataHora(batch.last_notification_at)}</div>` : ""}
                  ${noteText}
                  ${resolvedText}
                </div>
                <div class="review-batch-actions">
                  ${actionButtons}${preAltButton || (!actionButtons ? `<span class="review-batch-empty-inline">Sem ações disponíveis</span>` : "")}
                </div>
              </div>
            `;
          })
          .join("")
      : '<div class="review-batch-empty">Nenhum lote de review associado a esta entrega.</div>';

    modalReviewBatches.innerHTML = `
      <div class="review-batches-panel-inner">
        <div class="review-batches-header">
          <div>
            <span class="review-batches-eyebrow"><i class="fa-solid fa-bell"></i> Cobrança de review</span>
            <h3 class="review-batches-title">Lotes aguardando retorno do cliente</h3>
          </div>
          <div class="review-batches-header-actions">
            ${summaryHtml}
            ${deliveryPreAltButton}
          </div>
        </div>
        <div class="review-batches-list">${listHtml}</div>
      </div>
    `;
  }

  function getDefaultSnoozeDateTimeLocal() {
    const base = new Date();
    base.setDate(base.getDate() + 2);
    base.setHours(0, 0, 0, 0);
    const tzOffset = base.getTimezoneOffset() * 60000;
    return new Date(base.getTime() - tzOffset).toISOString().slice(0, 16);
  }

  function findReviewBatchById(reviewBatchId) {
    const batches = Array.isArray(entregaDados?.review_batches)
      ? entregaDados.review_batches
      : [];

    return (
      batches.find((batch) => Number(batch?.id) === Number(reviewBatchId)) ||
      null
    );
  }

  function isP00ReviewBatch(batch) {
    if (String(batch?.batch_kind || "").toUpperCase() === "P00") {
      return true;
    }

    if (Number(batch?.p00_item_count || 0) > 0) {
      return true;
    }

    return Array.isArray(batch?.items)
      ? batch.items.some((item) => Number(item?.p00_versao_id || 0) > 0)
      : false;
  }

  async function promptReviewBatchActionPayload(action, batch = null) {
    if (action === "notify") {
      const result = await FlowAlert.input({
        title: "Registrar cobrança?",
        field: {
          type: "text",
          label: "Observação opcional",
          placeholder: "Ex.: cliente acionado por WhatsApp",
        },
        confirmText: "Cobrar",
        cancelText: "Cancelar",
      });

      if (!result.isConfirmed) return null;
      return {
        action,
        note: (result.value || "").trim(),
      };
    }

    if (action === "snooze") {
      const result = await FlowAlert.form({
        title: "Pausar cobrança",
        fields: [
          {
            name: "snooze_until",
            type: "datetime-local",
            label: "Pausar até",
            value: getDefaultSnoozeDateTimeLocal(),
            required: true,
          },
          {
            name: "note",
            type: "textarea",
            placeholder: "Observação opcional",
          },
        ],
        confirmText: "Salvar snooze",
        cancelText: "Cancelar",
        validate: (values) =>
          !values.snooze_until
            ? "Defina até quando a cobrança ficará pausada."
            : "",
      });

      return result.isConfirmed
        ? {
            action,
            snooze_until: result.value.snooze_until,
            note: result.value.note.trim(),
          }
        : null;
    }

    if (action === "resolve") {
      if (isP00ReviewBatch(batch)) {
        const result = await FlowAlert.form({
          title: "Resolver retorno P00",
          message:
            "Informe a resposta do cliente, a data de retorno e, se houver alteração, a origem.",
          fields: [
            {
              name: "customer_response",
              type: "select",
              label: "Resposta do cliente",
              placeholder: "Selecione a resposta do cliente",
              options: { approved: "Aprovada", change_requested: "Alteração" },
              required: true,
            },
            {
              name: "resolved_date",
              type: "date",
              label: "Data do retorno",
              value: getTodayLocalDate(),
              required: true,
            },
            {
              name: "change_origin",
              type: "select",
              label: "Origem da alteração",
              placeholder: "Selecione a origem da alteração",
              options: {
                WhatsApp: "WhatsApp",
                Drive: "Drive",
                Arquivo: "Arquivo",
                Reunião: "Reunião",
                Outro: "Outro",
              },
              dependsOn: {
                name: "customer_response",
                value: "change_requested",
              },
            },
            {
              name: "change_origin_detail",
              type: "text",
              placeholder: "Detalhe da origem",
              visibleWhen: (values) =>
                values.customer_response === "change_requested" &&
                values.change_origin === "Outro",
            },
            {
              name: "note",
              type: "textarea",
              placeholder: "Observação opcional",
            },
          ],
          confirmText: "Resolver",
          cancelText: "Cancelar",
          validate: (values) => {
            if (!values.customer_response)
              return "Selecione a resposta do cliente.";
            if (!values.resolved_date) return "Informe a data do retorno.";
            if (
              values.customer_response === "change_requested" &&
              !values.change_origin
            )
              return "Selecione a origem da alteração.";
            if (
              values.customer_response === "change_requested" &&
              values.change_origin === "Outro" &&
              !values.change_origin_detail.trim()
            )
              return "Detalhe a origem quando selecionar Outro.";
            return "";
          },
        });

        return result.isConfirmed
          ? {
              action,
              customer_response: result.value.customer_response,
              change_origin:
                result.value.customer_response === "change_requested"
                  ? result.value.change_origin
                  : "",
              change_origin_detail:
                result.value.customer_response === "change_requested"
                  ? result.value.change_origin_detail.trim()
                  : "",
              resolved_date: result.value.resolved_date,
              note: result.value.note.trim(),
            }
          : null;
      }

      const result = await FlowAlert.form({
        title: "Resolver retorno do cliente",
        fields: [
          {
            name: "customer_response",
            type: "select",
            label: "Resposta do cliente",
            placeholder: "Selecione a resposta do cliente",
            options: {
              approved: "Cliente aprovou / sem alteração",
              change_requested:
                "Cliente pediu alteração - enviar para Pré-Alteração",
            },
            required: true,
          },
          {
            name: "resolved_date",
            type: "date",
            label: "Data do retorno",
            value: getTodayLocalDate(),
            required: true,
          },
          {
            name: "note",
            type: "textarea",
            placeholder: "Observação opcional para o lote",
          },
        ],
        confirmText: "Resolver",
        cancelText: "Cancelar",
        validate: (values) =>
          !values.customer_response
            ? "Selecione a resposta do cliente."
            : !values.resolved_date
              ? "Informe a data do retorno."
              : "",
      });

      return result.isConfirmed
        ? { action, ...result.value, note: result.value.note.trim() }
        : null;
    }

    if (action === "ignore") {
      const result = await FlowAlert.input({
        title: "Ignorar batch",
        field: {
          type: "text",
          label: "Motivo",
          placeholder: "Ex.: fora de escopo / aguardando outra frente",
          required: true,
        },
        confirmText: "Ignorar",
        cancelText: "Cancelar",
        validate: (value) =>
          !String(value || "").trim()
            ? "Informe o motivo para ignorar o batch."
            : "",
      });

      return result.isConfirmed
        ? { action, reason: String(result.value).trim() }
        : null;
    }

    return null;
  }

  async function submitReviewBatchAction(reviewBatchId, action) {
    const batch = findReviewBatchById(reviewBatchId);
    const payload = await promptReviewBatchActionPayload(action, batch);
    if (!payload) return;

    reviewActionBusy = true;

    try {
      const res = await fetch(BASE + "review_batch_action.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          review_batch_id: reviewBatchId,
          ...payload,
        }),
      });
      const json = await res.json();

      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || "Não foi possível atualizar o batch.");
      }

      if (!entregaDados) {
        entregaDados = {};
      }

      const existingBatches = Array.isArray(entregaDados.review_batches)
        ? entregaDados.review_batches.slice()
        : [];
      const idx = existingBatches.findIndex(
        (batch) => Number(batch.id) === Number(reviewBatchId),
      );

      if (idx >= 0) {
        existingBatches[idx] = json.data;
      } else {
        existingBatches.unshift(json.data);
      }

      entregaDados.review_batches_enabled = true;
      entregaDados.review_batches = existingBatches;
      entregaDados.review_batches_summary =
        summarizeReviewBatches(existingBatches);
      renderReviewBatchPanel(entregaDados);
      await carregarKanban();

      Toastify({
        text: "Batch atualizado com sucesso.",
        duration: 3000,
        gravity: "top",
        position: "right",
        style: { background: "#059669" },
      }).showToast();
    } catch (err) {
      console.error("Erro ao atualizar batch de review:", err);
      Swal.fire({
        icon: "error",
        title: "Falha ao atualizar batch",
        text: err.message || "Ocorreu um erro inesperado.",
      });
    } finally {
      reviewActionBusy = false;
    }
  }

  async function adicionarLotePreAlteracao(reviewBatchId = 0, entregaId = 0) {
    const confirmation = await Swal.fire({
      icon: "question",
      title: "Adicionar à Pré-Alteração?",
      text: "O lote será disponibilizado para triagem sem encerrar o review nem criar pendência.",
      showCancelButton: true,
      confirmButtonText: "Adicionar",
      cancelButtonText: "Cancelar",
      confirmButtonColor: "#7c3aed",
    });

    if (!confirmation.isConfirmed) return;

    try {
      const res = await fetch(BASE + "adicionar_lote_pre_alteracao.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          entregaId
            ? { entrega_id: entregaId }
            : { review_batch_id: reviewBatchId },
        ),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Não foi possível adicionar o lote.");
      }

      Toastify({
        text: "Lote adicionado à Pré-Alteração.",
        duration: 3000,
        gravity: "top",
        position: "right",
        style: { background: "#7c3aed" },
      }).showToast();
    } catch (err) {
      console.error("Erro ao adicionar lote à Pré-Alteração:", err);
      Swal.fire({
        icon: "error",
        title: "Falha ao adicionar lote",
        text: err.message || "Ocorreu um erro inesperado.",
      });
    }
  }

  // fechar modal: single handler for all buttons with class .fecharModal
  // Instead of closing based only on existence of a modal element,
  // close the closest modal container to the clicked button so other
  // modals are unaffected.
  document.querySelectorAll(".fecharModal").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      // prevent accidental form submission or default button behaviour
      e.preventDefault();

      // try to find the closest modal container for this button
      // (covers the known modal IDs used in this file)
      const modalToClose = btn.closest(
        "#modalSelecionarImagens, #modalAdicionarEntrega, #entregaModal, #modalPrioridade, #cronogramaModal",
      );

      if (modalToClose) {
        modalToClose.classList.remove("is-open");
        if (modalToClose === modalEntrega) {
          deliveryPathRequest?.abort();
          destroyDeliveryPathOrb?.();
          document
            .getElementById("deliveryPathOrb")
            ?.setAttribute("hidden", "");
          document.getElementById("miniImagePanel")?.remove();
        }
      } else {
        // fallback: hide any open known modal
        const selecionarModal = document.getElementById(
          "modalSelecionarImagens",
        );
        const addModal = document.getElementById("modalAdicionarEntrega");
        const entregaModal = document.getElementById("entregaModal");

        if (selecionarModal && selecionarModal.classList.contains("is-open"))
          selecionarModal.classList.remove("is-open");
        else if (addModal && addModal.classList.contains("is-open"))
          addModal.classList.remove("is-open");
        else if (entregaModal && entregaModal.classList.contains("is-open"))
          entregaModal.classList.remove("is-open");
      }

      if (!modalToClose || modalToClose.id !== "entregaModal") return;

      entregaAtualId = null;
      entregaDados = null;
      if (modalReviewBatches) {
        modalReviewBatches.innerHTML = "";
        modalReviewBatches.style.display = "none";
      }
      if (window.FlowDeliveryCentral)
        window.FlowDeliveryCentral.finishDelivery(carregarKanban);
      else carregarKanban();
      // remover painel lateral se existir
      const mini = document.getElementById("miniImagePanel");
      if (mini) mini.remove();
    });
  });

  if (modalReviewBatches) {
    modalReviewBatches.addEventListener("click", async (e) => {
      const toggleBtn = e.target.closest(".btn-review-images-toggle");
      if (toggleBtn) {
        e.preventDefault();
        e.stopPropagation();

        const card = toggleBtn.closest(".review-batch-card");
        const panel = card?.querySelector(".review-batch-images-panel");
        const isOpening = panel?.hasAttribute("hidden");
        if (!card || !panel) return;

        modalReviewBatches
          .querySelectorAll(".review-batch-card.is-images-open")
          .forEach((openCard) => {
            if (openCard === card) return;
            const openPanel = openCard.querySelector(
              ".review-batch-images-panel",
            );
            const openBtn = openCard.querySelector(".btn-review-images-toggle");
            openPanel?.setAttribute("hidden", "");
            openCard.classList.remove("is-images-open");
            openBtn?.setAttribute("aria-expanded", "false");
            const label = openBtn?.querySelector("span");
            if (label) label.textContent = "Ver imagens";
          });

        if (isOpening) {
          panel.removeAttribute("hidden");
          card.classList.add("is-images-open");
          toggleBtn.setAttribute("aria-expanded", "true");
          const label = toggleBtn.querySelector("span");
          if (label) label.textContent = "Ocultar imagens";
        } else {
          panel.setAttribute("hidden", "");
          card.classList.remove("is-images-open");
          toggleBtn.setAttribute("aria-expanded", "false");
          const label = toggleBtn.querySelector("span");
          if (label) label.textContent = "Ver imagens";
        }

        return;
      }

      const preAltBtn = e.target.closest(".btn-review-pre-alt");
      const deliveryPreAltBtn = e.target.closest("[data-delivery-pre-alt]");
      if (deliveryPreAltBtn) {
        e.preventDefault();
        e.stopPropagation();
        const entregaId = Number(entregaDados?.id || entregaAtualId || 0);
        if (entregaId) await adicionarLotePreAlteracao(0, entregaId);
        return;
      }

      if (preAltBtn) {
        e.preventDefault();
        e.stopPropagation();
        const reviewBatchId = parseInt(
          preAltBtn.dataset.reviewBatchId || "0",
          10,
        );
        if (reviewBatchId) await adicionarLotePreAlteracao(reviewBatchId);
        return;
      }

      const actionBtn = e.target.closest(".btn-review-action");
      if (!actionBtn || reviewActionBusy) return;

      e.preventDefault();
      e.stopPropagation();

      const reviewBatchId = parseInt(
        actionBtn.dataset.reviewBatchId || "0",
        10,
      );
      const action = String(actionBtn.dataset.action || "").trim();
      if (!reviewBatchId || !action) return;

      await submitReviewBatchAction(reviewBatchId, action);
    });
  }

  // Create and manage mini image info panel
  function showMiniImagePanel(data, imagemId, anchorEl) {
    let panel = document.getElementById("miniImagePanel");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "miniImagePanel";
      panel.className = "mini-image-panel";
      panel.innerHTML = `
                <div class="mini-header">
                    <strong>Imagem #<span id="miniImgId"></span></strong>
                    <button id="miniCloseBtn" class="fecharMini">×</button>
                </div>
                <div id="miniContent">Carregando...</div>
            `;
      // append hidden first so we can measure and position
      panel.style.visibility = "hidden";
      panel.style.display = "block";
      document.body.appendChild(panel);
      document
        .getElementById("miniCloseBtn")
        .addEventListener("click", () => panel.remove());
    }

    document.getElementById("miniImgId").textContent = imagemId;
    const content = document.getElementById("miniContent");
    if (!data) {
      content.innerHTML = "<p>Sem histórico de função para esta imagem.</p>";
      // position near anchor even when empty
      positionPanelNearAnchor(panel, anchorEl);
      return;
    }

    const funcao = data.nome_funcao || "—";
    const status = data.status || "—";
    const colaborador = data.nome_colaborador || "—";
    const prazo = data.prazo ? formatarData(data.prazo) : "-";

    content.innerHTML =
      (
        data.producao?.simultaneas || [
          {
            nome: funcao,
            situacao_nome: status,
            responsavel_nome: colaborador,
            prazo: data.prazo,
          },
        ]
      )
        .map(
          (e) => `
      <div class="mini-stage"><p><strong>Etapa:</strong> ${escapeHtml(e.nome)}</p>
      <p><strong>Situação:</strong> ${escapeHtml(e.situacao_nome)}</p>
      <p><strong>Responsável:</strong> ${escapeHtml(e.responsaveis ? [...new Set(e.responsaveis.map((r) => r.nome || "Sem responsável"))].join(", ") : e.responsavel_nome || "Sem responsável")}</p>
      <p><strong>Prazo:</strong> ${escapeHtml(formatarData(e.prazo))}</p></div>`,
        )
        .join("") + `<p>${escapeHtml(data.producao?.motivo || "")}</p>`;

    // After filling content, position panel near the clicked label
    positionPanelNearAnchor(panel, anchorEl);
  }

  function positionPanelNearAnchor(panel, anchorEl) {
    if (!panel) return;
    // default width (should match CSS) — measure if possible
    const panelWidth = panel.offsetWidth || 300;
    const panelHeight = panel.offsetHeight || 150;

    // If we have an anchor element, position next to it; otherwise keep to right
    if (anchorEl && anchorEl.getBoundingClientRect) {
      const rect = anchorEl.getBoundingClientRect();
      // preferred position: to the right of the anchor
      let left = rect.right + 8;
      // center vertically relative to the anchor row
      let top = rect.top + rect.height / 2 + window.scrollY - panelHeight / 2;

      // if overflowing right edge, place to the left
      if (left + panelWidth > window.innerWidth - 10) {
        left = rect.left + window.scrollX - panelWidth - 8;
      }
      // ensure top is within viewport
      if (top + panelHeight > window.scrollY + window.innerHeight - 10) {
        top = Math.max(
          window.scrollY + 10,
          window.scrollY + window.innerHeight - panelHeight - 10,
        );
      }
      // avoid going above the viewport
      if (top < window.scrollY + 10) {
        top = window.scrollY + 10;
      }

      panel.style.position = "absolute";
      panel.style.left = `${Math.max(10, left)}px`;
      panel.style.top = `${Math.max(10, top)}px`;
      panel.style.visibility = "visible";
    } else {
      // fallback: fixed to right side
      panel.style.position = "fixed";
      panel.style.right = "20px";
      panel.style.top = "20%";
      panel.style.visibility = "visible";
    }
  }

  // --- FUNÇÃO PRINCIPAL PARA CARREGAR O KANBAN ---
  let kanbanRequest = 0;
  async function carregarKanban() {
    const request = ++kanbanRequest;
    window.FlowDeliveryCentral?.loading(true);
    try {
      const modoArquivadas = window._modoArquivadas || false;

      let url;
      if (modoArquivadas) {
        url = BASE + "listar_arquivadas.php";
      } else {
        // The project page owns its context; other tabs may change the legacy cache.
        const storedObra =
          window.FlowProjectContext?.obraId ||
          (typeof localStorage !== "undefined"
            ? localStorage.getItem("obraId")
            : null);
        const isEntregasPage = window.location.pathname
          .toLowerCase()
          .includes("/entregas");
        url = BASE + "listar_entregas.php";
        if (storedObra && !isEntregasPage) {
          url += "?obra_id=" + encodeURIComponent(storedObra);
        }
      }

      const res = await fetch(url);
      if (!res.ok) throw new Error("Falha ao carregar entregas");
      const entregas = await res.json();
      if (request !== kanbanRequest) return;
      if (!Array.isArray(entregas))
        throw new Error("Resposta inválida de entregas");

      entregasAll = Array.isArray(entregas) ? entregas : [];

      // Visual indicator for archive mode
      const kanban = document.getElementById("kanban");
      const banner = document.getElementById("arquivadasBanner");
      if (kanban) kanban.classList.toggle("kanban-arquivadas", modoArquivadas);
      if (banner) banner.style.display = modoArquivadas ? "flex" : "none";

      populateFiltersFrom(entregasAll);
      applyFilters(); // re-apply current filter selection after reload
    } catch (err) {
      if (request !== kanbanRequest) return;
      console.error("Erro ao carregar o Kanban:", err);
      window.FlowDeliveryCentral?.error();
    } finally {
      if (request === kanbanRequest) window.FlowDeliveryCentral?.loading(false);
    }
  }

  // expose for external callers (e.g. other scripts or handlers)
  try {
    window.carregarKanban = carregarKanban;
  } catch (e) {}

  carregarKanban();
  initEntregasKpis();

  // wire filter UI events (after initial load will populate options)
  const obraSelectEl = document.getElementById("filterObra");
  const statusSelectEl = document.getElementById("filterStatus");

  if (obraSelectEl && !window.FlowDeliveryCentral)
    obraSelectEl.addEventListener("change", () => applyFilters());
  if (statusSelectEl && !window.FlowDeliveryCentral)
    statusSelectEl.addEventListener("change", () => applyFilters());

  // --- ABRIR MODAL AO CLICAR EM UM CARD ---
  document.addEventListener("click", async (e) => {
    // Interceptar clique no botão de cronograma individual
    if (e.target.closest(".btn-cronograma-card")) {
      e.stopPropagation();
      const card = e.target.closest(".card-entrega");
      if (card) gerarCronogramaParaEntregas([parseInt(card.dataset.id)]);
      return;
    }

    const card = e.target.closest(".card-entrega");
    if (!card) return;

    // Em modo planejamento, seleciona/deseleciona ao invés de abrir modal
    if (window._modoPlanejamento) {
      toggleCardSelection(card);
      return;
    }

    entregaAtualId = card.dataset.id;
    window.FlowDeliveryCentral?.beginDelivery(entregaAtualId);
    const request = ++deliveryDetailsRequest;
    document.getElementById("miniImagePanel")?.remove();

    try {
      const res = await fetch(
        BASE + `get_entrega_item.php?id=${entregaAtualId}`,
      );
      const data = await res.json();
      if (request !== deliveryDetailsRequest) return;
      if (!res.ok || !Array.isArray(data.itens))
        throw new Error(data.error || "Detalhes indisponíveis");

      modalTitle.textContent = `${data.nomenclatura || "Entrega"} - ${data.nome_etapa || data.id}`;
      // salvar dados para uso por outros handlers (ex: adicionar imagem por id)
      entregaDados = data;
      const planLink = document.getElementById("deliveryPlanLink");
      if (planLink) {
        const usesImagePlanning =
          data.planejamento_modelo === "IMAGENS_ALTERACAO";
        planLink.hidden = !usesImagePlanning;
        planLink.style.display = usesImagePlanning ? "" : "none";
        planLink.href = usesImagePlanning
          ? new URL(
              `../PlanejamentoProducao/index.php?entrega_id=${Number(data.id)}`,
              BASE,
            ).href
          : "#";
      }
      modalRecebimento.textContent = formatarData(data.data_recebimento) || "-";
      modalPrazo.textContent = formatarData(data.data_prevista) || "-";
      // Contabiliza somente itens realmente entregues conforme regras solicitadas
      const finalizedCount = data.itens.filter((i) => {
        const statusStr = (i.status || "").toString().trim();
        const substatus = (i.nome_substatus || "").toString().trim();
        // normalizar para comparação
        const ns = statusStr.toLowerCase();
        const nsub = substatus.toLowerCase();
        const isPendente =
          STATUS_PENDENTE.has(ns) ||
          (SUBSTATUS_PENDENTE.has(nsub) && !STATUS_ENTREGUE.has(ns));
        const isEntregue = STATUS_ENTREGUE.has(ns) && !isPendente;
        return isEntregue;
      }).length;
      modalProgresso.textContent = `${finalizedCount} / ${data.itens.length} finalizadas`;
      loadDeliveryPath(data.id);
      renderReviewBatchPanel(data);

      modalImagens.innerHTML = "";

      // adiciona checkbox mestre para ações em batch (selecionar todos)
      const masterDiv = document.createElement("div");
      masterDiv.classList.add("modal-imagem-item", "select-all-item");
      masterDiv.innerHTML = `
                <input type="checkbox" id="selectAllImagens">
                <label for="selectAllImagens" class="imagem_nome">Selecionar todos</label>
            `;
      modalImagens.appendChild(masterDiv);

      data.itens.forEach((img) => {
        const div = document.createElement("div");
        div.classList.add("modal-imagem-item");
        div.dataset.itemId = String(img.id);
        const stageCode = img.producao?.atual?.codigo || "INDEFINIDA";
        div.dataset.productionStage = stageCode;

        const statusStr = (img.status || "").toString().trim();
        const substatusStr = (img.nome_substatus || "").toString().trim();

        const ns = statusStr.toLowerCase();
        const nsub = substatusStr.toLowerCase();
        const plantaHumanizada = Number(data.status_id) === 6 && (img.tipo_imagem || "").trim().toLowerCase() === "planta humanizada";
        const renderEfAtendido = (plantaHumanizada || Number(img.render_ef_resolucao_atendida) === 1) && !STATUS_ENTREGUE.has(ns);
        div.dataset.renderEfAtendido = renderEfAtendido ? "1" : "0";

        const isPendente =
          renderEfAtendido ||
          STATUS_PENDENTE.has(ns) ||
          (SUBSTATUS_PENDENTE.has(nsub) && !STATUS_ENTREGUE.has(ns));
        const isEntregue = STATUS_ENTREGUE.has(ns) && !isPendente;
        const isEmAndamento = !isPendente && !isEntregue;

        const isRvw = (img.substatus_id === 6 || nsub === "rvw") && isEntregue;

        // RVW items: entregues mas com checkbox habilitado para marcar RVW_DONE
        const checked = isEntregue && !isRvw ? "checked" : "";
        const disabled = isEntregue && !isRvw ? "disabled" : "";

        let statusLabel;
        if (renderEfAtendido) {
          statusLabel = '<span class="entregue">✅ Pendente</span>';
        } else if (nsub === "rvw_done") {
          statusLabel =
            '<span class="entregue substatus-rvw-done">RVW_DONE</span>';
        } else if (nsub === "pre_alt") {
          statusLabel =
            '<span class="entregue substatus-pre-alt">PRE_ALT</span>';
        } else if (nsub === "ready_for_planning") {
          statusLabel = '<span class="entregue substatus-ready">READY</span>';
        } else if (isEntregue && !isRvw) {
          statusLabel = '<span class="entregue">📦 Entregue</span>';
        } else if (isRvw) {
          statusLabel = '<span class="entregue substatus-rvw">RVW</span>';
        } else if (isPendente) {
          statusLabel = '<span class="entregue">✅ Pendente</span>';
        } else {
          statusLabel = `<span class="entregue production-stage-badge"><i class="fa-solid ${deliveryStageIcons[stageCode] || deliveryStageIcons.INDEFINIDA}" aria-hidden="true"></i>${escapeHtml(img.producao?.atual?.nome || "Etapa a confirmar")}</span>`;
        }
        div.dataset.deliveryStatus =
          renderEfAtendido
            ? "Pendente de entrega"
            : nsub === "rvw_done"
            ? "RVW_DONE"
            : nsub === "pre_alt"
              ? "PRE_ALT"
              : nsub === "ready_for_planning"
                ? "READY"
                : isRvw
                  ? "RVW"
                  : isEntregue
                    ? "Entregue"
                    : isPendente
                      ? "Pendente de entrega"
                      : "Em produção";

        if (isRvw) div.classList.add("rvw-selectable");
        div.dataset.substatusId = img.substatus_id || "";
        div.dataset.substatusNome = nsub;

        div.innerHTML = `
            <input type="checkbox" class="entrega-item-checkbox" aria-label="Selecionar ${escapeHtml(img.nome)}" id="img-item-${img.id}" value="${img.id}" ${checked} ${disabled} data-imagem-id="${img.imagem_id}">
                <div class="delivery-image-description">
                  <label class="imagem_nome" role="button" tabindex="0" data-imagem-id="${img.imagem_id}">${escapeHtml(img.nome)}</label>
                  <span class="delivery-image-production">${renderEfAtendido ? (plantaHumanizada ? "Planta humanizada em alta, apta para postagem" : "Já foi renderizada em alta anteriormente") : (img.producao?.simultaneas || []).map((e) => `<strong class="delivery-stage-name" data-production-stage="${escapeHtml(e.codigo)}">${escapeHtml(e.nome)}</strong>: ${escapeHtml(e.situacao_nome)}`).join(" / ")}${img.tipo_imagem ? ` · ${escapeHtml(img.tipo_imagem)}` : ""}</span>
                </div>
                ${statusLabel}
            `;
        modalImagens.appendChild(div);
      });

      // configurar comportamento do checkbox mestre e sincronização
      const master = document.getElementById("selectAllImagens");
      if (master) {
        const getSelectable = visibleSelectableImages;

        const updateMasterState = () => {
          const selectable = getSelectable();
          const total = selectable.length;
          const checkedCount = selectable.filter((cb) => cb.checked).length;
          master.checked = total > 0 && checkedCount === total;
          master.indeterminate = checkedCount > 0 && checkedCount < total;
        };

        master.addEventListener("change", () => {
          const selectable = getSelectable();
          selectable.forEach((cb) => (cb.checked = master.checked));
          master.indeterminate = false;
          updateRvwBatchBar();
        });

        // adicionar listener para cada checkbox selecionável para manter o mestre em sincronia
        const attachIndividualListeners = () => {
          const selectable = getSelectable();
          selectable.forEach((cb) => {
            cb.removeEventListener("change", updateMasterState);
            cb.addEventListener("change", updateMasterState);
            cb.removeEventListener("change", updateRvwBatchBar);
            cb.addEventListener("change", updateRvwBatchBar);
          });
        };

        attachIndividualListeners();
        // inicializar estado do mestre
        updateMasterState();
        updateRvwBatchBar();
      }

      initDeliveryImageFilters();
      const workspaceBody = modalEntrega.querySelector(
        ".delivery-workspace-body",
      );
      if (workspaceBody) workspaceBody.scrollTop = 0;
      if (imagesScroll) imagesScroll.scrollTop = 0;
      const reviewScroll = modalReviewBatches?.querySelector(
        ".review-batches-list",
      );
      if (reviewScroll) reviewScroll.scrollTop = 0;
      modalEntrega.classList.add("is-open");
    } catch (err) {
      console.error("Erro ao carregar detalhes da entrega:", err);
      window.FlowDeliveryCentral?.finishDelivery(carregarKanban);
      alert(err.message || "Não foi possível carregar a entrega.");
    }
  });

  // --- RVW BATCH BAR ---
  // Barra flutuante que aparece no modal quando imagens RVW estão selecionadas
  function updateRvwBatchBar() {
    const modalContent = modalEntrega.querySelector(".modal-content");
    if (!modalContent) return;

    const checkedRvw = Array.from(
      modalImagens.querySelectorAll(
        ".rvw-selectable:not([hidden]) input[type='checkbox']:checked",
      ),
    );

    let bar = modalContent.querySelector(".rvw-batch-bar");

    if (checkedRvw.length === 0) {
      if (bar) bar.remove();
      return;
    }

    if (!bar) {
      bar = document.createElement("div");
      bar.className = "rvw-batch-bar";
      bar.innerHTML = `
        <span class="rvw-batch-info"></span>
        <button class="btn-action btn-rvw-done">
          <i class="fa-solid fa-check-double"></i> Marcar como RVW_DONE
        </button>
      `;
      bar
        .querySelector(".btn-rvw-done")
        .addEventListener("click", () => confirmarRvwDoneBatch(bar));
      modalContent.appendChild(bar);
    }

    bar.querySelector(".rvw-batch-info").textContent =
      `${checkedRvw.length} ${checkedRvw.length === 1 ? "imagem selecionada" : "imagens selecionadas"}`;
  }

  async function confirmarRvwDoneBatch(bar) {
    const checkedRvw = Array.from(
      modalImagens.querySelectorAll(
        ".rvw-selectable:not([hidden]) input[type='checkbox']:checked",
      ),
    );
    if (checkedRvw.length === 0) return;

    // Coletar imagem_ids (data-imagem-id) das imagens selecionadas
    const imagemIds = checkedRvw
      .map((cb) => parseInt(cb.dataset.imagemId, 10))
      .filter(Boolean);

    if (imagemIds.length === 0) return;

    try {
      const res = await fetch(BASE + "update_substatus_imagem.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imagem_ids: imagemIds, substatus_id: 10 }), // 10 = RVW_DONE
      });
      const json = await res.json();
      if (json.success) {
        // Atualizar visual: remover classe rvw-selectable e atualizar badge
        checkedRvw.forEach((cb) => {
          const item = cb.closest(".modal-imagem-item");
          if (!item) return;
          item.classList.remove("rvw-selectable");
          item.dataset.substatusId = "10";
          item.dataset.substatusNome = "rvw_done";
          cb.checked = false;
          cb.disabled = true;
          const span = item.querySelector(".entregue");
          if (span) {
            span.className = "entregue substatus-rvw-done";
            span.textContent = "RVW_DONE";
          }
        });
        if (bar) bar.remove();
        // Atualizar entregaDados
        if (entregaDados && Array.isArray(entregaDados.itens)) {
          imagemIds.forEach((imId) => {
            const found = entregaDados.itens.find(
              (it) => parseInt(it.imagem_id, 10) === imId,
            );
            if (found) {
              found.substatus_id = 10;
              found.nome_substatus = "RVW_DONE";
            }
          });
        }
        initDeliveryImageFilters(false);
        Toastify({
          text: "RVW_DONE aplicado com sucesso!",
          duration: 3000,
          gravity: "top",
          position: "right",
          style: { background: "#059669" },
        }).showToast();
      } else {
        Toastify({
          text: "Erro: " + (json.error || "desconhecido"),
          duration: 3000,
          gravity: "top",
          position: "right",
          style: { background: "#dc2626" },
        }).showToast();
      }
    } catch (err) {
      console.error("Erro ao aplicar RVW_DONE:", err);
    }
  }

  // --- CONTEXTO MENU NO MODAL DE IMAGENS (rich menu) ---
  const MODAL_CTX_ID = "modalImagemContextMenu";

  async function copiarNomesImagens(nomes) {
    let message = "Nenhuma imagem pendente nesta entrega.";
    let success = true;
    if (nomes.length) {
      const text = nomes.join("\n");
      try {
        try {
          if (!navigator.clipboard?.writeText)
            throw new Error("Clipboard indisponível");
          await navigator.clipboard.writeText(text);
        } catch {
          const previousFocus = document.activeElement;
          const textarea = document.createElement("textarea");
          textarea.value = text;
          textarea.style.cssText =
            "position:fixed;opacity:0;pointer-events:none;";
          modalEntrega.appendChild(textarea);
          try {
            textarea.select();
            if (!document.execCommand("copy"))
              throw new Error("Falha ao copiar");
          } finally {
            textarea.remove();
            previousFocus?.focus({ preventScroll: true });
          }
        }
        message =
          nomes.length === 1
            ? "Nome copiado!"
            : `${nomes.length} nomes copiados!`;
      } catch {
        success = false;
        message = "Não foi possível copiar os nomes. Tente novamente.";
      }
    }
    Toastify({
      text: message,
      duration: 3000,
      gravity: "top",
      position: "right",
      style: { background: success ? "#059669" : "#dc2626" },
    }).showToast();
  }

  document
    .getElementById("btnCopiarNomesPendentes")
    ?.addEventListener("click", () => {
      const nomes = Array.from(
        modalImagens.querySelectorAll(
          '.modal-imagem-item[data-delivery-status="Pendente de entrega"] .imagem_nome',
        ),
      )
        .map((label) => label.textContent.trim())
        .filter(Boolean);
      copiarNomesImagens(nomes);
    });

  function getModalCtxMenu() {
    let m = document.getElementById(MODAL_CTX_ID);
    if (!m) {
      m = document.createElement("div");
      m.id = MODAL_CTX_ID;
      m.className = "card-context-menu";
      m.innerHTML = `
        <div class="ctx-header"><span class="ctx-title">Ações da imagem</span></div>
        <div class="ctx-body">
          <button type="button" class="ctx-item ctx-copy-name">
            <i class="fa-regular fa-copy" aria-hidden="true"></i> Copiar nome
          </button>
          <a class="ctx-item ctx-flow-review" target="_blank" rel="noopener">
            <i class="fa-solid fa-comments" aria-hidden="true"></i> Flow Review
          </a>
          <a class="ctx-item ctx-image-card">
            <i class="fa-solid fa-id-card" aria-hidden="true"></i> Ver card da Imagem
          </a>
          <button class="ctx-item ctx-rvw-done" style="display:none">
            <i class="fa-solid fa-check-double"></i> Marcar como RVW_DONE
          </button>
          <button class="ctx-item ctx-remove-img">
            <i class="fa-solid fa-trash"></i> Remover da entrega
          </button>
        </div>`;
      document.body.appendChild(m);
    }
    return m;
  }

  function showModalCtxMenu(item, x, y) {
    const m = getModalCtxMenu();
    m.querySelector(".ctx-copy-name").onclick = () => {
      hideModalCtxMenu();
      const nome = item.querySelector(".imagem_nome")?.textContent.trim();
      if (nome) copiarNomesImagens([nome]);
    };
    const isRvw = item.classList.contains("rvw-selectable");
    m.querySelector(".ctx-rvw-done").style.display = isRvw ? "" : "none";

    const imageId = Number(
      item.querySelector("input[data-imagem-id]")?.dataset.imagemId,
    );
    const image = entregaDados?.itens?.find(
      (img) => Number(img.imagem_id) === imageId,
    );
    const task = image?.producao?.tarefa_atalho;
    const review = m.querySelector(".ctx-flow-review");
    const card = m.querySelector(".ctx-image-card");
    for (const link of [review, card]) {
      link.removeAttribute("href");
      link.setAttribute("aria-disabled", task ? "false" : "true");
      link.title = task
        ? "Abrir em nova aba"
        : "Não há função registrada para esta etapa neste ciclo.";
      link.onclick = (event) => {
        event.preventDefault();
        if (!task) return;
        hideModalCtxMenu();
        if (link === card) {
          const stage = {
            ...task,
            funcao_imagem_id: task.funcao_imagem_id,
            imagem_id: imageId,
            funcao_nome:
              task.funcao_nome || image?.producao?.atual?.nome || "Função",
          };
          window.FlowTaskOverlay?.open(stage, link);
        }
      };
    }
    if (task) {
      const reviewUrl = new URL("../FlowReview/index.php", BASE);
      reviewUrl.searchParams.set("funcao_imagem_id", task.funcao_imagem_id);
      review.href = reviewUrl.href;
      card.href = "#card-imagem";
    }
    m.style.display = "block";
    m.style.left =
      Math.max(8, Math.min(x, window.innerWidth - m.offsetWidth - 8)) + "px";
    m.style.top =
      Math.max(8, Math.min(y, window.innerHeight - m.offsetHeight - 8)) + "px";

    // handler RVW_DONE (single item)
    const btnRvwDone = m.querySelector(".ctx-rvw-done");
    const newBtnRvw = btnRvwDone.cloneNode(true);
    btnRvwDone.parentNode.replaceChild(newBtnRvw, btnRvwDone);
    newBtnRvw.addEventListener("click", async () => {
      hideModalCtxMenu();
      const cb = item.querySelector("input[type='checkbox']");
      if (!cb) return;
      const imagemId = parseInt(cb.dataset.imagemId, 10);
      if (!imagemId) return;
      try {
        const res = await fetch(BASE + "update_substatus_imagem.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imagem_ids: [imagemId], substatus_id: 10 }),
        });
        const json = await res.json();
        if (json.success) {
          item.classList.remove("rvw-selectable");
          item.dataset.substatusId = "10";
          item.dataset.substatusNome = "rvw_done";
          cb.checked = false;
          cb.disabled = true;
          const span = item.querySelector(".entregue");
          if (span) {
            span.className = "entregue substatus-rvw-done";
            span.textContent = "RVW_DONE";
          }
          if (entregaDados && Array.isArray(entregaDados.itens)) {
            const found = entregaDados.itens.find(
              (it) => parseInt(it.imagem_id, 10) === imagemId,
            );
            if (found) {
              found.substatus_id = 10;
              found.nome_substatus = "RVW_DONE";
            }
          }
          initDeliveryImageFilters(false);
          Toastify({
            text: "RVW_DONE aplicado!",
            duration: 2500,
            gravity: "top",
            position: "right",
            style: { background: "#059669" },
          }).showToast();
        }
      } catch (err) {
        console.error("Erro ao aplicar RVW_DONE:", err);
      }
    });

    // handler remover
    const btnRemove = m.querySelector(".ctx-remove-img");
    const newBtnRemove = btnRemove.cloneNode(true);
    btnRemove.parentNode.replaceChild(newBtnRemove, btnRemove);
    newBtnRemove.addEventListener("click", () => {
      hideModalCtxMenu();
      handleRemoveImagemFromEntrega(item);
    });
  }

  function hideModalCtxMenu() {
    const m = document.getElementById(MODAL_CTX_ID);
    if (m) m.style.display = "none";
  }

  document.addEventListener("click", (e) => {
    if (e.target.closest(`#${MODAL_CTX_ID}`)) return;
    hideModalCtxMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hideModalCtxMenu();
  });
  window.addEventListener("resize", hideModalCtxMenu);
  document.addEventListener(
    "scroll",
    (e) => {
      if (!document.getElementById(MODAL_CTX_ID)?.contains(e.target))
        hideModalCtxMenu();
    },
    true,
  );

  // --- REMOVER IMAGEM COM CLIQUE DIREITO (rich context menu) ---
  async function handleRemoveImagemFromEntrega(item) {
    if (!entregaAtualId) return;
    const checkbox = item.querySelector('input[type="checkbox"]');
    if (!checkbox) return;
    const itemId = parseInt(checkbox.value, 10);
    const nomeLabel = item.querySelector("label.imagem_nome");
    const nomeImagem = nomeLabel
      ? nomeLabel.textContent.trim()
      : "Item " + itemId;
    const confirmar = await FlowAlert.confirm({
      title: "Remover imagem da entrega?",
      message: `Remover a imagem "${nomeImagem}" desta entrega?`,
      confirmText: "Remover",
    });
    if (!confirmar.isConfirmed) return;
    try {
      const payload = { entrega_id: entregaAtualId, item_id: itemId };
      const res = await fetch(BASE + "remove_imagem_entrega.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json.success) {
        item.remove();
        if (entregaDados && Array.isArray(entregaDados.itens)) {
          entregaDados.itens = entregaDados.itens.filter(
            (it) => parseInt(it.id, 10) !== itemId,
          );
        }
        const total = modalImagens.querySelectorAll(
          ".modal-imagem-item:not(.select-all-item)",
        ).length;
        const entregues = Array.from(
          modalImagens.querySelectorAll(
            ".modal-imagem-item:not(.select-all-item) input[disabled]",
          ),
        ).length;
        modalProgresso.textContent = `${entregues} / ${total} finalizadas`;
        initDeliveryImageFilters(false);
      } else {
        alert(
          "Não foi possível remover: " + (json.error || "erro desconhecido"),
        );
      }
    } catch (err) {
      console.error("Erro ao remover imagem da entrega:", err);
      alert("Falha ao remover imagem (ver console)");
    }
  }

  // Wire contextmenu to rich menu
  modalImagens.addEventListener("contextmenu", (e) => {
    const item = e.target.closest(".modal-imagem-item");
    if (!item || item.classList.contains("select-all-item")) return;
    if (!entregaAtualId) return;
    e.preventDefault();
    showModalCtxMenu(item, e.clientX, e.clientY);
  });

  // --- REGISTRAR ENTREGA ---
  function avisarEntregaRegistrada(status) {
    const text = `Entrega registrada! Status: ${status || "atualizado"}`;
    if (typeof Toastify === "function") {
      try {
        Toastify({
          text,
          duration: 3000,
          gravity: "top",
          position: "right",
          style: { background: "#059669" },
        }).showToast();
        return;
      } catch (err) {
        console.warn("Não foi possível exibir a notificação Toastify:", err);
      }
    }
    // Keep success feedback non-blocking if the CDN is unavailable.
    const notice = document.createElement("div");
    notice.className = "delivery-success-toast";
    notice.setAttribute("role", "status");
    notice.textContent = text;
    Object.assign(notice.style, {
      position: "fixed",
      top: "16px",
      right: "16px",
      zIndex: "10001",
      padding: "12px 16px",
      borderRadius: "8px",
      background: "#059669",
      color: "#fff",
      fontSize: "13px",
      maxWidth: "calc(100vw - 32px)",
    });
    document.body.appendChild(notice);
    setTimeout(() => notice.remove(), 3000);
  }
  btnRegistrarEntrega.addEventListener("click", async () => {
    if (!entregaAtualId) return;

    const checkboxes = modalImagens.querySelectorAll(
      ".modal-imagem-item:not([hidden]) input.entrega-item-checkbox:checked:not([disabled])",
    );
    if (checkboxes.length === 0) {
      alert("Nenhuma imagem selecionada para entrega.");
      return;
    }

    const imagens = Array.from(checkboxes).map((cb) => cb.value);

    try {
      const res = await fetch(BASE + "registrar_entrega.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          entrega_id: entregaAtualId,
          imagens_entregues: imagens,
        }),
      });
      const json = await res.json();

      if (json.success) {
        window.FlowDeliveryCentral?.registeredDelivery();
        avisarEntregaRegistrada(json.novo_status);
        modalEntrega.classList.remove("is-open");
        entregaAtualId = null;
        if (window.FlowDeliveryCentral)
          window.FlowDeliveryCentral.finishDelivery(carregarKanban);
        else carregarKanban();
        carregarEntregasKpis();
      } else {
        alert("Erro ao registrar entrega: " + (json.error || "desconhecido"));
      }
    } catch (err) {
      console.error("Erro ao registrar entrega:", err);
      alert("Erro ao registrar entrega (ver console)");
    }
  });

  // --- DRAG AND DROP ---
  columns.forEach((col) => {
    if (window.FlowDeliveryCentral) return; // View changes must never write a delivery status.
    col.addEventListener("dragover", (e) => e.preventDefault());
    col.addEventListener("drop", async (e) => {
      e.preventDefault();
      const cardId = e.dataTransfer.getData("text/plain");
      const card = document.querySelector(`.card-entrega[data-id="${cardId}"]`);
      if (!card) return;
      (col.querySelector(".column-cards") || col).appendChild(card);

      const newStatus = col.dataset.status;

      try {
        const res = await fetch(BASE + "update_entrega_status.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: cardId, status: newStatus }),
        });
        const result = await res.json();
        if (!result.success) alert("Erro ao atualizar status!");
      } catch (err) {
        console.error("Erro ao mover card:", err);
      }
    });
  });

  // --- Habilitar drag nos cards ---
  document.addEventListener("dragstart", (e) => {
    if (e.target.classList.contains("card-entrega")) {
      e.dataTransfer.setData("text/plain", e.target.dataset.id);
    }
  });
  // --- COPIAR CAMINHO ---
  const btnCopiarCaminho = document.getElementById("btnCopiarCaminho");
  if (btnCopiarCaminho) {
    btnCopiarCaminho.addEventListener("click", () => {
      const txt = modalCaminhoTexto ? modalCaminhoTexto.dataset.path : "";
      if (!txt || txt === "—") return;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => {
          const icon = btnCopiarCaminho.querySelector("i");
          if (icon) {
            icon.className = "fa-solid fa-check";
            setTimeout(() => {
              icon.className = "fa-regular fa-copy";
            }, 1500);
          }
        });
      } else {
        const ta = document.createElement("textarea");
        ta.value = txt;
        ta.style.cssText = "position:fixed;opacity:0;pointer-events:none;";
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand("copy");
        } catch (e) {}
        document.body.removeChild(ta);
      }
    });
  }

  // --- ADICIONAR IMAGEM: abrir modal de seleção pré-filtrada ---
  const btnAdicionarImagem = document.getElementById("btnAdicionarImagem");
  const modalSelecionar = document.getElementById("modalSelecionarImagens");
  const selecionarContainer = document.getElementById(
    "selecionar_imagens_container",
  );
  const btnAdicionarSelecionadas = document.getElementById(
    "btnAdicionarSelecionadas",
  );
  const selectionSearchInput = document.getElementById("buscarImagens");
  const selectionStats = document.getElementById("selecionar_imagens_stats");
  const selectionFooterSummary = document.getElementById(
    "selectionFooterSummary",
  );
  const selecaoModalTitulo = document.getElementById("selecaoModalTitulo");
  const selecaoModalSubtitulo = document.getElementById(
    "selecaoModalSubtitulo",
  );
  const btnSelecionarImagensNova = document.getElementById(
    "btnSelecionarImagensNova",
  );
  const novaEntregaImagemIds = new Set();
  const novaEntregaImagemNomes = new Map();
  const selectionState = {
    all: [],
    available: [],
    assigned: [],
    hold: [],
    filteredAvailable: [],
    filteredAssigned: [],
    filteredHold: [],
    search: "",
    selectedIds: new Set(),
    context: "entrega",
  };

  function resetSelectionModal(context = "entrega", selectedIds = []) {
    selectionState.all = [];
    selectionState.available = [];
    selectionState.assigned = [];
    selectionState.hold = [];
    selectionState.filteredAvailable = [];
    selectionState.filteredAssigned = [];
    selectionState.filteredHold = [];
    selectionState.search = "";
    selectionState.selectedIds.clear();
    selectionState.context = context;
    selectedIds.forEach((id) => selectionState.selectedIds.add(String(id)));
    if (selecaoModalTitulo) {
      selecaoModalTitulo.textContent =
        context === "nova" ? "Selecionar imagens" : "Adicionar imagens";
    }
    if (selecaoModalSubtitulo) {
      selecaoModalSubtitulo.textContent =
        context === "nova"
          ? "Escolha as imagens que farão parte da nova entrega."
          : "Escolha as imagens que farão parte desta entrega.";
    }
    if (selectionSearchInput) selectionSearchInput.value = "";
    if (selectionStats) selectionStats.innerHTML = "";
    if (selectionFooterSummary)
      selectionFooterSummary.textContent = "Nenhuma imagem selecionada";
    if (btnAdicionarSelecionadas) {
      btnAdicionarSelecionadas.disabled = true;
      btnAdicionarSelecionadas.innerHTML = `<i class="fa-solid fa-check"></i> ${context === "nova" ? "Usar imagens selecionadas" : "Adicionar selecionadas"}`;
    }
    if (selecionarContainer) {
      selecionarContainer.innerHTML =
        '<p class="selection-empty-state">Selecione uma entrega para carregar imagens.</p>';
    }
  }

  function updateSelectionControls() {
    if (!selecionarContainer) return;

    const selectedCount = selectionState.selectedIds.size;
    const availableCheckboxes = Array.from(
      selecionarContainer.querySelectorAll(
        ".selection-image-checkbox:not(:disabled)",
      ),
    );
    const allVisibleSelected =
      availableCheckboxes.length > 0 &&
      availableCheckboxes.every((checkbox) => checkbox.checked);
    const selectAllButton = selecionarContainer.querySelector(
      "[data-selection-action=select-all]",
    );

    if (selectAllButton) {
      selectAllButton.textContent = allVisibleSelected
        ? "Desmarcar todas"
        : "Selecionar todas";
    }

    if (btnAdicionarSelecionadas) {
      btnAdicionarSelecionadas.disabled = selectedCount === 0;
      const actionLabel =
        selectionState.context === "nova" ? "Usar" : "Adicionar";
      btnAdicionarSelecionadas.innerHTML = `<i class="fa-solid fa-check"></i> ${
        selectedCount > 0
          ? `${actionLabel} ${selectedCount} ${selectedCount === 1 ? "imagem" : "imagens"}`
          : selectionState.context === "nova"
            ? "Usar imagens selecionadas"
            : "Adicionar selecionadas"
      }`;
    }

    if (selectionFooterSummary) {
      selectionFooterSummary.textContent =
        selectedCount > 0
          ? `${selectedCount} ${selectedCount === 1 ? "imagem selecionada" : "imagens selecionadas"}`
          : "Nenhuma imagem selecionada";
    }
  }

  function renderSelectionStats() {
    if (!selectionStats) return;

    const availableCount = selectionState.available.length;
    const assignedCount = selectionState.assigned.length;
    selectionStats.innerHTML = `
      <div class="selection-stat is-primary">
        <strong>${availableCount}</strong>
        <span>${availableCount === 1 ? "disponível" : "disponíveis"}</span>
      </div>
      <div class="selection-stat">
        <strong>${assignedCount}</strong>
        <span>${assignedCount === 1 ? "já atribuída" : "já atribuídas"}</span>
      </div>
    `;
    const holdStat = document.createElement("div");
    holdStat.className = "selection-stat is-hold";
    holdStat.innerHTML = `<strong>${selectionState.hold.length}</strong><span>em HOLD</span>`;
    selectionStats.appendChild(holdStat);
  }

  function renderSelectionRows(images, mode = "available") {
    return images
      .map((img) => {
        const imageId = Number(img.id);
        const imageName = escapeHtml(img.nome || "Imagem sem nome");
        const isAntecipada = Number(img.antecipada) === 1;
        const antecipadaClass = isAntecipada ? " is-antecipada" : "";
        const antecipadaBadge = isAntecipada
          ? '<span class="selection-antecipada-badge"><i class="fa-solid fa-forward" aria-hidden="true"></i> Antecipada</span>'
          : "";

        if (mode === "hold") {
          return `
            <div class="selection-image-row is-hold${antecipadaClass}" title="Imagem em HOLD e indisponível para seleção">
              <span class="selection-readonly-icon" aria-hidden="true"><i class="fa-solid fa-pause"></i></span>
              <span class="selection-image-name">${imageName}</span>
              ${antecipadaBadge}
              <span class="selection-hold-badge">HOLD</span>
            </div>
          `;
        }

        if (mode === "assigned") {
          return `
            <div class="selection-image-row is-assigned${antecipadaClass}" title="Imagem já atribuída neste status">
              <span class="selection-readonly-icon" aria-hidden="true"><i class="fa-solid fa-check"></i></span>
              <span class="selection-image-name">${imageName}</span>
              ${antecipadaBadge}
            </div>
          `;
        }

        return `
          <div class="selection-image-row is-available${antecipadaClass}">
            <input class="selection-image-checkbox" type="checkbox" name="selecionar_imagem_ids[]" value="${imageId}" id="sel-img-${imageId}"${selectionState.selectedIds.has(String(imageId)) ? " checked" : ""}>
            <label class="selection-image-name" for="sel-img-${imageId}">${imageName}</label>
            ${antecipadaBadge}
          </div>
        `;
      })
      .join("");
  }

  function renderImagensParaSelecao() {
    if (!selecionarContainer) return;

    const search = selectionState.search.trim().toLocaleLowerCase("pt-BR");
    const matchesSearch = (img) =>
      !search ||
      String(img.nome || "")
        .toLocaleLowerCase("pt-BR")
        .includes(search);

    selectionState.filteredAvailable =
      selectionState.available.filter(matchesSearch);
    selectionState.filteredAssigned =
      selectionState.assigned.filter(matchesSearch);
    selectionState.filteredHold = selectionState.hold.filter(matchesSearch);

    renderSelectionStats();
    selecionarContainer.innerHTML = "";

    if (!selectionState.all.length) {
      selecionarContainer.innerHTML = `
        <div class="selection-empty-state">
          <i class="fa-regular fa-image" aria-hidden="true"></i>
          <strong>Nenhuma imagem encontrada</strong>
          <span>${search ? "Tente buscar por outro nome." : "Não há imagens para estes critérios."}</span>
        </div>
      `;
      updateSelectionControls();
      return;
    }

    if (selectionState.filteredAvailable.length) {
      const availableGroup = document.createElement("section");
      availableGroup.className = "selection-image-group is-available";
      availableGroup.innerHTML = `
        <div class="selection-group-heading">
          <div class="selection-group-title">
            <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
            <h3>Disponíveis</h3>
            <span class="selection-group-count">${selectionState.available.length} ${selectionState.available.length === 1 ? "imagem" : "imagens"}</span>
          </div>
          <button type="button" class="selection-select-all" data-selection-action="select-all">Selecionar todas</button>
        </div>
        <div class="selection-image-list">${renderSelectionRows(selectionState.filteredAvailable)}</div>
      `;
      selecionarContainer.appendChild(availableGroup);
    }

    if (selectionState.filteredAssigned.length) {
      const assignedGroup = document.createElement("details");
      assignedGroup.className = "selection-image-group is-assigned";
      assignedGroup.open = Boolean(search);
      assignedGroup.innerHTML = `
        <summary class="selection-assigned-summary">
          <span class="selection-group-title">
            <i class="fa-solid fa-chevron-right" aria-hidden="true"></i>
            <h3>Já atribuídas neste status</h3>
          </span>
          <span class="selection-group-count">${selectionState.assigned.length} ${selectionState.assigned.length === 1 ? "imagem" : "imagens"}</span>
        </summary>
        <div class="selection-image-list">${renderSelectionRows(selectionState.filteredAssigned, "assigned")}</div>
      `;
      selecionarContainer.appendChild(assignedGroup);
    }

    if (selectionState.filteredHold.length) {
      const holdGroup = document.createElement("section");
      holdGroup.className = "selection-image-group is-hold";
      holdGroup.innerHTML = `
        <div class="selection-group-heading">
          <div class="selection-group-title">
            <i class="fa-solid fa-pause" aria-hidden="true"></i>
            <h3>HOLD</h3>
            <span class="selection-group-count">${selectionState.hold.length} ${selectionState.hold.length === 1 ? "imagem" : "imagens"}</span>
          </div>
          <span class="selection-group-count">Não selecionável</span>
        </div>
        <div class="selection-image-list">${renderSelectionRows(selectionState.filteredHold, "hold")}</div>
      `;
      selecionarContainer.appendChild(holdGroup);
    }

    if (
      !selectionState.filteredAvailable.length &&
      !selectionState.filteredAssigned.length &&
      !selectionState.filteredHold.length
    ) {
      selecionarContainer.innerHTML = `
        <div class="selection-empty-state">
          <i class="fa-solid fa-magnifying-glass" aria-hidden="true"></i>
          <strong>Nenhuma imagem encontrada</strong>
          <span>Tente buscar por outro nome.</span>
        </div>
      `;
    }

    updateSelectionControls();
  }

  async function carregarImagensParaSelecao(obraId, statusId, limit = 1000) {
    if (!obraId || !statusId) {
      selecionarContainer.innerHTML = "<p>Obra ou status inválido.</p>";
      return;
    }
    selecionarContainer.innerHTML = "<p>Carregando imagens...</p>";
    try {
      const res = await fetch(
        BASE + `get_imagens.php?obra_id=${obraId}&status_id=${statusId}`,
      );
      const imgs = await res.json();
      const filtered = Array.isArray(imgs) ? imgs.slice(0, limit) : [];
      selectionState.all = filtered;
      selectionState.available = filtered.filter(
        (img) => Number(img.substatus_id) !== 7 && !Number(img.ja_atribuida),
      );
      selectionState.assigned = filtered.filter(
        (img) => Number(img.substatus_id) !== 7 && Number(img.ja_atribuida),
      );
      selectionState.hold = filtered.filter(
        (img) => Number(img.substatus_id) === 7,
      );
      renderImagensParaSelecao();
    } catch (err) {
      console.error("Erro ao carregar imagens para seleção:", err);
      selectionState.all = [];
      selectionState.available = [];
      selectionState.assigned = [];
      selectionState.hold = [];
      selectionState.filteredHold = [];
      selectionState.selectedIds.clear();
      renderSelectionStats();
      selecionarContainer.innerHTML =
        '<div class="selection-empty-state"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><strong>Não foi possível carregar as imagens</strong><span>Tente novamente.</span></div>';
      updateSelectionControls();
    }
  }

  if (selectionSearchInput) {
    selectionSearchInput.addEventListener("input", () => {
      selectionState.search = selectionSearchInput.value;
      renderImagensParaSelecao();
    });
  }

  if (modalSelecionar) {
    modalSelecionar.addEventListener("keydown", (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        event.stopPropagation();
        selectionSearchInput?.focus();
      }
    });
  }

  if (selecionarContainer) {
    selecionarContainer.addEventListener("change", (event) => {
      if (event.target.matches(".selection-image-checkbox")) {
        const imageId = String(event.target.value);
        if (event.target.checked) selectionState.selectedIds.add(imageId);
        else selectionState.selectedIds.delete(imageId);
        updateSelectionControls();
      }
    });

    selecionarContainer.addEventListener("click", (event) => {
      const selectAllButton = event.target.closest(
        "[data-selection-action=select-all]",
      );
      if (!selectAllButton) return;

      const checkboxes = Array.from(
        selecionarContainer.querySelectorAll(
          ".selection-image-checkbox:not(:disabled)",
        ),
      );
      const shouldCheck =
        !checkboxes.length || !checkboxes.every((checkbox) => checkbox.checked);
      checkboxes.forEach((checkbox) => {
        checkbox.checked = shouldCheck;
        const imageId = String(checkbox.value);
        if (shouldCheck) selectionState.selectedIds.add(imageId);
        else selectionState.selectedIds.delete(imageId);
      });
      updateSelectionControls();
    });
  }

  if (btnAdicionarImagem) {
    btnAdicionarImagem.addEventListener("click", async function () {
      if (!entregaAtualId || !entregaDados) {
        alert("Abra primeiro uma entrega clicando no card.");
        return;
      }

      const obraId =
        entregaDados.obra_id ||
        entregaDados.obraId ||
        entregaDados.id_obra ||
        null;
      const statusId =
        entregaDados.status_id ||
        entregaDados.statusId ||
        entregaDados.id_status ||
        null;

      resetSelectionModal("entrega");
      if (modalSelecionar) modalSelecionar.classList.add("is-open");
      await carregarImagensParaSelecao(obraId, statusId);
    });
  }

  // handler do botão 'Adicionar Selecionadas'
  function renderNovaEntregaImagemSummary() {
    const container = document.getElementById("imagens_container");
    const hiddenInputs = document.getElementById("novas_entrega_imagem_ids");
    if (!container || !hiddenInputs) return;

    hiddenInputs.innerHTML = Array.from(novaEntregaImagemIds)
      .map(
        (id) =>
          `<input type="hidden" name="imagem_ids[]" value="${escapeHtml(id)}">`,
      )
      .join("");

    container.classList.toggle("has-selection", novaEntregaImagemIds.size > 0);
    if (!novaEntregaImagemIds.size) {
      container.innerHTML =
        '<p class="selection-empty-state">Nenhuma imagem selecionada. Use o botão acima para escolher as imagens.</p>';
      return;
    }

    const selectedIds = Array.from(novaEntregaImagemIds);
    const visibleIds = selectedIds.slice(0, 8);
    const extraCount = selectedIds.length - visibleIds.length;
    const rows = visibleIds
      .map((id) => {
        const name = novaEntregaImagemNomes.get(String(id)) || `Imagem #${id}`;
        return `<div class="new-delivery-selected-row"><i class="fa-solid fa-check"></i><span>${escapeHtml(name)}</span></div>`;
      })
      .join("");

    container.innerHTML = `
      <div class="new-delivery-selection-count">
        <i class="fa-solid fa-images"></i>
        ${selectedIds.length} ${selectedIds.length === 1 ? "imagem selecionada" : "imagens selecionadas"}
      </div>
      ${rows}
      ${extraCount > 0 ? `<div class="new-delivery-selected-row"><i class="fa-solid fa-ellipsis"></i><span>Mais ${extraCount} ${extraCount === 1 ? "imagem" : "imagens"}</span></div>` : ""}
    `;
  }

  function commitNovaEntregaSelection() {
    novaEntregaImagemIds.clear();
    selectionState.selectedIds.forEach((id) =>
      novaEntregaImagemIds.add(String(id)),
    );
    novaEntregaImagemNomes.clear();
    selectionState.all.forEach((img) => {
      if (novaEntregaImagemIds.has(String(img.id))) {
        novaEntregaImagemNomes.set(
          String(img.id),
          img.nome || `Imagem #${img.id}`,
        );
      }
    });
    renderNovaEntregaImagemSummary();
  }

  async function abrirSeletorNovaEntrega(preselectedIds = []) {
    const obraId = document.getElementById("obra_id")?.value;
    const statusId = document.getElementById("status_id")?.value;
    if (!obraId || !statusId) {
      alert("Selecione a obra e a etapa antes de escolher as imagens.");
      return;
    }

    const ids = preselectedIds.length
      ? preselectedIds.map((id) => String(id))
      : Array.from(novaEntregaImagemIds);
    resetSelectionModal("nova", ids);
    if (modalSelecionar) modalSelecionar.classList.add("is-open");
    await carregarImagensParaSelecao(obraId, statusId);
  }

  window.abrirSeletorNovaEntrega = abrirSeletorNovaEntrega;
  window.limparSelecaoNovaEntrega = function () {
    novaEntregaImagemIds.clear();
    novaEntregaImagemNomes.clear();
    renderNovaEntregaImagemSummary();
  };

  if (btnSelecionarImagensNova) {
    btnSelecionarImagensNova.addEventListener("click", () => {
      abrirSeletorNovaEntrega();
    });
  }

  if (btnAdicionarSelecionadas) {
    btnAdicionarSelecionadas.addEventListener("click", async function () {
      if (selectionState.context === "nova") {
        if (selectionState.selectedIds.size === 0) {
          alert("Selecione ao menos uma imagem.");
          return;
        }
        commitNovaEntregaSelection();
        if (modalSelecionar) modalSelecionar.classList.remove("is-open");
        return;
      }

      if (!entregaAtualId) {
        alert("Entrega não selecionada.");
        return;
      }
      const ids = Array.from(selectionState.selectedIds)
        .map((id) => parseInt(id, 10))
        .filter((id) => Number.isInteger(id) && id > 0);
      if (ids.length === 0) {
        alert("Selecione ao menos uma imagem.");
        return;
      }
      try {
        const res = await fetch(BASE + "add_imagem_entrega_id.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entrega_id: entregaAtualId, imagem_ids: ids }),
        });
        const json = await res.json();
        if (json.success) {
          alert(
            "Imagens adicionadas: " +
              (json.added_count || 0) +
              "\nPuladas: " +
              (json.skipped_count || 0),
          );
          if (modalSelecionar) modalSelecionar.classList.remove("is-open");
          // atualizar modal entrega e kanban
          modalEntrega.classList.remove("is-open");
          entregaAtualId = null;
          entregaDados = null;
          if (window.FlowDeliveryCentral)
            window.FlowDeliveryCentral.finishDelivery(carregarKanban);
          else carregarKanban();
          if (window.atualizarPendenciasEntrega)
            window.atualizarPendenciasEntrega(true);
          if (window.refreshSidebarCounts) window.refreshSidebarCounts();
        } else {
          alert("Erro ao adicionar: " + (json.error || "desconhecido"));
        }
      } catch (err) {
        console.error("Erro ao adicionar imagens selecionadas:", err);
        alert("Erro ao adicionar imagens (ver console)");
      }
    });
  }

  // =====================================================
  // ===== MODO PLANEJAMENTO / CRONOGRAMA =====
  // =====================================================

  window._modoPlanejamento = false;
  const selectedEntregas = new Set();

  const togglePlanejamento = document.getElementById("togglePlanejamento");
  const floatingBar = document.getElementById("floatingBar");
  const floatingCount = document.getElementById("floatingCount");
  const btnGerarCronograma = document.getElementById("btnGerarCronograma");

  if (togglePlanejamento) {
    togglePlanejamento.addEventListener("click", () => {
      window._modoPlanejamento = !window._modoPlanejamento;
      togglePlanejamento.classList.toggle("active", window._modoPlanejamento);
      togglePlanejamento.setAttribute(
        "aria-pressed",
        String(window._modoPlanejamento),
      );
      document
        .querySelector(".container")
        .classList.toggle("modo-planejamento", window._modoPlanejamento);

      if (!window._modoPlanejamento) {
        // Limpar seleção
        selectedEntregas.clear();
        document
          .querySelectorAll(".card-selecionado")
          .forEach((c) => c.classList.remove("card-selecionado"));
        document
          .querySelectorAll(".card-checkbox.checked")
          .forEach((c) => c.classList.remove("checked"));
        updateFloatingBar();
      }
      updateFloatingBar();
    });
  }

  function toggleCardSelection(card) {
    const id = parseInt(card.dataset.id);
    const checkbox = card.querySelector(".card-checkbox");
    if (selectedEntregas.has(id)) {
      selectedEntregas.delete(id);
      card.classList.remove("card-selecionado");
      if (checkbox) checkbox.classList.remove("checked");
    } else {
      selectedEntregas.add(id);
      card.classList.add("card-selecionado");
      if (checkbox) checkbox.classList.add("checked");
    }
    updateFloatingBar();
  }
  // expose for the click handler
  window.toggleCardSelection = toggleCardSelection;

  function updateFloatingBar() {
    window.FlowDeliveryCentral?.setSelected(selectedEntregas);
    if (!floatingBar) return;
    const count = selectedEntregas.size;
    if (window._modoPlanejamento && count > 0) {
      floatingBar.classList.remove("hidden");
      floatingCount.textContent = count;
    } else {
      floatingBar.classList.add("hidden");
    }
  }

  // Gerar cronograma click
  if (btnGerarCronograma) {
    btnGerarCronograma.addEventListener("click", () => {
      const ids = Array.from(selectedEntregas);
      if (ids.length === 0) return;
      if (ids.length === 1) {
        gerarCronogramaParaEntregas(ids);
      } else {
        abrirModalPrioridade(ids);
      }
    });
  }

  // Modal de Prioridade
  function abrirModalPrioridade(ids) {
    const modal = document.getElementById("modalPrioridade");
    const list = document.getElementById("priorityList");
    if (!modal || !list) return;

    // Buscar dados das entregas selecionadas do array entregasAll
    const selecionadas = ids
      .map((id) =>
        entregasAll.find((e) => e.id === id || parseInt(e.id) === id),
      )
      .filter(Boolean);

    // Ordenar: atrasadas primeiro, depois por data_prevista
    selecionadas.sort((a, b) => {
      const aAtrasada = a.kanban_status === "atrasada" ? 0 : 1;
      const bAtrasada = b.kanban_status === "atrasada" ? 0 : 1;
      if (aAtrasada !== bAtrasada) return aAtrasada - bAtrasada;
      return (a.data_prevista || "").localeCompare(b.data_prevista || "");
    });

    list.innerHTML = "";
    selecionadas.forEach((entrega, idx) => {
      const pendentes = (entrega.total_itens || 0) - (entrega.entregues || 0);
      const isAtrasada = entrega.kanban_status === "atrasada";
      const li = document.createElement("li");
      li.classList.add("priority-item");
      li.dataset.id = entrega.id;
      li.innerHTML = `
        <i class="fa-solid fa-grip-vertical drag-handle"></i>
        <span class="priority-number">${idx + 1}</span>
        <div class="priority-info">
          <div class="priority-title">${entrega.nomenclatura || ""} — ${entrega.nome_etapa || ""}</div>
          <div class="priority-meta">
            <span>${pendentes} imagens faltando</span>
            <span>Prazo: ${entrega.data_prevista ? formatarData(entrega.data_prevista) : "—"}</span>
            ${isAtrasada ? '<span class="badge-atraso-sm">⚠️ atrasada</span>' : ""}
          </div>
        </div>
      `;
      list.appendChild(li);
    });

    // Inicializar SortableJS
    if (window.Sortable) {
      new Sortable(list, {
        animation: 150,
        handle: ".drag-handle",
        ghostClass: "sortable-ghost",
        onEnd: () => {
          // Atualizar números
          list.querySelectorAll(".priority-item").forEach((li, i) => {
            li.querySelector(".priority-number").textContent = i + 1;
          });
        },
      });
    }

    modal.classList.add("is-open");
  }

  // Confirmar prioridade
  const btnConfirmarPrioridade = document.getElementById(
    "btnConfirmarPrioridade",
  );
  if (btnConfirmarPrioridade) {
    btnConfirmarPrioridade.addEventListener("click", () => {
      const list = document.getElementById("priorityList");
      const orderedIds = Array.from(
        list.querySelectorAll(".priority-item"),
      ).map((li) => parseInt(li.dataset.id));
      document.getElementById("modalPrioridade").classList.remove("is-open");
      gerarCronogramaParaEntregas(orderedIds);
    });
  }

  // Gerar Cronograma (fetch + render)
  async function gerarCronogramaParaEntregas(orderedIds) {
    const cronogramaModal = document.getElementById("cronogramaModal");
    const cronogramaTabs = document.getElementById("cronogramaTabs");
    const cronogramaContent = document.getElementById("cronogramaContent");
    if (!cronogramaModal) return;

    cronogramaTabs.innerHTML = "";
    cronogramaContent.innerHTML =
      '<p style="color:var(--text-muted);">Gerando cronograma...</p>';
    cronogramaModal.classList.add("is-open");

    try {
      const res = await fetch(BASE + "get_cronograma.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entrega_ids: orderedIds }),
      });
      const data = await res.json();

      if (data.error) {
        cronogramaContent.innerHTML = `<p style="color:var(--status-reprovado);">${data.error}</p>`;
        return;
      }

      window._cronogramaData = data;
      // Reset to table view on each new cronograma generation
      window._cronogramaView = "table";
      window._cronogramaCurrentEntrega = null;
      const _tog = document.getElementById("cronogramaViewToggle");
      if (_tog) {
        _tog.style.display = "none";
        _tog
          .querySelectorAll(".vt-btn")
          .forEach((b) =>
            b.classList.toggle("active", b.dataset.view === "table"),
          );
      }
      renderCronograma(data);
    } catch (err) {
      console.error("Erro ao gerar cronograma:", err);
      cronogramaContent.innerHTML =
        '<p style="color:var(--status-reprovado);">Erro ao gerar cronograma.</p>';
    }
  }
  window.gerarCronogramaParaEntregas = gerarCronogramaParaEntregas;

  function renderCronograma(data) {
    const cronogramaTabs = document.getElementById("cronogramaTabs");
    const cronogramaContent = document.getElementById("cronogramaContent");
    const viewToggle = document.getElementById("cronogramaViewToggle");

    const entregas = data.entregas || [];
    const colaboradores = data.colaboradores || [];
    window._cronogramaColabs = colaboradores;

    if (entregas.length === 0) {
      cronogramaContent.innerHTML =
        '<p style="color:var(--text-muted);">Nenhuma imagem pendente encontrada nas entregas selecionadas.</p>';
      if (viewToggle) viewToggle.style.display = "none";
      return;
    }

    // Show view toggle and wire buttons
    if (viewToggle) {
      viewToggle.style.display = "flex";
      viewToggle.querySelectorAll(".vt-btn").forEach((btn) => {
        btn.classList.toggle(
          "active",
          btn.dataset.view === (window._cronogramaView || "table"),
        );
        btn.onclick = () => {
          viewToggle
            .querySelectorAll(".vt-btn")
            .forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          window._cronogramaView = btn.dataset.view;
          const cur = window._cronogramaCurrentEntrega || entregas[0];
          if (window._cronogramaView === "gantt") renderCronogramaGantt(cur);
          else renderCronogramaTab(cur, colaboradores);
        };
      });
    }

    // Tabs (only if multiple)
    cronogramaTabs.innerHTML = "";
    if (entregas.length > 1) {
      entregas.forEach((ent, idx) => {
        const btn = document.createElement("button");
        btn.classList.add("cronograma-tab");
        if (idx === 0) btn.classList.add("active");
        btn.textContent = `${ent.nomenclatura} — ${ent.nome_etapa}`;
        btn.dataset.index = idx;
        btn.addEventListener("click", () => {
          cronogramaTabs
            .querySelectorAll(".cronograma-tab")
            .forEach((t) => t.classList.remove("active"));
          btn.classList.add("active");
          if (window._cronogramaView === "gantt")
            renderCronogramaGantt(entregas[idx]);
          else renderCronogramaTab(entregas[idx], colaboradores);
        });
        cronogramaTabs.appendChild(btn);
      });
    }

    if (window._cronogramaView === "gantt") renderCronogramaGantt(entregas[0]);
    else renderCronogramaTab(entregas[0], colaboradores);
  }

  function renderCronogramaTab(entrega, colaboradores) {
    window._cronogramaCurrentEntrega = entrega;
    const cronogramaContent = document.getElementById("cronogramaContent");
    const prazoOriginal = entrega.data_prevista
      ? formatarData(entrega.data_prevista)
      : "—";
    const estimativa = entrega.estimativa_conclusao
      ? formatarData(entrega.estimativa_conclusao)
      : "—";

    let html = `<div class="cronograma-summary">
      <div class="summary-item">
        <span class="summary-label">Prazo original</span>
        <span class="summary-value">${prazoOriginal}</span>
      </div>
      <div class="summary-item">
        <span class="summary-label">📅 Estimativa de conclusão</span>
        <span class="summary-value">${estimativa}${entrega.is_atrasado ? '<span class="badge-atraso">⚠️ Atraso</span>' : ""}</span>
      </div>
    </div>`;

    if (entrega.tarefas.length === 0) {
      html +=
        '<p style="color:var(--text-muted);">Nenhuma tarefa pendente para esta entrega.</p>';
      cronogramaContent.innerHTML = html;
      return;
    }

    html += `<div class="cronograma-table-wrapper">
    <table class="cronograma-table">
      <thead>
        <tr>
          <th>Imagem</th>
          <th>Função</th>
          <th>Responsável ✏️</th>
          <th>Início ✏️</th>
          <th>Fim ✏️</th>
        </tr>
      </thead>
      <tbody>`;

    entrega.tarefas.forEach((t, idx) => {
      const criticalClass = t.is_critical ? " is-critical" : "";
      const fallbackClass = t.is_fallback ? " fonte-padrao" : "";
      const colabOptions = colaboradores
        .map(
          (c) =>
            `<option value="${c.id}" ${parseInt(c.id) === t.colaborador_id ? "selected" : ""}>${c.nome}</option>`,
        )
        .join("");

      html += `<tr class="${criticalClass}" data-idx="${idx}">
        <td>${t.imagem_nome}</td>
        <td>${t.funcao_nome}</td>
        <td class="${fallbackClass}">
          <span class="campo-editavel campo-colab" data-idx="${idx}" data-field="colaborador">${t.colaborador_nome}</span>
        </td>
        <td class="${fallbackClass}">
          <span class="campo-editavel campo-data" data-idx="${idx}" data-field="data_inicio">${formatarData(t.data_inicio)}</span>
        </td>
        <td class="${fallbackClass}">
          <span class="campo-editavel campo-data" data-idx="${idx}" data-field="data_fim">${formatarData(t.data_fim)}</span>
        </td>
      </tr>`;
    });

    html += `</tbody></table></div>`;

    // Gargalo
    if (entrega.gargalo) {
      html += `<div class="gargalo-info">
        <i class="fa-solid fa-triangle-exclamation"></i>
        Gargalo: <strong>${entrega.gargalo.colaborador_nome}</strong> — ${entrega.gargalo.quantidade} tarefa(s) na fila
      </div>`;
    }

    cronogramaContent.innerHTML = html;

    // Attach inline edit handlers
    attachInlineEditHandlers(entrega, colaboradores);
  }

  function attachInlineEditHandlers(entrega, colaboradores) {
    const content = document.getElementById("cronogramaContent");

    // ── Editar colaborador ────────────────────────────────────────────────
    content.querySelectorAll(".campo-colab").forEach((span) => {
      span.addEventListener("click", async function () {
        if (this.querySelector("select,span.colab-loading")) return; // already editing

        const idx = parseInt(this.dataset.idx);
        const tarefa = entrega.tarefas[idx];
        const originalText = this.textContent;

        // Show spinner while fetching availability
        const loading = document.createElement("span");
        loading.className = "colab-loading";
        loading.textContent = " ⏳";
        this.appendChild(loading);

        // Fetch availability from GANTT endpoint
        let available = [];
        try {
          const res = await fetch(
            `../GANTT/get_colaboradores_por_funcao.php?funcao_id=${encodeURIComponent(tarefa.funcao_id)}&data_inicio=${encodeURIComponent(tarefa.data_inicio)}&data_fim=${encodeURIComponent(tarefa.data_fim)}&gantt_id=0`,
          );
          if (res.ok) available = await res.json();
        } catch (_) {
          /* fallback: available stays empty, use full colaboradores list */
        }

        // Remove spinner
        loading.remove();
        if (this.querySelector("select")) return; // late guard

        // Build a lookup: colaborador_id → availability info
        const availMap = new Map();
        available.forEach((c) => availMap.set(parseInt(c.idcolaborador), c));

        const select = document.createElement("select");
        select.className = "colab-select";

        // "Sem responsável" option
        const optNone = document.createElement("option");
        optNone.value = "0";
        optNone.textContent = "Sem responsável";
        if (tarefa.colaborador_id === 0) optNone.selected = true;
        select.appendChild(optNone);

        // Add every colaborador (full list as fallback when endpoint returns nothing)
        const listToRender =
          available.length > 0
            ? available.map((c) => ({
                id: parseInt(c.idcolaborador),
                nome: c.nome_colaborador,
                ocupado: !!c.ocupado,
                obras: c.obras_conflitantes || "",
                conflito_inicio: c.data_inicio_conflito || "",
                conflito_fim: c.data_fim_conflito || "",
              }))
            : colaboradores.map((c) => ({
                id: parseInt(c.id),
                nome: c.nome,
                ocupado: false,
                obras: "",
                conflito_inicio: "",
                conflito_fim: "",
              }));

        listToRender.forEach((c) => {
          const opt = document.createElement("option");
          opt.value = c.id;
          if (c.ocupado) {
            opt.textContent = `⚠️ ${c.nome} (${c.obras})`;
            opt.className = "colab-busy";
            if (c.conflito_inicio && c.conflito_fim) {
              opt.title = `Ocupado de ${formatarData(c.conflito_inicio)} a ${formatarData(c.conflito_fim)}`;
            }
          } else {
            opt.textContent = `✅ ${c.nome}`;
          }
          if (c.id === tarefa.colaborador_id) opt.selected = true;
          select.appendChild(opt);
        });

        this.textContent = "";
        this.appendChild(select);
        select.focus();

        const finish = () => {
          const newId = parseInt(select.value);
          const selOpt = select.options[select.selectedIndex];
          // Strip leading emoji from display text
          const rawName = selOpt ? selOpt.textContent : "";
          const newName = rawName.replace(/^[✅⚠️]\s*/, "").split(" (")[0];
          tarefa.colaborador_id = newId;
          tarefa.colaborador_nome = newName || originalText;
          tarefa.is_fallback = newId === 0;
          this.textContent = tarefa.colaborador_nome;
          if (selOpt && selOpt.className === "colab-busy") {
            this.classList.add("colab-warning");
          } else {
            this.classList.remove("colab-warning");
          }
        };
        select.addEventListener("change", finish);
        select.addEventListener("blur", finish);
      });
    });

    // ── Editar datas ──────────────────────────────────────────────────────
    content.querySelectorAll(".campo-data").forEach((span) => {
      span.addEventListener("click", function () {
        if (this.querySelector("input")) return;
        const idx = parseInt(this.dataset.idx);
        const field = this.dataset.field;
        const tarefa = entrega.tarefas[idx];
        const currentVal = tarefa[field]; // yyyy-mm-dd

        const input = document.createElement("input");
        input.type = "date";
        input.value = currentVal || "";
        this.textContent = "";
        this.appendChild(input);
        input.focus();

        const finish = () => {
          const newVal = input.value;
          if (!newVal || newVal === currentVal) {
            this.textContent = formatarData(tarefa[field]);
            return;
          }

          if (field === "data_inicio") {
            // Cascade: shift current + downstream tasks on the same image
            cascadeTaskDateChange(entrega, idx, newVal);
            // Re-render table to reflect all changes
            renderCronogramaTab(
              entrega,
              window._cronogramaColabs || colaboradores,
            );
          } else {
            // data_fim: update only this task
            tarefa[field] = newVal;
            this.textContent = formatarData(newVal);
          }
        };

        input.addEventListener("change", finish);
        input.addEventListener("blur", finish);
      });
    });
  }

  /**
   * Shift the data_inicio of task[idx] to newDateStr and propagate the same
   * delta (in days) to data_fim of that task and to data_inicio + data_fim of
   * every subsequent task that belongs to the same imagem_id AND whose
   * data_inicio is >= the old start date (i.e. it depends on it in the chain).
   */
  function cascadeTaskDateChange(entrega, idx, newDateStr) {
    const tarefa = entrega.tarefas[idx];
    const oldStart = new Date(tarefa.data_inicio + "T00:00:00");
    const newStart = new Date(newDateStr + "T00:00:00");
    const deltaMs = newStart - oldStart;
    if (deltaMs === 0) return;

    const shiftDate = (dateStr) => {
      if (!dateStr) return dateStr;
      const d = new Date(dateStr + "T00:00:00");
      d.setTime(d.getTime() + deltaMs);
      return d.toISOString().slice(0, 10);
    };

    // Shift the edited task
    tarefa.data_inicio = newDateStr;
    tarefa.data_fim = shiftDate(tarefa.data_fim);

    // Shift downstream tasks of the same image
    const imagemId = tarefa.imagem_id;
    for (let i = idx + 1; i < entrega.tarefas.length; i++) {
      const t = entrega.tarefas[i];
      if (t.imagem_id !== imagemId) continue;
      // Only cascade tasks that start on or after the old start date
      if (new Date(t.data_inicio + "T00:00:00") >= oldStart) {
        t.data_inicio = shiftDate(t.data_inicio);
        t.data_fim = shiftDate(t.data_fim);
      }
    }
  }

  // Helper: format date from YYYY-MM-DD to DD/MM
  function formatarDataCurta(str) {
    if (!str) return "—";
    const parts = str.split("-");
    if (parts.length >= 3) return `${parts[2]}/${parts[1]}`;
    return str;
  }

  // Map funcao_id to a color pair used in the Gantt bars
  function getFuncaoColor(funcaoId) {
    const palette = {
      1: { bg: "#fce4ec", text: "#880e4f" }, // Caderno
      2: { bg: "#fff3e0", text: "#bf360c" }, // Modelagem
      3: { bg: "#f9ffc6", text: "#596112" }, // Composição
      4: { bg: "#e8f5e9", text: "#1b5e20" }, // Finalização
      5: { bg: "#e3f2fd", text: "#0d47a1" }, // Pós-produção
      6: { bg: "#fbe9e7", text: "#b71c1c" }, // Alteração
      7: { bg: "#d0edf5", text: "#0004ff" }, // Planta Humanizada
      8: { bg: "#dcffec", text: "#009921" }, // Filtro de assets
    };
    return palette[funcaoId] || { bg: "#e8ecf1", text: "#4b5563" };
  }

  // Render cronograma as a Gantt chart (read-only)
  function renderCronogramaGantt(entrega) {
    window._cronogramaCurrentEntrega = entrega;
    const content = document.getElementById("cronogramaContent");

    const prazoOriginal = entrega.data_prevista
      ? formatarData(entrega.data_prevista)
      : "—";
    const estimativa = entrega.estimativa_conclusao
      ? formatarData(entrega.estimativa_conclusao)
      : "—";

    const summaryHtml = `<div class="cronograma-summary">
      <div class="summary-item">
        <span class="summary-label">Prazo original</span>
        <span class="summary-value">${prazoOriginal}</span>
      </div>
      <div class="summary-item">
        <span class="summary-label">📅 Estimativa de conclusão</span>
        <span class="summary-value">${estimativa}${
          entrega.is_atrasado
            ? '<span class="badge-atraso">⚠️ Atraso</span>'
            : ""
        }</span>
      </div>
    </div>`;

    if (entrega.tarefas.length === 0) {
      content.innerHTML =
        summaryHtml +
        '<p style="color:var(--text-muted);">Nenhuma tarefa pendente para esta entrega.</p>';
      return;
    }

    // Build date range from min data_inicio to max data_fim
    let minDate = null;
    let maxDate = null;
    entrega.tarefas.forEach((t) => {
      const d1 = new Date(t.data_inicio + "T00:00:00");
      const d2 = new Date(t.data_fim + "T00:00:00");
      if (!minDate || d1 < minDate) minDate = d1;
      if (!maxDate || d2 > maxDate) maxDate = d2;
    });

    const dates = [];
    const cur = new Date(minDate);
    while (cur <= maxDate) {
      dates.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Group tasks by imagem_id preserving insertion order
    const imageMap = new Map();
    entrega.tarefas.forEach((t) => {
      if (!imageMap.has(t.imagem_id)) {
        imageMap.set(t.imagem_id, { nome: t.imagem_nome, tarefas: [] });
      }
      imageMap.get(t.imagem_id).tarefas.push(t);
    });

    // Build month header cells
    const monthCells = [];
    let curMonth = null;
    let monthCount = 0;
    dates.forEach((d, i) => {
      const m = d.toLocaleDateString("pt-BR", {
        month: "short",
        year: "numeric",
      });
      if (m !== curMonth) {
        if (curMonth !== null)
          monthCells.push({ label: curMonth, count: monthCount });
        curMonth = m;
        monthCount = 1;
      } else {
        monthCount++;
      }
      if (i === dates.length - 1)
        monthCells.push({ label: curMonth, count: monthCount });
    });

    const thMeses =
      '<th class="gantt-sticky"></th>' +
      monthCells
        .map(
          (mc) =>
            `<th colspan="${mc.count}" class="gantt-th-month">${mc.label}</th>`,
        )
        .join("");

    const thDias =
      '<th class="gantt-sticky"></th>' +
      dates
        .map((d) => {
          const dow = d.getDay();
          const isWeekend = dow === 0 || dow === 6;
          const isToday = d.getTime() === today.getTime();
          const cls = isToday
            ? "gantt-th-day gantt-today"
            : isWeekend
              ? "gantt-th-day gantt-weekend"
              : "gantt-th-day";
          return `<th class="${cls}">${d.getDate()}</th>`;
        })
        .join("");

    // Build body rows
    let rows = "";
    imageMap.forEach((img) => {
      let cells = `<td class="gantt-sticky gantt-img-label" title="${img.nome}">${img.nome}</td>`;

      dates.forEach((d) => {
        const dow = d.getDay();
        const isToday = d.getTime() === today.getTime();

        let task = null;
        for (const t of img.tarefas) {
          const s = new Date(t.data_inicio + "T00:00:00");
          const e = new Date(t.data_fim + "T00:00:00");
          if (d >= s && d <= e) {
            task = t;
            break;
          }
        }

        if (task) {
          const color = getFuncaoColor(task.funcao_id);
          const bold = task.is_critical ? "font-weight:700;" : "";
          const colabAbrev = (task.colaborador_nome || "—").split(" ")[0];
          cells += `<td style="background:${color.bg};color:${color.text};${bold}font-size:10px;padding:1px 0;" title="${task.funcao_nome} — ${task.colaborador_nome}">${colabAbrev}</td>`;
        } else {
          cells += `<td${isToday ? ' class="gantt-today-cell"' : ""}></td>`;
        }
      });

      rows += `<tr>${cells}</tr>`;
    });

    // Build legend (unique functions)
    const funcoesSeen = new Map();
    entrega.tarefas.forEach((t) => {
      if (!funcoesSeen.has(t.funcao_id))
        funcoesSeen.set(t.funcao_id, t.funcao_nome);
    });
    let legend = '<div class="gantt-legend">';
    funcoesSeen.forEach((nome, id) => {
      const c = getFuncaoColor(id);
      legend += `<span class="gantt-legend-item" style="background:${c.bg};color:${c.text};">${nome}</span>`;
    });
    legend += "</div>";

    // Gargalo
    let gargaloHtml = "";
    if (entrega.gargalo) {
      gargaloHtml = `<div class="gargalo-info">
        <i class="fa-solid fa-triangle-exclamation"></i>
        Gargalo: <strong>${entrega.gargalo.colaborador_nome}</strong> — ${entrega.gargalo.quantidade} tarefa(s) na fila
      </div>`;
    }

    content.innerHTML =
      summaryHtml +
      legend +
      `<div class="gantt-wrapper">
        <table class="gantt-table">
          <thead>
            <tr>${thMeses}</tr>
            <tr>${thDias}</tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>` +
      gargaloHtml;
  }
});

// ─── keep everything below OUTSIDE the DOMContentLoaded closure ─────────────
void 0; // anchor — do not remove

// ──────── re-attach globals below ────────
// (nothing needed: the split below is handled by the original code structure)

document
  .getElementById("adicionar_entrega")
  .addEventListener("click", function () {
    document.getElementById("formAdicionarEntrega")?.reset();
    window.limparSelecaoNovaEntrega?.();
    atualizarPrazoPrevisto();
    document.getElementById("modalAdicionarEntrega").classList.add("is-open");
  });

document.getElementById("obra_id").addEventListener("change", () => {
  window.limparSelecaoNovaEntrega?.();
  atualizarPrazoPrevisto();
});
document.getElementById("status_id").addEventListener("change", () => {
  window.limparSelecaoNovaEntrega?.();
  atualizarPrazoPrevisto();
});
document
  .getElementById("data_recebimento")
  ?.addEventListener("change", atualizarPrazoPrevisto);

let prazoConsultaSequencia = 0;

function atualizarPrazoPrevisto() {
  const consultaAtual = ++prazoConsultaSequencia;
  const obraId = document.getElementById("obra_id")?.value;
  const statusId = document.getElementById("status_id")?.value;
  const dataRecebimento = document.getElementById("data_recebimento")?.value;
  const prazoInput = document.getElementById("prazo");
  const prazoInfo = document.getElementById("prazo_contratual_info");

  if (!prazoInput || !prazoInfo) return;

  prazoInfo.classList.remove("is-ready", "is-warning");
  if (!obraId || !statusId) {
    prazoInfo.textContent = "Selecione a obra e a etapa.";
    prazoInput.value = "";
    return;
  }

  const params = new URLSearchParams({ obra_id: obraId, status_id: statusId });
  if (dataRecebimento) params.set("data_recebimento", dataRecebimento);

  fetch(BASE + `calcular_prazo_entrega.php?${params.toString()}`)
    .then((res) => res.json())
    .then((data) => {
      if (consultaAtual !== prazoConsultaSequencia) return;
      if (data && data.success && data.prazo_label) {
        prazoInfo.textContent = data.prazo_label;
        prazoInfo.classList.add("is-ready");
      } else {
        prazoInfo.textContent =
          data?.msg || "Prazo não configurado; informe manualmente.";
        prazoInfo.classList.add("is-warning");
        prazoInput.value = "";
      }

      if (data && data.success && data.data_prevista) {
        prazoInput.value = data.data_prevista;
      }
    })
    .catch((err) => {
      if (consultaAtual !== prazoConsultaSequencia) return;
      prazoInfo.textContent = "Não foi possível consultar o prazo.";
      prazoInfo.classList.add("is-warning");
      console.error("Erro ao calcular prazo previsto:", err);
    });
}

function carregarImagens() {
  const obraId = document.getElementById("obra_id").value;
  const statusId = document.getElementById("status_id").value;

  if (!obraId || !statusId) {
    document.getElementById("imagens_container").innerHTML =
      "<p>Selecione uma obra e uma etapa.</p>";
    return Promise.resolve();
  }

  return fetch(BASE + `get_imagens.php?obra_id=${obraId}&status_id=${statusId}`)
    .then((res) => res.json())
    .then((imagens) => {
      const container = document.getElementById("imagens_container");
      container.innerHTML = "";

      // adicionar checkbox mestre para seleção em lote dentro do container principal
      const masterDiv = document.createElement("div");
      masterDiv.classList.add("checkbox-item", "select-all-item");
      masterDiv.innerHTML = `
                <input type="checkbox" id="selectAllImagens_list">
                <label for="selectAllImagens_list"><strong>Selecionar todos</strong></label>
            `;
      container.appendChild(masterDiv);

      if (!imagens.length) {
        container.innerHTML =
          "<p>Nenhuma imagem encontrada para esses critérios.</p>";
        return;
      }

      imagens.forEach((img) => {
        const div = document.createElement("div");
        div.classList.add("checkbox-item");

        if (img.antecipada) {
          div.classList.add("antecipada");
        }

        div.innerHTML = `
            <input type="checkbox" name="imagem_ids[]" value="${img.id}" class="img-selectable" id="lista-img-${img.id}">
            <label for="lista-img-${img.id}"><span>${img.nome}</span></label>
        `;
        container.appendChild(div);
      });

      // configurar comportamento do checkbox mestre no container
      const master = document.getElementById("selectAllImagens_list");
      if (master) {
        const getSelectable = () =>
          Array.from(
            container.querySelectorAll(
              'input[type="checkbox"].img-selectable:not([disabled])',
            ),
          );

        const updateMasterState = () => {
          const selectable = getSelectable();
          const total = selectable.length;
          const checkedCount = selectable.filter((cb) => cb.checked).length;
          master.checked = total > 0 && checkedCount === total;
          master.indeterminate = checkedCount > 0 && checkedCount < total;
        };

        master.addEventListener("change", () => {
          const selectable = getSelectable();
          selectable.forEach((cb) => (cb.checked = master.checked));
          master.indeterminate = false;
        });

        const attachIndividualListeners = () => {
          const selectable = getSelectable();
          selectable.forEach((cb) => {
            cb.removeEventListener("change", updateMasterState);
            cb.addEventListener("change", updateMasterState);
          });
        };

        attachIndividualListeners();
        updateMasterState();
      }
    })
    .catch((err) => {
      console.error("Erro ao carregar imagens:", err);
    });
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function cssEscapeValue(value) {
  if (window.CSS && typeof window.CSS.escape === "function") {
    return window.CSS.escape(String(value));
  }
  return String(value).replace(/["\\]/g, "\\$&");
}

function formatarDataCurta(value) {
  if (!value) return "-";
  return formatarDataHora(value);
}

function hojeInputDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function agruparPendenciasEntrega(pendencias) {
  const grupos = new Map();

  pendencias.forEach((p) => {
    const key = `${p.obra_id}:${p.status_id}`;
    if (!grupos.has(key)) {
      grupos.set(key, {
        key,
        obra_id: p.obra_id,
        status_id: p.status_id,
        nomenclatura: p.nomenclatura,
        nome_etapa: p.nome_etapa,
        entregas_existentes: Array.isArray(p.entregas_existentes)
          ? p.entregas_existentes
          : [],
        pendencias: [],
      });
    }
    grupos.get(key).pendencias.push(p);
  });

  return Array.from(grupos.values());
}

function pendenciaImageIdsFromItem(item) {
  return String(item.dataset.imagemIds || "")
    .split(",")
    .map((id) => parseInt(id, 10))
    .filter((id) => Number.isInteger(id) && id > 0);
}

async function atualizarPendenciasEntrega(forceOpen = false) {
  const panel = document.getElementById("pendenciasEntregaPanel");
  const list = document.getElementById("pendenciasEntregaList");
  if (!panel || !list) return;

  const params = new URLSearchParams(window.location.search);
  const shouldOpen = forceOpen || params.get("pendencias") === "1";
  if (!shouldOpen && panel.hidden) return;

  try {
    const res = await fetch(BASE + "listar_pendencias.php", {
      credentials: "same-origin",
      cache: "no-store",
    });
    const data = await res.json();
    const pendencias =
      data && data.success && Array.isArray(data.pendencias)
        ? data.pendencias
        : [];

    panel.hidden = false;
    if (!pendencias.length) {
      list.innerHTML =
        '<p class="delivery-pending-empty">Nenhuma pendência aberta.</p>';
      return;
    }

    const grupos = agruparPendenciasEntrega(pendencias);

    list.innerHTML = grupos
      .map((grupo) => {
        const entregas = grupo.entregas_existentes;
        const imageIds = grupo.pendencias
          .map((p) => parseInt(p.imagem_id, 10))
          .filter((id) => Number.isInteger(id) && id > 0);
        const funcoes = Array.from(
          new Set(grupo.pendencias.map((p) => p.nome_funcao).filter(Boolean)),
        );
        const datas = grupo.pendencias
          .map((p) => p.criada_em)
          .filter(Boolean)
          .sort();
        const periodo =
          datas.length > 1
            ? `${formatarDataCurta(datas[0])} - ${formatarDataCurta(datas[datas.length - 1])}`
            : formatarDataCurta(datas[0]);
        const imagensHtml = grupo.pendencias
          .map(
            (p) =>
              `<span title="${escapeHtml(p.imagem_nome)}">${escapeHtml(p.imagem_nome || "Imagem sem nome")}</span>`,
          )
          .join("");
        const selectHtml = entregas.length
          ? `<select class="delivery-pending-select" data-pending-entrega-select="${escapeHtml(grupo.key)}">
              ${entregas
                .map((e) => {
                  const label = `#${e.id} · ${formatarDataCurta(e.data_recebimento)} · ${e.total_itens} img`;
                  return `<option value="${e.id}">${escapeHtml(label)}</option>`;
                })
                .join("")}
            </select>
            <button type="button" class="btn-action btn-secondary" data-pending-add="${escapeHtml(grupo.key)}">
              <i class="fa-solid fa-plus"></i> Adicionar lote
            </button>`
          : "";

        return `<article class="delivery-pending-item" data-pending-id="${escapeHtml(grupo.key)}" data-obra-id="${grupo.obra_id}" data-status-id="${grupo.status_id}" data-imagem-ids="${escapeHtml(imageIds.join(","))}">
          <div class="delivery-pending-main">
            <p class="delivery-pending-title">
              <span>${escapeHtml(grupo.nomenclatura || "Obra")}</span>
              <strong>${escapeHtml(grupo.nome_etapa || "Etapa")}</strong>
              <small>${grupo.pendencias.length} imagem(ns)</small>
            </p>
            <div class="delivery-pending-meta">
              <span>${escapeHtml(funcoes.join(", ") || "Função")}</span>
              <span>${periodo}</span>
            </div>
            <div class="delivery-pending-images">${imagensHtml}</div>
          </div>
          <div class="delivery-pending-actions">
            ${selectHtml}
            <button type="button" class="btn-action btn-primary" data-pending-create="${escapeHtml(grupo.key)}">
              <i class="fa-solid fa-box"></i> Criar entrega
            </button>
          </div>
        </article>`;
      })
      .join("");
  } catch (err) {
    console.error("Erro ao carregar pendências de entrega:", err);
    panel.hidden = false;
    list.innerHTML =
      '<p class="delivery-pending-empty">Erro ao carregar pendências.</p>';
  }
}

window.atualizarPendenciasEntrega = atualizarPendenciasEntrega;

async function abrirNovaEntregaParaPendencia(item) {
  const obraId = item.dataset.obraId;
  const statusId = item.dataset.statusId;
  const imagemIds = pendenciaImageIdsFromItem(item);
  const modal = document.getElementById("modalAdicionarEntrega");
  const obraSelect = document.getElementById("obra_id");
  const statusSelect = document.getElementById("status_id");
  const dataRecebimento = document.getElementById("data_recebimento");

  if (!modal || !obraSelect || !statusSelect) return;

  obraSelect.value = obraId;
  statusSelect.value = statusId;
  if (dataRecebimento && !dataRecebimento.value) {
    dataRecebimento.value = hojeInputDate();
  }

  modal.classList.add("is-open");
  if (window.abrirSeletorNovaEntrega) {
    await window.abrirSeletorNovaEntrega(imagemIds);
  }
  atualizarPrazoPrevisto();
}

async function adicionarPendenciaEmEntrega(item) {
  const imagemIds = pendenciaImageIdsFromItem(item);
  const pendingId = item.dataset.pendingId;
  const select = document.querySelector(
    `[data-pending-entrega-select="${cssEscapeValue(pendingId)}"]`,
  );
  const entregaId = select ? parseInt(select.value, 10) : 0;
  if (!entregaId || !imagemIds.length) return;

  try {
    const res = await fetch(BASE + "add_imagem_entrega_id.php", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ entrega_id: entregaId, imagem_ids: imagemIds }),
    });
    const json = await res.json();
    if (!json.success) {
      alert("Erro ao adicionar: " + (json.error || "desconhecido"));
      return;
    }

    await atualizarPendenciasEntrega(true);
    if (window.carregarKanban) window.carregarKanban();
    if (window.refreshSidebarCounts) window.refreshSidebarCounts();
  } catch (err) {
    console.error("Erro ao resolver pendência em entrega existente:", err);
    alert("Erro ao adicionar imagem na entrega.");
  }
}

document.addEventListener("click", function (event) {
  const closeBtn = event.target.closest("#btnFecharPendenciasEntrega");
  if (closeBtn) {
    const panel = document.getElementById("pendenciasEntregaPanel");
    if (panel) panel.hidden = true;
    return;
  }

  const createBtn = event.target.closest("[data-pending-create]");
  if (createBtn) {
    const item = createBtn.closest(".delivery-pending-item");
    if (item) abrirNovaEntregaParaPendencia(item);
    return;
  }

  const addBtn = event.target.closest("[data-pending-add]");
  if (addBtn) {
    const item = addBtn.closest(".delivery-pending-item");
    if (item) adicionarPendenciaEmEntrega(item);
  }
});

atualizarPendenciasEntrega();

// enviar form via AJAX
document
  .getElementById("formAdicionarEntrega")
  .addEventListener("submit", function (e) {
    e.preventDefault();
    const formData = new FormData(this);

    fetch(BASE + "save_entrega.php", {
      method: "POST",
      body: formData,
    })
      .then((res) => res.json())
      .then((data) => {
        if (data.success) {
          alert("Entrega adicionada com sucesso!");
          document
            .getElementById("modalAdicionarEntrega")
            .classList.remove("is-open");
          document.getElementById("formAdicionarEntrega").reset();
          window.limparSelecaoNovaEntrega?.();
          atualizarPrazoPrevisto();
          atualizarPendenciasEntrega(true);
          if (window.carregarKanban) window.carregarKanban();
          if (window.refreshSidebarCounts) window.refreshSidebarCounts();
        } else {
          alert("Erro: " + data.msg);
        }
      })
      .catch((err) => console.error("Erro:", err));
  });

// ===== Rich context menu for cards (right-click / long-press) =====
(function () {
  const MENU_ID = "cardContextMenu";
  let currentCard = null;

  function getMenu() {
    let m = document.getElementById(MENU_ID);
    if (m) return m;
    m = document.createElement("div");
    m.id = MENU_ID;
    m.className = "card-context-menu";
    m.style.display = "none";
    m.innerHTML = `
      <div class="ctx-header">
        <span class="ctx-title" id="ctxMenuTitle">Ações da entrega</span>
      </div>
      <div class="ctx-body">
        <button class="ctx-item ctx-date"><i class="fa-solid fa-calendar-days"></i> Mudar data prevista</button>
        <button class="ctx-item ctx-status-change"><i class="fa-solid fa-tag"></i> Mudar status</button>
        <button class="ctx-item ctx-observacao"><i class="fa-solid fa-note-sticky"></i> <span>Adicionar observação</span></button>
        <button class="ctx-item ctx-hold-colocar"><i class="fa-solid fa-pause"></i> Colocar em HOLD</button>
        <button class="ctx-item ctx-hold-remover"><i class="fa-solid fa-play"></i> Remover HOLD</button>
        <button class="ctx-item ctx-archive"><i class="fa-solid fa-box-archive"></i> Arquivar</button>
        <button class="ctx-item ctx-delete"><i class="fa-solid fa-trash"></i> Excluir</button>
      </div>`;
    document.body.appendChild(m);

    // ── Mudar data prevista ────────────────────────────────────────────
    m.querySelector(".ctx-date").addEventListener("click", async () => {
      const card = currentCard;
      hideMenu();
      if (!card) return;
      const entregaId = card.dataset.id;
      const currentDate = card.dataset.dataPrevista || "";
      const { value, isConfirmed } = await FlowAlert.input({
        title: "Mudar data prevista",
        field: { type: "date", value: currentDate, required: true },
        confirmText: "Salvar",
        cancelText: "Cancelar",
        validate: (v) => (!v ? "Selecione uma data." : ""),
      });
      if (!isConfirmed || !value) return;
      await _callUpdate(
        entregaId,
        { data_prevista: value },
        "Data prevista atualizada!",
      );
    });

    // ── Mudar status ───────────────────────────────────────────────────
    m.querySelector(".ctx-status-change").addEventListener(
      "click",
      async () => {
        const card = currentCard;
        hideMenu();
        if (!card) return;
        const entregaId = card.dataset.id;
        const currentStId = card.dataset.statusId || "0";
        const statuses = window.STATUS_IMAGENS || [];
        if (!statuses.length) {
          Swal.fire({
            icon: "warning",
            title: "Sem opções",
            text: "Lista de status não disponível.",
            timer: 2500,
            timerProgressBar: true,
          });
          return;
        }
        const inputOptions = {};
        statuses.forEach((s) => {
          inputOptions[s.id] = s.nome;
        });
        const { value, isConfirmed } = await FlowAlert.input({
          title: "Mudar status",
          field: {
            type: "select",
            options: inputOptions,
            value: currentStId,
            placeholder: "Selecione um status",
            required: true,
          },
          confirmText: "Salvar",
          cancelText: "Cancelar",
          validate: (v) => (!v ? "Selecione um status." : ""),
        });
        if (!isConfirmed || !value) return;
        await _callUpdate(
          entregaId,
          { status_id: parseInt(value) },
          "Status atualizado!",
        );
      },
    );

    m.querySelector(".ctx-observacao").addEventListener("click", async () => {
      const card = currentCard;
      hideMenu();
      if (!card) return;

      const entregaId = card.dataset.id;
      const currentValue = card.dataset.observacoes || "";
      const { value, isConfirmed } = await FlowAlert.input({
        title: currentValue ? "Editar observação" : "Adicionar observação",
        message: currentValue
          ? "Deixe o campo vazio para remover a observação."
          : "",
        field: {
          type: "textarea",
          value: currentValue,
          placeholder: "Digite uma observação para esta entrega...",
          maxlength: 2000,
          rows: 4,
        },
        confirmText: "Salvar",
        cancelText: "Cancelar",
      });
      if (!isConfirmed) return;

      await _callUpdate(
        entregaId,
        { observacoes: String(value || "").trim() },
        currentValue ? "Observação atualizada!" : "Observação adicionada!",
      );
    });

    // ── Arquivar / Desarquivar ─────────────────────────────────────────
    m.querySelector(".ctx-archive").addEventListener("click", async () => {
      const card = currentCard;
      hideMenu();
      if (!card) return;
      const entregaId = card.dataset.id;
      const canUnarchive = card.dataset.canUnarchive === "1";
      const modoArq = window._modoArquivadas || false;
      const isUnarchiving = modoArq && canUnarchive;
      const titleCard =
        card.querySelector(".card-header h4")?.textContent ||
        `Entrega ${entregaId}`;
      const { isConfirmed } = await Swal.fire({
        title: isUnarchiving ? "Desarquivar entrega?" : "Arquivar entrega?",
        text: isUnarchiving
          ? `"${titleCard}" voltará para o kanban ativo.`
          : `"${titleCard}" será movida para o arquivo.`,
        icon: "question",
        showCancelButton: true,
        confirmButtonText: isUnarchiving ? "Desarquivar" : "Arquivar",
        cancelButtonText: "Cancelar",
        confirmButtonColor: "#4f80e1",
      });
      if (!isConfirmed) return;
      try {
        const res = await fetch(BASE + "archive_entrega.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entrega_id: entregaId,
            arquivada: isUnarchiving ? 0 : 1,
          }),
        });
        const json = await res.json();
        if (json && json.success) {
          _toast(
            isUnarchiving ? "Entrega desarquivada!" : "Entrega arquivada!",
          );
          if (typeof window.carregarKanban === "function")
            window.carregarKanban();
        } else {
          Swal.fire({
            icon: "error",
            title: "Erro",
            text: json.error || "Falha ao arquivar.",
            timer: 3000,
            timerProgressBar: true,
          });
        }
      } catch (err) {
        console.error(err);
        Swal.fire({
          icon: "error",
          title: "Erro",
          text: "Falha a arquivar (ver console).",
          timer: 3000,
          timerProgressBar: true,
        });
      }
    });

    // ── Colocar em HOLD ────────────────────────────────────────────────
    m.querySelector(".ctx-hold-colocar").addEventListener("click", async () => {
      const card = currentCard;
      hideMenu();
      if (!card) return;
      const entregaId = card.dataset.id;
      const titleCard =
        card.querySelector(".card-header h4")?.textContent ||
        `Entrega ${entregaId}`;
      const { isConfirmed, value: motivo } = await FlowAlert.input({
        title: "Colocar em HOLD",
        message: titleCard,
        field: {
          type: "textarea",
          placeholder: "Motivo obrigatório...",
          required: true,
          rows: 4,
        },
        confirmText: "Confirmar HOLD",
        cancelText: "Cancelar",
        validate: (value) => (!value.trim() ? "O motivo é obrigatório." : ""),
      });
      if (!isConfirmed || !motivo) return;
      try {
        const res = await fetch(BASE + "toggle_hold_entrega.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entrega_id: entregaId,
            acao: "colocar",
            motivo,
          }),
        });
        const json = await res.json();
        if (json.ok) {
          _toast("Entrega colocada em HOLD.", "#9e9e9e");
          carregarKanban();
        } else {
          Swal.fire({
            icon: "error",
            title: "Erro",
            text: json.msg || "Falha ao colocar em HOLD.",
            timer: 3000,
            timerProgressBar: true,
          });
        }
      } catch (err) {
        console.error(err);
        Swal.fire({
          icon: "error",
          title: "Erro",
          text: "Falha ao colocar em HOLD (ver console).",
          timer: 3000,
          timerProgressBar: true,
        });
      }
    });

    // ── Remover HOLD ───────────────────────────────────────────────────
    m.querySelector(".ctx-hold-remover").addEventListener("click", async () => {
      const card = currentCard;
      hideMenu();
      if (!card) return;
      const entregaId = card.dataset.id;
      try {
        const res = await fetch(BASE + "toggle_hold_entrega.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entrega_id: entregaId, acao: "remover" }),
        });
        const json = await res.json();
        if (json.ok) {
          _toast("HOLD removido. Entrega retomada.", "#10b981");
          carregarKanban();
        } else {
          Swal.fire({
            icon: "error",
            title: "Erro",
            text: json.msg || "Falha ao remover HOLD.",
            timer: 3000,
            timerProgressBar: true,
          });
        }
      } catch (err) {
        console.error(err);
        Swal.fire({
          icon: "error",
          title: "Erro",
          text: "Falha ao remover HOLD (ver console).",
          timer: 3000,
          timerProgressBar: true,
        });
      }
    });

    // ── Excluir ────────────────────────────────────────────────────────
    m.querySelector(".ctx-delete").addEventListener("click", async () => {
      const card = currentCard;
      hideMenu();
      if (!card) return;
      const entregaId = card.dataset.id;
      const titleCard =
        card.querySelector(".card-header h4")?.textContent ||
        `Entrega ${entregaId}`;
      const { isConfirmed } = await Swal.fire({
        title: "Excluir entrega?",
        text: `"${titleCard}" e todos seus itens serão removidos permanentemente.`,
        icon: "warning",
        showCancelButton: true,
        confirmButtonText: "Sim, excluir",
        cancelButtonText: "Cancelar",
        confirmButtonColor: "#ef4444",
      });
      if (!isConfirmed) return;
      try {
        const response = await fetch(BASE + "remove_entrega.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entrega_id: entregaId }),
        });
        const json = await response.json();
        if (json && json.success) {
          const cardEl = document.querySelector(
            `.card-entrega[data-id="${entregaId}"]`,
          );
          if (cardEl) cardEl.remove();
          if (typeof window.carregarKanban === "function")
            window.carregarKanban();
          Swal.fire({
            icon: "success",
            title: "Excluído",
            text: json.message || "Entrega excluída.",
            timer: 2000,
            timerProgressBar: true,
          });
        } else {
          Swal.fire({
            icon: "error",
            title: "Erro",
            text: json.error || "Falha ao excluir.",
            timer: 3000,
            timerProgressBar: true,
          });
        }
      } catch (err) {
        console.error(err);
        Swal.fire({
          icon: "error",
          title: "Erro",
          text: "Falha ao excluir (ver console).",
          timer: 3000,
          timerProgressBar: true,
        });
      }
    });

    return m;
  }

  async function _callUpdate(entregaId, payload, successMsg) {
    try {
      payload.entrega_id = entregaId;
      const res = await fetch(BASE + "update_entrega.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (json && json.success) {
        _toast(successMsg);
        if (typeof window.carregarKanban === "function")
          window.carregarKanban();
      } else {
        Swal.fire({
          icon: "error",
          title: "Erro",
          text: json.error || "Falha ao atualizar.",
          timer: 3000,
          timerProgressBar: true,
        });
      }
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: "error",
        title: "Erro",
        text: "Falha ao atualizar (ver console).",
        timer: 3000,
        timerProgressBar: true,
      });
    }
  }

  function _toast(msg, color) {
    if (typeof Toastify === "undefined") return;
    Toastify({
      text: msg,
      duration: 3000,
      gravity: "top",
      position: "right",
      style: {
        background: color || "#10b981",
        borderRadius: "8px",
        fontFamily: '"Inter", sans-serif',
        fontSize: "13px",
        fontWeight: "500",
      },
    }).showToast();
  }

  function showMenu(card) {
    if (!card) return;
    currentCard = card;
    const menu = getMenu();
    const canUnarchive = card.dataset.canUnarchive === "1";
    const modoArq = window._modoArquivadas || false;
    const isHold = card.dataset.emHold === "1";
    const archiveBtn = menu.querySelector(".ctx-archive");
    const observacaoBtn = menu.querySelector(".ctx-observacao");
    if (observacaoBtn) {
      const label = observacaoBtn.querySelector("span");
      if (label) {
        label.textContent = card.dataset.observacoes
          ? "Editar observação"
          : "Adicionar observação";
      }
    }
    if (archiveBtn) {
      if (modoArq && canUnarchive) {
        archiveBtn.innerHTML =
          '<i class="fa-solid fa-box-open"></i> Desarquivar';
        archiveBtn.style.display = "";
      } else if (modoArq) {
        // inactive-obra entrega — cannot unarchive
        archiveBtn.style.display = "none";
      } else {
        archiveBtn.innerHTML =
          '<i class="fa-solid fa-box-archive"></i> Arquivar';
        archiveBtn.style.display = "";
      }
    }

    const holdColocarBtn = menu.querySelector(".ctx-hold-colocar");
    const holdRemoverBtn = menu.querySelector(".ctx-hold-remover");
    if (holdColocarBtn && holdRemoverBtn) {
      if (modoArq) {
        holdColocarBtn.style.display = "none";
        holdRemoverBtn.style.display = "none";
      } else if (isHold) {
        holdColocarBtn.style.display = "none";
        holdRemoverBtn.style.display = "";
      } else {
        holdColocarBtn.style.display = "";
        holdRemoverBtn.style.display = "none";
      }
    }

    // Position menu to the right of the card (flip left if no space)
    menu.style.visibility = "hidden";
    menu.style.display = "block";

    const rect = card.getBoundingClientRect();
    const menuW = menu.offsetWidth || 240;
    const menuH = menu.offsetHeight || 240;
    let left = rect.right + 8 + window.scrollX;
    if (rect.right + menuW + 16 > window.innerWidth) {
      left = rect.left - menuW - 8 + window.scrollX;
    }
    let top = rect.top + window.scrollY;
    if (top + menuH > window.scrollY + window.innerHeight - 10) {
      top = window.scrollY + window.innerHeight - menuH - 10;
    }
    if (top < window.scrollY + 10) top = window.scrollY + 10;

    menu.style.left = Math.max(10, left) + "px";
    menu.style.top = Math.max(10, top) + "px";
    menu.style.visibility = "visible";
  }

  function hideMenu() {
    const m = document.getElementById(MENU_ID);
    if (m) m.style.display = "none";
    currentCard = null;
  }

  // Right-click on any card
  document.addEventListener("contextmenu", function (e) {
    const card = e.target.closest && e.target.closest(".card-entrega");
    if (!card) return;
    e.preventDefault();
    showMenu(card);
  });

  // Close on outside click
  document.addEventListener("click", function (e) {
    const menu = document.getElementById(MENU_ID);
    if (!menu || menu.style.display === "none") return;
    if (menu.contains(e.target)) return;
    if (e.target.closest && e.target.closest(".card-entrega")) return;
    hideMenu();
  });

  // Close on Escape
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") hideMenu();
  });

  // Long-press (touch)
  let touchTimer = null;
  document.addEventListener(
    "touchstart",
    function (e) {
      const card = e.target.closest && e.target.closest(".card-entrega");
      if (!card) return;
      touchTimer = setTimeout(() => {
        card.dataset.suppressClick = "1";
        showMenu(card);
      }, 600);
    },
    { passive: true },
  );

  ["touchend", "touchcancel", "touchmove"].forEach((ev) => {
    document.addEventListener(
      ev,
      function () {
        if (touchTimer) {
          clearTimeout(touchTimer);
          touchTimer = null;
        }
      },
      { passive: true },
    );
  });

  // Intercept suppressed click (after long-press)
  document.addEventListener(
    "click",
    function (e) {
      const card = e.target.closest && e.target.closest(".card-entrega");
      if (card && card.dataset && card.dataset.suppressClick === "1") {
        e.stopImmediatePropagation();
        e.preventDefault();
        card.dataset.suppressClick = "0";
      }
    },
    true,
  );

  // ── "Ver arquivadas" button ──────────────────────────────────────────
  document.addEventListener("DOMContentLoaded", function () {
    const btn = document.getElementById("btnVerArquivadas");
    if (!btn) return;
    btn.addEventListener("click", function () {
      window._modoArquivadas = !window._modoArquivadas;
      btn.classList.toggle("btn-arquivadas-active", window._modoArquivadas);
      btn.innerHTML = window._modoArquivadas
        ? '<i class="fa-solid fa-arrow-left"></i> Voltar às ativas'
        : '<i class="fa-solid fa-box-archive"></i> Ver arquivadas';
      if (typeof window.carregarKanban === "function") window.carregarKanban();
    });
  });
})();

// --- ADICIONAR IMAGEM POR ID (botão no modal de entrega) ---
/*
const btnAdicionarImagem = document.getElementById("btnAdicionarImagem");
if (btnAdicionarImagem) {
  btnAdicionarImagem.addEventListener("click", async function () {
    if (!entregaAtualId || !entregaDados) {
      alert("Abra primeiro uma entrega clicando no card.");
      return;
    }

    // Sugestão: pedir ao usuário uma lista de ids separados por vírgula
    const raw = prompt(
      "Digite o(s) id(s) de imagens (imagens_cliente_obra.idimagens_cliente_obra). Separe por vírgula para múltiplos:",
    );
    if (!raw) return;
    const ids = raw
      .split(",")
      .map((s) => parseInt(s.trim()))
      .filter((n) => !isNaN(n) && n > 0);
    if (ids.length === 0) {
      alert("Nenhum id válido informado.");
      return;
    }

    try {
      const res = await fetch(BASE + "add_imagem_entrega_id.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entrega_id: entregaAtualId, imagem_ids: ids }),
      });
      const json = await res.json();
      if (json.success) {
        alert("Imagens adicionadas com sucesso: " + (json.added_count || 0));
        // atualizar a view
        document.getElementById("entregaModal").classList.remove("is-open");
        entregaAtualId = null;
        entregaDados = null;
        carregarKanban();
        if (window.atualizarPendenciasEntrega)
          window.atualizarPendenciasEntrega(true);
        if (window.refreshSidebarCounts) window.refreshSidebarCounts();
      } else {
        alert("Erro: " + (json.error || "desconhecido"));
      }
    } catch (err) {
      console.error("Erro ao adicionar imagens:", err);
      alert("Erro ao adicionar imagens (ver console)");
    }
  });
}

*/
/* ══════════════════════════════════════════════════════════════════════════
 *  RELATÓRIO DE PRODUÇÃO
 *  Accordion hierarchy: Obra → Etapa → Entrega → Images table
 * ══════════════════════════════════════════════════════════════════════════ */
(function initRelatorioProducao() {
  const btnOpen = document.getElementById("btnRelatorioProducao");
  const modal = document.getElementById("modalRelatorioProducao");
  const btnLoad = document.getElementById("btnCarregarRelatorio");
  const obraSelect = document.getElementById("relatorioObraSelect");
  const body = document.getElementById("relatorioBody");
  const empty = document.getElementById("relatorioEmpty");
  const content = document.getElementById("relatorioContent");
  const loading = document.getElementById("relatorioLoading");
  const infoBar = document.getElementById("relatorioInfoBar");
  const summary = document.getElementById("relatorioSummary");
  const etapasEl = document.getElementById("relatorioEtapas");
  const btnExport = document.getElementById("btnExportarRelatorio");

  const requiredEls = [
    btnOpen,
    modal,
    btnLoad,
    obraSelect,
    empty,
    content,
    loading,
    infoBar,
    summary,
    etapasEl,
    btnExport,
  ];

  if (requiredEls.some((el) => !el)) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", initRelatorioProducao, {
        once: true,
      });
    }
    return;
  }

  if (modal.dataset.relatorioProducaoInitialized === "1") return;
  modal.dataset.relatorioProducaoInitialized = "1";

  let currentRelatorioData = null;

  /* ── open / close ─────────────────────────────────────────────────────── */
  btnOpen.addEventListener("click", () => {
    modal.classList.add("is-open");

    // 1. Try active kanban filter (Entregas page)
    const filterObra = document.getElementById("filterObra");
    if (filterObra && filterObra.value) {
      obraSelect.value = filterObra.value;
    }
    // 2. Use this project document before the standalone page's legacy cache.
    if (!obraSelect.value) {
      const storedId =
        window.FlowProjectContext?.obraId || localStorage.getItem("obraId");
      if (storedId) obraSelect.value = storedId;
    }
    // 3. If we now have an obra and content is empty, auto-load
    if (obraSelect.value && !content.style.display.includes("block")) {
      loadRelatorio(obraSelect.value);
    }
  });

  modal.addEventListener("click", (e) => {
    if (e.target === modal) closeModal();
  });

  modal
    .querySelectorAll(".fecharModal")
    .forEach((btn) => btn.addEventListener("click", closeModal));

  function closeModal() {
    modal.classList.remove("is-open");
  }

  /* ── load data ─────────────────────────────────────────────────────────── */
  btnLoad.addEventListener("click", () => {
    const obraId = obraSelect.value;
    if (!obraId) {
      obraSelect.focus();
      return;
    }
    loadRelatorio(obraId);
  });

  // Also auto-load on Enter key
  obraSelect.addEventListener("keydown", (e) => {
    if (e.key === "Enter") btnLoad.click();
  });

  async function loadRelatorio(obraId) {
    // show loading
    empty.style.display = "none";
    content.style.display = "none";
    loading.style.display = "flex";
    btnExport.style.display = "none";
    currentRelatorioData = null;

    try {
      const res = await fetch(
        BASE + "relatorio_producao.php?obra_id=" + encodeURIComponent(obraId),
      );
      const data = await res.json();

      loading.style.display = "none";

      if (data.error) {
        empty.style.display = "flex";
        empty.querySelector("p").textContent = data.error;
        return;
      }

      currentRelatorioData = data;
      // P00's existing contract uses etapa_codigo/etapa_label; normalize only
      // the presentation so the accordion and PDF retain the same labels.
      data.etapas = (data.etapas || []).map((etapa) => ({
        ...etapa,
        codigo: etapa.codigo || etapa.etapa_codigo,
        label: etapa.label || etapa.etapa_label,
      }));
      renderRelatorio(data);
      content.style.display = "block";
      btnExport.style.display = "inline-flex";
    } catch (err) {
      loading.style.display = "none";
      empty.style.display = "flex";
      empty.querySelector("p").textContent =
        "Erro ao carregar dados. Tente novamente.";
      console.error("relatorio_producao error:", err);
    }
  }

  /* ── render ────────────────────────────────────────────────────────────── */
  function fmtDate(d) {
    if (!d) return "—";
    const datePart = String(d).trim().split(/[T\s]/)[0];
    const parts = datePart.split("-");
    if (parts.length < 3) return d;
    return parts[2] + "/" + parts[1] + "/" + parts[0];
  }

  function parseDateOnly(value) {
    if (!value) return null;
    const parts = String(value).trim().split(/[T\s]/)[0].split("-");
    if (parts.length < 3) return null;
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10);
    const day = parseInt(parts[2], 10);
    if (!year || !month || !day) return null;
    return new Date(year, month - 1, day);
  }

  function addBusinessDays(date, days) {
    const result = new Date(date.getTime());
    let added = 0;
    while (added < days) {
      result.setDate(result.getDate() + 1);
      const weekDay = result.getDay();
      if (weekDay === 0 || weekDay === 6) continue;
      added++;
    }
    return result.toISOString().slice(0, 10);
  }

  function addCalendarDays(date, days) {
    const result = new Date(date.getTime());
    result.setDate(result.getDate() + days);
    return result.toISOString().slice(0, 10);
  }

  function getPrazoContratualData(obra) {
    if (obra.prazo_contratual_data) return obra.prazo_contratual_data;

    const recebimento = parseDateOnly(obra.recebimento_arquivos);
    const prazo = parseInt(
      obra.prazo_contratual ?? obra.prazo_contratual_dias,
      10,
    );
    if (!recebimento || !prazo) return null;

    return obra.prazo_contratual_dias_corridos
      ? addCalendarDays(recebimento, prazo)
      : addBusinessDays(recebimento, prazo);
  }

  function fmtDias(n) {
    const v = parseInt(n, 10);
    if (!v || v === 0) return "—";
    return (v > 0 ? "+" : "") + v + "d";
  }

  function statusBadge(status) {
    const s = String(status || "")
      .toLowerCase()
      .trim();

    if (s.includes("antecipada") || s === "aprovada") {
      return `<span class="rel-status-badge antecipada">Antecipada</span>`;
    }

    if (s === "entregue no prazo" || s.includes("no prazo")) {
      return `<span class="rel-status-badge no-prazo">Entregue no prazo</span>`;
    }

    if (s === "entregue com atraso" || s.includes("atraso")) {
      return `<span class="rel-status-badge com-atraso">Entregue com atraso</span>`;
    }

    if (s === "entrega pendente") {
      return `<span class="rel-status-badge pendente">Pendente</span>`;
    }

    if (s === "pendente") {
      return `<span class="rel-status-badge tea">Em andamento</span>`;
    }

    return `<span class="rel-status-badge nao-iniciada">${status || "—"}</span>`;
  }

  function renderRelatorio(data) {
    const obra = data.obra || {};
    const sum = data.summary || {};
    const prazoContratualData = getPrazoContratualData(obra);

    /* info bar */
    infoBar.innerHTML = `
      <div class="relatorio-info-item">
        <span class="relatorio-info-label"><i class="fa-solid fa-building" style="margin-right:4px;"></i>Projeto</span>
        <span class="relatorio-info-value">${obra.nomenclatura || "—"}</span>
      </div>
      <div class="relatorio-info-item">
        <span class="relatorio-info-label"><i class="fa-regular fa-calendar" style="margin-right:4px;"></i>Recebimento de arquivos</span>
        <span class="relatorio-info-value">${fmtDate(obra.recebimento_arquivos)}</span>
      </div>
      <div class="relatorio-info-item">
        <span class="relatorio-info-label"><i class="fa-solid fa-calendar-check" style="margin-right:4px;"></i>Prazo contratual</span>
        <span class="relatorio-info-value">${fmtDate(prazoContratualData)}</span>
      </div>
      <div class="relatorio-info-item">
        <span class="relatorio-info-label"><i class="fa-solid fa-circle-info" style="margin-right:4px;"></i>Status atual do projeto</span>
        <span class="relatorio-info-value">Em andamento</span>
      </div>
    `;

    /* summary cards */
    summary.innerHTML = `
      <div class="relatorio-card">
        <div class="relatorio-card-label">Total de etapas</div>
        <div class="relatorio-card-value is-blue">${sum.total_etapas ?? 0}</div>
      </div>
      <div class="relatorio-card">
        <div class="relatorio-card-label">Total de imagens</div>
        <div class="relatorio-card-value">${sum.total_imagens ?? 0}</div>
      </div>
      <div class="relatorio-card">
        <div class="relatorio-card-label">Concluídas</div>
        <div class="relatorio-card-value is-green">${sum.entregues ?? 0}</div>
      </div>
      <div class="relatorio-card">
        <div class="relatorio-card-label">Pendentes</div>
        <div class="relatorio-card-value is-yellow">${sum.pendentes ?? 0}</div>
      </div>
      <div class="relatorio-card">
        <div class="relatorio-card-label">% Concluído</div>
        <div class="relatorio-card-value ${(sum.pct ?? 0) >= 100 ? "is-green" : ""}">${sum.pct ?? 0}%</div>
      </div>
    `;

    /* etapas */
    etapasEl.innerHTML = "";
    (data.etapas || []).forEach((etapa) => {
      etapasEl.appendChild(buildEtapaEl(etapa));
    });
  }

  /* ── etapa accordion ───────────────────────────────────────────────────── */
  function buildEtapaEl(etapa) {
    const el = document.createElement("div");
    el.className = "rel-etapa";

    const isP00 = etapa.tipo === "p00";
    const count = isP00 ? etapa.versoes_count || 0 : etapa.entregas_count || 0;
    const countLbl = isP00
      ? `${count} versão(ões)`
      : `${count} entrega${count !== 1 ? "s" : ""}`;

    const pct = etapa.pct ?? 0;

    el.innerHTML = `
      <div class="rel-etapa-header">
        <i class="fa-solid fa-chevron-right rel-etapa-arrow"></i>
        <span class="rel-etapa-code">${etapa.codigo}</span>
        <span class="rel-etapa-meta">${etapa.label || etapa.codigo} &mdash; ${countLbl}</span>
        <div class="rel-progress-bar-wrap" style="max-width:100px;">
          <div class="rel-progress-bar-fill" style="width:${pct}%;"></div>
        </div>
        <span class="rel-etapa-pct">${pct}%</span>
      </div>
      <div class="rel-etapa-body"></div>
    `;

    const header = el.querySelector(".rel-etapa-header");
    const body2 = el.querySelector(".rel-etapa-body");

    // Build children lazily on first open
    let built = false;
    header.addEventListener("click", () => {
      el.classList.toggle("is-open");
      if (el.classList.contains("is-open") && !built) {
        built = true;
        if (isP00) {
          buildP00Body(body2, etapa);
        } else {
          (etapa.entregas || []).forEach((entrega, idx) => {
            body2.appendChild(buildEntregaEl(entrega, etapa.codigo, idx));
          });
        }
      }
    });

    return el;
  }

  /* ── P00 block (versoes as "entregas") ─────────────────────────────────── */
  function buildP00Body(container, etapa) {
    // For P00, versoes are shown inline as image rows in a single table
    const stats = etapa.stats || {};
    const versoes = etapa.versoes || [];

    const statsHtml = `
      <div class="rel-entrega-stats" style="margin:12px 16px 4px;">
        ${statItem(versoes.length, "Versões", "")}
        ${statItem(stats.entregues ?? 0, "Aprovadas", "is-green")}
        ${statItem(stats.pendentes ?? 0, "Pendentes", "is-yellow")}
        ${statItem(stats.atrasadas ?? 0, "Atrasadas", "is-red")}
        <div class="rel-stat-item" style="flex:1;">
          <div class="rel-stat-label">Progresso</div>
          <div class="rel-progress-bar-wrap" style="margin-top:4px;max-width:140px;">
            <div class="rel-progress-bar-fill" style="width:${etapa.pct ?? 0}%;"></div>
          </div>
          <div class="rel-stat-label" style="margin-top:2px;">${etapa.pct ?? 0}%</div>
        </div>
      </div>`;

    const statsEl = document.createElement("div");
    statsEl.innerHTML = statsHtml;
    container.appendChild(statsEl);

    if (versoes.length === 0) {
      const empty2 = document.createElement("div");
      empty2.style.cssText =
        "padding:14px 16px;color:var(--text-muted);font-size:12px;";
      empty2.textContent = "Nenhuma versão encontrada.";
      container.appendChild(empty2);
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "rel-images-table-wrap";
    wrap.style.margin = "0 16px 14px";

    wrap.innerHTML = `
      <table class="rel-images-table">
        <thead>
          <tr>
            <th>Versão</th>
            <th>Imagem</th>
            <th>Recebimento</th>
            <th>Prazo de entrega</th>
            <th>Data entrega</th>
            <th>Dias atraso</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${versoes
            .map(
              (v) => `
            <tr>
              <td><strong>${v.versao_label || "V1"}</strong></td>
              <td class="col-imagem">${v.imagem_nome || "—"}</td>
              <td>${formatarDataHora(v.recebimento)}</td>
              <td>${fmtDate(v.prazo_ajustado)}</td>
              <td>${fmtDate(v.data_entregue)}</td>
              <td class="col-num" style="color:${(parseInt(v.dias_atraso, 10) || 0) > 0 ? "#ef4444" : "inherit"};">
                ${fmtDias(v.dias_atraso)}
              </td>
              <td>${statusBadge(v.status)}</td>
            </tr>`,
            )
            .join("")}
        </tbody>
      </table>`;

    container.appendChild(wrap);
  }

  /* ── entrega accordion ─────────────────────────────────────────────────── */
  function buildEntregaEl(entrega, etapaCodigo, idx) {
    const el = document.createElement("div");
    el.className = "rel-entrega";

    const stats = entrega.stats || {};
    const pct = entrega.pct ?? 0;
    const label = entrega.label || `${etapaCodigo} #${idx + 1}`;

    const metaParts = [];
    if (entrega.prazo) metaParts.push(`Prazo: ${fmtDate(entrega.prazo)}`);
    if (entrega.conclusao)
      metaParts.push(`Concluído: ${fmtDate(entrega.conclusao)}`);
    if (entrega.em_hold) metaParts.push("⏸ HOLD");
    const meta = metaParts.join(" · ") || "";

    el.innerHTML = `
      <div class="rel-entrega-header">
        <i class="fa-solid fa-chevron-right rel-entrega-arrow"></i>
        <span class="rel-entrega-label">${label}</span>
        <span class="rel-entrega-meta">${meta}</span>
        <div class="rel-progress-bar-wrap" style="max-width:80px;">
          <div class="rel-progress-bar-fill" style="width:${pct}%;"></div>
        </div>
        <span style="font-size:12px;font-weight:600;color:var(--text-secondary);white-space:nowrap;margin-left:8px;">${pct}%</span>
      </div>
      <div class="rel-entrega-body"></div>
    `;

    const header = el.querySelector(".rel-entrega-header");
    const body2 = el.querySelector(".rel-entrega-body");

    let built = false;
    header.addEventListener("click", () => {
      el.classList.toggle("is-open");
      if (el.classList.contains("is-open") && !built) {
        built = true;
        buildEntregaBody(body2, entrega, stats, pct);
      }
    });

    return el;
  }

  function buildEntregaBody(container, entrega, stats, pct) {
    // Stats row
    const statsEl = document.createElement("div");
    statsEl.className = "rel-entrega-stats";
    statsEl.innerHTML = `
      ${statItem(stats.total ?? 0, "Imagens", "")}
      ${statItem(stats.entregues ?? 0, "Entregues", "is-green")}
      ${statItem(stats.pendentes ?? 0, "Pendentes", "is-yellow")}
      ${statItem(stats.atrasadas ?? 0, "Atrasadas", "is-red")}
      <div class="rel-stat-item" style="flex:1;">
        <div class="rel-stat-label">Concluído</div>
        <div class="rel-progress-bar-wrap" style="margin-top:4px;max-width:140px;">
          <div class="rel-progress-bar-fill" style="width:${pct}%;"></div>
        </div>
        <div class="rel-stat-label" style="margin-top:2px;">${pct}%</div>
      </div>
    `;
    container.appendChild(statsEl);

    const itens = entrega.itens || [];
    if (itens.length === 0) {
      const empty2 = document.createElement("div");
      empty2.style.cssText =
        "font-size:12px;color:var(--text-muted);margin-top:8px;";
      empty2.textContent = "Nenhuma imagem nesta entrega.";
      container.appendChild(empty2);
      return;
    }

    const wrap = document.createElement("div");
    wrap.className = "rel-images-table-wrap";

    wrap.innerHTML = `
      <table class="rel-images-table">
        <thead>
          <tr>
            <th>Imagem</th>
            <th>Recebimento</th>
            <th>Prazo ajustado</th>
            <th>Data entrega</th>
            <th>Dias atraso</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${itens
            .map(
              (item) => `
            <tr>
              <td class="col-imagem">${item.imagem_nome || "—"}</td>
              <td>${formatarDataHora(item.recebimento)}</td>
              <td>${fmtDate(item.prazo_ajustado)}</td>
              <td>${fmtDate(item.data_entregue)}</td>
              <td class="col-num" style="color:${(parseInt(item.dias_atraso, 10) || 0) > 0 ? "#ef4444" : "inherit"};">
                ${fmtDias(item.dias_atraso)}
              </td>
              <td>${statusBadge(item.status)}</td>
            </tr>`,
            )
            .join("")}
        </tbody>
      </table>`;

    container.appendChild(wrap);
  }

  function statItem(value, label, cls) {
    return `
      <div class="rel-stat-item">
        <div class="rel-stat-label">${label}</div>
        <div class="rel-stat-value ${cls}">${value}</div>
      </div>`;
  }

  /* ── Export (simple CSV) ────────────────────────────────────────────────── */
  function textValue(value) {
    if (value === null || value === undefined || value === "") return "-";
    return String(value).replace(/\s+/g, " ").trim();
  }

  function shortText(value, maxLength) {
    const text = textValue(value);
    if (text.length <= maxLength) return text;
    return text.slice(0, Math.max(0, maxLength - 3)) + "...";
  }

  function safeFileName(value) {
    return textValue(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80);
  }

  function todayFileStamp() {
    const now = new Date();
    return [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
  }

  function relatorioPdfRows(etapa) {
    const isP00 = etapa.tipo === "p00";
    if (isP00) {
      return (etapa.versoes || []).map((versao) => [
        shortText(versao.versao_label || "V1", 18),
        shortText(versao.imagem_nome, 44),
        formatarDataHora(versao.recebimento),
        fmtDate(versao.prazo_ajustado),
        fmtDate(versao.data_entregue),
        fmtDias(versao.dias_atraso),
        shortText(versao.status, 28),
      ]);
    }

    const rows = [];
    (etapa.entregas || []).forEach((entrega) => {
      (entrega.itens || []).forEach((item) => {
        rows.push([
          shortText(entrega.label, 18),
          shortText(item.imagem_nome, 44),
          formatarDataHora(item.recebimento),
          fmtDate(item.prazo_ajustado),
          fmtDate(item.data_entregue),
          fmtDias(item.dias_atraso),
          shortText(item.status, 28),
        ]);
      });
    });
    return rows;
  }

  function generateRelatorioPdf(data) {
    if (!window.jspdf || !window.jspdf.jsPDF) {
      alert(
        "Biblioteca de PDF nao carregada. Atualize a pagina e tente novamente.",
      );
      return;
    }

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: "a3",
    });

    if (typeof doc.autoTable !== "function") {
      alert(
        "Biblioteca de tabelas do PDF nao carregada. Atualize a pagina e tente novamente.",
      );
      return;
    }

    const obra = data.obra || {};
    const sum = data.summary || {};
    const etapas = Array.isArray(data.etapas) ? data.etapas : [];
    const prazoContratualData = getPrazoContratualData(obra);
    const margin = 12;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const generatedAt = new Date().toLocaleString("pt-BR", {
      dateStyle: "short",
      timeStyle: "short",
    });

    doc.setProperties({
      title: `Relatorio de Producao - ${textValue(obra.nomenclatura)}`,
      subject: "Relatorio de entregas",
    });

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("Relatorio de Producao", margin, 16);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.text(`Gerado em ${generatedAt}`, pageWidth - margin, 16, {
      align: "right",
    });

    doc.autoTable({
      startY: 23,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: { font: "helvetica", fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [34, 93, 150], textColor: 255 },
      head: [["Projeto", "Recebimento", "Prazo contratual", "Status"]],
      body: [
        [
          textValue(obra.nomenclatura),
          fmtDate(obra.recebimento_arquivos),
          fmtDate(prazoContratualData),
          "Em andamento",
        ],
      ],
    });

    doc.autoTable({
      startY: doc.lastAutoTable.finalY + 4,
      margin: { left: margin, right: margin },
      theme: "grid",
      styles: { font: "helvetica", fontSize: 8, cellPadding: 2 },
      headStyles: { fillColor: [67, 77, 92], textColor: 255 },
      head: [
        [
          "Etapas",
          "Entregas",
          "Imagens",
          "Concluidas",
          "Pendentes",
          "% concluido",
        ],
      ],
      body: [
        [
          textValue(sum.total_etapas ?? 0),
          textValue(sum.total_entregas ?? 0),
          textValue(sum.total_imagens ?? 0),
          textValue(sum.entregues ?? 0),
          textValue(sum.pendentes ?? 0),
          `${sum.pct ?? 0}%`,
        ],
      ],
    });

    let nextY = doc.lastAutoTable.finalY + 8;
    etapas.forEach((etapa) => {
      const rows = relatorioPdfRows(etapa);
      const isP00 = etapa.tipo === "p00";
      const count = isP00
        ? etapa.versoes_count || 0
        : etapa.entregas_count || 0;
      const sectionTitle = `${textValue(etapa.codigo)} - ${textValue(etapa.label || etapa.codigo)} (${count} ${isP00 ? "versoes" : "entregas"}, ${etapa.pct ?? 0}%)`;

      if (nextY > pageHeight - 30) {
        doc.addPage();
        nextY = margin;
      }

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text(sectionTitle, margin, nextY);
      nextY += 4;

      const headers = [
        isP00 ? "Versao" : "Entrega",
        "Imagem",
        "Recebimento",
        "Prazo",
        "Data entrega",
        "Atraso",
        "Status",
      ];
      const widths = [28, 128, 34, 24, 28, 18, 62];
      const rowHeight = 5.5;
      const tableRows = rows.length
        ? rows
        : [["-", "Nenhum item encontrado", "-", "-", "-", "-", "-"]];

      const drawHeader = () => {
        doc.setFillColor(34, 93, 150);
        doc.rect(
          margin,
          nextY,
          widths.reduce((acc, width) => acc + width, 0),
          rowHeight,
          "F",
        );
        doc.setTextColor(255);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(6.8);
        let x = margin;
        headers.forEach((label, index) => {
          doc.text(label, x + 1.2, nextY + 3.8);
          x += widths[index];
        });
        nextY += rowHeight;
        doc.setTextColor(0);
        doc.setFont("helvetica", "normal");
        doc.setFontSize(6.5);
      };

      drawHeader();
      tableRows.forEach((row, rowIndex) => {
        if (nextY > pageHeight - 14) {
          doc.addPage();
          nextY = margin;
          drawHeader();
        }

        if (rowIndex % 2 === 1) {
          doc.setFillColor(246, 248, 251);
          doc.rect(
            margin,
            nextY - 0.5,
            widths.reduce((acc, width) => acc + width, 0),
            rowHeight,
            "F",
          );
        }

        let x = margin;
        row.forEach((cell, index) => {
          const alignRight = index === 5;
          doc.text(
            textValue(cell),
            alignRight ? x + widths[index] - 1.2 : x + 1.2,
            nextY + 3.8,
            {
              align: alignRight ? "right" : "left",
              maxWidth: widths[index] - 2.4,
            },
          );
          x += widths[index];
        });
        nextY += rowHeight;
      });

      nextY += 8;
    });

    const pages = doc.internal.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8);
      doc.setTextColor(100);
      doc.text(
        `Pagina ${page} de ${pages}`,
        pageWidth - margin,
        pageHeight - 7,
        {
          align: "right",
        },
      );
    }

    const filename = `relatorio-producao-${safeFileName(obra.nomenclatura) || "obra"}-${todayFileStamp()}.pdf`;
    doc.save(filename);
  }

  btnExport.addEventListener("click", async () => {
    if (!currentRelatorioData) {
      const obraId = obraSelect.value;
      if (!obraId) return;
      await loadRelatorio(obraId);
    }

    if (!currentRelatorioData) return;

    btnExport.disabled = true;
    try {
      generateRelatorioPdf(currentRelatorioData);
    } finally {
      btnExport.disabled = false;
    }
  });
})();
