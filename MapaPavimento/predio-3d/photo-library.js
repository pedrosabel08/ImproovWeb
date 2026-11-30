import { mountPhotoComments } from "./photo-comments.js?v=20261125-angle-flow";
import { hudIcon, hudTool } from "./viewer-hud.js?v=20261125-hud";

const api = new URL("../api.php", import.meta.url);
const review = new URL("../../FlowReview/", import.meta.url);
const statuses = new Map([
  ["rascunho", "Não enviadas"],
  ["revisao", "Em aprovação"],
  ["ajustes", "Em ajustes"],
  ["escolhida", "Escolhidas"],
  ["historico", "Histórico"],
]);
const outcomes = [
  ["ajustes", "Solicitar ajustes"],
  ["escolhido_com_ajustes", "Escolher com ajustes"],
  ["escolhido", "Escolher ângulo"],
];
const key = (row) => Number(row?.historico_id);
const title = (row) => row?.nome || row?.nome_arquivo || "Proposta";
const report = (error) =>
  FlowAlert.error({ title: "Central de Ângulos", message: error.message });
function el(tag, text = "", className = "") {
  return Object.assign(document.createElement(tag), {
    textContent: text,
    className,
  });
}
export function action(label, callback, className = "") {
  const button = el("button", label, className);
  button.type = "button";
  button.onclick = async () => {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await callback();
    } catch (error) {
      report(error);
    } finally {
      if (button.isConnected) button.disabled = false;
    }
  };
  return button;
}
function tool(label, icon, callback) {
  const button = action("", callback);
  hudTool(button, icon, label);
  return button;
}
function disclosure(label, icon, className) {
  const menu = el("details", "", "photo-disclosure " + className);
  const trigger = el("summary", "", "hud-control");
  trigger.append(hudIcon(icon), el("span", label), hudIcon("chevron-down"));
  const body = el("div", "", "photo-disclosure-body");
  menu.append(trigger, body);
  menu.onkeydown = (event) => {
    if (event.key === "Escape" && !event.defaultPrevented && menu.open) {
      menu.open = false;
      trigger.focus();
      event.preventDefault();
    }
  };
  return { menu, trigger, body };
}
function actionMenu(label, icon, className) {
  if (!("showPopover" in HTMLElement.prototype)) {
    const menu = disclosure("", icon, className);
    hudTool(menu.trigger, icon, label);
    return {
      ...menu,
      close: () => {
        menu.menu.open = false;
      },
    };
  }
  const menu = el("div", "", "photo-disclosure " + className);
  const trigger = el("button");
  trigger.type = "button";
  hudTool(trigger, icon, label);
  const body = el("div", "", "photo-disclosure-body");
  body.popover = "auto";
  trigger.popoverTargetElement = body;
  trigger.onclick = (event) => {
    event.preventDefault();
    if (body.matches(":popover-open")) {
      body.hidePopover();
      return;
    }
    body.showPopover({ source: trigger });
    const anchor = trigger.getBoundingClientRect();
    const bounds = menu
      .closest(".photo-central, .photo-expanded")
      .getBoundingClientRect();
    const width = body.offsetWidth;
    const left = Math.max(
      4,
      bounds.left + 4,
      Math.min(anchor.right - width, bounds.right - width - 4),
    );
    const below = Math.max(0, innerHeight - anchor.bottom - 8);
    const above = Math.max(0, anchor.top - 8);
    const openAbove = below < body.scrollHeight && above > below;
    const height = Math.max(40, openAbove ? above : below);
    body.style.maxHeight = height + "px";
    body.style.left = left + "px";
    body.style.top =
      (openAbove ? anchor.top - body.offsetHeight - 4 : anchor.bottom + 4) +
      "px";
    trigger.setAttribute("aria-expanded", "true");
  };
  body.addEventListener("toggle", (event) => {
    if (event.newState === "closed")
      trigger.setAttribute("aria-expanded", "false");
  });
  body.onkeydown = (event) => {
    if (event.key === "Escape") {
      body.hidePopover();
      trigger.focus();
      event.preventDefault();
    }
  };
  trigger.onkeydown = (event) => {
    if (event.key === "Escape" && body.matches(":popover-open")) {
      body.hidePopover();
      event.preventDefault();
    }
  };
  trigger.setAttribute("aria-expanded", "false");
  menu.append(trigger, body);
  return { menu, trigger, body, close: () => body.hidePopover() };
}
const status = (state, label) =>
  el(
    "small",
    label || statuses.get(state) || "Histórico",
    "photo-state " + state,
  );
const collator = new Intl.Collator("pt-BR", {
  numeric: true,
  sensitivity: "base",
});

