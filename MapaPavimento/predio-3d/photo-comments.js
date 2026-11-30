function node(tag, text = "", className = "") {
  return Object.assign(document.createElement(tag), {
    textContent: text,
    className,
  });
}

export function mountPhotoComments({
  display,
  sidebar,
  image,
  row,
  base,
  token,
  action,
}) {
  let active = true;
  let mode = "ponto";
  let markup = null;
  let drawing = false;
  let comments = [];
  let show = true;
  const abort = new AbortController();
  const frame = node("div", "", "photo-annotation-frame");
  const canvas = node("canvas", "", "photo-annotation");
  canvas.setAttribute("aria-label", "Marcação sobre a captura");
  const ctx = canvas.getContext("2d");
  const tools = node("nav", "", "photo-annotation-tools");
  tools.setAttribute("aria-label", "Ferramentas de marcação");
  const color = node("input");
  color.type = "color";
  color.value = "#d83c35";
  color.setAttribute("aria-label", "Cor da marcação");
  const modes = [
    ["ponto", "Ponto"],
    ["rect", "Retângulo"],
    ["circle", "Círculo"],
    ["freehand", "Desenho livre"],
  ];
  const toolButtons = [];
  for (const [id, label] of modes) {
    const button = action(label, () => {
      mode = id;
      for (const [value, el] of toolButtons)
        el.setAttribute("aria-pressed", String(value === mode));
    });
    button.setAttribute("aria-pressed", String(mode === id));
    toolButtons.push([id, button]);
    tools.append(button);
  }
  const visibility = action("Ocultar marcações", () => {
    show = !show;
    visibility.textContent = show ? "Ocultar marcações" : "Mostrar marcações";
    paint();
  });
  const undo = action("Limpar marcação", () => {
    markup = null;
    paint();
  });
  tools.append(color, undo, visibility);
  if (image.tagName === "IMG") {
    frame.append(image, canvas);
    display.append(tools, frame);
  } else display.append(image);
  const list = node("div", "", "photo-thread");
  const status = node("p");
  status.setAttribute("role", "status");
  const form = node("form", "", "photo-comment-form");
  const text = node("textarea");
  text.name = "texto";
  text.rows = 3;
  text.maxLength = 5000;
  text.placeholder = "Adicionar comentário…";
  text.setAttribute("aria-label", "Adicionar comentário");
  const file = node("input");
  file.type = "file";
  file.name = "imagem";
  file.accept = "image/jpeg,image/png,image/webp";
  file.setAttribute("aria-label", "Anexar imagem");
  const submit = node("button", "Comentar", "photo-accent");
  submit.type = "submit";
  form.append(text, file, submit);
  sidebar.append(status, list, form);

  function shape(annotation) {
    if (annotation.x == null || annotation.y == null) return;
    const x = (Number(annotation.x) * canvas.width) / 100,
      y = (Number(annotation.y) * canvas.height) / 100;
    const dx = (Number(annotation.x2 ?? annotation.x) * canvas.width) / 100 - x,
      dy = (Number(annotation.y2 ?? annotation.y) * canvas.height) / 100 - y;
    ctx.strokeStyle = ctx.fillStyle = /^#[a-f\d]{6}$/i.test(annotation.cor)
      ? annotation.cor
      : "#d83c35";
    ctx.lineWidth = 2 * devicePixelRatio;
    ctx.beginPath();
    if (annotation.tipo === "freehand" && annotation.path_data) {
      let points;
      try {
        points = Array.isArray(annotation.path_data)
          ? annotation.path_data
          : JSON.parse(annotation.path_data);
      } catch {
        points = [];
      }
      if (!Array.isArray(points)) return;
      points.slice(0, 600).forEach((point, i) => {
        const a = Number(point?.x),
          b = Number(point?.y);
        if (!Number.isFinite(a) || !Number.isFinite(b)) return;
        ctx[i ? "lineTo" : "moveTo"](
          (a * canvas.width) / 100,
          (b * canvas.height) / 100,
        );
      });
      ctx.stroke();
    } else if (annotation.tipo === "rect") {
      ctx.strokeRect(x, y, dx, dy);
    } else if (annotation.tipo === "circle") {
      ctx.ellipse(
        x + dx / 2,
        y + dy / 2,
        Math.abs(dx / 2),
        Math.abs(dy / 2),
        0,
        0,
        2 * Math.PI,
      );
      ctx.stroke();
    }
    const number = Number(annotation.numero_comentario);
    const size = (number ? 10 : 5) * devicePixelRatio;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, 2 * Math.PI);
    ctx.fill();
    if (number) {
      ctx.fillStyle = "white";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "600 " + 10 * devicePixelRatio + "px sans-serif";
      ctx.fillText(number, x, y);
    }
  }
  function paint() {
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!show) return;
    comments.forEach(shape);
    if (markup) shape(markup);
  }
  const resize = new ResizeObserver(() => {
    const { width, height } = frame.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(width * devicePixelRatio));
    canvas.height = Math.max(1, Math.round(height * devicePixelRatio));
    paint();
  });
  if (frame.isConnected || image.tagName === "IMG") resize.observe(frame);
  function position(event) {
    const box = canvas.getBoundingClientRect();
    const clamp = (n) => Math.max(0, Math.min(100, n));
    return [
      clamp(((event.clientX - box.left) / box.width) * 100),
      clamp(((event.clientY - box.top) / box.height) * 100),
    ].map((n) => Number(n.toFixed(3)));
  }
  canvas.onpointerdown = (event) => {
    if (event.button !== 0 || !show) return;
    const [x, y] = position(event);
    markup = {
      tipo: mode,
      x,
      y,
      x2: x,
      y2: y,
      cor: color.value,
      path_data: mode === "freehand" ? [{ x, y }] : "",
    };
    drawing = mode !== "ponto";
    if (drawing) canvas.setPointerCapture(event.pointerId);
    paint();
  };
  canvas.onpointermove = (event) => {
    if (!drawing || !markup) return;
    const [x, y] = position(event);
    markup.x2 = x;
    markup.y2 = y;
    if (markup.tipo === "freehand" && markup.path_data.length < 600)
      markup.path_data.push({ x, y });
    paint();
  };
  canvas.onpointerup = canvas.onpointercancel = () => {
    drawing = false;
    paint();
  };

  const request = async (path, options = {}) => {
    const response = await fetch(new URL(path, base), {
      ...options,
      signal: abort.signal,
    });
    const data = await response.json();
    if (!response.ok || data.erro)
      throw new Error(data.erro || "Não foi possível carregar os comentários.");
    return data;
  };
  const attachment = (value) => {
    if (!value) return null;
    const url = new URL(
      value.replace(/^(\.\.\/)+/, ""),
      "https://improov.com.br/flow/ImproovWeb/",
    );
    if (url.protocol !== "https:") return null;
    const link = node("a", "Ver anexo");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener";
    return link;
  };
  async function load() {
    status.textContent = "Buscando comentários…";
    const result = await request(
      "buscar_comentarios.php?id=" + encodeURIComponent(row.historico_id),
    );
    if (!active) return;
    comments = result;
    status.textContent = comments.length + " comentário(s)";
    list.replaceChildren();
    for (const comment of comments) {
      const entry = node("article", "", "photo-history");
      entry.append(
        node(
          "strong",
          [comment.numero_comentario, comment.nome_responsavel]
            .filter(Boolean)
            .join(" · "),
        ),
        node("p", comment.texto),
      );
      const link = attachment(comment.imagem);
      if (link) entry.append(link);
      for (const reply of comment.respostas || []) {
        const replyLine = node("blockquote");
        replyLine.append(
          node("strong", reply.nome_responsavel),
          node("p", reply.texto),
        );
        const url = attachment(reply.imagem);
        if (url) replyLine.append(url);
        entry.append(replyLine);
      }
      entry.append(
        action("Responder", async () => {
          const answer = await FlowAlert.input({
            title: "Responder comentário",
            inputType: "textarea",
            confirmText: "Responder",
          });
          const note = String(answer.value ?? "").trim();
          if (!answer.isConfirmed || !note) return;
          await request("responder_comentario.php", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-CSRF-Token": token,
            },
            body: JSON.stringify({
              comentario_id: Number(comment.id),
              texto: note,
            }),
          });
          await load();
        }),
      );
      list.append(entry);
    }
    paint();
  }
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (!text.value.trim() && !file.files.length && !markup) return;
    submit.disabled = true;
    try {
      const body = new FormData(form);
      body.set("ap_imagem_id", row.historico_id);
      for (const [key, value] of Object.entries(markup || {}))
        body.set(key, Array.isArray(value) ? JSON.stringify(value) : value);
      await request("salvar_comentario.php", {
        method: "POST",
        headers: { "X-CSRF-Token": token },
        body,
      });
      form.reset();
      markup = null;
      await load();
    } catch (error) {
      if (active) status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  load().catch((error) => {
    if (active) status.textContent = error.message;
  });
  return () => {
    active = false;
    abort.abort();
    resize.disconnect();
  };
}
