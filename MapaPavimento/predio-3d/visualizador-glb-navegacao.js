import { createViewerGlass } from "./viewer-glass.js?v=20261030-hdri";
import { setupExploration } from "./exploration-mode.js?v=20261125-hud";
import { PhotoStudio } from "./photo-studio.js?v=20261125-hud";
import { PhotoLibrary } from "./photo-library.js?v=20261125-central";
import { hudTool, setupHudTooltips } from "./viewer-hud.js?v=20261125-hud";
import { renderPhoto } from "./photo-review.js?v=20261125-angle-flow";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { createModelLoader } from "./model-loader.js";
import { hideExcludedObjects } from "./model-scene.js?v=20261030";
import { EmpreendimentoMapBridge } from "./empreendimento-map-bridge.js?v=20261125-hud";
import { NorthIndicator } from "./north-indicator.js?v=20261113-explore";
import { SolarLighting } from "./solar-lighting.js?v=20261124-photo";
import { solarOpaqueMaterial } from "./solar-ray-tracer.js?v=20261016-alpha-glass";
import { ModelMeasurement } from "./model-measurement.js?v=20261124-hud";
import { visibleSurface } from "./measurement-geometry.js";
import { floorOrbitPose } from "./floor-navigation.js";
import {
  FloorVisibility,
  visibleModelBounds,
} from "./floor-visibility.js?v=20261016-shadow-visibility-2";
import { setupEnvironment } from "./viewer-environment.js?v=20261119-global-hemisphere";
import { ENVIRONMENT_SETTINGS } from "./environment-config.mjs?v=20261119-global-hemisphere";
import { GeoEnvironment } from "./geo/geo-environment.js?v=20261119-entorno";
import {
  buildIndex,
  modelGroundSelection,
} from "./geo/model-alignment.js?v=20261110-cache-v1";
import { fitSolarShadow } from "./solar-shadow.js";

const params = new URLSearchParams(location.search);

const themeStyle = getComputedStyle(document.documentElement);
const highlightPalette = {
  selected: new THREE.Color(
    themeStyle.getPropertyValue("--spatial-accent").trim() || "#74a9e8",
  ),
  hover: new THREE.Color(
    themeStyle.getPropertyValue("--spatial-highlight-hover").trim() ||
      "#a8c7e8",
  ),
};

(document.getElementById("flowSpatialWorkspace") || document.body).innerHTML = `
<style>
  :root{font-family:var(--spatial-font);color:var(--spatial-text);background:var(--spatial-bg);color-scheme:dark;--muted:var(--spatial-text-muted);--line:var(--spatial-border);--panel:var(--spatial-panel);--accent:var(--spatial-accent);--blue:#94bfff}
  *{box-sizing:border-box}body{margin:0;min-height:100vh}button,input{font:inherit}.app{height:100vh;min-height:560px;display:grid;grid-template-rows:62px 1fr}.top{display:flex;align-items:center;gap:14px;padding:0 18px;border-bottom:1px solid var(--line);background:#14171d}.brand{display:flex;align-items:center;gap:10px;min-width:195px}.brand strong{font-size:13px}.brand small{display:block;color:var(--muted);font-size:10px;margin-top:2px}.load{display:flex;gap:7px;align-items:center;flex:1;min-width:0}.load input{max-width:440px;flex:1;min-width:100px;background:#0f1217;border:1px solid var(--line);border-radius:7px;color:#dfe7f1;padding:9px 10px;font-size:12px}.status{font-size:10px;color:var(--muted);white-space:nowrap}.layout{display:grid;grid-template-columns:290px minmax(350px,1fr) 290px;min-height:0}.side{background:var(--panel);min-height:0;overflow:auto}.left{border-right:1px solid var(--line)}.right{border-left:1px solid var(--line)}.head{height:48px;padding:0 14px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--panel);z-index:2}.head h2{margin:0;color:#aeb8c6;font-size:10px;text-transform:uppercase;letter-spacing:.09em}.count{font:10px ui-monospace,monospace;color:var(--muted)}.tree{padding:10px 8px 24px}.row{display:flex;align-items:center;gap:7px;min-height:32px;padding:5px 8px;border-radius:5px;font-size:12px;white-space:nowrap;overflow:hidden;color:#cbd3df;cursor:pointer}.row:hover{background:#222832}.row.selected{background:#283e38;color:#b8f1d4}.row.floor{font-weight:700;color:#dfe7ef}.row.floor.active{background:#233b34;color:var(--accent);cursor:default}.row.env{padding-left:25px}.row.back{color:var(--accent);border-bottom:1px solid var(--line);border-radius:0;margin-bottom:7px}.twisty{width:12px;color:#7d8b9a;font-size:10px;text-align:center}.ico{width:14px;color:var(--blue);text-align:center}.label{overflow:hidden;text-overflow:ellipsis}.viewport{position:relative;min-width:0;min-height:0;overflow:hidden;background:radial-gradient(ellipse at 50% 42%,#252d38 0%,#171b22 53%,#111419 100%)}canvas.gl{display:block;width:100%;height:100%}.viewtools{position:absolute;top:12px;right:12px;display:flex;gap:6px}.hint{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);white-space:nowrap}.drop{position:absolute;inset:10px;border:1px dashed var(--accent);border-radius:10px;background:#183126aa;display:none;place-items:center;color:#d1ffe7;pointer-events:none}.viewport.drag .drop{display:grid}.summary{padding:12px;border-bottom:1px solid var(--line)}.stats{display:grid;grid-template-columns:1fr 1fr;gap:7px}.stat{background:#1e242c;border:1px solid #2b333e;border-radius:6px;padding:8px}.stat strong{display:block;font:600 16px ui-monospace,monospace}.stat small{display:block;color:var(--muted);font-size:9px;margin-top:3px}.details{padding:13px}.placeholder{font-size:11px;color:var(--muted);line-height:1.6}.detail-title{font-size:14px;font-weight:650;overflow-wrap:anywhere}.detail-type{font:10px ui-monospace,monospace;color:var(--accent);margin:5px 0 14px}.yaml{padding:11px;background:#11151a;border:1px solid #29303b;border-radius:6px;font:11px/1.8 ui-monospace,monospace;white-space:pre-wrap;color:#dce4ed}.section{font-size:9px;text-transform:uppercase;letter-spacing:.1em;color:#8390a0;margin:16px 0 6px}.kv{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #262d36;padding:7px 0;font-size:10px}.kv span:first-child{color:#96a1af}.kv span:last-child{text-align:right;color:#dce4ed;font-family:ui-monospace,monospace;overflow-wrap:anywhere}.empty-tree{padding:12px;color:var(--muted);font-size:11px;line-height:1.6}
  .floor-switcher{position:absolute;top:12px;left:50%;transform:translateX(-50%);display:flex;gap:4px;padding:4px;border:1px solid #3a4350;border-radius:9px;background:#141a22ed;z-index:3;max-width:calc(100% - 24px);overflow:auto}.floor-switcher button{border:1px solid transparent;background:transparent;color:#a9b6c6;border-radius:5px;padding:7px 12px;font:600 11px ui-monospace,monospace;cursor:pointer}.floor-switcher button:hover{background:#29343e;color:#e8edf4}.floor-switcher button[aria-pressed="true"]{background:#a1edca;color:#13241c}.hover-tooltip{position:absolute;z-index:10;pointer-events:none;max-width:240px;padding:10px 13px;border:1px solid #496259;border-radius:8px;background:#101916f2;box-shadow:0 5px 20px #0005;color:#e8f7ef}.hover-tooltip strong{display:block;font-size:12px;font-weight:650}.hover-tooltip span{display:block;font:12px ui-monospace,monospace;color:#b7e7d1;margin-top:5px}.hover-tooltip small{display:block;font-size:9px;color:#90a49a;margin-top:5px}.floor-switcher[hidden],.hover-tooltip[hidden]{display:none}.row:not(.back){cursor:default}
  @media(max-width:1200px){.viewtools{top:58px}}
  @media(max-width:980px){.layout{grid-template-columns:200px minmax(240px,1fr) 220px}.brand{min-width:155px}.status{display:none}}
  @media(max-width:650px){.app{height:100dvh;grid-template-rows:auto 1fr}.top{min-height:94px;flex-wrap:wrap;padding:9px 11px;gap:7px}.brand{flex:1}.load{order:2;flex-basis:100%}.load input{max-width:none}.layout{grid-template-columns:1fr;grid-template-rows:auto minmax(360px,60vh) auto;overflow:auto}.left{border:0;border-bottom:1px solid var(--line);max-height:160px}.tree{display:flex;overflow:auto;gap:4px;padding:8px}.row{min-width:max-content}.row.env{padding-left:8px}.right{width:auto;border-left:0;border-top:1px solid var(--line)}.hint{font-size:8px;white-space:normal;text-align:center;width:max-content;max-width:90%}}
</style>
<div class="app spatial-workspace"><header class="top spatial-header"><div class="brand spatial-brand"><div class="mark spatial-mark">3D</div><div><strong id="projectName">Empreendimento</strong><small id="modeLabel">Selecione um pavimento</small></div></div>
<button class="btn" id="backToProject" hidden>Voltar ao empreendimento</button><div class="load"><input id="modelUrl" value="./PAVTO_TIPO_01.glb" aria-label="Caminho do arquivo GLB"><button class="btn primary" id="loadUrl">Carregar</button><button class="btn" id="chooseFile">Abrir arquivo…</button><input id="modelFile" type="file" accept=".glb,.gltf,model/gltf-binary,model/gltf+json" hidden></div><div class="status" id="status">Carregando…</div></header>
<main class="layout"><aside class="side left spatial-inspector"><div class="head spatial-inspector-head"><h2 id="treeTitle">Pavimentos</h2><span class="count" id="treeCount">—</span></div><div class="tree" id="tree"><div class="empty-tree">Carregando empreendimento…</div></div></aside>
<section class="viewport spatial-viewport" id="viewport"><div class="drop">Solte o arquivo GLB/GLTF aqui</div><nav class="floor-switcher" id="floorSwitcher" aria-label="Trocar pavimento" hidden></nav><div class="viewtools spatial-toolbar"><button id="fit">Enquadrar</button><button id="axes">Eixos: ligados</button><button id="grid">Grade: ligada</button></div><div class="hover-tooltip" id="hoverTooltip" role="tooltip" hidden><strong id="hoverName"></strong><span id="hoverDimensions"></span><small>Dimensões aproximadas</small></div><div class="hint spatial-hint" id="hint">Clique em um pavimento para entrar na planta de topo</div></section>
<aside class="side right spatial-inspector"><div class="head spatial-inspector-head"><h2>Inspeção</h2><span class="count" id="selectedType">—</span></div><div class="summary"><div class="stats" id="stats"></div></div><div class="details" id="details"><div class="placeholder">Selecione um objeto da cena para inspecionar.</div></div></aside></main></div>`;

const $ = (id) => document.getElementById(id);
const viewport = $("viewport");
$("hint").textContent =
  "Clique em um pavimento para aproximar e explorar em 3D";
