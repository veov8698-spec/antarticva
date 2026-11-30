import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const CHROME = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const GAME_URL = process.env.GAME_URL || "http://127.0.0.1:4173/";
const DEBUG_PORT = Number(process.env.CHROME_DEBUG_PORT || 9223);
const OUT = path.resolve("qa/output");
const QUALITY = process.env.QA_QUALITY || "low";
const RESOLUTION = Number(process.env.QA_RESOLUTION || 0.65);
const VIEW_WIDTH = Number(process.env.QA_WIDTH || 960);
const VIEW_HEIGHT = Number(process.env.QA_HEIGHT || 540);
await mkdir(OUT, { recursive: true });

const profile = path.join(os.tmpdir(), `antarctica-chrome-${process.pid}`);
const chrome = spawn(CHROME, [
  "--headless=new",
  `--remote-debugging-port=${DEBUG_PORT}`,
  `--user-data-dir=${profile}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-dev-shm-usage",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--disable-backgrounding-occluded-windows",
  "--use-angle=swiftshader",
  "--enable-unsafe-swiftshader",
  `--window-size=${VIEW_WIDTH},${VIEW_HEIGHT}`,
  GAME_URL,
], { stdio: "ignore" });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitHttp(url, timeout = 30000) {
  const start = Date.now();
  let lastError;
  while (Date.now() - start < timeout) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw lastError || new Error(`Timeout waiting for ${url}`);
}

class Cdp {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new Error(`${pending.method}: ${message.error.message}`));
        else pending.resolve(message.result);
      } else {
        this.events.push(message);
      }
    });
  }
  send(method, params = {}, timeout = 120000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression, timeout = 120000) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    }, timeout);
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || "Evaluation failed");
    }
    return result.result?.value;
  }
  close() {
    this.ws.close();
  }
}

let cdp;
const report = { url: GAME_URL, quality: QUALITY, resolution: RESOLUTION, viewport: [VIEW_WIDTH, VIEW_HEIGHT], scenarios: [], console: [], status: "started" };
try {
  await waitHttp(`http://127.0.0.1:${DEBUG_PORT}/json/version`);
  const targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
  const page = targets.find((target) => target.type === "page");
  if (!page) throw new Error("No Chromium page target");
  cdp = new Cdp(page.webSocketDebuggerUrl);
  await cdp.open();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Log.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: VIEW_WIDTH, height: VIEW_HEIGHT, deviceScaleFactor: 1, mobile: false,
  });
  await cdp.send("Page.navigate", { url: GAME_URL });

  const readyStart = Date.now();
  let ready = false;
  while (Date.now() - readyStart < 240000) {
    ready = await cdp.eval("Boolean(window.__antarctica?.ready)");
    if (ready) break;
    const loadError = await cdp.eval("document.body?.innerText.includes('Erro ao carregar o mundo') ? document.body.innerText : ''");
    if (loadError) throw new Error(loadError);
    await sleep(1000);
  }
  if (!ready) throw new Error("Game did not become ready in 240s");
  report.readyMs = Date.now() - readyStart;

  await cdp.eval(`(async () => {
    const e = window.__antarctica;
    const enter = [...document.querySelectorAll("button")].find((b) => b.textContent?.includes("Iniciar exploração"));
    if (!enter) throw new Error("Start button not found");
    enter.click();
    await new Promise((resolve) => setTimeout(resolve, 150));
    e.skipCutscene();
    e.set({ quality: "${QUALITY}", resolutionScale: ${RESOLUTION}, bloom: ${QUALITY !== "low"}, autoTime: false, hour: 13, dayOfYear: 12, snow: 0.08, wind: 0.12, fog: 0.04, cloud: 0.15, particleDensity: 0.4, cameraMode: "first" });
    return true;
  })()`);
  await sleep(1800);
  report.initialFootprintTexels = await cdp.eval(`(() => {
    const data = window.__antarctica.foot.data;
    let count = 0;
    for (let i = 0; i < data.length; i++) if (data[i] > 0) count++;
    return count;
  })()`);
  report.particles = await cdp.eval(`(() => {
    const layers = window.__antarctica.particles.layers.map((layer) => ({
      kind: layer.kind,
      allocated: layer.count,
      drawn: layer.pts.geometry.drawRange.count,
      visible: layer.pts.visible,
      density: layer.mat.uniforms.uDensity.value,
      alpha: layer.mat.uniforms.uAlpha.value,
    }));
    return { layers, allocated: layers.reduce((n, l) => n + l.allocated, 0), drawn: layers.reduce((n, l) => n + l.drawn, 0) };
  })()`);

  report.weather = [];
  for (const level of ["passive", "normal", "medium", "extreme"]) {
    const metrics = await cdp.eval(`(() => {
      const e = window.__antarctica, w = e.weather.s;
      e.stop();
      e.set({ weatherLevel: "${level}", dynamicWeather: false });
      const steps = "${level}" === "extreme" ? 110 : "${level}" === "medium" ? 80 : 65;
      for (let i = 0; i < steps; i++) e.stepSim(0.1);
      e.scene.updateMatrixWorld(true);
      e.camera.updateMatrixWorld();
      e.post.render(0.1);
      return {
        level: "${level}",
        snow: w.snow,
        wind: w.wind,
        fog: w.fog,
        cloud: w.cloud,
        storm: w.storm,
        visibility: w.visibility,
        windSpeed: w.windSpeed,
        particlesDrawn: e.particles.layers.reduce((n, l) => n + l.pts.geometry.drawRange.count, 0),
      };
    })()`);
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    const name = `weather-${level}.png`;
    await writeFile(path.join(OUT, name), Buffer.from(screenshot.data, "base64"));
    report.weather.push({ ...metrics, screenshot: name });
  }
  await cdp.eval(`window.__antarctica.set({ weatherLevel: "normal", snow: 0.08, wind: 0.12, fog: 0.04, cloud: 0.15, particleDensity: 0.4 }); window.__antarctica.start();`);

  report.caves = [];
  for (const id of ["wet_rock_coast", "blue_ice_shelf"]) {
    await cdp.eval(`window.__antarctica.teleport("${id === "wet_rock_coast" ? "wet_cave" : "ice_cave"}")`);
    await sleep(2200);
    const metrics = await cdp.eval(`(() => {
      const e = window.__antarctica;
      const cave = e.caves.caves.find((c) => c.def.id === "${id}");
      const node = cave.nodes[Math.floor((cave.nodes.length - 1) * 0.65)];
      e.player.teleport(node.x, node.z, cave.def.yaw);
      e.player.pos.y = node.y + 0.05;
      e.player.applyCamera(e.camera, 68, 10);
      for (let i = 0; i < 45; i++) e.stepSim(1 / 60);
      const floor = e.caves.getWalkSurface(node.x, node.z, node.y);
      const env = e.caves.sampleEnvironment(node.x, node.y + 0.4, node.z);
      e.scene.updateMatrixWorld(true);
      e.camera.updateMatrixWorld();
      e.post.render(1 / 60);
      return {
        id: "${id}",
        floor,
        interior: env.interior,
        shelter: env.shelter,
        light: env.light,
        visibility: env.visibility,
        stats: { ...e.caves.stats },
        exposure: e.renderer.toneMappingExposure,
        contextLost: e.renderer.getContext().isContextLost(),
      };
    })()`);
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    const name = `cave-${id}.png`;
    await writeFile(path.join(OUT, name), Buffer.from(screenshot.data, "base64"));
    report.caves.push({ ...metrics, screenshot: name });
  }

  report.rivers = [];
  for (const id of ["espelho-flow", "degelo-flow"]) {
    const metrics = await cdp.eval(`(() => {
      const e = window.__antarctica;
      const river = e.rivers.get("${id}");
      const s = river.samples[Math.floor(river.samples.length / 2)];
      e.player.teleport(s.x, s.z, 0);
      for (let i = 0; i < 20; i++) e.stepSim(1 / 60);
      const hit = e.rivers.query(s.x, s.z);
      e.scene.updateMatrixWorld(true);
      e.camera.updateMatrixWorld();
      e.post.render(1 / 60);
      return {
        id: "${id}",
        hit: hit ? { riverId: hit.river.def.id, d: hit.d, width: hit.width, level: hit.level, terrainH: hit.terrainH, depth: hit.depth, flowX: hit.flowX, flowY: hit.flowY, flowZ: hit.flowZ, t: hit.t } : null,
        surfaceKind: e.player.surface.kind,
        waterDepth: e.player.surface.waterDepth,
        meshVisible: river.mesh.visible,
        triangles: river.mesh.geometry.index.count / 3,
        contextLost: e.renderer.getContext().isContextLost(),
      };
    })()`);
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    const name = `river-${id}.png`;
    await writeFile(path.join(OUT, name), Buffer.from(screenshot.data, "base64"));
    report.rivers.push({ ...metrics, screenshot: name });
  }

  report.forest = await cdp.eval(`(() => {
    const e = window.__antarctica;
    const candidates = [[900,-700],[2500,1300],[-6600,-200],[-3000,2000],[4000,5000],[-9000,7000],[-17500,18000]];
    let selected = null;
    for (const [x,z] of candidates) {
      e.player.teleport(x,z,0);
      for (let i = 0; i < 14; i++) e.forest.update(e.player.pos, 80);
      if (e.forest.stats.trees > 0) { selected = { x,z }; break; }
    }
    if (!selected) return { trees: 0, candidates: candidates.length, contextLost: e.renderer.getContext().isContextLost() };
    e.player.applyCamera(e.camera, 68, 10);
    e.scene.updateMatrixWorld(true);
    e.camera.updateMatrixWorld();
    e.post.render(1 / 60);
    return {
      selected,
      trees: e.forest.stats.trees,
      cells: e.forest.cache.size,
      variants: e.forest.foliage.map((m, i) => ({ variant: i, count: m.count, triangles: m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3, castShadow: m.castShadow })),
      contextLost: e.renderer.getContext().isContextLost(),
    };
  })()`);
  {
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(path.join(OUT, "forest-snow.png"), Buffer.from(screenshot.data, "base64"));
  }

  for (const distance of [5, 2, 0.75]) {
    await cdp.eval(`(() => {
      const e = window.__antarctica;
      const c = e.cutscene.getWreckCenter();
      const x = c.x + ${distance} * 0.7071;
      const z = c.z + ${distance} * 0.7071;
      const yaw = Math.atan2(-(c.x - x), -(c.z - z));
      e.player.teleport(x, z, yaw);
      e.player.pitch = -0.04;
      e.set({ cameraMode: "first" });
      return { x, z, yaw, fire: { x: c.x, y: c.y, z: c.z } };
    })()`);
    await sleep(900);
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    const name = `fire-${QUALITY}-${String(distance).replace(".", "_")}m.png`;
    await writeFile(path.join(OUT, name), Buffer.from(screenshot.data, "base64"));
    const metrics = await cdp.eval(`(async () => {
      const e = window.__antarctica;
      const samples = [];
      let last = performance.now();
      for (let i = 0; i < 6; i++) {
        await new Promise(requestAnimationFrame);
        const now = performance.now();
        samples.push(now - last);
        last = now;
      }
      const sorted = samples.slice(1).sort((a, b) => a - b);
      const c = e.cutscene.getWreckCenter();
      return {
        distance: e.camera.position.distanceTo(c),
        camera: e.camera.position.toArray(),
        exposure: e.renderer.toneMappingExposure,
        bloom: { enabled: e.post.bloom.enabled, strength: e.post.bloom.strength, threshold: e.post.bloom.threshold },
        fireLight: e.cutscene.fx.fireLight.intensity,
        frameMedianMs: sorted[Math.floor(sorted.length / 2)],
        frameMaxMs: Math.max(...samples.slice(1)),
        reportedFps: e.makeHud().fps,
        drawCalls: e.renderer.info.render.calls,
        triangles: e.renderer.info.render.triangles,
        contextLost: e.renderer.getContext().isContextLost(),
      };
    })()`);
    report.scenarios.push({ requestedDistance: distance, screenshot: name, ...metrics });
  }

  await cdp.eval(`(() => {
    const e = window.__antarctica;
    const c = e.cutscene.getWreckCenter();
    e.player.teleport(c.x + 1000, c.z + 1000, 0);
    for (let i = 0; i < 12; i++) e.stepSim(0.1);
  })()`);
  await sleep(1000);
  report.fireFar = await cdp.eval(`(() => {
    const fx = window.__antarctica.cutscene.fx;
    return {
      simulationActive: fx.simulationActive,
      smokeVisible: fx.smoke.points.visible,
      flamesVisible: fx.flames.points.visible,
      sparksVisible: fx.sparks.points.visible,
      lightIntensity: fx.fireLight.intensity,
    };
  })()`);
  await cdp.eval(`(() => {
    const e = window.__antarctica;
    const c = e.cutscene.getWreckCenter();
    e.player.teleport(c.x + 2, c.z + 2, Math.PI * 0.75);
  })()`);

  // Coleta real do primeiro sinalizador com o estado gather e avanço determinístico.
  report.features = await cdp.eval(`(() => {
    const e = window.__antarctica;
    e.stop();
    const flare = e.flares.flares[0];
    e.set({ autoTime: false, hour: 23.2, dayOfYear: 120 });
    e.player.teleport(flare.group.position.x, flare.group.position.z, 0);
    e.stepSim(1 / 60, true);
    e.tryGatherNearby();
    for (let i = 0; i < 100; i++) e.stepSim(1 / 60);
    const item = e.inventory.slots.find((s) => s?.id === "signal_flare");
    const seatMeshes = [];
    e.cutscene.rig.root.traverse((o) => { if (o.geometry?.userData.seatRowsWidened) seatMeshes.push(o.name); });
    const entryWorld = e.player.pos.clone().set(-0.4, 1.13, -0.1605).applyMatrix4(e.cutscene.frontHalf.matrixWorld);
    const entrySurface = e.cutscene.getWalkSurface(entryWorld.x, entryWorld.z, entryWorld.y);
    e.player.pos.copy(entryWorld);
    e.cutscene.pushOut(e.player.pos, 0.38);
    const local = e.player.pos.clone().applyMatrix4(e.cutscene.invFrontMat);
    e.character.setHeadVisible(true);
    e.player.cameraMode = "third";
    e.player.applyCamera(e.camera, 68, 10);
    e.scene.updateMatrixWorld(true);
    e.camera.updateMatrixWorld();
    e.post.render(1 / 60);
    return {
      planeScale: e.cutscene.rig.root.scale.x,
      seatMeshes,
      frontRestY: e.cutscene.frontRest.y,
      rearRestY: e.cutscene.rearRest.y,
      entrySurface,
      aisleLocalZ: local.z,
      aisleExpected: [-0.444 + 0.38 / 1.60, 0.123 - 0.38 / 1.60],
      flareCount: e.flares.flares.length,
      flareCollected: flare.collected,
      flareInInventory: item ? { id: item.id, qty: item.qty } : null,
      heldActive: e.flares.heldActive,
      heldVisible: e.flares.heldGroup.visible,
      heldLightIntensity: e.flares.heldLight.intensity,
      heldLightCastShadow: e.flares.heldLight.castShadow,
      heldShadowSize: e.flares.heldLight.shadow.mapSize.x,
      pendingFlare: e.pendingFlare,
      characterCastShadow: e.character.characterMeshes.every((m) => m.castShadow),
    };
  })()`);
  {
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(path.join(OUT, "flare-held.png"), Buffer.from(screenshot.data, "base64"));
  }

  // Validação determinística dos rigs/clips, sem depender do FPS do rasterizador por software.
  report.character = await cdp.eval(`(() => {
    const e = window.__antarctica;
    e.stop();
    const c = e.character;
    const p = e.player;
    c.setVisible(true);
    c.setHeadVisible(true);
    p.cameraMode = "third";
    p.mode = "walk";
    const states = [...c.actions.keys()];
    const checked = [];
    for (const state of states) {
      const motion = { ...p.getCharacterMotion(), state, speed: state.includes("run") || state === "run" ? 5.4 : 2.4, onGround: true, injured: 0, swim: false, climbing: false };
      for (let i = 0; i < 18; i++) c.update(1 / 60, p.pos, p.charYaw, motion);
      let finite = true;
      c.root.traverse((o) => { if (o.isBone && o.matrixWorld.elements.some((v) => !Number.isFinite(v))) finite = false; });
      checked.push({ state, finite });
    }
    const capturePose = (state) => {
      const motion = { ...p.getCharacterMotion(), state, speed: state === "run" ? 5.4 : 0, onGround: true, injured: 0, swim: false, climbing: false };
      for (let i = 0; i < 180; i++) c.update(1 / 60, p.pos, p.charYaw, motion);
      p.mode = state === "run" ? "run" : "walk";
      p.speed = motion.speed;
      p.applyCamera(e.camera, 68, 10);
      e.scene.updateMatrixWorld(true);
      e.camera.updateMatrixWorld();
      e.post.render(1 / 60);
      const head = c.headBone.getWorldPosition(c.headBone.position.clone());
      let rightHand;
      c.suitRoot.traverse((o) => {
        if (o.isBone && o.name.replace(/^mixamorig\d*:?/, "") === "RightHand") rightHand = o;
      });
      if (!rightHand) throw new Error("RightHand bone not found in character hierarchy");
      const hand = rightHand.getWorldPosition(rightHand.position.clone());
      const headLocal = c.root.worldToLocal(head.clone());
      const handLocal = c.root.worldToLocal(hand.clone());
      return {
        state,
        faceShieldRemoved: !("runShield" in c),
        handRelativeToHead: handLocal.sub(headLocal).toArray(),
        fingerMaxErrorRadians: Math.max(...c.fingerCurls.map((f) => f.bone.quaternion.angleTo(f.q))),
        fingerMeanErrorRadians: c.fingerCurls.reduce((sum, f) => sum + f.bone.quaternion.angleTo(f.q), 0) / c.fingerCurls.length,
        fingerTargets: c.fingerCurls.length,
        bones: (() => { let n = 0; c.root.traverse((o) => { if (o.isBone) n++; }); return n; })(),
      };
    }
    return {
      clips: checked,
      bodyScale: c.pivot.scale.toArray(),
      backpackProceduralRemoved: !("backpackBone" in c),
      skinnedBounds: c.characterMeshes.map((m) => ({ frustumCulled: m.frustumCulled, castShadow: m.castShadow, radius: m.boundingSphere?.radius ?? m.geometry.boundingSphere?.radius })),
      injuredTargets: ["injuredIdle", "injuredWalk", "injuredRun"].map((state) => ({ state, target: c.resolveClipTarget({ ...p.getCharacterMotion(), state, injured: 0.9 }) })),
      idle: capturePose("idle"),
      run: capturePose("run"),
    };
  })()`);
  for (const pose of ["idle", "run"]) {
    await cdp.eval(`(() => {
      const e = window.__antarctica;
      const c = e.character, p = e.player;
      const state = "${pose}";
      const motion = { ...p.getCharacterMotion(), state, speed: state === "run" ? 5.4 : 0, onGround: true, injured: 0, swim: false, climbing: false };
      for (let i = 0; i < 180; i++) c.update(1 / 60, p.pos, p.charYaw, motion);
      p.mode = state === "run" ? "run" : "walk";
      p.speed = motion.speed;
      p.applyCamera(e.camera, 68, 10);
      e.scene.updateMatrixWorld(true);
      e.camera.updateMatrixWorld();
      e.post.render(1 / 60);
    })()`);
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(path.join(OUT, `character-${pose}.png`), Buffer.from(screenshot.data, "base64"));
  }

  await cdp.eval(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true }))`);
  await sleep(350);
  const captureInventory = async (label) => {
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(path.join(OUT, `inventory-${label}.png`), Buffer.from(screenshot.data, "base64"));
    return cdp.eval(`(() => {
      const menu = document.querySelector("#tactical-menu");
      const layout = document.querySelector(".ant-inventory-layout");
      const panel = document.querySelector(".ant-inventory-panel");
      const rect = menu?.getBoundingClientRect();
      return {
        viewport: [innerWidth, innerHeight],
        menuPresent: Boolean(menu),
        menuFits: rect ? rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight : false,
        documentHorizontalOverflow: document.documentElement.scrollWidth > innerWidth,
        layoutScrollWidth: layout?.scrollWidth,
        layoutClientWidth: layout?.clientWidth,
        panelScrollWidth: panel?.scrollWidth,
        panelClientWidth: panel?.clientWidth,
        focusedElement: document.activeElement?.id || document.activeElement?.className,
      };
    })()`);
  };
  report.ui = [await captureInventory("desktop")];
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await sleep(350);
  report.ui.push(await captureInventory("mobile"));
  await cdp.eval(`document.querySelector("#tactical-tab-map")?.click()`);
  await sleep(250);
  report.teleportMenu = await cdp.eval(`(() => ({
    destinations: document.querySelectorAll(".ant-teleport-button").length,
    mapVisible: Boolean(document.querySelector("#teleport-title")),
  }))()`);
  {
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
    await writeFile(path.join(OUT, "map-teleports.png"), Buffer.from(screenshot.data, "base64"));
  }
  await cdp.eval(`[...document.querySelectorAll(".ant-teleport-button")].find((b) => b.textContent.includes("Floresta Nevada"))?.click()`);
  await sleep(250);
  report.teleportMenu.travelledToForest = await cdp.eval(`(() => {
    const e = window.__antarctica;
    return { x: e.player.pos.x, z: e.player.pos.z, menuClosed: !document.querySelector("#tactical-menu") };
  })()`);

  report.status = "ok";
} catch (error) {
  report.status = "failed";
  report.error = error?.stack || String(error);
  console.error(report.error);
} finally {
  if (cdp) {
    const interesting = cdp.events.filter((event) =>
      event.method === "Runtime.exceptionThrown" ||
      event.method === "Log.entryAdded" ||
      (event.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(event.params?.type))
    );
    report.console = interesting;
    cdp.close();
  }
  await writeFile(path.join(OUT, `browser-report-${QUALITY}.json`), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ status: report.status, readyMs: report.readyMs, scenarios: report.scenarios, error: report.error, consoleEvents: report.console.length }, null, 2));
  try { chrome.kill(); } catch { /* process already closed */ }
}
