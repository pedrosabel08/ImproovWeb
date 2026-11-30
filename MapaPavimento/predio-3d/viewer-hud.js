export function hudIcon(name) {
  const icon = document.createElement("i");
  icon.className = `fa-solid fa-${name}`;
  icon.setAttribute("aria-hidden", "true");
  return icon;
}

export function hudTool(control, icon, label, hint = label) {
  control.classList.add("hud-control", "hud-icon-button");
  control.replaceChildren(hudIcon(icon));
  control.setAttribute("aria-label", label);
  control.removeAttribute("title");
  control.dataset.hudTip = hint;
}

export function setupHudTooltips(workspace) {
  const tip = document.createElement("div");
  tip.className = "hud-tooltip";
  tip.setAttribute("aria-hidden", "true");
  tip.hidden = true;
  document.body.append(tip);

  let anchor, timer;
  const hide = () => {
    clearTimeout(timer);
    anchor = null;
    tip.hidden = true;
  };
  const show = (event, delay) => {
    const target = event.target.closest("[data-hud-tip]");
    if (!target || target === anchor || !target.dataset.hudTip) return;
    hide();
    anchor = target;
    timer = setTimeout(() => {
      if (!anchor.getClientRects().length || anchor.closest("[inert]")) return;
      tip.textContent = anchor.dataset.hudTip;
      tip.hidden = false;
      const rect = anchor.getBoundingClientRect();
      const { width, height } = tip.getBoundingClientRect();
      const margin = 8;
      const x = rect.left + (rect.width - width) / 2;
      tip.style.left = `${Math.max(margin, Math.min(x, document.documentElement.clientWidth - width - margin))}px`;
      const below = rect.bottom + margin;
      const above = rect.top - height - margin;
      tip.style.top = `${below + height <= document.documentElement.clientHeight - margin ? below : Math.max(margin, above)}px`;
    }, delay);
  };
  const leave = (event) => {
    if (anchor?.contains(event.target) && !anchor.contains(event.relatedTarget))
      hide();
  };
  workspace.addEventListener("pointerover", (event) => {
    if (event.pointerType !== "touch") show(event, 450);
  });
  workspace.addEventListener("pointerout", leave);
  workspace.addEventListener("focusin", (event) => {
    if (event.target.matches(":focus-visible")) show(event, 120);
  });
  workspace.addEventListener("focusout", leave);
  workspace.addEventListener("pointerdown", hide);
  workspace.addEventListener("input", hide);
  window.addEventListener(
    "keydown",
    (event) => {
      if (["Escape", "KeyF", "KeyH"].includes(event.code)) hide();
    },
    true,
  );
  window.addEventListener("resize", hide);
  window.addEventListener("scroll", hide, true);
}