const floorPopover = document.createElement("section");
floorPopover.id = "floorPopover";
floorPopover.className = "floor-popover link-summary";
floorPopover.setAttribute("aria-label", "Pavimento selecionado");
floorPopover.hidden = true;
floorPopover.innerHTML =
  '<div id="floorPopoverContent" aria-live="polite"></div><button class="btn" id="resetBuildingView">Voltar ao empreendimento</button>';
viewport.append(floorPopover);
$("resetBuildingView").addEventListener("click", () => resetBuildingView());
for (const [side, label] of [
  ["left", "Pavimentos"],
  ["right", "Hub de Inspeção"],
]) {
  const sidebar = document.querySelector(`.side.${side}`);
  sidebar.id = `${side}Sidebar`;
  const button = document.createElement("button");
  button.className = "btn sidebar-toggle";
  button.type = "button";
  button.setAttribute("aria-controls", sidebar.id);
  button.setAttribute("aria-expanded", "true");
  button.setAttribute("aria-label", `Recolher ${label}`);
  button.title = `Recolher ${label}`;
  button.textContent = side === "left" ? "‹" : "›";
  button.addEventListener("click", () => toggleSidebar(side, label));
  sidebar.querySelector(".head").append(button);
}
function toggleSidebar(side, label, desired = null) {
  const sidebar = document.querySelector(`.side.${side}`);
  const collapsed = desired ?? !sidebar.classList.contains("is-collapsed");
  if (!collapsed) {
    const other = side === "left" ? "right" : "left";
    if (
      !document
        .querySelector(`.side.${other}`)
        .classList.contains("is-collapsed")
    )
      toggleSidebar(
        other,
        other === "left" ? "Pavimentos" : "Hub de Inspeção",
        true,
      );
  }
  sidebar.classList.toggle("is-collapsed", collapsed);
  document
    .querySelector(".layout")
    .classList.toggle(`${side}-collapsed`, collapsed);
  const button = sidebar.querySelector(".sidebar-toggle");
  button.setAttribute("aria-expanded", String(!collapsed));
  button.setAttribute(
    "aria-label",
    `${collapsed ? "Restaurar" : "Recolher"} ${label}`,
  );
  button.title = button.getAttribute("aria-label");
  button.textContent = (side === "left") !== collapsed ? "‹" : "›";
  document
    .querySelector(`[data-open-side="${side}"]`)
    ?.setAttribute("aria-expanded", String(!collapsed));
}
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.localClippingEnabled = true;
renderer.domElement.className = "gl";
viewport.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = null;
const viewerEnvironment = setupEnvironment(renderer, scene, { solar: true });
viewerEnvironment.subscribe((state) => {
  viewport.dataset.nightGlassMeshes = String(state.nightGlass.meshes);
  viewport.dataset.nightGlassMaterials = String(state.nightGlass.materials);
  viewport.dataset.nightGlassFactor = String(state.nightGlass.factor);
  viewport.dataset.nightGlassEmission = JSON.stringify(
    state.nightGlass.emission,
  );
  viewport.dataset.nightGlassSettings = JSON.stringify(
    state.nightGlass.settings,
  );
});
const geoEnvironment = new GeoEnvironment({
  scene,
  viewport,
  sky: viewerEnvironment.sky,
  terrainMaterialOptions: {
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
    registerWater: (material) => viewerEnvironment.registerMaterial(material),
  },
  onChange: () => {
    textureToggle.hidden = !geoEnvironment.group;
    if (photo?.active) void photo.exit(true);
    exploration?.invalidate();
    light.shadow.needsUpdate = true;
    solarLighting.setTerrainDimension(
      geoEnvironment.group?.userData.terrainDimension || 0,
    );
    updateAerialZoomLimit();
    geoEnvironment.fitCameraDepth(camera, controls.target);
  },
});
const textureToggle = document.createElement("button");
textureToggle.type = "button";
textureToggle.textContent = "Texturas";
textureToggle.title = "Texturas do terreno";
textureToggle.setAttribute("aria-label", textureToggle.title);
textureToggle.hidden = true;
$("grid").after(textureToggle);
const texturePreference = "flow-3d-terrain-textures";
try {
  const saved = localStorage.getItem(texturePreference);
  if (saved === "0" || saved === "1")
    geoEnvironment.setTexturesEnabled(saved === "1");
} catch {
  /* A preferência vale nesta aba mesmo sem acesso ao armazenamento. */
}
const syncTextureToggle = () =>
  textureToggle.setAttribute(
    "aria-pressed",
    String(geoEnvironment.texturesEnabled),
  );
syncTextureToggle();
textureToggle.addEventListener("click", () => {
  geoEnvironment.setTexturesEnabled(!geoEnvironment.texturesEnabled);
  syncTextureToggle();
  try {
    localStorage.setItem(
      texturePreference,
      geoEnvironment.texturesEnabled ? "1" : "0",
    );
  } catch {
    /* Armazenamento indisponível. */
  }
});
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) {
    exploration?.dispose();
    geoEnvironment.dispose();
    viewerEnvironment.dispose();
  }
});
const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.01, 100000);
camera.position.set(10, 9, 12);
const controls = new OrbitControls(camera, renderer.domElement);
controls.addEventListener("change", () =>
  geoEnvironment.fitCameraDepth(camera, controls.target),
);
controls.enableDamping = true;
controls.zoomToCursor = false;
// Mantém a órbita acima do horizonte, sem revelar a face inferior do terreno.
controls.maxPolarAngle = Math.PI / 2 - 0.01;
const ambient = new THREE.HemisphereLight(0xe9f1ff, 0x7b827b, 1.65);
scene.add(ambient);
const light = new THREE.DirectionalLight(0xfff6e8, 2.25);
light.castShadow = true;
light.shadow.mapSize.set(2048, 2048);
light.shadow.bias = -0.0001;
light.shadow.radius = 2;
scene.add(light, light.target);
const grid = new THREE.GridHelper(10, 20, 0x536171, 0x343d49);
grid.material.transparent = true;
grid.material.opacity = 0.45;
scene.add(grid);
const axes = new THREE.AxesHelper(1.5);
scene.add(axes);
axes.visible = grid.visible = false;
$("axes").textContent = "Eixos: desligados";
$("grid").textContent = "Grade: desligada";
$("axes").setAttribute("aria-pressed", "false");
$("grid").setAttribute("aria-pressed", "false");
const { loader } = createModelLoader();
const raycaster = new THREE.Raycaster(),
  pointer = new THREE.Vector2();

// Only meshes with a recognized floor identifier use the picking layer.
const PICKING_LAYER = 1;
raycaster.layers.set(PICKING_LAYER);
let modelRoot = null,
  modelSource = null,
  floors = [],
  allRecords = [],
  activeFloor = null;
let minimumCameraY = null;
let floorVisibility = null;
let allFloorMeshes = [],
  modelMeshes = [],
  activeFloorMeshes = [],
  activeContextMeshes = [];
let recordByObject = new Map(),
  unassignedContextMeshes = [];
let contextMaterials = new Map();
let originalVisibility = new Map(),
  selected = null,
  dragStart = null,
  currentObjectUrl = null;
const viewerState = {
  mode: "building",
  selectedFloor: null,
  hoveredFloor: null,
  sidebarBeforeFloor: null,
};
let hoveredRecord = null,
  highlightMaterials = new Map(),
  highlightHelpers = [],
  transitioning = false,
  transitionToken = 0,
  fullCameraPose = null;
let mapBridge = null,
  mapVisible = false,
  fullControlState = null;
let northDefining = false,
  northPreviousControls = true;
let exploration = null;
let photo = null;
let photoLibrary = null;
let restorePersonScene = null;
const northIndicator = new NorthIndicator(
  scene,
  camera,
  viewport,
  () => modelRoot,
);
const solarLighting = new SolarLighting({
  scene,
  light,
  ambient,
  environment: viewerEnvironment,
  viewport,
  getModel: () => modelRoot,
  onRestore: updateNavigationLight,
  onConfigure: () => mapBridge?.spatial.open(),
  onCompassChange: (value) => northIndicator.setEnvironmentVisible(value),
});
let lightingDiagnostic = null;
if (params.get("iluminacao") === "diagnostico") {
  const { SolarLightingDiagnostic } =
    await import("./solar-lighting-diagnostic.js?v=2");
  lightingDiagnostic = new SolarLightingDiagnostic({
    renderer,
    scene,
    solar: solarLighting,
  });
}
const dimensionFormat = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
let measurementUI = null;
const measurements = new ModelMeasurement({
  scene,
  camera,
  viewport,
  pick: pickMeasurement,
  onModeChange(active) {
    if (active && !measurementUI)
      measurementUI = {
        hint: $("hint").textContent,
        mode: $("modeLabel").textContent,
      };
    document.querySelector(".app").classList.toggle("measuring", active);
    if (active && matchMedia("(max-width: 600px)").matches)
      document.querySelector(".layout").scrollTop = 0;
    $("tree").inert = $("floorSwitcher").inert = active;
    $("backToProject").disabled = active || !!mapBridge?.busy;
    dragStart = null;
    hideTooltip();
    viewerState.hoveredFloor = hoveredRecord = null;
    if (active) {
      clearSelection();
      $("hint").textContent =
        "Medir · clique em dois pontos do modelo. Arraste para girar; use a roda para ampliar.";
      $("modeLabel").textContent = "Medição · 1 unidade = 1 metro";
    } else if (measurementUI) {
      $("hint").textContent = measurementUI.hint;
      $("modeLabel").textContent = measurementUI.mode;
      measurementUI = null;
    }
    refreshHighlights();
  },
});

