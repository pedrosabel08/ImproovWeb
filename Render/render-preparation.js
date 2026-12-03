(() => {
  const byId = (id) => document.getElementById(id);
  const panel = byId("renderPreparation"),
    groups = byId("efPreparationGroups");
  let items = [],
    busy = false;
  const selected = new Set(),
    collapsed = new Set();
  const states = {
    PRONTO: "Pronto",
    EM_PREPARACAO: "Em preparação",
    AGUARDANDO_MAX: "Aguardando seleção do MAX",
    IMPEDIMENTO: "Com impedimento",
  };
  const node = (tag, text, className) => {
    const element = document.createElement(tag);
    if (text !== undefined) element.textContent = text;
    if (className) element.className = className;
    return element;
  };
  function button(text, action) {
    const result = node("button", text, "btn-action");
    result.type = "button";
    result.addEventListener("click", action);
    return result;
  }
  async function api(
    data,
    post = false,
    endpoint = "render_ef_preparations.php",
  ) {
    const response = await fetch(
      endpoint + (post ? "" : "?" + new URLSearchParams(data)),
      {
        method: post ? "POST" : "GET",
        credentials: "same-origin",
        cache: "no-store",
        ...(post
          ? {
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: new URLSearchParams({
                ...data,
                csrf: document.querySelector(".render-ef-dialog").dataset.csrf,
              }),
            }
          : {}),
      },
    );
    const result = await response.json();
    if (!response.ok || result.status !== "sucesso")
      throw new Error(
        result.message || "Não foi possível consultar as preparações.",
      );
    return result;
  }
  function feedback(text) {
    byId("efPreparationFeedback").textContent = text;
  }
  async function refresh() {
    if (busy) return;
    busy = true;
    try {
      const data = await api({});
      const next = data.items || [];
      items.forEach((old) => {
        const current = next.find((i) => i.id === old.id);
        if (
          !current ||
          current.estado !== "PRONTO" ||
          old.plan_hash !== current.plan_hash
        )
          selected.delete(old.id);
      });
      items = next;
      byId("preparationCount").textContent = items.filter(
        (i) => i.estado !== "EM_PREPARACAO",
      ).length;
      if (!data.schema_ready)
        feedback("A preparação automática ainda não está disponível.");
      else if (
        byId("efPreparationFeedback").textContent ===
        "A preparação automática ainda não está disponível."
      )
        feedback("");
      const work = byId("efPreparationWork"),
        prior = work.value;
      work.replaceChildren(node("option", "Todas"));
      work.firstChild.value = "";
      [...new Set(items.map((i) => i.nomenclatura))].sort().forEach((name) => {
        const option = node("option", name);
        option.value = name;
        work.append(option);
      });
      work.value = prior;
      draw();
    } catch (error) {
      feedback(error.message);
    } finally {
      busy = false;
      draw();
    }
  }
  function draw() {
    const ready = items.filter((i) => i.estado === "PRONTO").length,
      preparing = items.filter((i) => i.estado === "EM_PREPARACAO").length;
    const values = {
      ready,
      preparing,
      blocked: items.length - ready - preparing,
      deliveries: new Set(items.map((i) => i.entrega_id)).size,
    };
    document
      .querySelectorAll("[data-preparation-metric]")
      .forEach((el) => (el.textContent = values[el.dataset.preparationMetric]));
    const query = byId("efPreparationSearch")
        .value.trim()
        .toLocaleLowerCase("pt-BR"),
      work = byId("efPreparationWork").value,
      state = byId("efPreparationState").value;
    const filtered = items.filter(
      (i) =>
        (!query ||
          `${i.imagem_nome} ${i.nomenclatura}`
            .toLocaleLowerCase("pt-BR")
            .includes(query)) &&
        (!work || i.nomenclatura === work) &&
        (!state || i.estado === state),
    );
    groups.replaceChildren();
    byId("efPreparationEmpty").hidden = !!filtered.length;
    const deliveries = Map.groupBy
      ? Map.groupBy(filtered, (i) => i.entrega_id)
      : filtered.reduce(
          (m, i) => m.set(i.entrega_id, [...(m.get(i.entrega_id) || []), i]),
          new Map(),
        );
    deliveries.forEach((rows, id) => {
      const card = node("details", undefined, "ef-preparation-delivery");
      card.open = !collapsed.has(id);
      card.addEventListener("toggle", () =>
        card.open ? collapsed.delete(id) : collapsed.add(id),
      );
      const summary = node("summary");
      summary.append(
        node("strong", `${rows[0].nomenclatura} — Entrega EF #${id}`),
      );
      summary.append(
        node(
          "span",
          `${rows.filter((i) => i.estado === "PRONTO").length} aguardando autorização · ${rows.filter((i) => i.estado === "EM_PREPARACAO").length} em preparação · ${rows.filter((i) => !["PRONTO", "EM_PREPARACAO"].includes(i.estado)).length} com impedimento`,
        ),
      );
      card.append(summary);
      rows.forEach((item) => {
        const row = node("div", undefined, "ef-preparation-row"),
          check = node(item.estado === "PRONTO" ? "input" : "span");
        if (item.estado === "PRONTO") {
          check.type = "checkbox";
          check.checked = selected.has(item.id);
          check.setAttribute("aria-label", `Selecionar ${item.imagem_nome}`);
          check.addEventListener("change", () => {
            check.checked ? selected.add(item.id) : selected.delete(item.id);
            draw();
          });
        }
        row.append(
          check,
          node("strong", item.imagem_nome),
          node("span", item.resolution || "—"),
        );
        const info = node("div");
        info.append(
          node("span", states[item.estado] || item.estado),
          node("small", item.mensagem),
        );
        if (item.processing_message)
          info.append(node("small", item.processing_message));
        row.append(info);
        row.append(
          button(
            item.estado === "PRONTO"
              ? "Conferir"
              : item.estado === "AGUARDANDO_MAX"
                ? "Selecionar arquivo"
                : item.solicitacao_id
                  ? "Ver detalhes"
                  : /tentativa|únic|ambígu/i.test(item.mensagem)
                    ? "Resolver"
                    : "Ver impedimento",
            () => open(item),
          ),
        );
        if (item.estado !== "EM_PREPARACAO" && !item.reprocessar)
          row.append(button("Reprocessar", () => act("reprocess", item)));
        card.append(row);
      });
      const eligible = rows.filter((i) => i.estado === "PRONTO"),
        count = eligible.filter((i) => selected.has(i.id)).length;
      if (eligible.length) {
        const footer = node("div", undefined, "ef-preparation-footer");
        const all = button(
          count && count === eligible.length
            ? "Desmarcar elegíveis"
            : "Selecionar elegíveis",
          () => {
            eligible.forEach((i) =>
              count === eligible.length
                ? selected.delete(i.id)
                : selected.add(i.id),
            );
            draw();
          },
        );
        footer.append(all, node("span", `${count} imagens selecionadas`));
        const authorize = button(`Autorizar ${count} renders`, () =>
          authorizeBatch(
            id,
            eligible.filter((i) => selected.has(i.id)),
          ),
        );
        authorize.disabled = !count || busy;
        footer.append(authorize);
        card.append(footer);
      }
      groups.append(card);
    });
  }
  async function act(action, item, extra = {}) {
    try {
      await api({ action, id: item.id, ...extra }, true);
      feedback("Solicitação registrada. Aguardando o próximo ciclo do worker.");
      await refresh();
    } catch (error) {
      feedback(error.message);
    }
  }
  async function open(item) {
    if (item.solicitacao_id) {
      window.openRenderEfPreparation?.(
        item.render_origem_id,
        item.solicitacao_id,
      );
      return;
    }
    const code = item.evidence?.blocker_code;
    let canResolve = code
      ? code === "AMBIGUIDADE_TENTATIVAS_APROVADAS"
      : /tentativa|únic|ambígu/i.test(item.mensagem);
    try {
      const data = await api({ action: "candidates", id: item.id });
      canResolve =
        canResolve &&
        data.items.some((candidate) => !candidate.tentativa_aprovada_id);
      const content = node("div"),
        title = node("p", item.imagem_nome),
        intro = node(
          "p",
          canResolve
            ? "Selecione a tentativa correspondente à versão aprovada. A data, isoladamente, não comprova a aprovação."
            : "Confira a aprovação identificada e a evidência do impedimento. Use Reprocessar para atualizar a análise após a correção da causa.",
        );
      content.append(title, node("p", item.mensagem), intro);
      if (data.latest_max)
        content.append(
          node(
            "p",
            `Último MAX válido: #${data.latest_max.id} · ${data.latest_max.nome_arquivo} · ${data.latest_max.criado_em}`,
          ),
        );
      else
        content.append(
          node("p", "Último MAX final válido não localizado no arquivo_log."),
        );
      const historyButton = button(
        "Consultar histórico (somente leitura)",
        async () => {
          historyButton.disabled = true;
          try {
            const historical = await api({
              action: "candidates",
              id: item.id,
              history: 1,
            });
            const details = node("details");
            details.open = true;
            details.append(node("summary", "Tentativas históricas — consulta"));
            historical.items.forEach((c) =>
              details.append(
                node(
                  "p",
                  `Tentativa ${c.id} · ${c.stage_name || "Revisão desconhecida"} · ${c.max || "MAX indisponível"}`,
                ),
              ),
            );
            content.append(details);
          } catch (error) {
            historyButton.disabled = false;
            feedback(error.message);
          }
        },
      );
      content.append(historyButton);
      data.items.forEach((candidate) => {
        const label = node("label", undefined, "ef-candidate"),
          radio = node("input");
        radio.type = "radio";
        radio.disabled = !canResolve;
        radio.checked = !!candidate.tentativa_aprovada_id;
        radio.name = "approved-attempt";
        radio.value = candidate.id;
        label.append(
          radio,
          node(
            "strong",
            `Tentativa ${candidate.id} · ${candidate.stage_name || "Revisão indisponível"} · execução ${candidate.numero_tentativa}`,
          ),
          node(
            "small",
            `Render ${candidate.render_id} · ${candidate.vinculado_em || "Data indisponível"} · ${candidate.resolucao || "Resolução indisponível"} · ${candidate.status}`,
          ),
          node(
            "small",
            "Nome original do envio e etapa do Flow podem diferir. Correspondência depende do conteúdo e do vínculo de upload.",
          ),
          node(
            "small",
            `Job ${candidate.deadline_job_id || "indisponível"} · Snapshot ${candidate.snapshot_id || "indisponível"} · MAX ${candidate.max || "indisponível"}`,
          ),
        );
        content.append(label);
      });
      const evidenceLabel = node(
        "label",
        "Como você identificou a versão aprovada?",
        "ef-evidence-label",
      );
      evidenceLabel.htmlFor = "efApprovalEvidence";
      const evidence = node("textarea");
      evidence.id = "efApprovalEvidence";
      evidence.rows = 3;
      evidence.placeholder =
        "Ex.: Comparei a imagem aprovada com a prévia da revisão.";
      const hint = node(
        "small",
        "Descreva a evidência da escolha. Mínimo de 20 caracteres.",
        "ef-evidence-hint",
      );
      hint.id = "efEvidenceHint";
      evidence.setAttribute("aria-describedby", hint.id);
      if (canResolve) content.append(evidenceLabel, evidence, hint);
      const result = await Swal.fire({
        title: "Identificar render aprovado",
        html: content,
        showCancelButton: true,
        confirmButtonText: canResolve ? "Confirmar tentativa" : "Fechar",
        cancelButtonText: "Cancelar",
        preConfirm: () => {
          if (!canResolve) return true;
          const chosen = content.querySelector("input:checked");
          if (!chosen) {
            Swal.showValidationMessage(
              "Selecione a tentativa correspondente à versão aprovada.",
            );
            return false;
          }
          if (evidence.value.trim().length < 20) {
            Swal.showValidationMessage(
              `Descreva a evidência com pelo menos 20 caracteres. Você informou ${evidence.value.trim().length}.`,
            );
            evidence.focus();
            return false;
          }
          return { attempt_id: chosen.value, evidence: evidence.value.trim() };
        },
      });
      if (result.isConfirmed && canResolve)
        await act("resolve", item, result.value);
    } catch (error) {
      feedback(error.message);
    }
  }
  async function authorizeBatch(id, rows) {
    const confirmation = await Swal.fire({
      title: `Autorizar ${rows.length} renders?`,
      text: `Entrega EF #${id}. Cada imagem será revalidada antes da submissão.`,
      showCancelButton: true,
      confirmButtonText: "Autorizar",
      cancelButtonText: "Voltar",
    });
    if (!confirmation.isConfirmed) return;
    busy = true;
    draw();
    let authorized = 0;
    const errors = [];
    for (const item of rows) {
      try {
        await api(
          {
            action: "confirm",
            render_id: item.render_origem_id,
            request_id: item.solicitacao_id,
            plan_hash: item.plan_hash,
          },
          true,
          "render_ef.php",
        );
        authorized++;
        selected.delete(item.id);
      } catch (error) {
        errors.push(`${item.imagem_nome}: ${error.message}`);
      }
    }
    busy = false;
    feedback(
      `${authorized} autorizados · ${errors.length} não autorizados${errors.length ? " — " + errors.join("; ") : ""}`,
    );
    await refresh();
  }
  ["efPreparationSearch", "efPreparationWork", "efPreparationState"].forEach(
    (id) =>
      byId(id).addEventListener(
        id === "efPreparationSearch" ? "input" : "change",
        draw,
      ),
  );
  window.refreshRenderPreparations = refresh;
  refresh();
  setInterval(() => {
    if (!panel.hidden) refresh();
  }, 15000);
})();
