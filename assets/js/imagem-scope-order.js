(function (root) {
  "use strict";
  const collator = new Intl.Collator("pt-BR", { sensitivity: "base" });
  function nameOf(image) {
    return String(image.imagem_nome ?? image.versoes?.[0]?.imagem_nome ?? "");
  }
  function compareScopeImages(a, b) {
    const an = nameOf(a),
      bn = nameOf(b);
    const am = an.trim().match(/^(\d+)\./),
      bm = bn.trim().match(/^(\d+)\./);
    if (!!am !== !!bm) return am ? -1 : 1;
    if (am && bm) {
      const av = BigInt(am[1]),
        bv = BigInt(bm[1]);
      if (av !== bv) return av < bv ? -1 : 1;
    }
    const names = collator.compare(an, bn);
    return (
      names ||
      Number(a.imagem_id ?? a.id ?? 0) - Number(b.imagem_id ?? b.id ?? 0)
    );
  }
  if (typeof module !== "undefined" && module.exports)
    module.exports = { compareScopeImages };
  else root.compareScopeImages = compareScopeImages;
})(typeof globalThis !== "undefined" ? globalThis : this);