function status(text, error = false) {
  $("status").textContent = text;
  $("status").classList.toggle("is-error", error);
  if (error && $("rightSidebar")) {
    $("rightSidebar").dataset.section = "inspect";
    toggleSidebar("right", "Hub de Inspeção", false);
  }
}
function floorLabel(id) {
  return id.replace(/_/g, " ");
}
function contextIndex(root) {
  const descendantFloors = new Map();
  allRecords.forEach((record) => {
    for (
      let ancestor = record.object.parent;
      ancestor;
      ancestor = ancestor.parent
    ) {
      if (!descendantFloors.has(ancestor))
        descendantFloors.set(ancestor, new Set());
      descendantFloors.get(ancestor).add(record.floor);
      if (ancestor === root) break;
    }
  });
  const byHeight = [...floors].sort((a, b) => a.bounds.min.y - b.bounds.min.y);
  byHeight.forEach((floor, i) => {
    const next = byHeight[i + 1];
    floor.minY = floor.bounds.min.y - 0.15;
    floor.maxY =
      (next
        ? Math.min(floor.bounds.max.y, next.bounds.min.y)
        : floor.bounds.max.y) + 0.01;
  });
  unassignedContextMeshes = [];
  root.traverse((object) => {
    if (!object.isMesh || recordByObject.has(object)) return;
    object.layers.disable(PICKING_LAYER);
    let assigned = [],
      explicitFloor = false;
    for (
      let ancestor = object;
      ancestor && ancestor !== root;
      ancestor = ancestor.parent
    ) {
      const floorId = (ancestor.name || "").trim().toUpperCase();
      if (floors.some((floor) => floor.id === floorId)) {
        explicitFloor = true;
        assigned = floors.filter((floor) => floor.id === floorId);
        break;
      }
      const ids = descendantFloors.get(ancestor);
      if (ids?.size === 1) {
        assigned = floors.filter((floor) => ids.has(floor.id));
        break;
      }
    }
    if (!assigned.length && !explicitFloor) {
      const bounds = new THREE.Box3().setFromObject(object, true);
      const centerY = (bounds.min.y + bounds.max.y) / 2;
      const thin = bounds.max.y - bounds.min.y < 0.25;
      const nearestLevel = thin
        ? [...byHeight].sort(
            (a, b) =>
              Math.abs(centerY - a.bounds.min.y) -
              Math.abs(centerY - b.bounds.min.y),
          )[0]
        : null;
      const atLevel =
        nearestLevel && Math.abs(centerY - nearestLevel.bounds.min.y) <= 0.25;
      assigned = byHeight.filter((floor, i) => {
        const nextBase = byHeight[i + 1]?.bounds.min.y ?? Infinity;
        const horizontal =
          bounds.max.x >= floor.bounds.min.x &&
          bounds.min.x <= floor.bounds.max.x &&
          bounds.max.z >= floor.bounds.min.z &&
          bounds.min.z <= floor.bounds.max.z;
        const vertical = thin
          ? atLevel
            ? floor === nearestLevel
            : centerY >= floor.minY &&
              centerY < nextBase - 0.001 &&
              centerY <= floor.maxY
          : bounds.max.y > floor.bounds.min.y + 0.001 &&
            bounds.min.y < floor.maxY - 0.01;
        return horizontal && vertical;
      });
    }
    assigned.forEach((floor) => floor.contextMeshes.push(object));
    if (!assigned.length) unassignedContextMeshes.push(object);
  });
}
function restoreContextMaterials() {
  for (const [mesh, original] of contextMaterials) {
    const clones = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    mesh.material = original;
    clones.forEach((material) => material.dispose());
  }
  contextMaterials.clear();
}
function clipFloorContext(floor) {
  // Shared architectural meshes may span multiple storeys. Clip them only at runtime.
  const planes = [
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -floor.minY),
    new THREE.Plane(new THREE.Vector3(0, -1, 0), floor.maxY),
  ];
  activeContextMeshes.forEach((mesh) => {
    const original = mesh.material,
      materials = Array.isArray(original) ? original : [original];
    contextMaterials.set(mesh, original);
    const clones = materials.map((material) => {
      const clone = material.clone();
      viewerEnvironment.registerMaterial(clone, material);
      if (
        material.userData?.viewerGlass ||
        (material.isMeshPhysicalMaterial && material.transmission > 0)
      )
        return clone;
      clone.clippingPlanes = [...(material.clippingPlanes || []), ...planes];
      clone.clipIntersection = false;
      clone.clipShadows = true;
      return clone;
    });
    mesh.material = Array.isArray(original) ? clones : clones[0];
  });
}
function prettyName(name) {
  return name
    .replace(/_/g, " ")
    .toLocaleLowerCase("pt-BR")
    .replace(/^\p{L}/u, (char) => char.toLocaleUpperCase("pt-BR"));
}
function hideTooltip() {
  $("hoverTooltip").hidden = true;
}
function showTooltip(record, event) {
  if (!activeFloor || !record) {
    hideTooltip();
    return;
  }
  const tooltip = $("hoverTooltip"),
    bounds = new THREE.Box3().setFromObject(record.object, true),
    size = bounds.getSize(new THREE.Vector3());
  $("hoverName").textContent = record.object.name;
  $("hoverDimensions").textContent =
    `${dimensionFormat.format(size.x)} × ${dimensionFormat.format(size.z)} m`;
  tooltip.hidden = false;
  const rect = viewport.getBoundingClientRect();
  // Keep the preferred cursor offset, clamping only when an edge would clip the tooltip.
  const x = Math.max(
    8,
    Math.min(
      event.clientX - rect.left + 14,
      rect.width - tooltip.offsetWidth - 8,
    ),
  );
  const y = Math.max(
    8,
    Math.min(
      event.clientY - rect.top + 14,
      rect.height - tooltip.offsetHeight - 8,
    ),
  );
  tooltip.style.left = `${x}px`;
  tooltip.style.top = `${y}px`;
}
function renderFloorSwitcher() {
  const nav = $("floorSwitcher");
  nav.replaceChildren();
  nav.hidden = !activeFloor;
  if (!activeFloor) return;
  floors.forEach((floor) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = floorLabel(floor.id);
    button.setAttribute("aria-label", `Pavimento ${floorLabel(floor.id)}`);
    button.setAttribute("aria-pressed", String(floor.id === activeFloor.id));
    button.addEventListener("click", () => activateFloor(floor));
    nav.append(button);
  });
}
function clearVisualHighlights() {
  for (const [object, material] of highlightMaterials) {
    const clones = Array.isArray(object.material)
      ? object.material
      : [object.material];
    object.material = material;
    clones.forEach((clone) => {
      if (
        clone !== material &&
        (!Array.isArray(material) || !material.includes(clone))
      )
        clone.dispose();
    });
  }
  highlightMaterials.clear();
  highlightHelpers.forEach((helper) => {
    scene.remove(helper);
    helper.geometry.dispose();
    helper.material.dispose();
  });
  highlightHelpers = [];
}
function refreshHighlights() {
  clearVisualHighlights();
  if (restorePersonScene) return;
  const targets = new Map();
  if (activeFloor) {
    if (selected)
      targets.set(selected.object, {
        record: selected,
        color: highlightPalette.selected,
      });
    const hovered =
      hoveredRecord?.floor === activeFloor.id ? hoveredRecord : null;
    if (hovered && hovered !== selected)
      targets.set(hovered.object, {
        record: hovered,
        color: highlightPalette.hover,
      });
  } else if (viewerState.hoveredFloor || viewerState.selectedFloor) {
    const highlightedFloors = new Set([
      viewerState.selectedFloor?.id,
      viewerState.hoveredFloor?.id,
    ]);
    allRecords
      .filter(
        (record) =>
          highlightedFloors.has(record.floor) &&
          record.object.visible &&
          wasVisible(record.object),
      )
      .forEach((record) =>
        targets.set(record.object, {
          record,
          color:
            record.floor === viewerState.selectedFloor?.id
              ? highlightPalette.selected
              : highlightPalette.hover,
        }),
      );
  }
  targets.forEach(({ record, color }) => {
    const object = record.object,
      original = object.material;
    highlightMaterials.set(object, original);
    const materials = Array.isArray(original) ? original : [original];
    const clones = materials.map((material) => {
      const clone = material.clone();
      viewerEnvironment.registerMaterial(clone, material);
      if (
        material.userData?.viewerGlass ||
        (material.isMeshPhysicalMaterial && material.transmission > 0)
      )
        return clone;
      if (clone.color) clone.color.lerp(new THREE.Color(color), 0.35);
      if (clone.emissive) {
        clone.emissive.set(color);
        clone.emissiveIntensity = 0.16;
      }
      return clone;
    });
    object.material = Array.isArray(original) ? clones : clones[0];
    if (!activeFloor) return;
    const helper = new THREE.BoxHelper(object, color);
    helper.material.depthTest = false;
    helper.material.depthWrite = false;
    helper.castShadow = helper.receiveShadow = false;
    helper.material.transparent = true;
    helper.material.opacity = 0.9;
    helper.renderOrder = 999;
    scene.add(helper);
    highlightHelpers.push(helper);
  });
  if (!activeFloor && viewerState.selectedFloor) {
    const helper = new THREE.Box3Helper(
      viewerState.selectedFloor.bounds,
      highlightPalette.selected,
    );
    helper.material.depthTest = false;
    helper.material.depthWrite = false;
    helper.castShadow = helper.receiveShadow = false;
    helper.material.transparent = true;
    helper.material.opacity = 0.75;
    helper.renderOrder = 999;
    scene.add(helper);
    highlightHelpers.push(helper);
  }
}
function clearSelection() {
  selected = null;
  clearVisualHighlights();
}
function selectRecord(record) {
  if (measurements.active) return;
  if (!activeFloor || !record || record.floor !== activeFloor.id) return;
  selected = record;
  hoveredRecord = record;
  refreshHighlights();
  renderTree();
  showDetails(record);
}
function showDetails(record) {
  $("selectedType").textContent = record.object.type;
  const d = $("details");
  d.replaceChildren();
  const name = document.createElement("div");
  name.className = "detail-title";
  name.textContent = record.object.name;
  d.append(name);
  const type = document.createElement("div");
  type.className = "detail-type";
  type.textContent = `${record.object.type} · ${record.object.uuid}`;
  d.append(type);
  const yaml = document.createElement("pre");
  yaml.className = "yaml";
  yaml.textContent = `Pavimento: ${record.floor}\nObjeto: ${record.objectNumber || record.object.name}\nMesh: ${record.object.name}`;
  d.append(yaml);
  const section = document.createElement("div");
  section.className = "section";
  section.textContent = "Mesh selecionado";
  d.append(section);
  const kv = (label, value) => {
    const row = document.createElement("div");
    row.className = "kv";
    const a = document.createElement("span"),
      b = document.createElement("span");
    a.textContent = label;
    b.textContent = value;
    row.append(a, b);
    d.append(row);
  };
  kv(
    "Vértices",
    String(record.object.geometry?.attributes?.position?.count ?? "—"),
  );
  kv("Pai no GLB", record.object.parent?.name || "(sem nome)");
}
function makeRow(label, cls, icon, onClick, uuid) {
  const row = document.createElement("div");
  row.className = `row ${cls}`;
  if (uuid) row.dataset.meshUuid = uuid;
  row.innerHTML = `<span class="twisty"></span><span class="ico">${icon}</span>`;
  const text = document.createElement("span");
  text.className = "label";
  text.textContent = label;
  row.append(text);
  if (onClick) {
    row.setAttribute("role", "button");
    row.tabIndex = 0;
    row.addEventListener("click", onClick);
    row.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        onClick();
      }
    });
  }
  return row;
}
function renderTree() {
  const tree = $("tree");
  tree.replaceChildren();
  if (!activeFloor) {
    $("treeTitle").textContent = "Pavimentos";
    $("treeCount").textContent = `${floors.length} pav.`;
    floors.forEach((floor) => {
      const link = mapBridge?.links.get(floor.id);
      const row = makeRow(
        `${floorLabel(floor.id)} · ${link?.subtipo_nome || floor.records.length + " objetos"}`,
        "floor",
        "▱",
        () => activateFloor(floor),
      );
      row.querySelector(".twisty").textContent = "›";
      row.classList.toggle(
        "active",
        viewerState.selectedFloor?.id === floor.id,
      );
      row.setAttribute(
        "aria-pressed",
        String(viewerState.selectedFloor?.id === floor.id),
      );
      const hover = () => hoverFloor(floor);
      row.addEventListener("pointerenter", hover);
      row.addEventListener("focus", hover);
      row.addEventListener("pointerleave", clearFloorHover);
      row.addEventListener("blur", clearFloorHover);
      tree.append(row);
    });
    return;
  }
  $("treeTitle").textContent = "Objetos do pavimento";
  $("treeCount").textContent = `${activeFloor.records.length} objetos`;
  const back = makeRow(`‹ ${$("projectName").textContent}`, "back", "", () =>
    leaveFloor(),
  );
  tree.append(back);
  const title = makeRow(
    `${floorLabel(activeFloor.id)} · vista de topo`,
    "floor active",
    "▱",
    null,
  );
  tree.append(title);
  [...activeFloor.records]
    .sort(
      (a, b) =>
        Number(a.objectNumber) - Number(b.objectNumber) ||
        a.object.name.localeCompare(b.object.name, "pt-BR", { numeric: true }),
    )
    .forEach((record) => {
      const row = makeRow(
        record.object.name,
        "env",
        "◈",
        () => {
          selectRecord(record);
        },
        record.object.uuid,
      );
      if (selected === record) row.classList.add("selected");
      tree.append(row);
    });
}
function updateStats(root) {
  let meshes = 0,
    triangles = 0;
  root.traverse((o) => {
    if (!o.isMesh) return;
    meshes++;
    triangles += o.geometry?.index
      ? o.geometry.index.count / 3
      : (o.geometry?.attributes?.position?.count || 0) / 3;
  });
  $("stats").replaceChildren();
  [
    ["Pavimentos", floors.length],
    ["Objetos identificados", allRecords.length],
    ["Meshes", meshes],
    ["Triângulos", Math.round(triangles).toLocaleString("pt-BR")],
  ].forEach(([label, value]) => {
    const card = document.createElement("div");
    card.className = "stat";
    const n = document.createElement("strong"),
      l = document.createElement("small");
    n.textContent = value;
    l.textContent = label;
    card.append(n, l);
    $("stats").append(card);
  });
}
function visibleFloorOnly(floor) {
  restoreContextMaterials();
  modelRoot.traverse((o) => {
    o.visible = false;
  });
  activeFloorMeshes = floor.records
    .map((record) => record.object)
    .filter(wasVisible);
  activeContextMeshes = mapBridge ? [] : floor.contextMeshes.filter(wasVisible);
  [...activeFloorMeshes, ...activeContextMeshes].forEach((object) => {
    for (let parent = object; parent; parent = parent.parent) {
      parent.visible = true;
      if (parent === modelRoot) break;
    }
  });
  clipFloorContext(floor);
  viewport.dataset.pickableCount = String(activeFloorMeshes.length);
  viewport.dataset.contextCount = String(activeContextMeshes.length);
  viewport.dataset.activeFloor = floor.id;
  const box = floorBounds(floor);
  updateSun();
  grid.position.y = floor.bounds.min.y - 0.015;
}
function wasVisible(object) {
  for (let parent = object; parent; parent = parent.parent) {
    if (originalVisibility.get(parent) === false) return false;
    if (parent === modelRoot) break;
  }
  return true;
}
function updateSun() {
  // Refit shadows for both solar and navigation lighting after visibility changes.
  solarLighting.setVisibleBounds(visibleModelBounds(modelRoot));
}
function updateNavigationLight(bounds) {
  if (bounds.isEmpty()) return;
  const center = bounds.getCenter(new THREE.Vector3());
  const radius = Math.max(
    bounds.getSize(new THREE.Vector3()).length() / 2,
    0.5,
  );
  light.position
    .copy(center)
    .add(new THREE.Vector3(radius * 0.9, radius * 2, radius * 0.65));
  light.target.position.copy(center);
  fitSolarShadow(light, bounds);
}
function applyCameraPose(pose) {
  const aspect = Math.max(
    viewport.clientWidth / Math.max(viewport.clientHeight, 1),
    0.1,
  );
  camera.left = (-pose.height * aspect) / 2;
  camera.right = (pose.height * aspect) / 2;
  camera.top = pose.height / 2;
  camera.bottom = -pose.height / 2;
  camera.position.copy(pose.position);
  camera.up.copy(pose.up);
  controls.target.copy(pose.target);
  camera.zoom = pose.zoom ?? 1;
  updateAerialZoomLimit();
  camera.lookAt(pose.target);
  geoEnvironment.fitCameraDepth(camera, controls.target);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}
