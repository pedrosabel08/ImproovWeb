(() => {
  const byId = (id) => document.getElementById(id);
  const panel = byId("renderPreparation"),
    groups = byId("efPreparationGroups");
  let items = [],
    busy = false,
    loaded = false,
    refreshAgain = false;
  let coverage = {},
    nextBefore = null,
    coveragePages = [0];
  const selected = new Set(),
    collapsed = new Set();
  const states = {
    PENDENTE: "Aguardando análise",
    PRONTO: "Aguardando autorização",
    DESCARTADO: "Descartada",
    AGUARDANDO_SUBMISSAO: "Aguardando submissão",
    RECONCILIACAO: "Conferindo submissão",
    NAO_ANALISADA: "Sem análise registrada",
    NAO_APLICAVEL: "Não aplicável",
    DISPENSADO: "Dispensada por resolução atendida",
    RENDER_EXISTENTE: "Render equivalente existente",
    ENVIADO: "Render submetido",
    CANCELADO: "Preparação cancelada",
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
              headers: {
                "Content-Type": "application/x-www-form-urlencoded",
              },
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
    if (busy) {
      refreshAgain = true;
      return;
    }
    busy = true;
    try {
      const view = byId("efPreparationView").value;
      const pages =
        view === "coverage"
          ? await Promise.all(
              coveragePages.map((before) =>
                api({
                  action: "coverage",
                  before,
                }),
              ),
            )
          : null;
      const data = pages
        ? {
            ...pages[0],
            items: [
              ...new Map(
                pages.flatMap((p) => p.items).map((i) => [i.id, i]),
              ).values(),
            ],
            coverage: Object.assign({}, ...pages.map((p) => p.coverage)),
            next_before: pages.at(-1).next_before,
          }
        : await api({
            view,
          });
      if (view !== byId("efPreparationView").value) {
        refreshAgain = true;
        return;
      }
      loaded = true;
      failed = false;
      byId("efPreparationLoading").hidden = true;
      const worker = data.worker || {};
      const health = worker.health?.state;
      if (data.worker)
        byId("efPreparationWorker").textContent = !worker.online
          ? "Worker indisponível"
          : !worker.enabled
            ? "Preparação automática desabilitada"
            : {
                OPERACIONAL: "Automação operacional",
                EM_ANALISE: "Análise automática em andamento",
                ERRO: "Automação precisa de atenção",
                ATUALIZACAO_PENDENTE: "Automação aguardando atualização",
                SEM_ESCOPO: "Automação sem entregas configuradas",
                OUTRO_WORKER: "Análise reservada por outro worker",
                AGUARDANDO_CICLO: "Worker online · aguardando análise",
              }[health] || "Worker online · automação habilitada";
      if (data.worker)
        byId("efPreparationWorker").dataset.online = String(
          worker.online &&
            worker.enabled &&
            ["OPERACIONAL", "EM_ANALISE"].includes(health),
        );
      if (data.updated_at)
        byId("efPreparationUpdated").textContent =
          `Atualizado em ${data.updated_at}`;
      const next = data.items || [];
      coverage = data.coverage || {};
      nextBefore = data.next_before;
      byId("efPreparationMore").hidden = view !== "coverage" || !nextBefore;
      items.forEach((old) => {
        const current = next.find((i) => i.id === old.id);
        if (!current || old.plan_hash !== current.plan_hash)
          selected.delete(old.id);
      });
      items = next;
      if (!view) byId("preparationCount").textContent = items.length;
      if (view !== "coverage" && !data.lifecycle_ready)
        feedback(
          "Atualização do ciclo de vida pendente. Descarte e restauração serão liberados após a implantação.",
        );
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
      failed = true;
      byId("efPreparationLoading").hidden = true;
      byId("efPreparationWorker").textContent = "Comunicação indisponível";
      feedback(
        `${error.message} Use Atualizar para tentar novamente. Os últimos dados foram preservados.`,
      );
    } finally {
      busy = false;
      draw();
      if (refreshAgain) {
        refreshAgain = false;
        queueMicrotask(refresh);
      }
    }
  }
  const expanded = new Set();
  let lastDrawing = "",
    failed = false;
  const category = (i) =>
    i.reprocessar == 1 || i.estado === "EM_PREPARACAO"
      ? "preparing"
      : i.estado === "PRONTO"
        ? "ready"
        : ["AGUARDANDO_SUBMISSAO", "RECONCILIACAO"].includes(i.estado)
          ? "submitting"
          : "blocked";
  function draw(force = false) {
    const query = byId("efPreparationSearch")
        .value.trim()
        .toLocaleLowerCase("pt-BR"),
      work = byId("efPreparationWork").value,
      state = byId("efPreparationState").value,
      discarded = byId("efPreparationView").value === "discarded",
      allResults = ['coverage','manual_history'].includes(byId("efPreparationView").value),
      manualHistory = byId("efPreparationView").value === 'manual_history';
    panel.querySelector(".overview-metrics").hidden = discarded || allResults;
    byId("efPreparationResultStates").hidden = !allResults;
    const filtered = items.filter(
      (i) =>
        (!query ||
          `${i.imagem_nome} ${i.nomenclatura} ${i.entrega_id}`
            .toLocaleLowerCase("pt-BR")
            .includes(query)) &&
        (!work || i.nomenclatura === work) &&
        (!state || i.estado === state),
    );
    const values = {
      ready: 0,
      preparing: 0,
      blocked: 0,
      submitting: 0,
    };
    if (!discarded) filtered.forEach((i) => values[category(i)]++);
    document
      .querySelectorAll("[data-preparation-metric]")
      .forEach((el) => (el.textContent = values[el.dataset.preparationMetric]));
    byId("efPreparationEmpty").hidden = !!filtered.length || failed || !loaded;
    byId("efPreparationEmpty").querySelector("strong").textContent = discarded
      ? "Nenhuma preparação descartada"
      : items.length
        ? "Nenhuma preparação para estes filtros"
        : "Nenhuma preparação pendente";
    byId("efPreparationEmpty").querySelector("p").textContent = discarded
      ? "As preparações descartadas poderão ser consultadas e restauradas aqui."
      : "As novas entregas EF serão analisadas automaticamente pelo sistema.";
    if (allResults) {
      byId("efPreparationEmpty").querySelector("strong").textContent =
        items.length
          ? "Nenhum resultado para estes filtros"
          : manualHistory ? 'Nenhuma solicitação manual encontrada' : "Nenhuma entrega EF encontrada";
      byId("efPreparationEmpty").querySelector("p").textContent =
        "Esta consulta reúne os resultados registrados e os itens que ainda aguardam análise.";
    }
    // Polling that does not change data leaves focus, open details and scroll intact.
    const signature = JSON.stringify([filtered, [...selected], busy, coverage]);
    if (!force && signature === lastDrawing) return;
    lastDrawing = signature;
    const active = document.activeElement?.dataset.focusKey;
    groups.replaceChildren();
    const deliveries = filtered.reduce(
      (m, i) => {const key = i.preparacao_origem === 'MANUAL_ALTA' ? `manual-${i.obra_id}` : i.entrega_id; return m.set(key, [...(m.get(key) || []), i]);},
      new Map(),
    );
    deliveries.forEach((rows, id) => {
      const group = node("details", undefined, "ef-preparation-delivery");
      group.open = !collapsed.has(id);
      group.addEventListener("toggle", () =>
        group.open ? collapsed.delete(id) : collapsed.add(id),
      );
      const summary = node("summary"),
        heading = node("div");
      heading.append(
        node("strong", rows[0].nomenclatura),
        node(
          "span",
          `${rows[0].preparacao_origem === 'MANUAL_ALTA' ? 'Manual — Render em alta' : `Automática — Entrega EF #${id}`} · ${rows.length} ${allResults ? (rows.length === 1 ? "imagem exibida" : "imagens exibidas") : discarded ? (rows.length === 1 ? "descartada" : "descartadas") : rows.length === 1 ? "pendente" : "pendentes"}`,
        ),
      );
      const totals = {
        ready: 0,
        preparing: 0,
        blocked: 0,
        submitting: 0,
      };
      rows.forEach((i) => totals[category(i)]++);
      const c = coverage[id];
      const outcomeNames = {
        NAO_ANALISADA: "sem análise registrada",
        NAO_APLICAVEL: "não aplicáveis",
        DISPENSADO: "dispensadas por resolução",
        RENDER_EXISTENTE: "com render equivalente",
        ENVIADO: "submetidas",
        DESCARTADO: "descartadas",
        IMPEDIMENTO: "com impedimento",
        PRONTO: "aptas",
        EM_PREPARACAO: "em preparação",
        AGUARDANDO_MAX: "aguardando arquivo",
        AGUARDANDO_SUBMISSAO: "aguardando envio",
        RECONCILIACAO: "em reconciliação",
      };
      const distribution = node(
        "span",
        manualHistory ? 'Histórico de solicitações manuais'
        : allResults
          ? `${c?.complete ? "Análise completa" : "Análise parcial"} · ${c?.analyzed || 0}/${c?.total || rows.length} resultados registrados${c?.restricted ? " · consulta limitada às suas permissões" : ""}`
          : discarded
            ? "Histórico de decisões"
            : Object.entries(totals)
                .filter(([, v]) => v)
                .map(
                  ([k, v]) =>
                    `${v} ${
                      {
                        ready: v === 1 ? "apta" : "aptas",
                        preparing: "em preparação",
                        blocked: "com impedimento",
                        submitting: "aguardando envio",
                      }[k]
                    }`,
                )
                .join(" · "),
      );
      if (allResults) {
        distribution.className = "ef-coverage-summary";
        const singular = {
          NAO_APLICAVEL: "não aplicável",
          DISPENSADO: "dispensada por resolução",
          ENVIADO: "submetida",
          DESCARTADO: "descartada",
          PRONTO: "apta",
        };
        distribution.append(
          node(
            "small",
            Object.entries(c?.counts || {})
              .map(
                ([k, v]) =>
                  `${v} ${(v === 1 && singular[k]) || outcomeNames[k] || states[k] || k}`,
              )
              .join(" · "),
          ),
        );
      }
      summary.append(heading, distribution);
      group.append(summary);
      rows.forEach((item) => {
        const row = node(
            "article",
            undefined,
            `ef-preparation-row ef-tone-${discarded || allResults ? "muted" : category(item)}`,
          ),
          check = node("input"),
          identity = node("div", undefined, "ef-preparation-identity"),
          info = node("div", undefined, "ef-preparation-info"),
          actions = node("div", undefined, "ef-preparation-actions");
        check.type = "checkbox";
        check.checked = selected.has(item.id);
        check.disabled =
          allResults ||
          busy ||
          !(
            item.can_restore ||
            item.can_discard ||
            item.can_reprocess ||
            item.estado === "PRONTO"
          );
        check.setAttribute("aria-label", `Selecionar ${item.imagem_nome}`);
        check.dataset.focusKey = `select-${item.id}`;
        check.addEventListener("change", () => {
          check.checked ? selected.add(item.id) : selected.delete(item.id);
          draw();
        });
        identity.append(node("strong", item.imagem_nome));
        identity.append(node('small', `Etapa atual: ${item.etapa_atual || '—'} · Origem: ${item.evidence?.revision || 'a conferir'} · Tentativa: ${item.evidence?.tentativa_id || 'a conferir'}`));
        if (item.preparacao_origem === 'MANUAL_ALTA') identity.append(node('small', `Solicitada em ${item.criado_em || '—'} por #${item.criado_por || '—'} · Etapa na solicitação: ${item.etapa_solicitada_nome || '—'}`));
        const resolution =
          item.resolution || item.evidence?.required_resolution?.join(" × ");
        if (resolution)
          identity.append(node("small", `Resolução prevista: ${resolution}`));
        info.append(
          node(
            "span",
            item.reprocessar == 1
              ? "Nova análise solicitada"
              : states[item.estado] || item.estado,
            "ef-state",
          ),
        );
        const c = item.communication;
        if (
          ["IMPEDIMENTO", "AGUARDANDO_MAX", "DESCARTADO"].includes(
            item.estado,
          ) &&
          c
        ) {
          info.append(
            node("strong", c.title, "ef-blocker-title"),
            node("p", c.description),
          );
          if (item.estado !== "DESCARTADO")
            info.append(node("small", c.guidance));
        } else if (item.operational_message)
          info.append(node("p", item.operational_message));
        if (item.processing_message)
          info.append(node("small", item.processing_message, "ef-processing"));
        if (item.can_restore)
          actions.append(
            button("Restaurar preparação", () => operate("restore", [item])),
          );
        if (manualHistory && item.solicitacao_id && item.render_origem_id)
          actions.append(button('Ver solicitação', () => window.openRenderEfPreparation(item.render_origem_id, item.solicitacao_id)));
        if (
          item.solicitacao_id &&
          item.request_status !== "CANCELADO" &&
          !discarded &&
          !allResults
        )
          actions.append(
            button(
              item.estado === "PRONTO"
                ? "Conferir e autorizar"
                : item.estado === "AGUARDANDO_MAX"
                  ? "Selecionar arquivo"
                  : "Acompanhar",
              () => open(item),
            ),
          );
        if (
          !discarded &&
          !allResults &&
          c?.action === "resolve" &&
          !item.reprocessar
        )
          actions.append(
            button("Selecionar render de origem", () => open(item)),
          );
        if (!discarded && c?.action === "recover" && item.can_reprocess)
          actions.append(
            button("Tentar recuperar configurações", () =>
              operate("recover", [item]),
            ),
          );
        else if (item.can_reprocess)
          actions.append(
            button("Reprocessar", () => operate("reprocess", [item])),
          );
        if (item.can_discard)
          actions.append(
            button("Descartar preparação", () => operate("discard", [item])),
          );
        actions.querySelectorAll("button").forEach((b, n) => {
          b.disabled = busy;
          b.dataset.focusKey = `action-${item.id}-${n}`;
        });
        const details = node("details", undefined, "ef-preparation-technical");
        details.open = expanded.has(item.id);
        details.addEventListener("toggle", () =>
          details.open ? expanded.add(item.id) : expanded.delete(item.id),
        );
        details.append(node("summary", "Detalhes técnicos"));
        const dl = node("dl");
        Object.entries(
          c?.details || {
            "Motivo técnico original": item.mensagem,
          },
        ).forEach(([k, v]) => dl.append(node("dt", k), node("dd", String(v))));
        details.append(dl);
        if (item.audit?.length) {
          const history = node("ul");
          item.audit.forEach((e) =>
            history.append(
              node(
                "li",
                `${e.at || "Data não registrada"} · ${
                  {
                    discard: "Descartada",
                    restore: "Restaurada",
                    reprocess: "Nova análise",
                    recover: "Recuperação solicitada",
                    analysis: "Análise automática",
                    invalidate: "Preparação invalidada",
                    submitted: "Render submetido",
                  }[e.action] || "Revisão manual"
                } · ${e.actor ? `Colaborador #${e.actor}` : `Worker ${e.technical_author || "não registrado"}`}${e.decision ? ` · ${states[e.decision] || e.decision}` : ""}${e.reason ? ` · ${e.reason}` : ""}`,
              ),
            ),
          );
          details.append(history);
        }
        info.append(details);
        row.append(check, identity, info, actions);
        group.append(row);
      });
      const chosen = rows.filter((i) => selected.has(i.id)),
        footer = node("div", undefined, "ef-preparation-footer");
      const selectable = allResults
        ? []
        : rows.filter(
            (i) =>
              i.can_restore ||
              i.can_discard ||
              i.can_reprocess ||
              i.estado === "PRONTO",
          );
      if (selectable.length) {
        footer.append(
          button(
            chosen.length === selectable.length
              ? "Desmarcar imagens"
              : "Selecionar imagens",
            () => {
              selectable.forEach((i) =>
                chosen.length === selectable.length
                  ? selected.delete(i.id)
                  : selected.add(i.id),
              );
              draw();
            },
          ),
          node(
            "span",
            `${chosen.length} ${chosen.length === 1 ? "selecionada" : "selecionadas"}`,
          ),
        );
        const collective = (label, action, list) => {
          if (!list.length) return;
          const b = button(`${label} (${list.length})`, action);
          b.disabled = busy;
          footer.append(b);
        };
        const ready = chosen.filter(
          (i) => i.estado === "PRONTO" && !i.reprocessar,
        );
        collective("Autorizar envio", () => authorizeBatch(id, ready), ready);
        ["reprocess", "discard", "restore"].forEach((a) => {
          const list = chosen.filter((i) => i[`can_${a}`]);
          collective(
            {
              reprocess: "Reprocessar",
              discard: "Descartar",
              restore: "Restaurar",
            }[a],
            () => operate(a, list),
            list,
          );
        });
        group.append(footer);
      }
      groups.append(group);
    });
    if (active)
      [...groups.querySelectorAll("[data-focus-key]")]
        .find((el) => el.dataset.focusKey === active)
        ?.focus({
          preventScroll: true,
        });
  }
  async function operate(action, rows) {
    if (busy || !rows.length) return;
    const singular = rows.length === 1;
    const confirmation = await Swal.fire({
      title:
        action === "discard"
          ? singular
            ? "Descartar preparação?"
            : `Descartar ${rows.length} preparações?`
          : action === "restore"
            ? "Restaurar preparação?"
            : action === "recover"
              ? "Tentar recuperar configurações?"
              : `Reprocessar ${rows.length} ${singular ? "imagem" : "imagens"}?`,
      text:
        action === "discard"
          ? `${singular ? "Esta imagem será removida" : "Estas imagens serão removidas"} da fila de preparação. Os arquivos existentes e o contexto produtivo serão preservados.`
          : "O worker fará uma nova análise da elegibilidade atual. Nenhum envio será autorizado por esta ação.",
      showCancelButton: true,
      confirmButtonText: {
        discard: "Descartar preparação",
        restore: "Restaurar preparação",
        reprocess: "Reprocessar",
        recover: "Tentar recuperar",
      }[action],
      cancelButtonText: "Cancelar",
    });
    if (!confirmation.isConfirmed) return;
    busy = true;
    draw();
    const results = [];
    for (const item of rows) {
      try {
        await api(
          {
            action,
            id: item.id,
          },
          true,
        );
        results.push({
          image: item.imagem_nome,
          success: true,
        });
        selected.delete(item.id);
      } catch (error) {
        results.push({
          image: item.imagem_nome,
          success: false,
          message: error.message,
        });
      }
    }
    busy = false;
    feedback(
      results
        .map(
          (r) =>
            `${r.image}: ${
              r.success
                ? {
                    discard: "preparação descartada",
                    restore: "restauração solicitada",
                    recover: "recuperação solicitada",
                    reprocess: "nova análise solicitada",
                  }[action]
                : r.message
            }`,
        )
        .join("\n"),
    );
    await refresh();
  }
  async function act(action, item, extra = {}) {
    if (busy) return;
    busy = true;
    draw();
    try {
      await api(
        {
          action,
          id: item.id,
          ...extra,
        },
        true,
      );
      feedback("Solicitação registrada. Aguardando nova análise.");
    } catch (error) {
      feedback(error.message);
    } finally {
      busy = false;
      await refresh();
    }
  }
  async function open(item) {
    if (item.solicitacao_id && item.request_status !== "CANCELADO") {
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
      const data = await api({
        action: "candidates",
        id: item.id,
      });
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
          return {
            attempt_id: chosen.value,
            evidence: evidence.value.trim(),
          };
        },
      });
      if (result.isConfirmed && canResolve)
        await act("resolve", item, result.value);
    } catch (error) {
      feedback(error.message);
    }
  }
  async function authorizeBatch(id, rows) {
    if (busy || !rows.length) return;
    const confirmation = await Swal.fire({
      title: `Autorizar ${rows.length} ${rows.length === 1 ? "render" : "renders"}?`,
      text: `${rows[0]?.preparacao_origem === 'MANUAL_ALTA' ? 'Manual — Render em alta' : `Entrega EF #${id}`}. Cada imagem será revalidada antes da submissão.`,
      showCancelButton: true,
      confirmButtonText: "Autorizar",
      cancelButtonText: "Voltar",
    });
    if (!confirmation.isConfirmed) return;
    busy = true;
    draw();
    let authorized = 0;
    const errors = [];
    const successes = [];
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
        successes.push(`${item.imagem_nome}: envio autorizado`);
        selected.delete(item.id);
      } catch (error) {
        errors.push(`${item.imagem_nome}: ${error.message}`);
      }
    }
    busy = false;
    feedback(
      `${authorized} autorizados · ${errors.length} não autorizados\n${[...successes, ...errors].join("\n")}`,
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
  byId("efPreparationView").addEventListener("change", () => {
    selected.clear();
    coveragePages = [0];
    items = [];
    coverage = {};
    loaded = false;
    byId("efPreparationLoading").hidden = false;
    byId("efPreparationEmpty").hidden = true;
    groups.replaceChildren();
    byId("efPreparationState").value = "";
    refresh();
  });
  byId("efPreparationMore").addEventListener("click", () => {
    if (!busy && nextBefore) {
      coveragePages.push(nextBefore);
      refresh();
    }
  });
  byId("efPreparationRefresh").addEventListener("click", refresh);
  window.refreshRenderPreparations = refresh;
  refresh();
  setInterval(() => {
    if (!panel.hidden) refresh();
  }, 15000);
})();