export class PhotoLibrary {
  constructor(studio, bridge, openScene, capture) {
    Object.assign(this, { studio, bridge, openScene, capture });
    this.rows = [];
    this.images = [];
    this.selectedImage = null;
    this.selected = new Set();
    this.scope = "mine";
    this.filter = "";
    this.query = "";
    this.level = "list";
    this.tab = "angles";
    this.listScroll = 0;
    this.split = 58;
    this.gallery = true;
    this.slots = 2;
    this.launch = action(
      "Central de Ângulos",
      () => this.toggle(),
      "btn photo-central-launch hud-control",
    );
    this.launch.prepend(hudIcon("images"));
    this.launch.append(hudIcon("chevron-down"));
    this.launch.setAttribute("aria-controls", "photoCentral");
    bridge.viewSwitch.before(this.launch);
    this.panel = el("section", "", "photo-central");
    this.panel.id = "photoCentral";
    this.panel.setAttribute("aria-label", "Central de Ângulos");
    this.workspace = el("section", "", "photo-workspace");
    this.dock = el("section", "", "photo-review-dock");
    this.workspace.hidden = this.dock.hidden = true;
    this.workspace.addEventListener("keydown", (event) => {
      if (
        event.key === "Escape" &&
        this.mode === "central" &&
        !event.defaultPrevented
      )
        this.workspace.querySelector(".photo-workspace-head button")?.click();
    });
    this.panel.hidden = true;
    this.launch.setAttribute("aria-expanded", "false");
    studio.viewport.append(this.panel, this.workspace, this.dock);
    this.imageControl = studio.layer.querySelector("[data-library]");
    this.imageControl.onchange = () =>
      this.select(Number(this.imageControl.value) || null)
        .catch(report)
        .finally(() => this.controls());
    this.saveButton = action(
      "Salvar ângulo",
      () => this.save(),
      "photo-primary hud-control hud-confirm",
    );
    this.saveLabel = el("span", "Salvar ângulo");
    this.saveButton.replaceChildren(hudIcon("camera"), this.saveLabel);
    this.chooseButton = action(
      "Salvar e escolher",
      () => this.save(true),
      "photo-primary hud-control hud-confirm",
    );
    this.chooseButton.hidden = true;
    this.cancelEditButton = action("Cancelar edição", () => {
      this.editing = null;
      this.controls();
      this.renderDock();
    });
    this.cancelEditButton.hidden = true;
    this.cancelEditButton.classList.add("hud-control");
    studio.layer
      .querySelector(".photo-save-tools")
      .append(this.saveButton, this.chooseButton, this.cancelEditButton);
    studio.listeners.addEventListener("enter", () => {
      this.viewed = this.editing = this.origin = null;
      this.controls();
      this.refresh().catch(report);
    });
    studio.listeners.addEventListener("exit", () => {
      this.viewed = this.editing = this.origin = null;
      this.controls();
      this.renderDock();
    });
    document.addEventListener("pointerdown", (e) => {
      if (!this.panel.contains(e.target) && !this.launch.contains(e.target))
        this.closePanel();
    });
    this.panel.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        this.closePanel();
        this.launch.focus();
        e.stopPropagation();
      }
    });
    new ResizeObserver(() => {
      if (!this.panel.hidden && !this.panel.inert) this.positionPanel();
    }).observe(studio.viewport);
    this.deepLink =
      Number(new URLSearchParams(location.search).get("enquadramento_id")) || 0;
  }
  context() {
    return this.bridge.obraId + "/" + this.bridge.modelId;
  }
  invalidate() {
    if (this.loaded === this.context()) return;
    this.loaded =
      this.detail =
      this.viewed =
      this.editing =
      this.origin =
      this.preview =
      this.candidate =
        null;
    this.loading = null;
    this.rows = [];
    this.images = [];
    this.selectedImage = null;
    this.selected.clear();
    this.toons = [];
    this.initialized = false;
    this.scope = "mine";
    this.query = this.filter = this.person = "";
    this.level = "list";
    this.tab = "angles";
    this.listScroll = 0;
    this.historyOpen = false;
    this.closePanel();
    this.workspace.hidden = true;
    this.renderWorkspace();
    this.renderDock();
    this.controls();
  }
  async onModel() {
    if (!this.deepLink || !this.studio.model()) return;
    const id = this.deepLink;
    this.deepLink = 0;
    await this.refresh();
    const row = this.rows.find((item) => Number(item.id) === id);
    if (!row) throw new Error("O enquadramento solicitado está indisponível.");
    await this.select(Number(row.imagem_id) || null);
    await this.openProposal(row);
  }
  async refresh(force = false) {
    if (!this.bridge.modelId) throw new Error("Selecione um modelo 3D.");
    const context = this.context();
    if (!force && this.loaded === context) return;
    if (!force && this.loading?.context === context)
      return this.loading.promise;
    const request = this.bridge.api("enquadramentos_listar", {
      modelo_id: this.bridge.modelId,
    });
    const loading = { context, promise: request };
    this.loading = loading;
    let result;
    try {
      result = await request;
      if (this.loading !== loading || this.context() !== context) return;
    } finally {
      if (this.loading === loading) this.loading = null;
    }
    this.actor = Number(result.autor_id);
    this.admin = result.admin;
    this.rows = result.enquadramentos;
    this.images = result.imagens;
    this.loaded = context;
    this.updatedAt = Date.now();
    if (!this.initialized && result.fila_aprovador) {
      this.scope = "all";
      this.filter = "revisao";
    }
    this.initialized = true;
    this.controls();
  }
  async readDetail() {
    const id = this.selectedImage,
      context = this.context();
    const result = id
      ? await this.bridge.api("enquadramento_revisao", { imagem_id: id })
      : null;
    if (id === this.selectedImage && context === this.context())
      this.detail = result;
  }
  image() {
    return this.images.find((row) => Number(row.id) === this.selectedImage);
  }
  mine(row) {
    return !!this.actor && Number(row?.colaborador_id) === this.actor;
  }
  canDraft() {
    return (
      this.mine(this.image()) &&
      this.image().etapa === "P00" &&
      !this.detail?.escolha?.historico_id
    );
  }
  canEdit(row) {
    return (
      !row.historico_id &&
      !row.aprovado_em &&
      !row.arquivado_em &&
      (Number(row.imagem_id) || null) === this.selectedImage &&
      (this.selectedImage
        ? this.canDraft()
        : this.admin || Number(row.autor_id) === this.actor)
    );
  }
  drafts() {
    return this.rows.filter(
      (row) =>
        (Number(row.imagem_id) || null) === this.selectedImage &&
        !row.historico_id &&
        !row.aprovado_em &&
        !row.arquivado_em,
    );
  }
  camera(row) {
    return row?.composicao
      ? row
      : this.rows.find(
          (item) => Number(item.id) === Number(row?.enquadramento_id),
        );
  }
  controls() {
    const image = this.image();
    this.imageControl.replaceChildren(
      new Option("Sem vínculo", ""),
      ...this.images
        .filter(
          (row) =>
            (this.mine(row) && row.etapa === "P00") ||
            Number(row.id) === this.selectedImage,
        )
        .map((row) => new Option(row.nome, row.id)),
    );
    this.imageControl.value = this.selectedImage ?? "";
    this.imageControl.closest("label").dataset.hudTip =
      image?.nome || "Sem vínculo";
    this.saveButton.hidden =
      !!image && !this.canDraft() && !this.origin?.suggest;
    this.saveLabel.textContent = this.origin?.suggest
      ? "Salvar proposta"
      : this.editing
        ? "Salvar alterações"
        : "Salvar ângulo";
    this.saveButton.title = this.editing?.nome || "";
    this.chooseButton.hidden = !this.origin?.suggest;
    this.cancelEditButton.hidden = !this.editing;
    this.studio.imageAspect =
      image?.largura > 0 && image?.altura > 0
        ? image.largura / image.altura
        : null;
  }
  async select(id) {
    const context = this.context();
    if (this.selectedImage !== id) {
      if (this.studio.dirty) {
        const answer = await FlowAlert.confirm({
          title: "Trocar imagem ativa?",
          message:
            "O ângulo já salvo permanece na imagem original. A composição atual ficará disponível para a nova seleção.",
          confirmText: "Trocar imagem",
        });
        if (!answer.isConfirmed || context !== this.context()) return false;
      }
      this.selectedImage = id;
      this.tab = "angles";
      this.historyOpen = false;
      this.viewed =
        this.editing =
        this.origin =
        this.detail =
        this.preview =
        this.candidate =
          null;
      this.selected.clear();
      this.toons = [];
      this.comparison = [];
    }
    this.controls();
    if (!this.detail && id) await this.readDetail();
    if (id !== this.selectedImage || context !== this.context()) return false;
    this.controls();
    this.renderDock();
    return true;
  }
  positionPanel() {
    const viewport = this.studio.viewport.getBoundingClientRect();
    const anchor = this.launch.getBoundingClientRect();
    this.panel.style.setProperty(
      "--photo-anchor",
      Math.max(8, viewport.right - anchor.right) + "px",
    );
  }
  closePanel() {
    if (this.panel.hidden || this.panel.inert) return;
    if (this.panel.contains(document.activeElement)) this.launch.focus();
    if ("hidePopover" in HTMLElement.prototype)
      for (const popup of this.panel.querySelectorAll(":popover-open"))
        popup.hidePopover();
    this.panel.inert = true;
    this.clearPanelOrbs?.();
    this.clearPanelOrbs = null;
    this.panel.classList.add("is-closing");
    this.launch.setAttribute("aria-expanded", "false");
    this.closeTimer = setTimeout(
      () => {
        this.panel.hidden = true;
        this.panel.classList.remove("is-closing");
      },
      matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 170,
    );
  }
  async toggle() {
    if (this.launch.getAttribute("aria-expanded") === "true")
      return this.closePanel();
    clearTimeout(this.closeTimer);
    this.panel.classList.remove("is-closing");
    this.panel.hidden = this.panel.inert = false;
    this.positionPanel();
    this.launch.setAttribute("aria-expanded", "true");
    this.workspace.hidden = true;
    this.renderWorkspace();
    this.renderDock();
    if (this.loaded === this.context()) {
      this.renderPanel();
      if (Date.now() - this.updatedAt > 30000) await this.reload();
      return;
    }
    const orb = el("canvas", "", "photo-wait");
    orb.dataset.thinkingOrb = "";
    orb.dataset.orbState = "composing";
    orb.dataset.orbSize = "32";
    orb.setAttribute("role", "status");
    orb.setAttribute("aria-label", "Carregando imagens");
    this.panel.replaceChildren(this.panelHeader(), orb);
    this.clearPanelOrbs = window.thinkingOrbs?.(this.panel);
    const context = this.context();
    try {
      await this.refresh();
      if (context === this.context()) this.renderPanel();
    } catch (error) {
      if (context === this.context() && !this.panel.inert) {
        this.clearPanelOrbs?.();
        this.clearPanelOrbs = null;
        this.panel.replaceChildren(
          this.panelHeader(),
          this.empty(error.message),
        );
      }
    }
  }
  media(row, kind = "miniatura") {
    const camera = this.camera(row);
    if (camera?.captura) {
      const url = new URL(api);
      url.search = new URLSearchParams({
        action: "enquadramento_arquivo",
        obra_id: this.bridge.obraId,
        id: camera.id,
        tipo: kind,
        v: camera.captura,
      });
      return url;
    }
    if (row.enquadramento_id || Number(row.toon_privado) === 1) {
      const url = new URL(api);
      url.search = new URLSearchParams(
        row.enquadramento_id
          ? {
              action: "enquadramento_arquivo",
              obra_id: this.bridge.obraId,
              id: row.enquadramento_id,
              tipo: kind,
            }
          : {
              action: "enquadramento_toon",
              obra_id: this.bridge.obraId,
              id: row.historico_id,
            },
      );
      return url;
    }
    if (
      !row.imagem ||
      row.media_tipo === "video" ||
      !/\.(jpe?g|png|webp|gif|avif)(?:[?#]|$)/i.test(row.imagem)
    )
      return null;
    const url = new URL(
      row.imagem.replace(/^(\.\.\/)+/, ""),
      "https://improov.com.br/flow/ImproovWeb/",
    );
    return url.protocol === "https:" ? url : null;
  }
  thumb(row, kind) {
    const url = this.media(row, kind);
    const fallback = () =>
      el("span", "Prévia indisponível", "photo-no-preview");
    if (!url) return fallback();
    const img = el("img");
    img.src = url;
    img.alt = title(row);
    img.loading = "lazy";
    img.addEventListener("error", () => img.replaceWith(fallback()), {
      once: true,
    });
    return img;
  }
  empty(message) {
    const line = el("p", "", "photo-empty photo-central-empty");
    line.append(hudIcon("images"), el("span", message));
    return line;
  }
  summary(expanded, images, change) {
    const summary = el("nav", "", "photo-summary");
    summary.setAttribute("aria-label", "Filtrar por status");
    const states = expanded
      ? [
          ["", "Imagens"],
          ...[...statuses].filter(([state]) => state !== "historico"),
        ]
      : [
          ["", "Todas"],
          ["rascunho", "Não enviadas"],
          ["escolhida", "Escolhidas"],
        ];
    for (const [state, label] of states) {
      const button = action("", () => change(state), "hud-control");
      button.append(
        el(
          "strong",
          String(images.filter((row) => !state || row.estado === state).length),
        ),
        el("span", label),
      );
      button.setAttribute("aria-pressed", String(state === this.filter));
      summary.append(button);
    }
    return summary;
  }
  imageRow(image, rows, table, expanded, onSelect) {
    const chosen = Number(image.escolha_historico_id);
    const chosenMedia = chosen && {
      historico_id: chosen,
      enquadramento_id: image.escolha_preview,
      imagem: image.escolha_imagem,
      media_tipo: image.escolha_media_tipo,
      toon_privado: image.escolha_toon_privado,
      nome: image.nome,
    };
    const capture =
      rows.find((row) => chosen && key(row) === chosen && row.captura) ||
      (chosenMedia && this.media(chosenMedia) ? chosenMedia : null) ||
      rows.find((row) => row.captura) ||
      (image.preview
        ? { enquadramento_id: image.preview, nome: image.nome }
        : null);
    const frame = el("span", "", "photo-row-thumb");
    frame.append(capture ? this.thumb(capture) : hudIcon("image"));
    const name = el("strong", image.nome);
    name.title = image.nome;
    const text = el("span", "", "photo-row-text");
    const ident = el("span", "", "photo-row-ident");
    text.append(name);
    ident.append(frame, text);
    const total = image.total ?? rows.length;
    const button = action(
      "",
      () => onSelect(Number(image.id)),
      "photo-image-row",
    );
    button.dataset.imageId = image.id;
    button.dataset.selected = String(Number(image.id) === this.selectedImage);
    button.append(ident);
    const person = el("small", image.responsavel || "—", "photo-responsible");
    person.title = image.responsavel || "";
    if (table) {
      const updated = el("small", image.atualizado || "—", "photo-updated");
      updated.title = image.atualizado || "";
      button.append(
        person,
        el("small", String(total), "photo-total"),
        status(image.estado),
        updated,
      );
    } else {
      const meta = el("span", "", "photo-row-meta");
      meta.append(
        el("small", total + (total === 1 ? " ângulo" : " ângulos")),
        status(image.estado),
      );
      if (image.responsavel) meta.append(person);
      text.append(meta);
      if (!expanded) button.append(hudIcon("chevron-right"));
    }
    return button;
  }
  list(expanded = false) {
    const container = el("div", "", "photo-list");
    const filter = el("div", "", "photo-filters");
    const contents = el("div", "", "photo-image-list");
    const strip = el("div");
    const search = el("div", "", "photo-search hud-field");
    const query = el("input");
    query.type = "search";
    query.value = this.query;
    query.placeholder = "Buscar imagem…";
    query.setAttribute("aria-label", "Buscar imagem");
    const clear = tool("Limpar pesquisa", "xmark", () => {
      query.value = "";
      query.oninput();
      query.focus();
    });
    search.append(hudIcon("magnifying-glass"), query, clear);
    const filters = actionMenu("Filtros", "sliders", "photo-filter-menu");
    const select = (label, options, value, change) => {
      const field = el("label", label),
        input = el("select");
      input.setAttribute("aria-label", label);
      for (const [id, name] of options) input.add(new Option(name, id));
      input.value = value;
      input.onchange = () => {
        change(input.value);
        render(true);
      };
      field.append(input);
      filters.body.append(field);
      return input;
    };
    select(
      "Responsabilidade",
      [
        ["mine", "Minhas imagens"],
        ["all", "Todas as imagens"],
      ],
      this.scope,
      (value) => {
        this.scope = value;
      },
    );
    const statusInput = select(
      "Status",
      [["", "Todos os status"], ...statuses],
      this.filter,
      (value) => {
        this.filter = value;
      },
    );
    const people = new Map(
      this.images
        .filter((row) => row.colaborador_id)
        .map((row) => [row.colaborador_id, row.responsavel]),
    );
    select(
      "Responsável",
      [["", "Todos os responsáveis"], ...people],
      this.person || "",
      (value) => {
        this.person = value;
      },
    );
    filter.append(search, filters.menu);
    if (expanded) {
      const view = el("div", "", "photo-list-views");
      for (const [layout, label, icon] of [
        ["rows", "Lista", "list"],
        ["cards", "Grade", "table-cells-large"],
      ]) {
        const button = tool(label, icon, () => {
          this.listLayout = layout;
          render(true);
        });
        button.dataset.layoutChoice = layout;
        view.append(button);
      }
      filter.append(view);
    }
    const captures = new Map();
    const renderedRows = new Map();
    for (const row of this.rows) {
      const id = Number(row.imagem_id) || 0;
      if (!captures.has(id)) captures.set(id, []);
      captures.get(id).push(row);
    }
    const selectImage = async (id) => {
      if (!(await this.select(id))) return;
      this.level = "detail";
      if (expanded) {
        for (const item of contents.querySelectorAll("[data-image-id]"))
          item.dataset.selected = String(Number(item.dataset.imageId) === id);
        unlinked.setAttribute("aria-pressed", String(id === null));
        this.renderMasterDetail(
          this.workspace.querySelector(".photo-master-detail"),
        );
      } else {
        this.renderPanel();
        this.panel.querySelector(".photo-detail-back")?.focus();
      }
    };
    const unlinkedCount = (captures.get(0) || []).filter(
      (row) => !row.historico_id && !row.aprovado_em && !row.arquivado_em,
    ).length;
    const unlinked = action(
      "",
      () => selectImage(null),
      "photo-unlinked hud-control",
    );
    unlinked.append(
      hudIcon("folder-open"),
      el("span", "Ângulos sem vínculo"),
      el("small", String(unlinkedCount)),
      hudIcon("chevron-right"),
    );
    unlinked.setAttribute(
      "aria-pressed",
      String(this.selectedImage === null && this.level === "detail"),
    );
    const render = (reset = false) => {
      const table = expanded && this.listLayout !== "cards";
      const scoped = this.images.filter(
        (row) =>
          (this.scope === "all" || this.mine(row)) &&
          (!this.person ||
            Number(this.person) === Number(row.colaborador_id)) &&
          row.nome
            .toLocaleLowerCase("pt-BR")
            .includes(this.query.toLocaleLowerCase("pt-BR")),
      );
      const names = scoped.filter(
        (row) => !this.filter || row.estado === this.filter,
      );
      if (expanded && this.sortColumn) {
        const value = (row) =>
          this.sortColumn === "estado"
            ? statuses.get(row.estado)
            : row[this.sortColumn];
        names.sort(
          (a, b) =>
            this.sortDirection *
            collator.compare(value(a) ?? "", value(b) ?? ""),
        );
      }
      contents.dataset.layout = table ? "rows" : expanded ? "cards" : "menu";
      const fragment = document.createDocumentFragment();
      if (table) {
        const head = el("div", "", "photo-table-head");
        for (const [column, label] of [
          ["nome", "Imagem"],
          ["responsavel", "Responsável"],
          ["total", "Ângulos"],
          ["estado", "Status"],
          ["atualizado", "Atualização"],
        ]) {
          const order =
            this.sortColumn === column
              ? this.sortDirection > 0
                ? "crescente"
                : "decrescente"
              : "";
          const button = action(label, () => {
            this.sortDirection =
              this.sortColumn === column ? -this.sortDirection : 1;
            this.sortColumn = column;
            render(true);
            contents.querySelector('[data-sort="' + column + '"]')?.focus();
          });
          button.dataset.sort = column;
          button.title =
            "Ordenar por " +
            label.toLocaleLowerCase("pt-BR") +
            (order ? " · " + order : "");
          button.setAttribute("aria-label", button.title);
          if (order)
            button.append(
              hudIcon(this.sortDirection > 0 ? "caret-up" : "caret-down"),
            );
          head.append(button);
        }
        fragment.append(head);
      }
      for (const image of names) {
        const id = Number(image.id);
        const cacheKey = contents.dataset.layout + "/" + id;
        let row = renderedRows.get(cacheKey);
        if (!row) {
          row = this.imageRow(
            image,
            captures.get(id) || [],
            table,
            expanded,
            selectImage,
          );
          renderedRows.set(cacheKey, row);
        }
        row.dataset.selected = String(id === this.selectedImage);
        fragment.append(row);
      }
      if (!names.length)
        fragment.append(this.empty("Nenhuma imagem para estes filtros."));
      contents.replaceChildren(fragment);
      if (reset) contents.scrollTop = 0;
      const active = this.scope === "mine" || !!this.filter || !!this.person;
      filters.trigger.dataset.active = String(active);
      filters.trigger.dataset.hudTip = active ? "Filtros ativos" : "Filtros";
      filters.trigger.setAttribute(
        "aria-label",
        filters.trigger.dataset.hudTip,
      );
      clear.hidden = !query.value;
      strip.replaceChildren(
        this.summary(expanded, expanded ? this.images : scoped, (value) => {
          this.filter = statusInput.value = value;
          render(true);
          strip.querySelector('[aria-pressed="true"]')?.focus();
        }),
      );
      for (const button of filter.querySelectorAll("[data-layout-choice]"))
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.layoutChoice === (table ? "rows" : "cards")),
        );
    };
    query.oninput = () => {
      this.query = query.value.trim();
      render(true);
    };
    if (!expanded)
      contents.onscroll = () => {
        this.listScroll = contents.scrollTop;
      };
    container.append(
      ...(expanded ? [strip, filter] : [filter, strip]),
      contents,
      unlinked,
    );
    render();
    return container;
  }
  detailIdentity() {
    const identity = el("div", "", "photo-identity");
    const image = this.image();
    const heading = el("h2", image?.nome || "Ângulos sem vínculo");
    heading.title = heading.textContent;
    identity.append(heading);
    const meta = [image?.tipo, image?.responsavel].filter(Boolean).join(" · ");
    if (meta) {
      const label = el("small", meta);
      label.title = meta;
      identity.append(label);
    }
    return identity;
  }
  panelHeader() {
    const header = el("header", "", "photo-central-head");
    if (this.level === "detail") {
      const back = tool("Voltar à lista", "arrow-left", () => {
        this.level = "list";
        this.renderPanel();
        const active = this.panel.querySelector(
          '.photo-image-row[data-selected="true"]',
        );
        (active || this.panel.querySelector('input[type="search"]'))?.focus({
          preventScroll: true,
        });
      });
      back.classList.add("photo-detail-back");
      header.append(back, this.detailIdentity());
      this.detailTools(header);
    } else {
      const identity = el("div", "", "photo-identity");
      const count = this.images.length;
      identity.append(
        el("h2", "Central de Ângulos"),
        el("small", count + (count === 1 ? " imagem" : " imagens")),
      );
      header.append(hudIcon("images"), identity);
    }
    header.append(
      tool("Expandir Central de Ângulos", "expand", () => {
        if (this.level === "detail" && this.historyOpen && this.image())
          this.tab = "history";
        this.openWorkspace("central");
      }),
      tool("Fechar Central de Ângulos", "xmark", () => {
        this.closePanel();
        this.launch.focus();
      }),
    );
    return header;
  }
  renderPanel() {
    if (this.panel.hidden || this.panel.inert) return;
    const previous = this.panel.querySelector(".photo-panel-body");
    const scroll =
      previous?.dataset.level === this.level ? previous.scrollTop : 0;
    const body = el("div", "", "photo-panel-body");
    body.dataset.level = this.level;
    if (this.level === "detail") {
      body.append(this.detailStatus(), this.drawDetail());
      const history = this.history();
      if (history.count) {
        const entries = disclosure(
          "Envios anteriores · " + history.count,
          "clock-rotate-left",
          "photo-history-disclosure",
        );
        entries.menu.open = !!this.historyOpen;
        entries.menu.ontoggle = () => {
          this.historyOpen = entries.menu.open;
        };
        entries.body.append(history.content);
        body.append(entries.menu);
      }
    } else body.append(this.list());
    this.clearPanelOrbs?.();
    this.panel.replaceChildren(this.panelHeader(), body);
    this.clearPanelOrbs = body.querySelector("[data-thinking-orb]")
      ? window.thinkingOrbs?.(body)
      : null;
    body.scrollTop = scroll;
    const list = body.querySelector(".photo-image-list");
    if (list) list.scrollTop = this.listScroll;
  }
  group() {
    const rows = this.detail?.propostas || [];
    const selected = rows.find((row) => key(row) === this.preview);
    const number = Number(
      selected?.indice_envio ??
        this.detail?.envio_ativo ??
        rows[0]?.indice_envio,
    );
    return rows.filter((row) => Number(row.indice_envio) === number);
  }
  card(
    row,
    onOpen = () => this.openProposal(row),
    draft = false,
    compact = false,
  ) {
    const card = el("article", "", "photo-card"),
      open = action("", onOpen, "photo-card-media");
    card.dataset.selected = String(
      key(row)
        ? key(row) === this.preview
        : Number(row.id) === Number(this.viewed?.id),
    );
    open.setAttribute(
      "aria-label",
      (draft ? "Inspecionar rascunho " : "Abrir ") + title(row),
    );
    open.append(this.thumb(row));
    const name = el("strong", title(row));
    name.title = title(row);
    card.append(open, name);
    if (row.autor && !compact) card.append(el("small", row.autor));
    if (key(row) && key(row) === Number(this.detail?.escolha?.historico_id)) {
      card.dataset.chosen = "true";
      if (compact)
        card.append(el("small", "Escolhido", "photo-status escolhida"));
      else {
        const marker = hudIcon("check");
        marker.classList.add("photo-chosen-mark");
        open.append(marker);
        open.setAttribute(
          "aria-label",
          "Abrir " + title(row) + " (ângulo escolhido)",
        );
        open.title = "Ângulo escolhido";
      }
    }
    if (
      !compact &&
      this.detail?.pode_decidir &&
      key(row) &&
      Number(row.indice_envio) === Number(this.detail.envio_ativo)
    ) {
      card.append(
        action(
          this.candidate === key(row) ? "✓ Candidato" : "Selecionar candidato",
          () => {
            this.candidate = key(row);
            this.renderPanel();
            this.renderWorkspace();
          },
        ),
      );
    }
    if (draft && this.canDraft()) {
      const check = el("input"),
        label = el("label", " Selecionar para envio");
      check.type = "checkbox";
      check.checked = this.selected.has(Number(row.id));
      check.onchange = () => {
        if (check.checked) this.selected.add(Number(row.id));
        else this.selected.delete(Number(row.id));
        this.studio.viewport
          .querySelectorAll("[data-photo-send]")
          .forEach((button) => this.syncSend(button));
      };
      label.prepend(check);
      card.append(label);
    }
    if (!compact) {
      const actions = [];
      if (draft && this.canEdit(row))
        actions.push(
          action("Editar", () => this.edit(row)),
          action("Excluir", () => this.remove(row)),
        );
      if (this.camera(row) && (this.canDraft() || !this.selectedImage))
        actions.push(
          action("Duplicar", () => this.duplicate(row)),
          action("Reaproveitar câmera", () => this.reuse(row)),
        );
      this.contextMenu(card, "Opções de " + title(row), actions);
    }
    return card;
  }
  grid(rows, draft = false) {
    const grid = el("div", "", "photo-card-grid");
    for (const row of rows) grid.append(this.card(row, undefined, draft));
    return grid;
  }
  contextMenu(target, label, actions) {
    if (!actions.length) return;
    const { menu, trigger, body, close } = actionMenu(
      label,
      "ellipsis",
      "photo-context-menu",
    );
    for (const item of actions) item.classList.add("hud-control");
    body.append(...actions);
    body.onclick = () => {
      close();
      trigger.focus();
    };
    target.append(menu);
  }
  currentSend() {
    const proposals = this.detail?.propostas || [];
    return (
      this.detail?.envio_ativo ||
      proposals.find(
        (row) => key(row) === Number(this.detail?.escolha?.historico_id),
      )?.indice_envio ||
      proposals[0]?.indice_envio
    );
  }
  detailStatus() {
    const line = el("div", "", "photo-detail-status");
    const state = this.detail?.escolha?.historico_id
      ? "escolhida"
      : this.image()?.estado;
    if (state)
      line.append(
        status(state, state === "escolhida" ? "Ângulo escolhido" : null),
      );
    const current = this.currentSend();
    if (current) line.append(el("small", "Envio " + current));
    return line;
  }
  detailTools(target) {
    const proposals = this.detail?.propostas || [];
    const secondary = [];
    if (this.detail?.pode_trocar && proposals.length > 1)
      secondary.push(
        action("Trocar escolha", () => this.special("troca", proposals)),
      );
    if (this.detail?.pode_reabrir)
      secondary.push(
        action("Reabrir P00", () => this.special("reabertura", proposals)),
      );
    this.contextMenu(target, "Mais opções da imagem", secondary);
  }
  history(includeDecisions = false) {
    const content = el("div", "", "photo-history-list");
    const proposals = this.detail?.propostas || [];
    const decisions = this.detail?.decisoes || [];
    const current = Number(this.currentSend());
    const sends = [...new Set(proposals.map((row) => Number(row.indice_envio)))]
      .filter((index) => index !== current)
      .sort((a, b) => b - a);
    const entry = (row) => {
      const record = el("article", "", "photo-history-record");
      record.append(
        el(
          "strong",
          outcomes.find(([name]) => name === row.acao)?.[1] ||
            { troca: "Troca de escolha", reabertura: "Reabertura de P00" }[
              row.acao
            ] ||
            row.acao,
        ),
        el("small", [row.ator, row.criado_em].filter(Boolean).join(" · ")),
      );
      if (row.observacao) record.append(el("p", row.observacao));
      if (["troca", "reabertura"].includes(row.acao))
        record.append(el("small", "Revisar impacto no planejamento."));
      return record;
    };
    const previousKeys = new Set();
    for (const index of sends) {
      const items = proposals.filter(
        (row) => Number(row.indice_envio) === index,
      );
      const send = disclosure("Envio " + index, "images", "photo-history-send");
      const date = items[0]?.data_envio;
      if (date)
        send.trigger.insertBefore(el("small", date), send.trigger.lastChild);
      send.body.append(this.grid(items));
      const itemKeys = new Set(items.map(key));
      for (const id of itemKeys) previousKeys.add(id);
      for (const row of decisions.filter((row) => itemKeys.has(key(row))))
        send.body.append(entry(row));
      content.append(send.menu);
    }
    if (includeDecisions)
      for (const row of decisions.filter((row) => !previousKeys.has(key(row))))
        content.append(entry(row));
    if (!content.childElementCount)
      content.append(this.empty("Nenhum envio anterior."));
    return { content, count: sends.length };
  }
  drawDetail() {
    const content = el("section", "", "photo-angle-detail"),
      image = this.image(),
      drafts = this.drafts(),
      proposals = this.detail?.propostas || [];
    if (this.detail?.escolha?.ambiguo)
      content.append(
        el(
          "p",
          "Há mais de uma escolha legada. Confira o histórico.",
          "photo-notice ajustes",
        ),
      );
    const closed = !!image && image.etapa !== "P00";
    if (drafts.length)
      content.append(
        el("h3", closed ? "Rascunhos arquivados" : "Rascunhos"),
        this.grid(drafts, !closed),
      );
    const archived = this.rows.filter(
      (row) =>
        Number(row.imagem_id) === this.selectedImage &&
        !row.historico_id &&
        (row.arquivado_em || row.aprovado_em),
    );
    if (archived.length)
      content.append(
        el("h3", "Enquadramentos arquivados"),
        this.grid(archived),
      );
    const current = this.currentSend();
    const currentRows = proposals.filter(
      (row) => Number(row.indice_envio) === Number(current),
    );
    if (currentRows.length)
      content.append(
        el("h3", "Propostas do envio atual"),
        this.grid(currentRows),
      );
    if (!proposals.length && !drafts.length && !archived.length)
      content.append(this.empty("Nenhum ângulo registrado."));
    const tools = el("div", "", "photo-detail-tools");
    if (proposals.length || drafts.length)
      tools.append(
        tool("Comparar ângulos", "table-columns", () =>
          this.openWorkspace("compare"),
        ),
      );
    if (
      this.detail?.pode_exportar &&
      proposals.some(
        (row) =>
          row.enquadramento_id &&
          key(row) === Number(this.detail.escolha?.historico_id),
      )
    ) {
      const url = new URL(api);
      url.search = new URLSearchParams({
        action: "enquadramento_exportar",
        obra_id: this.bridge.obraId,
        imagem_id: this.selectedImage,
      });
      const link = el("a");
      link.href = url;
      hudTool(link, "file-export", "Exportar câmera escolhida");
      tools.append(link);
    }
    if (tools.childElementCount) content.append(tools);
    const pending = this.detail?.decisoes?.find(
      (d) =>
        key(d) === Number(this.detail.escolha.historico_id) &&
        Number(d.geracao) === Number(this.detail.escolha.geracao),
    );
    if (
      pending &&
      (!Number(pending.publicado_nas) || !Number(pending.publicado_vps))
    ) {
      const notice = el("p", "", "photo-notice ajustes");
      const orb = el("canvas");
      orb.dataset.thinkingOrb = "";
      orb.dataset.orbState = "working";
      orb.dataset.orbSize = "20";
      orb.setAttribute("aria-label", "Publicação em andamento");
      orb.setAttribute("aria-hidden", "true");
      notice.append(
        orb,
        el("span", "Publicação em andamento. A escolha já está registrada."),
      );
      content.append(notice);
    }
    if (this.candidate)
      content.append(
        this.decisionBar(proposals.find((row) => key(row) === this.candidate)),
      );
    if (this.canDraft()) {
      const label = el("label", "Anexar toons ao envio", "photo-toons");
      const files = el("input");
      files.type = "file";
      files.accept = "image/jpeg,image/png,image/webp";
      files.multiple = true;
      if (this.toons?.length) {
        const transfer = new DataTransfer();
        for (const file of this.toons) transfer.items.add(file);
        files.files = transfer.files;
      }
      label.append(files);
      files.onchange = () => {
        this.toons = Array.from(files.files);
        this.studio.viewport
          .querySelectorAll("[data-photo-send]")
          .forEach((button) => this.syncSend(button));
      };
      content.append(label);
      const button = action("", () => this.submit(), "photo-primary");
      button.dataset.photoSend = "";
      this.syncSend(button);
      content.append(button);
    }
    return content;
  }
  syncSend(button) {
    const count = this.selected.size + (this.toons?.length || 0);
    button.textContent = "Enviar para aprovação (" + count + ")";
    button.disabled = !count || !!this.detail?.envio_ativo;
  }
  async reload(previewId) {
    const context = this.context(),
      image = this.selectedImage;
    await this.refresh(true);
    if (context !== this.context() || image !== this.selectedImage) return;
    await this.readDetail();
    if (context !== this.context() || image !== this.selectedImage) return;
    if (previewId) {
      const saved = this.rows.find(
        (row) => Number(row.id) === Number(previewId),
      );
      if (key(saved)) this.preview = key(saved);
    }
    this.controls();
    this.renderPanel();
    this.renderWorkspace();
    this.renderDock();
  }
  async submit() {
    const ids = [...this.selected].sort((a, b) => a - b);
    const toons = this.toons || [];
    if ((!ids.length && !toons.length) || this.detail?.envio_ativo) return;
    const confirm = await FlowAlert.confirm({
      title: "Enviar ângulos para aprovação?",
      message: this.image().nome,
      confirmText: "Enviar",
    });
    if (!confirm.isConfirmed) return;
    const signature = JSON.stringify([
      this.selectedImage,
      ids,
      toons.map((file) => [file.name, file.size, file.lastModified]),
    ]);
    if (this.submission?.signature !== signature)
      this.submission = { signature, key: crypto.randomUUID() };
    const payload = {
      imagem_id: this.selectedImage,
      enquadramentos: ids,
      chave: this.submission.key,
    };
    let result;
    if (toons.length) {
      const form = new FormData();
      form.set("obra_id", this.bridge.obraId);
      form.set("dados", JSON.stringify(payload));
      for (const toon of toons) form.append("toons[]", toon, toon.name);
      const url = new URL(api);
      url.searchParams.set("action", "enquadramento_enviar_misto");
      const response = await fetch(url, {
        method: "POST",
        headers: { "X-CSRF-Token": this.bridge.csrf },
        body: form,
      });
      result = await response.json();
      if (!response.ok || !result.sucesso)
        throw new Error(result.erro || "Falha ao enviar as propostas.");
    } else
      result = await this.bridge.api("enquadramento_enviar", payload, "POST");
    this.selected.clear();
    this.toons = [];
    this.submission = null;
    await this.reload();
    FlowAlert.success({
      message: "Envio " + result.indice_envio + " em aprovação.",
    });
  }
  async remove(row) {
    const confirm = await FlowAlert.confirm({
      title: "Excluir rascunho?",
      message: row.nome,
      confirmText: "Excluir",
    });
    if (!confirm.isConfirmed) return;
    await this.bridge.api(
      "enquadramento_gravar",
      {
        operacao: "excluir",
        id: row.id,
        imagem_id: row.imagem_id,
        versao_id: row.versao_id,
        revisao: row.revisao,
      },
      "POST",
    );
    this.selected.delete(Number(row.id));
    if (row.id === this.viewed?.id) this.viewed = null;
    if (row.id === this.editing?.id) this.editing = null;
    await this.reload();
  }
  async save(choose = false) {
    if (!this.studio.active || this.saving) return;
    if (choose && (!this.origin?.suggest || !this.detail?.pode_decidir)) return;
    this.saving = true;
    try {
      await this.promptSave(choose);
    } finally {
      this.saving = false;
    }
  }
  async promptSave(choose) {
    await this.refresh();
    if (!this.studio.active) return;
    const context = this.context(),
      version = Number(this.bridge.model?.versao_id),
      image = this.selectedImage,
      editing = this.editing,
      origin = this.origin,
      base = editing || origin;
    if (!version) throw new Error("Versão GLB indisponível.");
    if (editing && !this.canEdit(editing))
      throw new Error("Este ângulo não está disponível para edição.");
    let operation = "criar";
    if (editing) operation = "editar";
    else if (choose) operation = "sugerir_e_escolher";
    else if (origin) operation = origin.suggest ? "sugerir" : "duplicar";
    const sameContext = () =>
      this.studio.active &&
      context === this.context() &&
      image === this.selectedImage &&
      version === Number(this.bridge.model?.versao_id) &&
      editing === this.editing &&
      origin === this.origin;
    const url = new URL(api);
    url.searchParams.set("action", "enquadramento_salvar");
    let attempt;
    const promptTitle = choose
      ? "Salvar e escolher o novo ângulo?"
      : editing
        ? "Editar ângulo"
        : "Nome do ângulo";
    const answer = await FlowAlert.input({
      title: promptTitle,
      inputLabel: choose || editing ? "Nome do ângulo" : undefined,
      inputPlaceholder: "Digite o nome do ângulo",
      value:
        editing?.nome ?? (origin ? `${origin.nome.slice(0, 142)} · cópia` : ""),
      required: true,
      maxlength: 150,
      validateOnInput: true,
      validate: (value) => {
        const name = value.trim();
        if (!name) return "O nome do ângulo é obrigatório.";
        if (name.length > 150) return "Informe um nome de até 150 caracteres.";
      },
      confirmText: choose
        ? "Salvar e escolher"
        : editing
          ? "Salvar alterações"
          : "Salvar",
      submitLoadingLabel: "Salvando ângulo…",
      onSubmit: async (value) => {
        const name = value.trim();
        try {
          if (!sameContext()) throw new Error("O contexto do ângulo mudou.");
          const composition = this.studio.snapshot();
          const state = JSON.stringify(composition);
          if (attempt?.name !== name || attempt?.state !== state) {
            const blob = await this.capture();
            if (
              !sameContext() ||
              state !== JSON.stringify(this.studio.snapshot())
            )
              throw new Error("A composição mudou durante a captura.");
            const payload = {
              operacao: operation,
              ...(base && { id: base.id, revisao: base.revisao }),
              nome: name,
              imagem_id: image,
              versao_id: version,
              validado: origin?.validated || false,
              chave: crypto.randomUUID(),
              composicao: composition,
            };
            const form = new FormData();
            form.set("obra_id", this.bridge.obraId);
            form.set("dados", JSON.stringify(payload));
            form.set("captura", blob, "captura.jpg");
            // A retry of this submission must reuse the same capture and operation key.
            attempt = { name, state, form };
          }
          const response = await fetch(url, {
            method: "POST",
            headers: { "X-CSRF-Token": this.bridge.csrf },
            body: attempt.form,
          });
          const result = await response.json().catch(() => null);
          if (!response.ok || !result?.sucesso)
            throw new Error(
              result?.erro || "Falha ao salvar o ângulo. Tente novamente.",
            );
          return result;
        } catch (error) {
          FlowAlert.error({
            mode: "toast",
            title: "Não foi possível salvar o ângulo",
            message:
              error instanceof TypeError
                ? "Verifique a conexão e tente novamente."
                : error.message,
          });
          return false;
        }
      },
    });
    if (!answer.isConfirmed) return;
    if (sameContext()) {
      this.viewed = this.editing = this.origin = null;
      this.studio.dirty =
        attempt.state !== JSON.stringify(this.studio.snapshot());
      this.controls();
    }
    FlowAlert.success({
      message: choose ? "Ângulo salvo e escolhido." : "Ângulo salvo.",
    });
    if (context !== this.context() || image !== this.selectedImage) return;
    try {
      await this.reload(origin?.suggest ? answer.value.id : null);
    } catch {
      FlowAlert.warning({
        mode: "toast",
        message:
          "O ângulo foi salvo. Reabra a Central de Ângulos para atualizar a lista.",
      });
    }
  }
  async restore(row, useActive = false) {
    if (this.studio.active && this.studio.dirty) {
      await this.studio.exit();
      if (this.studio.active) return false;
    }
    if (
      !useActive &&
      Number(this.bridge.model?.versao_id) !== Number(row.versao_id)
    ) {
      const prior = this.bridge.photoVersion;
      this.bridge.photoVersion = Number(row.versao_id);
      try {
        await this.bridge.loadModel(this.bridge.beginModelLoad());
        if (Number(this.bridge.model?.versao_id) !== Number(row.versao_id))
          throw new Error("Versão inválida");
      } catch {
        this.bridge.photoVersion = prior;
        throw new Error(
          "A versão original do GLB está indisponível. A captura permanece no histórico.",
        );
      }
    }
    await this.openScene(row.composicao);
    this.studio.restore(row.composicao);
    this.viewed = row;
    this.editing = this.origin = null;
    this.controls();
    return true;
  }
  async edit(row) {
    if (!this.canEdit(row) || !(await this.restore(row))) return;
    this.editing = row;
    this.closePanel();
    this.workspace.hidden = true;
    this.renderWorkspace();
    this.controls();
    this.renderDock();
  }
  async duplicate(item) {
    const row = this.camera(item);
    if (!row || !(await this.restore(row))) return;
    this.origin = row;
    this.closePanel();
    this.workspace.hidden = true;
    this.controls();
    this.renderDock();
  }
  async reuse(item, suggest = false) {
    const row = this.camera(item);
    if (!row) throw new Error("A câmera pertence a outro modelo.");
    let image = this.selectedImage;
    if (!image) {
      const options = Object.fromEntries(
        this.images
          .filter((i) => this.mine(i) && i.etapa === "P00")
          .map((i) => [i.id, i.nome]),
      );
      if (!Object.keys(options).length)
        throw new Error("Nenhuma imagem P00 está atribuída a você.");
      const answer = await FlowAlert.input({
        title: "Reaproveitar para imagem",
        inputType: "select",
        options,
        confirmText: "Continuar",
      });
      if (!answer.isConfirmed || !Number(answer.value)) return;
      image = Number(answer.value);
    }
    let active = false;
    if (
      !suggest &&
      Number(this.bridge.model?.versao_id) !== Number(row.versao_id)
    ) {
      const answer = await FlowAlert.confirm({
        title: "Revisar na versão atual?",
        message:
          "Confira a posição, a escala e o enquadramento antes de salvar.",
        confirmText: "Usar versão atual",
      });
      active = answer.isConfirmed;
    }
    if (!(await this.select(image)) || !(await this.restore(row, active)))
      return;
    this.origin = { ...row, suggest, validated: active };
    this.controls();
    this.closePanel();
    this.workspace.hidden = true;
    this.renderWorkspace();
    this.renderDock();
  }
  async openProposal(row) {
    const camera = this.camera(row);
    if (!camera && row.enquadramento_id && row.modelo_id) {
      const url = new URL(location.href);
      url.search = new URLSearchParams({
        obra_id: this.bridge.obraId,
        modelo_id: row.modelo_id,
        enquadramento_id: row.enquadramento_id,
      });
      location.assign(url);
      return;
    }
    if (!camera) {
      if (key(row)) this.openWorkspace("comments", row);
      return;
    }
    if (!(await this.restore(camera))) return;
    this.preview = key(row) || null;
    this.workspace.hidden = true;
    this.renderWorkspace();
    this.renderPanel();
    this.renderDock();
  }
  reviewLink(row) {
    const url = new URL(review);
    url.search = new URLSearchParams({
      funcao_imagem_id: this.detail?.imagem.tarefa || "",
      historico_id: row?.historico_id || "",
    });
    return url;
  }
  async decision(op, row) {
    const message = outcomes.find(([key]) => key === op)[1];
    const answer =
      op === "escolhido"
        ? await FlowAlert.confirm({
            title: message + "?",
            message: this.image().nome + " · " + title(row),
            confirmText: message,
          })
        : await FlowAlert.input({
            title: message,
            inputType: "textarea",
            placeholder: "Descreva os ajustes",
            confirmText: message,
          });
    if (!answer.isConfirmed) return;
    const note = String(answer.value ?? "").trim();
    if (op !== "escolhido" && !note) throw new Error("Descreva os ajustes.");
    const response = await fetch(new URL("atualizar_angulo.php", review), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": this.bridge.csrf,
      },
      body: JSON.stringify({
        imagem_id: this.selectedImage,
        funcao_imagem_id: this.detail.imagem.tarefa,
        historico_id: key(row),
        acao: op,
        observacao: note,
      }),
    });
    const result = await response.json();
    if (!response.ok || !result.success)
      throw new Error(result.message || "Falha ao registrar a decisão.");
    await this.reload();
    FlowAlert.success({
      message:
        op === "ajustes" ? "Ajustes solicitados." : "Escolha registrada.",
    });
  }
  async special(op, proposals) {
    const current = Number(this.detail.escolha.historico_id);
    let next = null;
    const heading = op === "troca" ? "Trocar escolha" : "Reabrir P00";
    if (op === "troca") {
      const options = Object.fromEntries(
        proposals
          .filter((row) => key(row) !== current)
          .map((row) => [key(row), title(row)]),
      );
      const answer = await FlowAlert.input({
        title: "Escolher proposta do histórico",
        inputType: "select",
        options,
        confirmText: "Continuar",
      });
      if (!answer.isConfirmed || !Number(answer.value)) return;
      next = Number(answer.value);
    }
    const note = await FlowAlert.input({
      title: heading,
      inputType: "textarea",
      placeholder: "Justificativa para a produção",
      confirmText: heading,
    });
    if (!note.isConfirmed) return;
    const observacao = String(note.value ?? "").trim();
    if (!observacao) throw new Error("Informe a justificativa.");
    const response = await fetch(new URL("trocar_angulo.php", review), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": this.bridge.csrf,
      },
      body: JSON.stringify({
        acao: op,
        imagem_id: this.selectedImage,
        funcao_imagem_id: this.detail.imagem.tarefa,
        historico_atual_id: current,
        novo_historico_id: next,
        observacao,
      }),
    });
    const result = await response.json();
    if (!response.ok || !result.success)
      throw new Error(result.message || "Falha ao alterar a escolha.");
    await this.reload();
    FlowAlert.success({
      message: op === "troca" ? "Escolha atualizada." : "P00 reaberto.",
    });
  }
  decisionBar(row) {
    const bar = el("footer", "", "photo-decision");
    if (
      this.detail?.pode_decidir &&
      row &&
      Number(row.indice_envio) === Number(this.detail.envio_ativo)
    )
      for (const [op, label] of outcomes)
        bar.append(
          action(
            label,
            () => this.decision(op, row),
            op === "escolhido"
              ? "photo-primary"
              : op === "ajustes"
                ? "photo-warning"
                : "",
          ),
        );
    return bar;
  }
  renderDock() {
    this.dock.replaceChildren();
    const group = this.group();
    this.dock.hidden =
      !this.workspace.hidden ||
      !group.length ||
      !this.detail?.envio_ativo ||
      (this.studio.active && !!(this.origin || this.editing));
    if (this.dock.hidden) return;
    const index = Math.max(
        0,
        group.findIndex((row) => key(row) === this.preview),
      ),
      row = group[index];
    if (this.gallery) {
      const gallery = el("div", "", "photo-gallery");
      for (const item of group)
        gallery.append(this.card(item, undefined, false, true));
      this.dock.append(gallery);
    }
    const nav = el("div", "", "photo-dock-bar"),
      name = el("span");
    name.append(
      el("strong", this.image()?.nome),
      el(
        "small",
        "Ângulo " +
          (index + 1) +
          " de " +
          group.length +
          " · Envio " +
          row.indice_envio,
      ),
    );
    nav.append(
      name,
      action("‹", () =>
        this.openProposal(group[(index + group.length - 1) % group.length]),
      ),
      action("›", () => this.openProposal(group[(index + 1) % group.length])),
      action(this.gallery ? "Recolher galeria" : "Abrir galeria", () => {
        this.gallery = !this.gallery;
        this.renderDock();
      }),
      action("Comentários", () => this.openWorkspace("comments", row)),
      action("Comparar", () => this.openWorkspace("compare")),
    );
    if (this.detail.pode_decidir && this.camera(row))
      nav.append(action("Nova proposta", () => this.reuse(row, true)));
    nav.append(this.decisionBar(row));
    this.dock.append(nav);
  }
  openWorkspace(mode, row) {
    this.closePanel();
    if (mode !== "central" && this.mode !== mode && !this.workspace.hidden) {
      if (this.mode === "central") this.returnToCentral = true;
      if (mode === "comments" && this.mode === "compare")
        this.previousMode = "compare";
    }
    if (mode === "central") {
      this.returnToCentral = false;
      this.previousMode = null;
    }
    this.mode = mode;
    if (row) this.preview = key(row);
    this.workspace.hidden = false;
    this.workspace.scrollTop = 0;
    this.renderWorkspace();
    this.renderDock();
    this.workspace.querySelector(".photo-workspace-head button")?.focus();
  }
  renderMasterDetail(detail) {
    if (!detail || this.workspace.hidden || this.mode !== "central") return;
    const identity = el("header", "", "photo-detail-head");
    identity.append(this.detailIdentity());
    this.detailTools(identity);
    const tabs = el("nav", "", "photo-tabs");
    tabs.setAttribute("aria-label", "Detalhes da imagem");
    let content;
    if (this.tab === "history") content = this.history(true).content;
    else if (this.tab === "info") {
      content = el("dl", "", "photo-image-info");
      const image = this.image();
      for (const [name, value] of [
        ["Etapa", image?.etapa],
        ["Última atualização", image?.atualizado],
        ["Ângulos registrados", image?.total],
      ]) {
        if (value != null)
          content.append(el("dt", name), el("dd", String(value)));
      }
      if (!content.childElementCount)
        content = this.empty("Nenhuma imagem vinculada.");
    } else content = this.drawDetail();
    for (const [tab, label] of [
      ["angles", "Ângulos"],
      ["history", "Histórico"],
      ["info", "Detalhes"],
    ]) {
      if (!this.image() && tab !== "angles") continue;
      const button = action(
        label,
        () => {
          this.tab = tab;
          this.historyOpen = tab === "history";
          this.renderMasterDetail(detail);
          detail.querySelector('[aria-pressed="true"]')?.focus();
        },
        "hud-control",
      );
      button.setAttribute("aria-pressed", String(this.tab === tab));
      tabs.append(button);
    }
    if (this.group().some((row) => key(row)))
      tabs.append(
        action(
          "Comentários",
          () => this.openWorkspace("comments"),
          "hud-control",
        ),
      );
    this.clearWorkspaceOrbs?.();
    detail.replaceChildren(identity, this.detailStatus(), tabs, content);
    this.clearWorkspaceOrbs = content.querySelector("[data-thinking-orb]")
      ? window.thinkingOrbs?.(content)
      : null;
    detail.scrollTop = 0;
  }
  splitHandle(layout) {
    const divider = el("div", "", "photo-split-handle");
    divider.tabIndex = 0;
    divider.setAttribute("role", "separator");
    divider.setAttribute("aria-label", "Redimensionar lista e detalhes");
    divider.setAttribute("aria-orientation", "vertical");
    divider.setAttribute("aria-valuemin", "40");
    divider.setAttribute("aria-valuemax", "65");
    const set = (value) => {
      this.split = Math.round(Math.min(65, Math.max(40, value)));
      layout.style.setProperty("--photo-list-width", this.split + "%");
      divider.setAttribute("aria-valuenow", String(this.split));
    };
    set(this.split);
    divider.onpointerdown = (event) =>
      divider.setPointerCapture(event.pointerId);
    divider.onpointermove = (event) => {
      if (!divider.hasPointerCapture(event.pointerId)) return;
      const rect = layout.getBoundingClientRect();
      set((100 * (event.clientX - rect.left)) / rect.width);
    };
    divider.onkeydown = (event) => {
      const step = { ArrowLeft: -2, ArrowRight: 2 }[event.key];
      if (!step) return;
      event.preventDefault();
      set(this.split + step);
    };
    return divider;
  }
  renderWorkspace() {
    this.clearComments?.();
    this.clearComments = null;
    this.clearWorkspaceOrbs?.();
    this.clearWorkspaceOrbs = null;
    if (this.workspace.hidden) return;
    const central = this.mode === "central";
    this.workspace.classList.toggle("photo-expanded", central);
    const goBack = () => {
      if (this.mode === "comments" && this.previousMode === "compare") {
        this.previousMode = null;
        this.openWorkspace("compare");
        return;
      }
      if (!central && this.returnToCentral) {
        this.openWorkspace("central");
        return;
      }
      this.workspace.hidden = true;
      this.renderWorkspace();
      this.renderDock();
      this.launch.focus();
    };
    const header = el("header", "", "photo-workspace-head");
    if (central) {
      const scroll =
        this.workspace.querySelector(".photo-image-list")?.scrollTop || 0;
      const detailScroll =
        this.workspace.querySelector(".photo-master-detail")?.scrollTop || 0;
      const identity = el("div", "", "photo-identity");
      const project = this.bridge.workSelect?.selectedOptions[0]?.textContent;
      identity.append(el("h2", "Central de Ângulos"));
      if (project) identity.append(el("small", project));
      header.append(
        tool("Voltar ao Prédio 3D", "arrow-left", goBack),
        identity,
      );
      if (this.canDraft() || !this.selectedImage)
        header.append(
          tool("Nova fotografia", "camera", () => {
            this.workspace.hidden = true;
            this.renderWorkspace();
            if (!this.studio.active) this.studio.enter();
            this.renderDock();
          }),
        );
      const layout = el("div", "", "photo-central-split");
      const detail = el("section", "", "photo-master-detail");
      const list = this.list(true);
      layout.append(list, this.splitHandle(layout), detail);
      this.workspace.replaceChildren(header, layout);
      this.renderMasterDetail(detail);
      list.querySelector(".photo-image-list").scrollTop = scroll;
      detail.scrollTop = detailScroll;
      return;
    }
    header.append(action("← Voltar", goBack), el("h2", this.image()?.nome));
    this.workspace.replaceChildren(header);
    const proposals = this.group().length ? this.group() : this.drafts();
    const current =
      proposals.find((row) => key(row) === this.preview) || proposals[0];
    if (!current) {
      this.workspace.append(
        el("p", "Nenhuma proposta disponível.", "photo-empty"),
      );
      return;
    }
    if (this.mode === "compare") this.compare(header, proposals);
    else this.comments(header, proposals, current);
  }
  compare(header, proposals) {
    const tabs = el("nav", "", "photo-tabs");
    for (const n of [2, 3, 4])
      tabs.append(
        action(
          n + " telas",
          () => {
            this.slots = n;
            this.renderWorkspace();
          },
          n === this.slots ? "photo-accent" : "",
        ),
      );
    header.append(
      tabs,
      action("Tela cheia", () =>
        document.fullscreenElement
          ? document.exitFullscreen()
          : this.workspace.requestFullscreen(),
      ),
    );
    const grid = el("div", "", "photo-compare-grid");
    grid.dataset.count = this.slots;
    this.comparison ??= [];
    for (let i = 0; i < this.slots; i++) {
      const column = el("article", "", "photo-compare-card"),
        select = el("select"),
        display = el("div", "", "photo-comparison-media");
      select.setAttribute("aria-label", "Proposta na tela " + (i + 1));
      proposals.forEach((row, n) => select.add(new Option(title(row), n)));
      select.value =
        this.comparison[i] < proposals.length
          ? this.comparison[i]
          : i % proposals.length;
      select.onchange = () => {
        this.comparison[i] = Number(select.value);
        const row = proposals[select.value],
          camera = this.camera(row)?.composicao;
        column.dataset.selected = String(
          !!key(row) && key(row) === this.candidate,
        );
        display.replaceChildren(
          this.thumb(row, "captura"),
          action("Ampliar", () => this.zoom(row)),
        );
        if (camera)
          display.append(
            el(
              "p",
              [
                camera.height.toFixed(2) + " m",
                camera.distance
                  ? camera.distance.toFixed(2) + " m de distância"
                  : "",
                camera.focal.toFixed(1) + " mm",
                Number(camera.aspect.toFixed(2)) + ":1",
                camera.solar?.time,
              ]
                .filter(Boolean)
                .join(" · "),
            ),
          );
        if (key(row)) {
          display.append(
            action("Comentários", () => this.openWorkspace("comments", row)),
          );
          if (this.detail?.pode_decidir)
            display.append(
              action(
                this.candidate === key(row)
                  ? "✓ Candidato"
                  : "Selecionar candidato",
                () => {
                  this.candidate = key(row);
                  this.renderWorkspace();
                },
              ),
            );
        }
      };
      select.onchange();
      column.append(select, display);
      grid.append(column);
    }
    const gallery = el("div", "", "photo-gallery");
    for (const [index, row] of proposals.entries())
      gallery.append(
        this.card(
          row,
          () => {
            this.comparison[0] = index;
            this.renderWorkspace();
          },
          false,
          true,
        ),
      );
    this.workspace.append(
      grid,
      gallery,
      this.decisionBar(proposals.find((row) => key(row) === this.candidate)),
    );
  }
  zoom(row) {
    const dialog = el("dialog", "", "photo-zoom");
    dialog.append(
      action("Fechar imagem", () => dialog.close()),
      this.thumb(row, "captura"),
    );
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  comments(header, proposals, row) {
    header.append(action("Comparar", () => this.openWorkspace("compare")));
    const content = el("div", "", "photo-comments-layout"),
      aside = el("aside"),
      display = el("div", "", "photo-comment-media");
    const link = el("a", "Abrir comentários no Flow Review", "btn");
    link.href = this.reviewLink(row);
    link.target = "_blank";
    link.rel = "noopener";
    aside.append(el("h3", "Comentários"));
    if (key(row)) aside.append(link);
    content.append(display, aside);
    const gallery = el("div", "", "photo-gallery");
    for (const other of proposals)
      gallery.append(
        this.card(
          other,
          () => this.openWorkspace("comments", other),
          false,
          true,
        ),
      );
    this.workspace.append(content, gallery, this.decisionBar(row));
    if (key(row))
      this.clearComments = mountPhotoComments({
        display,
        sidebar: aside,
        image: this.thumb(row, "captura"),
        row,
        base: review,
        token: this.bridge.csrf,
        action,
      });
    else {
      display.append(this.thumb(row, "captura"));
      aside.append(el("p", "Os comentários ficam disponíveis após o envio."));
    }
  }
}