function captureCameraPose() {
  return {
    position: camera.position.clone(),
    target: controls.target.clone(),
    up: camera.up.clone(),
    height: camera.top * 2,
    zoom: camera.zoom,
    top: !controls.enableRotate,
  };
}
function cameraPoseFor(bounds, top = false) {
  const size = new THREE.Vector3(),
    center = new THREE.Vector3();
  bounds.getSize(size);
  bounds.getCenter(center);
  const aspect = Math.max(
    viewport.clientWidth / Math.max(viewport.clientHeight, 1),
    0.1,
  );
  const height = top
    ? Math.max(size.z, size.x / aspect, 0.1) * 1.25
    : Math.max(
        (size.length() *
          (solarLighting.enabled && solarLighting.pathToggle.checked
            ? 1.48
            : 1.3)) /
          Math.min(1, aspect),
        0.1,
      );
  const position = top
    ? new THREE.Vector3(center.x, center.y + height * 2, center.z)
    : center
        .clone()
        .add(new THREE.Vector3(height * 1.15, height * 0.85, height * 1.25));
  return {
    position,
    target: center,
    up: top ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0),
    height,
    top,
  };
}
function transitionCamera(destination, duration = 650) {
  if (!destination) return Promise.resolve(false);
  viewport.dataset.cameraView = destination.bottom ? "Inferior" : "";
  controls.maxPolarAngle = destination.bottom ? Math.PI : Math.PI / 2;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) duration = 0;
  // Consome a inércia anterior antes de fixar o novo target do pavimento.
  const damping = controls.enableDamping;
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = damping;
  const token = ++transitionToken,
    source = captureCameraPose(),
    started = performance.now();
  const fromPos = source.position.clone(),
    fromTarget = source.target.clone(),
    fromUp = source.up.clone();
  const toPos = destination.position.clone(),
    toTarget = destination.target.clone(),
    toUp = destination.up.clone();
  const fromOffset = fromPos.clone().sub(fromTarget),
    toOffset = toPos.clone().sub(toTarget);
  const orbitRotation = new THREE.Quaternion().setFromUnitVectors(
    fromOffset.clone().normalize(),
    toOffset.clone().normalize(),
  );
  transitioning = true;
  controls.enabled = false;
  return new Promise((resolve) => {
    function step(now) {
      if (token !== transitionToken) {
        resolve(false);
        return;
      }
      const t = duration ? Math.min((now - started) / duration, 1) : 1,
        ease = t * t * (3 - 2 * t);
      const pose = {
        position: fromTarget
          .clone()
          .lerp(toTarget, ease)
          .add(
            fromOffset
              .clone()
              .normalize()
              .applyQuaternion(
                new THREE.Quaternion().slerp(orbitRotation, ease),
              )
              .multiplyScalar(
                THREE.MathUtils.lerp(
                  fromOffset.length(),
                  toOffset.length(),
                  ease,
                ),
              ),
          ),
        target: fromTarget.clone().lerp(toTarget, ease),
        up: fromUp
          .clone()
          .applyQuaternion(
            new THREE.Quaternion()
              .setFromUnitVectors(fromUp, toUp)
              .slerp(new THREE.Quaternion(), 1 - ease),
          )
          .normalize(),
        height: source.height + (destination.height - source.height) * ease,
        zoom: source.zoom + ((destination.zoom ?? 1) - source.zoom) * ease,
        top: destination.top,
      };
      applyCameraPose(pose);
      if (t < 1) requestAnimationFrame(step);
      else {
        transitioning = false;
        controls.enabled = !mapVisible;
        controls.enableRotate = !destination.top;
        controls.update();
        resolve(true);
        if (activeFloor)
          status(
            `Pavimento ${floorLabel(activeFloor.id)} · passe o mouse sobre um objeto`,
          );
        else if (viewerState.selectedFloor)
          status(
            `Pavimento ${floorLabel(viewerState.selectedFloor.id)} · navegação 3D`,
          );
        else if (modelRoot)
          status(
            `${$("projectName").textContent} · passe o mouse sobre um pavimento`,
          );
      }
    }
    requestAnimationFrame(step);
  });
}
function setCamera(bounds, top = false, animate = false) {
  const pose = cameraPoseFor(bounds, top);
  if (animate) transitionCamera(pose);
  else {
    ++transitionToken;
    transitioning = false;
    applyCameraPose(pose);
    controls.enabled = true;
    controls.enableRotate = !top;
    controls.update();
  }
  return pose;
}
function fitFull(bounds = null) {
  if (!modelRoot) return;
  const box = bounds ?? visibleModelBounds(modelRoot);
  if (!box.isEmpty()) {
    setCamera(box, false, false);
    fullCameraPose = captureCameraPose();
    updateSun();
    grid.position.y = box.min.y - 0.015;
  }
}

function updateAerialZoomLimit() {
  const polygon = geoEnvironment.group?.userData.environmentBounds?.outer;
  let span;
  if (polygon?.length) {
    const corner = polygon[0];
    span =
      Math.max(
        ...polygon.map((point) =>
          Math.hypot(point.x - corner.x, point.z - corner.z),
        ),
      ) * 1.1;
  } else if (geoEnvironment.bounds && !geoEnvironment.bounds.isEmpty()) {
    span = geoEnvironment.bounds.getSize(new THREE.Vector3()).length() * 3;
  }
  // Limit the smaller viewport dimension so the complete surroundings still fit in portrait.
  const visibleSpan = Math.min(
    camera.right - camera.left,
    camera.top - camera.bottom,
  );
  controls.minZoom = span > 0 ? visibleSpan / span : 0;
  if (camera.zoom < controls.minZoom) {
    camera.zoom = controls.minZoom;
    camera.updateProjectionMatrix();
  }
}
function floorBounds(floor) {
  const box = floor.bounds.clone();
  if (mapBridge) return box;
  floor.contextMeshes.filter(wasVisible).forEach((mesh) => {
    const bounds = new THREE.Box3().setFromObject(mesh, true);
    bounds.min.y = Math.max(bounds.min.y, floor.minY);
    bounds.max.y = Math.min(bounds.max.y, floor.maxY);
    if (!bounds.isEmpty()) box.union(bounds);
  });
  return box;
}
function fitFloor(floor, animate = true) {
  const box = floorBounds(floor);
  if (!box.isEmpty()) setCamera(box, true, animate);
}
function activateFloor(floor) {
  if (measurements.active || northDefining || mapBridge?.busy || mapVisible)
    return;
  return mapBridge ? mapBridge.activateFloor(floor) : focusFloor(floor);
}

