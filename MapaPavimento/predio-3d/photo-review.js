import * as THREE from "three";

export function renderPhoto({ studio, renderer, scene, helpers, credits }) {
  const aspect = studio.aspect;
  const w = aspect >= 1 ? 2048 : Math.round(2048 * aspect),
    h = aspect >= 1 ? Math.round(2048 / aspect) : 2048;
  const camera = studio.camera.clone();
  studio.projectCamera(camera, aspect);
  const size = renderer.getSize(new THREE.Vector2()),
    ratio = renderer.getPixelRatio();
  const target = renderer.getRenderTarget();
  const list = helpers.filter(Boolean).map((o) => [o, o.visible]);
  const copy = document.createElement("canvas");
  copy.width = w;
  copy.height = h;
  const ctx = copy.getContext("2d");
  try {
    list.forEach(([o]) => {
      o.visible = false;
    });
    renderer.setRenderTarget(null);
    renderer.setPixelRatio(1);
    renderer.setSize(w, h, false);
    renderer.render(scene, camera);
    ctx.drawImage(renderer.domElement, 0, 0, w, h);
    // The viewport can have a transparent CSS background in navigation lighting.
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillStyle =
      getComputedStyle(studio.viewport).getPropertyValue("--spatial-bg") ||
      "#171a1c";
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = "source-over";
    if (credits.length) {
      const text = credits.join(" · ");
      ctx.font = "12px sans-serif";
      const width = ctx.measureText(text).width + 12;
      ctx.fillStyle = "#182026c9";
      ctx.fillRect(0, h - 22, width, 22);
      ctx.fillStyle = "white";
      ctx.fillText(text, 6, h - 7, Math.max(1, w - 12));
    }
  } finally {
    list.forEach(([o, visible]) => {
      o.visible = visible;
    });
    renderer.setRenderTarget(target);
    renderer.setPixelRatio(ratio);
    renderer.setSize(size.x, size.y, false);
    renderer.render(scene, studio.camera);
  }
  return new Promise((resolve, reject) =>
    copy.toBlob(
      (blob) => {
        copy.width = copy.height = 1;
        if (blob) resolve(blob);
        else reject(new Error("A captura não foi gerada. Tente novamente."));
      },
      "image/jpeg",
      0.92,
    ),
  );
}