// A seleção 3D é independente da vista isolada usada apenas ao abrir o mapa.
async function focusFloor(floor) {
  if (!modelRoot || !floor || floor.bounds.isEmpty()) return;
  const flying = exploration?.flying;
  if (!flying) exploration?.invalidate();
  measurements.setScope(floor.id);
  if (viewerState.mode === "building") {
    if (!flying) {
      const damping = controls.enableDamping;
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = damping;
    }
    fullCameraPose = captureCameraPose();
    viewerState.sidebarBeforeFloor = {
      left: $("leftSidebar").classList.contains("is-collapsed"),
      right: $("rightSidebar").classList.contains("is-collapsed"),
    };
  }
  clearVisualHighlights();
  floorVisibility?.apply(floor);
  viewerState.mode = "floor";
  viewerState.selectedFloor = floor;
  viewerState.hoveredFloor = hoveredRecord = null;
  selected = null;
  hideTooltip();
  viewport.dataset.focusedFloor = floor.id;
  viewport.dataset.viewerMode = "floor";
  toggleSidebar("left", "Pavimentos", true);
  toggleSidebar("right", "Hub de Inspeção", true);
  refreshSolarVisibility();
  controls.enableRotate = true;
  refreshHighlights();
  renderTree();
  openFloorPopover(floor);
  $("backToProject").hidden = false;
  $("modeLabel").textContent = `Navegação 3D · ${floorLabel(floor.id)}`;
  $("hint").textContent =
    "Arraste para orbitar o pavimento; selecione outro para trocar";
  if (flying) {
    exploration.refreshFlight();
    return;
  }
  await settleSidebarLayout();
  if (viewerState.selectedFloor !== floor || exploration?.flying) return;
  await transitionCamera(
    floorOrbitPose(
      floor.bounds,
      camera,
      controls.target,
      viewport.clientWidth / Math.max(viewport.clientHeight, 1),
    ),
    850,
  );
}

function hoverFloor(floor) {
  if (measurements.active || northDefining || transitioning || mapBridge?.busy)
    return;
  if (
    !floor.records.some(
      (record) => record.object.visible && wasVisible(record.object),
    )
  )
    return;
  viewerState.hoveredFloor = floor;
  refreshHighlights();
}
function clearFloorHover() {
  if (!viewerState.hoveredFloor) return;
  viewerState.hoveredFloor = null;
  refreshHighlights();
}
function settleSidebarLayout() {
  return new Promise((resolve) => {
    const layout = document.querySelector(".layout");
    requestAnimationFrame(() => {
      const animations = layout.getAnimations();
      Promise.allSettled(
        animations.map((animation) => animation.finished),
      ).then(() => {
        resizeViewport();
        resolve();
      });
    });
  });
}
function refreshSolarVisibility() {
  if (!modelRoot || !solarLighting.bounds) return;
  modelRoot.updateWorldMatrix(true, true);
  // Box3.setFromObject includes invisible objects and unclipped geometry. Use
  // only the remaining model surfaces, never the navigation camera or helpers.
  solarLighting.setVisibleBounds(visibleModelBounds(modelRoot));
}

function openFloorPopover(floor) {
  const content = $("floorPopoverContent");
  if (mapBridge) mapBridge.showSummary(floor, content);
  else {
    content.replaceChildren();
    const title = document.createElement("h3");
    title.textContent = floorLabel(floor.id);
    const info = document.createElement("p");
    info.textContent =
      "Vincule este pavimento a uma obra para consultar ambientes e imagens.";
    const button = document.createElement("button");
    button.className = "btn primary";
    button.textContent = "Ver mapa arquitetônico";
    button.disabled = true;
    const help = document.createElement("p");
    help.textContent =
      "Abra um modelo cadastrado em uma obra para acessar o mapa vinculado.";
    content.append(title, info, button, help);
  }
  $("floorPopover").hidden = false;
}
function closeFloorPopover() {
  $("floorPopover").hidden = true;
}
async function resetBuildingView() {
  if (!modelRoot) return;
  const flying = exploration?.flying;
  if (!flying) exploration?.invalidate();
  measurements.setScope(null);
  ++transitionToken;
  transitioning = false;
  clearVisualHighlights();
  floorVisibility?.restore();
  viewerState.mode = "building";
  viewerState.selectedFloor = null;
  viewerState.hoveredFloor = hoveredRecord = null;
  selected = null;
  if (mapBridge) mapBridge.currentFloor = null;
  delete viewport.dataset.focusedFloor;
  viewport.dataset.viewerMode = "building";
  if (viewerState.sidebarBeforeFloor) {
    toggleSidebar("left", "Pavimentos", viewerState.sidebarBeforeFloor.left);
    toggleSidebar(
      "right",
      "Hub de Inspeção",
      viewerState.sidebarBeforeFloor.right,
    );
    viewerState.sidebarBeforeFloor = null;
  }
  refreshSolarVisibility();
  closeFloorPopover();
  refreshHighlights();
  renderTree();
  $("backToProject").hidden = true;
  $("modeLabel").textContent =
    "Empreendimento completo · passe o mouse para destacar pavimentos";
  $("hint").textContent =
    "Clique em um pavimento para aproximar e explorar em 3D";
  mapBridge?.showIntro();
  if (flying) {
    exploration.refreshFlight();
    return;
  }
  // Recalcula o enquadramento para o espaço atual, inclusive após recolher painéis.
  await settleSidebarLayout();
  if (viewerState.mode !== "building" || exploration?.flying) return;
  const box = visibleModelBounds(modelRoot);
  const pose = fullCameraPose || cameraPoseFor(box);
  await transitionCamera(pose, 850);
}
async function fadeOtherObjects(floor, from = 1, to = 0) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const keep = new Set(floor.records.map((record) => record.object)),
    originals = new Map(),
    clones = new Map();
  modelRoot.traverse((object) => {
    if (!object.isMesh || keep.has(object) || !wasVisible(object)) return;
    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    originals.set(object, object.material);
    const faded = materials.map((material) => {
      if (!clones.has(material)) {
        const clone = material.clone();
        viewerEnvironment.registerMaterial(clone, material);
        clone.transparent = true;
        clone.depthWrite = false;
        clones.set(material, clone);
      }
      return clones.get(material);
    });
    object.material = Array.isArray(object.material) ? faded : faded[0];
  });
  const started = performance.now();
  try {
    await new Promise((resolve) => {
      function step(now) {
        const t = Math.min((now - started) / 400, 1);
        for (const [original, clone] of clones)
          clone.opacity = original.opacity * (from + (to - from) * t);
        if (t < 1) requestAnimationFrame(step);
        else resolve();
      }
      step(started);
    });
  } finally {
    originals.forEach((material, object) => {
      object.material = material;
    });
    clones.forEach((material) => material.dispose());
  }
}
async function enterFloor(floor) {
  if (!modelRoot || activeFloor === floor) return;
  exploration?.invalidate();
  closeFloorPopover();
  if (!activeFloor && !viewerState.selectedFloor) {
    const damping = controls.enableDamping;
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = damping;
    fullCameraPose = captureCameraPose();
    fullControlState = {
      enableRotate: controls.enableRotate,
      enablePan: controls.enablePan,
      enableZoom: controls.enableZoom,
    };
  }
  if (mapBridge) {
    solarLighting.setProjectionSuspended(true);
    transitioning = true;
    controls.enabled = false;
    viewerState.selectedFloor = floor;
    viewerState.hoveredFloor = null;
    refreshHighlights();
    await fadeOtherObjects(floor);
  }
  hideTooltip();
  clearSelection();
  viewerState.hoveredFloor = null;
  hoveredRecord = null;
  activeFloor = floor;
  viewerState.selectedFloor = null;
  visibleFloorOnly(floor);
  renderTree();
  renderFloorSwitcher();
  $("backToProject").hidden = false;
  $("modeLabel").textContent = `Vista de topo · ${floorLabel(floor.id)}`;
  $("hint").textContent =
    "Passe o mouse sobre os objetos para inspecionar; arraste para orbitar";
  $("details").innerHTML =
    '<div class="placeholder">Pavimento isolado. Selecione uma peça na cena ou na lista de objetos para ver seus dados.</div>';
  $("selectedType").textContent = "—";
  status(`Abrindo ${floorLabel(floor.id)}…`);
  await transitionCamera(cameraPoseFor(floorBounds(floor), true), 900);
}
async function leaveFloor() {
  exploration?.invalidate();
  if (!activeFloor) {
    await resetBuildingView();
    solarLighting.setProjectionSuspended(false);
    return;
  }
  hideTooltip();
  clearSelection();
  restoreContextMaterials();
  viewerState.hoveredFloor = null;
  hoveredRecord = null;
  viewerState.selectedFloor = null;
  modelRoot.traverse((o) => {
    o.visible = originalVisibility.get(o) ?? true;
  });
  activeFloor = null;
  delete viewport.dataset.focusedFloor;
  activeFloorMeshes = [];
  activeContextMeshes = [];
  renderTree();
  renderFloorSwitcher();
  delete viewport.dataset.activeFloor;
  viewport.dataset.pickableCount = String(allFloorMeshes.length);
  viewport.dataset.contextCount = "0";
  const box = visibleModelBounds(modelRoot);
  updateSun();
  grid.position.y = box.min.y - 0.015;
  $("backToProject").hidden = true;
  $("modeLabel").textContent =
    "Empreendimento completo · passe o mouse para destacar pavimentos";
  $("hint").textContent =
    "Passe o mouse sobre um pavimento e clique para entrar";
  $("details").innerHTML =
    '<div class="placeholder">No modelo completo, o hover destaca os objetos agrupados por pavimento. Clique em um pavimento para abrir sua vista de topo.</div>';
  $("selectedType").textContent = "—";
  status(`${allRecords.length} objetos identificados no empreendimento`);
  if (fullControlState) Object.assign(controls, fullControlState);
  controls.enabled = true;
  solarLighting.setProjectionSuspended(false);
  await resetBuildingView();
}
function disposeModelResources(root) {
  const materials = new Set(),
    geometries = new Set(),
    textures = new Set();
  root.traverse((object) => {
    if (object.geometry) geometries.add(object.geometry);
    if (object.material)
      (Array.isArray(object.material)
        ? object.material
        : [object.material]
      ).forEach((material) => materials.add(material));
  });
  materials.forEach((material) => {
    Object.values(material).forEach((value) => {
      if (value?.isTexture) textures.add(value);
    });
    material.dispose();
  });
  textures.forEach((texture) => texture.dispose());
  geometries.forEach((geometry) => geometry.dispose());
}

function clearModel() {
  photoLibrary?.invalidate();
  if (photo?.active) void photo.exit(true);
  exploration?.invalidate();
  clearVisualHighlights();
  floorVisibility?.restore();
  floorVisibility = null;
  if (viewerState.sidebarBeforeFloor) {
    toggleSidebar("left", "Pavimentos", viewerState.sidebarBeforeFloor.left);
    toggleSidebar(
      "right",
      "Hub de Inspeção",
      viewerState.sidebarBeforeFloor.right,
    );
  }
  viewerState.mode = "building";
  viewerState.sidebarBeforeFloor = null;
  minimumCameraY = null;
  closeFloorPopover();
  delete viewport.dataset.focusedFloor;
  measurements.reset();
  solarLighting.setBounds(null);
  geoEnvironment.setModel(null, null);
  delete viewport.dataset.hiddenGlbGround;
  ++transitionToken;
  transitioning = false;
  clearSelection();
  restoreContextMaterials();
  if (modelRoot) {
    viewerEnvironment.clearModel();
    scene.remove(modelRoot);
    disposeModelResources(modelRoot);
  }
  modelRoot = null;
  modelSource = null;
  floors = [];
  allRecords = [];
  activeFloor = null;
  viewerState.selectedFloor = null;
  viewerState.hoveredFloor = null;
  hoveredRecord = null;
  allFloorMeshes = [];
  modelMeshes = [];
  activeFloorMeshes = [];
  activeContextMeshes = [];
  recordByObject.clear();
  originalVisibility = new Map();
  unassignedContextMeshes = [];
  $("stats").replaceChildren();
  $("selectedType").textContent = "—";
  $("backToProject").hidden = true;
  fullCameraPose = null;
  fullControlState = null;
  renderTree();
  renderFloorSwitcher();
}
function install(gltf, sourceName, obraId = null, cacheModel = null) {
  ++transitionToken;
  transitioning = false;
  controls.enabled = true;
  hideTooltip();
  clearModel();
  modelRoot = gltf.scene;
  modelSource = sourceName;
  hideExcludedObjects(modelRoot);
  // The viewer has no real world behind the model. Physical transmission samples
  // the environment cubemap in that case and can turn balcony panes into bright
  // white cards. Alpha blending lets the actual scene background (and geometry
  // behind the pane) show through, so it follows background changes automatically.
  const adjustedGlass = new Map();
  modelRoot.traverse((object) => {
    if (!object.isMesh) return;
    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    let changed = false;
    const viewerMaterials = materials.map((material) => {
      if (
        !material?.isMeshPhysicalMaterial ||
        !/(vidro|glass)/i.test(material.name || "")
      )
        return material;
      if (!adjustedGlass.has(material)) {
        const glass = createViewerGlass(material, {
          environmentIntensity: ENVIRONMENT_SETTINGS.glassIntensity,
          ior: ENVIRONMENT_SETTINGS.glassIor,
        });
        adjustedGlass.set(material, glass);
      }
      changed = true;
      return adjustedGlass.get(material);
    });
    if (changed)
      object.material = Array.isArray(object.material)
        ? viewerMaterials
        : viewerMaterials[0];
  });
  viewerEnvironment.registerModel(modelRoot, obraId);
  scene.add(modelRoot);
  modelRoot.updateMatrixWorld(true);
  const { groundObjects, groundInfo } = modelGroundSelection(modelRoot);
  const indexed = buildIndex(modelRoot, sourceName);
  groundObjects.forEach((object) => {
    object.visible = false;
  });
  viewport.dataset.hiddenGlbGround = String(groundObjects.length);
  originalVisibility = new Map();
  modelRoot.traverse((o) => originalVisibility.set(o, o.visible));
  floors = indexed.floors;
  allRecords = indexed.records;
  activeFloor = null;
  recordByObject = new Map(allRecords.map((record) => [record.object, record]));
  allFloorMeshes = allRecords.map((record) => record.object).filter(wasVisible);
  activeFloorMeshes = [];
  activeContextMeshes = [];
  modelRoot.traverse((object) => {
    if (!object.isMesh) return;
    modelMeshes.push(object);
    if (recordByObject.has(object)) object.layers.enable(PICKING_LAYER);
    else object.layers.disable(PICKING_LAYER);
    // Lajes, pisos e paredes também bloqueiam o Sol; vidro totalmente transmissivo não é opaco.
    const materials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    object.castShadow = materials.some(solarOpaqueMaterial);
    object.receiveShadow = object.castShadow;
  });
  contextIndex(modelRoot);
  floorVisibility = new FloorVisibility(modelRoot, floors, recordByObject);
  const modelBounds = visibleModelBounds(modelRoot);
  minimumCameraY = modelBounds.isEmpty()
    ? null
    : modelBounds.min.y +
      Math.max(
        modelBounds.getSize(new THREE.Vector3()).length() * 0.0005,
        camera.near * 2,
      );
  solarLighting.setBounds(modelBounds);
  const geographicAnchorBounds = new THREE.Box3();
  for (const floor of floors) geographicAnchorBounds.union(floor.bounds);
  geoEnvironment.setModel(
    modelRoot,
    modelBounds,
    geographicAnchorBounds.isEmpty() ? modelBounds : geographicAnchorBounds,
    groundInfo,
    cacheModel,
  );
  delete viewport.dataset.activeFloor;
  viewport.dataset.pickableCount = String(allFloorMeshes.length);
  viewport.dataset.contextCount = "0";
  const project = sourceName.replace(/\.(glb|gltf)$/i, "");
  $("projectName").textContent = project;
  // Keep the page title defined by the server/template.
  renderTree();
  renderFloorSwitcher();
  updateStats(modelRoot);
  fitFull(modelBounds);
  $("backToProject").hidden = true;
  $("modeLabel").textContent =
    "Empreendimento completo · passe o mouse para destacar pavimentos";
  $("hint").textContent =
    "Clique em um pavimento para aproximar e explorar em 3D";
  $("details").innerHTML = floors.length
    ? '<div class="placeholder">Clique em um pavimento para aproximar e explorar em 3D. Acesse a planta pelo botão Ver mapa arquitetônico.</div>'
    : '<div class="placeholder">Nenhum pavimento identificado. Nomeie os objetos como PAVTO_TIPO_01_01, PAVTO_TIPO_01_02 e assim por diante.</div>';
  $("selectedType").textContent = "—";
  status(
    floors.length
      ? `${floors.length} pavimento(s) · ${allRecords.length} objetos identificados`
      : "Nenhum pavimento identificado",
    !floors.length,
  );
  if (new URLSearchParams(location.search).has("debug")) {
    console.groupCollapsed(`Diagnóstico GLB · ${sourceName}`);
    modelRoot.traverse((object) =>
      console.log({
        name: object.name,
        type: object.type,
        uuid: object.uuid,
        parent: object.parent?.name,
        children: object.children.length,
        userData: object.userData,
      }),
    );
    console.table(
      allRecords.map((r) => ({
        categoria: "PAVIMENTO",
        pavimento: r.floor,
        objeto: r.objectNumber || r.name,
        mesh: r.object.name,
      })),
    );
    console.table(
      floors.map((floor) => ({
        pavimento: floor.id,
        objetos: floor.records.length,
        contexto: floor.contextMeshes.length,
      })),
    );
    if (unassignedContextMeshes.length)
      console.log(
        "Contexto sem pavimento identificado:",
        unassignedContextMeshes.map((mesh) => mesh.name || mesh.uuid),
      );
    console.groupEnd();
  }
}
async function loadUrl(url, obraId = null, signal) {
  const src = (url || "").trim();
  if (!src) return;
  status("Carregando empreendimento…");
  const modelUrl = new URL(src, location.href);
  const modelPath = modelUrl.pathname;
  obraId ??= modelPath.match(/\/uploads\/model-3d\/obra-(\d+)\//)?.[1];
  const cacheModel =
    modelUrl.origin === location.origin &&
    !modelUrl.searchParams.has("historico") &&
    modelUrl.searchParams.get("obra_id") === String(obraId) &&
    modelUrl.searchParams.get("action") === "modelo_3d_arquivo"
      ? {
          id: modelUrl.searchParams.get("modelo_id"),
          version: modelUrl.searchParams.get("v"),
          obraId: Number(obraId),
        }
      : null;
  const cacheAbort = new AbortController();
  const cacheSignal = signal
    ? AbortSignal.any([signal, cacheAbort.signal])
    : cacheAbort.signal;
  try {
    const loading = loader.loadAsync(src);
    if (cacheModel)
      cacheModel.prefetch = geoEnvironment.prefetchCache(
        cacheModel.obraId,
        cacheModel,
        cacheSignal,
      );
    const gltf = await loading;
    if (signal?.aborted) {
      disposeModelResources(gltf.scene);
      signal.throwIfAborted();
    }
    install(
      gltf,
      decodeURIComponent(src.split("/").pop().split("?")[0]) || src,
      obraId,
      cacheModel,
    );
  } catch (error) {
    cacheAbort.abort();
    throw error;
  }
}
function loadFile(file) {
  if (!file || mapBridge) return;
  const url = URL.createObjectURL(file);
  status("Carregando arquivo…");
  loader.load(
    url,
    (gltf) => {
      install(gltf, file.name);
      if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = url;
    },
    undefined,
    (error) => {
      URL.revokeObjectURL(url);
      console.error(error);
      status(error?.message || "Falha ao abrir arquivo", true);
    },
  );
}
const loadDiagnostic = () =>
  loadUrl($("modelUrl").value).catch((error) => {
    console.error(error);
    status(error.message, true);
  });
$("loadUrl").addEventListener("click", loadDiagnostic);
$("modelUrl").addEventListener("keydown", (e) => {
  if (e.key === "Enter") loadDiagnostic();
});
$("chooseFile").addEventListener("click", () => $("modelFile").click());
$("modelFile").addEventListener("change", (e) => loadFile(e.target.files?.[0]));
$("fit").addEventListener("click", () =>
  activeFloor
    ? fitFloor(activeFloor, false)
    : viewerState.selectedFloor
      ? focusFloor(viewerState.selectedFloor)
      : fitFull(),
);
$("fit").addEventListener("click", () => exploration?.stop(), true);
$("backToProject").addEventListener("click", () =>
  mapBridge?.mapShown ? mapBridge.requestReturn() : leaveFloor(),
);
$("axes").addEventListener("click", (e) => {
  axes.visible = !axes.visible;
  e.currentTarget.textContent = `Eixos: ${axes.visible ? "ligados" : "desligados"}`;
  e.currentTarget.setAttribute("aria-pressed", String(axes.visible));
});
$("grid").addEventListener("click", (e) => {
  grid.visible = !grid.visible;
  e.currentTarget.textContent = `Grade: ${grid.visible ? "ligada" : "desligada"}`;
  e.currentTarget.setAttribute("aria-pressed", String(grid.visible));
});
renderer.domElement.addEventListener("pointerdown", (e) => {
  hideTooltip();
  pickingPointers.add(e.pointerId);
  if (pickingPointers.size > 1) multiPointerGesture = true;
  dragStart = multiPointerGesture
    ? null
    : {
        x: e.clientX,
        y: e.clientY,
        button: e.button,
        measuring: measurements.active,
      };
});
const pickingPointers = new Set();
let multiPointerGesture = false;
function raycastModel(event, measuring = false) {
  if (!modelRoot) return [];
  const rect = renderer.domElement.getBoundingClientRect();
  if (!rect.width || !rect.height) return [];
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  if (measuring) raycaster.layers.enableAll();
  else raycaster.layers.set(PICKING_LAYER);
  return raycaster
    .intersectObjects(
      measuring
        ? modelMeshes
        : activeFloor
          ? activeFloorMeshes
          : allFloorMeshes,
      false,
    )
    .filter((hit) => !hit.object.userData.isShadowCatcher);
}
function pickMeasurement(event) {
  const floorId =
    viewerState.mode === "floor" ? viewerState.selectedFloor?.id : null;
  return (
    raycastModel(event, true).find((hit) => {
      const record = recordByObject.get(hit.object);
      return (
        visibleSurface(hit) &&
        (!floorId || record?.floor === floorId) &&
        (!floorId || wasVisible(hit.object))
      );
    }) || null
  );
}
function pickRecord(event) {
  // Only identified floor objects are pickable; hidden floors and context cannot intercept clicks.
  const hits = raycastModel(event);
  for (const hit of hits) {
    const record = recordByObject.get(hit.object);
    if (
      record &&
      visibleSurface(hit) &&
      wasVisible(hit.object) &&
      (!activeFloor || record.floor === activeFloor.id)
    )
      return record;
  }
  return null;
}
renderer.domElement.addEventListener("pointermove", (event) => {
  if (
    exploration?.engaged ||
    northDefining ||
    transitioning ||
    mapBridge?.busy ||
    !modelRoot ||
    event.buttons
  ) {
    if (measurements.active) measurements.move(null);
    hideTooltip();
    return;
  }
  if (measurements.active) {
    measurements.move(event);
    return;
  }
  const record = pickRecord(event);
  if (activeFloor) {
    const next = record?.floor === activeFloor.id ? record : null;
    if (next?.object.uuid !== hoveredRecord?.object.uuid) {
      hoveredRecord = next;
      viewerState.hoveredFloor = null;
      refreshHighlights();
    }
    showTooltip(next, event);
    status(
      next
        ? `Objeto ${next.object.name} · clique para selecionar`
        : `Pavimento ${floorLabel(activeFloor.id)} · passe o mouse sobre um objeto`,
    );
  } else {
    hideTooltip();
    const next = record
      ? floors.find((floor) => floor.id === record.floor) || null
      : null;
    if (next?.id !== viewerState.hoveredFloor?.id) {
      viewerState.hoveredFloor = next;
      hoveredRecord = null;
      refreshHighlights();
    }
    status(
      next
        ? `Pavimento ${floorLabel(next.id)} · clique para aproximar`
        : `${$("projectName").textContent} · passe o mouse sobre um pavimento`,
    );
  }
});
renderer.domElement.addEventListener("pointerleave", () => {
  measurements.move(null);
  hideTooltip();
  viewerState.hoveredFloor = null;
  hoveredRecord = null;
  refreshHighlights();
  if (measurements.active) return;
  if (activeFloor)
    status(
      `Pavimento ${floorLabel(activeFloor.id)} · passe o mouse sobre um objeto`,
    );
  else if (modelRoot)
    status(
      `${$("projectName").textContent} · passe o mouse sobre um pavimento`,
    );
});
renderer.domElement.addEventListener("pointerup", (e) => {
  const multiPointer = multiPointerGesture;
  pickingPointers.delete(e.pointerId);
  if (!pickingPointers.size) multiPointerGesture = false;
  if (
    multiPointer ||
    exploration?.engaged ||
    northDefining ||
    transitioning ||
    mapBridge?.busy ||
    !dragStart ||
    dragStart.measuring !== measurements.active ||
    dragStart.button !== 0 ||
    Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y) > 5
  ) {
    dragStart = null;
    return;
  }
  dragStart = null;
  if (measurements.active) {
    measurements.choose(pickMeasurement(e)?.point);
    return;
  }
  const record = pickRecord(e);
  if (!record) return;
  if (!activeFloor) {
    const floor = floors.find((item) => item.id === record.floor);
    if (floor) activateFloor(floor);
  } else if (record.floor === activeFloor.id) {
    selectRecord(record);
    showTooltip(record, e);
  }
});
renderer.domElement.addEventListener("pointercancel", (event) => {
  pickingPointers.delete(event.pointerId);
  if (!pickingPointers.size) multiPointerGesture = false;
  measurements.move(null);
  dragStart = null;
  hideTooltip();
  hoveredRecord = null;
  viewerState.hoveredFloor = null;
  refreshHighlights();
});
controls.addEventListener("change", () => {
  if (
    minimumCameraY === null ||
    transitioning ||
    northDefining ||
    viewport.dataset.cameraView === "Inferior"
  )
    return;
  const correction = minimumCameraY - camera.position.y;
  if (correction <= 0) return;
  // O pan também respeita o chão, preservando a direção e a distância da órbita.
  camera.position.y += correction;
  controls.target.y += correction;
  camera.updateMatrixWorld();
});
controls.addEventListener("start", () => {
  hideTooltip();
  hoveredRecord = null;
  viewerState.hoveredFloor = null;
  refreshHighlights();
});
window.addEventListener("blur", () => {
  pickingPointers.clear();
  multiPointerGesture = false;
  dragStart = null;
  measurements.move(null);
  hideTooltip();
  hoveredRecord = null;
  viewerState.hoveredFloor = null;
  refreshHighlights();
});
document.addEventListener("keydown", (event) => {
  if (
    event.key !== "Escape" ||
    event.defaultPrevented ||
    viewerState.mode !== "floor" ||
    measurements.active ||
    northDefining ||
    mapVisible ||
    mapBridge?.busy ||
    document.querySelector("dialog[open]") ||
    event.target.closest('input,textarea,select,[contenteditable="true"]')
  )
    return;
  event.preventDefault();
  void resetBuildingView();
});
viewport.addEventListener("dragover", (e) => {
  e.preventDefault();
  viewport.classList.add("drag");
});
viewport.addEventListener("dragleave", (e) => {
  if (!viewport.contains(e.relatedTarget)) viewport.classList.remove("drag");
});
viewport.addEventListener("drop", (e) => {
  e.preventDefault();
  viewport.classList.remove("drag");
  loadFile(
    [...e.dataTransfer.files].find((f) => /\.(glb|gltf)$/i.test(f.name)),
  );
});
let lastViewportWidth = 0;
let lastViewportHeight = 0;
let resizeViewportTimer = 0;
function resizeViewport() {
  const w = viewport.clientWidth,
    h = viewport.clientHeight;
  if (!w || !h) return;
  if (w === lastViewportWidth && h === lastViewportHeight) return;
  lastViewportWidth = w;
  lastViewportHeight = h;
  hideTooltip();
  renderer.setSize(w, h, false);
  // Esta câmera é ortográfica: left/right fazem o papel do aspect da perspectiva.
  camera.aspect = w / h;
  camera.left = -camera.top * (w / h);
  camera.right = camera.top * (w / h);
  if (!restorePersonScene && !exploration?.flying) updateAerialZoomLimit();
  camera.updateProjectionMatrix();
}
function scheduleResizeViewport() {
  window.clearTimeout(resizeViewportTimer);
  resizeViewportTimer = window.setTimeout(() => {
    resizeViewportTimer = 0;
    resizeViewport();
  }, 80);
}
const layout = document.querySelector(".layout");
layout.addEventListener("transitionend", (event) => {
  if (event.target !== layout || event.propertyName !== "grid-template-columns")
    return;
  window.clearTimeout(resizeViewportTimer);
  resizeViewportTimer = 0;
  resizeViewport();
});
new ResizeObserver(scheduleResizeViewport).observe(viewport);
window.addEventListener("resize", scheduleResizeViewport);
resizeViewport();
exploration = setupExploration({
  viewport,
  scene,
  canvas: renderer.domElement,
  orbitCamera: camera,
  controls,
  disposeResources: disposeModelResources,
  available: () =>
    !!modelRoot &&
    !mapVisible &&
    !transitioning &&
    !northDefining &&
    !measurements.active &&
    !mapBridge?.busy &&
    viewport.dataset.geoState !== "loading",
  getSource: () => ({
    model: modelRoot,
    meshes: modelMeshes,
    group: geoEnvironment.group,
    terrain: geoEnvironment.terrain,
    scope: activeFloor || viewerState.selectedFloor,
    modelSurface: (mesh) =>
      wasVisible(mesh) ? basePersonMaterial(mesh) : null,
  }),
  getFloor: () => activeFloor || viewerState.selectedFloor,
  onModeRequest: (mode) =>
    photo?.active ? photo.selectNavigation(mode) : exploration.selectMode(mode),
  getFlightSource: () => ({
    model: modelRoot,
    bounds: geoEnvironment.bounds,
    meshes: modelMeshes,
    group: geoEnvironment.group,
    terrain: geoEnvironment.terrain,
    modelSurface(mesh) {
      for (let object = mesh; object; object = object.parent) {
        if (!object.visible) return null;
        if (object === modelRoot) break;
      }
      return highlightMaterials.get(mesh) ?? mesh.material;
    },
  }),
  onChange(position, mode) {
    dragStart = null;
    pickingPointers.clear();
    multiPointerGesture = false;
    hideTooltip();
    hoveredRecord = viewerState.hoveredFloor = null;
    if (position) {
      toggleSidebar("left", "Pavimentos", true);
      toggleSidebar("right", "Hub de Inspeção", true);
      clearVisualHighlights();
      if (mode === "josh") restorePersonScene = openPersonScene();
    } else {
      restorePersonScene?.();
      restorePersonScene = null;
      refreshHighlights();
    }
    if (photo?.active) photo.navigationSunPosition = position;
    else solarLighting.setExplorerPosition(position);
    resizeViewport();
    if (!position && mode === "seagull") updateAerialZoomLimit();
  },
});

function basePersonMaterial(mesh) {
  return (
    floorVisibility?.materials.get(mesh) ??
    contextMaterials.get(mesh) ??
    highlightMaterials.get(mesh) ??
    mesh.material
  );
}

function openPersonScene() {
  // The cutaway helps pick an interior floor. Walk through the complete model,
  // then put back the exact cutaway and inspection aids on exit.
  const visibility = new Map();
  const materials = new Map();
  if (activeFloor || viewerState.selectedFloor) {
    modelRoot.traverse((object) => {
      visibility.set(object, {
        visible: object.visible,
        castShadow: object.castShadow,
      });
      object.visible = originalVisibility.get(object) ?? object.visible;
      if (!object.isMesh) return;
      const base = basePersonMaterial(object);
      if (base !== object.material) {
        materials.set(object, object.material);
        object.material = base;
      }
      const surfaces = Array.isArray(base) ? base : [base];
      object.castShadow = surfaces.some(solarOpaqueMaterial);
    });
  }
  const helpers = [axes, grid, measurements.group, northIndicator.environment];
  const helperStates = helpers.map((object) => object.visible);
  helpers.forEach((object) => {
    object.visible = false;
  });
  return () => {
    for (const [object, state] of visibility) Object.assign(object, state);
    for (const [mesh, material] of materials) mesh.material = material;
    helpers.forEach((object, index) => {
      object.visible = helperStates[index];
    });
  };
}
if ($("flowSpatialWorkspace")) {
  photo = new PhotoStudio({
    viewport,
    exploration,
    solar: solarLighting,
    orbitalCamera: () => camera,
    orbitalTarget: () => controls.target,
    setOrbitEnabled: (value) => {
      controls.enabled =
        value && !mapVisible && !northDefining && !exploration.engaged;
    },
    model: () => modelRoot,
    floor: () => activeFloor?.id || viewerState.selectedFloor?.id || null,
    reference: () => ({
      config: geoEnvironment.config && { ...geoEnvironment.config },
      environmentToScene: geoEnvironment.group?.matrixWorld.toArray() ?? null,
    }),
  });
  const launcher = document.createElement("div");
  launcher.className = "photo-launch hud-group";
  launcher.setAttribute("role", "group");
  launcher.setAttribute("aria-label", "Navegação e fotografia");
  const divider = document.createElement("span");
  divider.className = "hud-divider";
  divider.setAttribute("aria-hidden", "true");
  viewport.append(launcher);
  launcher.append(viewport.querySelector(".hud-modes"), divider, photo.trigger);
  const setPhotoControls = (value) => {
    for (const el of document.querySelectorAll(
      ".side,.viewtools,.floor-popover,.person-camera-controls,.exploration-pad",
    ))
      el.inert = value;
  };
  photo.listeners.addEventListener("enter", () => setPhotoControls(true));
  photo.listeners.addEventListener("exit", () => setPhotoControls(false));
}
(function animate(now = performance.now()) {
  requestAnimationFrame(animate);
  exploration.syncModeAvailability();
  const explorerCamera = photo?.tick(now) || exploration.update(now);
  $("backToProject").disabled =
    measurements.active || northDefining || !!mapBridge?.busy;
  $("resetBuildingView").disabled =
    measurements.active || northDefining || !!mapBridge?.busy || mapVisible;
  measurements.setAvailable(
    !!modelRoot &&
      !mapVisible &&
      !northDefining &&
      !transitioning &&
      !mapBridge?.busy &&
      !exploration.engaged,
  );
  if (!mapVisible) {
    if (
      !transitioning &&
      !northDefining &&
      !exploration.flying &&
      !explorerCamera
    )
      controls.update();
    northIndicator.update(explorerCamera || camera);
    solarLighting.update(explorerCamera || camera, now);
    geoEnvironment.update(now);
    viewerEnvironment.tick();
    measurements.update(explorerCamera || camera);
    if (lightingDiagnostic) {
      lightingDiagnostic.render(
        explorerCamera || camera,
        modelRoot,
        modelSource,
        {
          now,
          busy:
            transitioning ||
            northDefining ||
            exploration.engaged ||
            !!mapBridge?.busy,
        },
      );
    } else renderer.render(scene, explorerCamera || camera);
  } else {
    lightingDiagnostic?.reset();
  }
})();
toggleSidebar("left", "Pavimentos", true);
toggleSidebar("right", "Hub de Inspeção", true);
if (params.has("src") && !params.has("obra_id")) {
  if (lightingDiagnostic) {
    solarLighting.setConfig({
      latitude: -23.5505,
      longitude: -46.6333,
      norte_graus: 0,
      timezone: "America/Sao_Paulo",
    });
    lightingDiagnostic.showReferenceLocation();
  }
  $("modelUrl").value = params.get("src");
  loadDiagnostic();
} else {
  axes.visible = grid.visible = false;
  $("axes").textContent = "Eixos: desligados";
  $("grid").textContent = "Grade: desligada";
  mapBridge = new EmpreendimentoMapBridge({
    prefetchSpatial: geoEnvironment.serverCache && !geoEnvironment.surfaceDebug,
    loadModel: loadUrl,
    modelReady: () => {
      photoLibrary?.invalidate();
      photoLibrary
        ?.onModel()
        .catch((error) => FlowAlert.error({ message: error.message }));
    },
    clearModel,
    enterFloor,
    findFloor: (id) => floors.find((floor) => floor.id === id),
    leaveFloor,
    focusFloor,
    status,
    refreshTree: () => {
      renderTree();
      if (viewerState.selectedFloor && !activeFloor)
        openFloorPopover(viewerState.selectedFloor);
    },
    highlight: (floor) => {
      viewerState.selectedFloor = floor;
      viewerState.hoveredFloor = null;
      refreshHighlights();
    },
    setMapVisible: (value) => {
      if (value) exploration.stop();
      mapVisible = value;
      solarLighting.setMapVisible(value);
      northIndicator.setMapVisible(value);
      measurements.setSuspended(value);
      controls.enabled = !value;
    },
    spatial: {
      setConfig: (config, error) => {
        solarLighting.setConfig(config, error);
        geoEnvironment.setConfig(config);
      },
      setNorth: (degrees, defining = false) =>
        northIndicator.set(degrees, defining),
      setDefining: (value) => {
        if (value) exploration.stop();
        northDefining = value;
        measurements.setSuspended(value);
        solarLighting.setSuspended(value);
        viewport.classList.toggle("north-defining", value);
        dragStart = null;
        hideTooltip();
        viewerState.hoveredFloor = null;
        hoveredRecord = null;
        refreshHighlights();
        if (value) {
          northPreviousControls = controls.enabled;
          controls.enabled = false;
        } else controls.enabled = northPreviousControls;
      },
    },
  });
  if (photo)
    photoLibrary = new PhotoLibrary(
      photo,
      mapBridge,
      async (state) => {
        if (
          photo.active &&
          photo.sourceMode === state.source &&
          photo.floor() === state.floor
        )
          return;
        if (photo.active) await photo.exit(true);
        exploration.stop();
        if (viewport.dataset.geoState === "loading") {
          const root = modelRoot;
          await new Promise((resolve, reject) => {
            const observer = new MutationObserver(() => {
              if (viewport.dataset.geoState === "loading" && modelRoot === root)
                return;
              observer.disconnect();
              clearTimeout(deadline);
              resolve();
            });
            const deadline = setTimeout(() => {
              observer.disconnect();
              reject(
                new Error(
                  "O entorno ainda está carregando. Abra o enquadramento novamente quando a navegação estiver disponível.",
                ),
              );
            }, 30000);
            observer.observe(viewport, {
              attributes: true,
              attributeFilter: ["data-geo-state"],
            });
          });
          if (modelRoot !== root)
            throw new Error("O modelo mudou durante a abertura da fotografia.");
        }
        const floor = floors.find((item) => item.id === state.floor);
        if (floor) await focusFloor(floor);
        else if (activeFloor || viewerState.selectedFloor)
          await resetBuildingView();
        const anchor = state.anchor && {
          ...state.anchor,
          position: new THREE.Vector3().fromArray(state.anchor.position),
        };
        await exploration.selectMode(state.source, anchor);
        if (!photo.enter())
          throw new Error(
            "A posição de navegação está indisponível. Posicione a câmera neste modelo e abra o enquadramento novamente.",
          );
      },
      () =>
        renderPhoto({
          studio: photo,
          renderer,
          scene,
          helpers: [
            axes,
            grid,
            northIndicator.group,
            northIndicator.environment,
            measurements.group,
            solarLighting.projection.root,
            solarLighting.marker,
            ...highlightHelpers,
          ],
          credits: [geoEnvironment.attribution, geoEnvironment.demAttribution]
            .filter((a) => !a.hidden)
            .map((a) => a.textContent),
        }),
    );
  mapBridge.start();
}

// ViewCube: ações acessíveis com o mesmo enquadramento e transição da navegação.
const viewCube = document.createElement("nav");
viewCube.className = "spatial-viewcube";
viewCube.setAttribute("aria-label", "ViewCube: orientação da câmera");
const cubeViews = [
  ["Superior", [0, 1, 0], [0, 0, -1]],
  ["Frente", [0, 0, 1]],
  ["Trás", [0, 0, -1]],
  ["Esquerda", [-1, 0, 0]],
  ["Direita", [1, 0, 0]],
  ["Inferior", [0, -1, 0], [0, 0, 1]],
  ["Perspectiva", [1.15, 0.85, 1.25]],
];
for (const [label, direction, up = [0, 1, 0]] of cubeViews) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.setAttribute("aria-label", "Vista " + label.toLowerCase());
  button.addEventListener("click", async () => {
    if (!modelRoot || transitioning || northDefining || mapBridge?.busy) return;
    exploration.stop();
    const focusedFloor = activeFloor || viewerState.selectedFloor;
    const bounds = focusedFloor
      ? floorBounds(focusedFloor)
      : visibleModelBounds(modelRoot);
    if (bounds.isEmpty()) return;
    const pose = cameraPoseFor(
      bounds,
      label === "Superior" || label === "Inferior",
    );
    pose.position
      .copy(pose.target)
      .add(
        new THREE.Vector3(...direction)
          .normalize()
          .multiplyScalar(pose.height * 2),
      );
    pose.up.set(...up);
    pose.bottom = label === "Inferior";
    await transitionCamera(pose);
    viewCube
      .querySelectorAll("button")
      .forEach((item) =>
        item.setAttribute("aria-pressed", String(item === button)),
      );
  });
  viewCube.append(button);
}
// Keep the original controls and their state even when their HUD panel is closed.
const toolsBar = viewport.querySelector(".viewtools");
const more = document.createElement("details");
more.className = "hud-more";
more.innerHTML = `<summary class="btn">Configurações</summary>
  <div class="hud-menu">
    <button type="button" data-open-side="left" aria-controls="leftSidebar" aria-expanded="false">Pavimentos</button>
    <button type="button" data-open-side="right" aria-controls="rightSidebar" aria-expanded="false">Inspeção e medição</button>
  </div>`;
toolsBar.append(more);
const menu = more.querySelector(".hud-menu");
menu.append($("axes"), $("grid"), viewCube);
const solarShortcut = document.createElement("button");
solarShortcut.type = "button";
solarShortcut.textContent = "Sol";
solarShortcut.setAttribute("aria-controls", "solarPanel");
more.before(solarShortcut);
solarShortcut.addEventListener("click", () => {
  more.open = false;
  measurements.solarButton.click();
});
function openSide(side) {
  more.open = false;
  toggleSidebar(
    side,
    side === "left" ? "Pavimentos" : "Hub de Inspeção",
    false,
  );
  $(side + "Sidebar")
    .querySelector(".sidebar-toggle")
    .focus({ preventScroll: true });
}
for (const item of menu.querySelectorAll("[data-open-side]"))
  item.addEventListener("click", () => {
    if (item.dataset.openSide === "right") measurements.inspectButton.click();
    openSide(item.dataset.openSide);
  });
measurements.inspector.addEventListener("inspection-focus", () =>
  openSide("right"),
);
document.addEventListener("pointerdown", (event) => {
  if (more.open && !more.contains(event.target)) more.open = false;
});
more.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  more.open = false;
  more.querySelector("summary").focus();
  event.stopPropagation();
});
viewCube.addEventListener("click", () => {
  more.open = false;
});
const floorSide = $("leftSidebar");
floorSide.querySelector(".head").after($("floorSwitcher"));
if (mapBridge) {
  $("rightSidebar").append($("status"));
  $("status").setAttribute("role", "status");
  toolsBar.classList.add("hud-group");
  toolsBar.setAttribute("role", "group");
  toolsBar.setAttribute("aria-label", "Visualização 3D");
  hudTool($("fit"), "expand", "Enquadrar");
  hudTool(textureToggle, "layer-group", "Texturas", "Texturas do terreno");
  hudTool(solarShortcut, "sun", "Sol", "Configurações do sol");
  hudTool(
    more.querySelector("summary"),
    "sliders",
    "Configurações de visualização",
  );
  menu.classList.add("hud-panel");
  const inspector = measurements.inspector;
  const syncSolarShortcut = () => {
    solarShortcut.setAttribute(
      "aria-expanded",
      String(
        inspector.dataset.section === "solar" &&
          !inspector.classList.contains("is-collapsed"),
      ),
    );
  };
  syncSolarShortcut();
  new MutationObserver(syncSolarShortcut).observe(inspector, {
    attributes: true,
    attributeFilter: ["data-section", "class"],
  });
  setupHudTooltips($("flowSpatialWorkspace"));
}
