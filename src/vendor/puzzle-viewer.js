import * as THREE from "three";
import { OUTLINE_COLOR } from "./viewer-colors.js";
import { FACES, solvedState } from "./puzzle.js";
import { ViewControls } from "./view-controls.js";
import { PuzzleMeshes } from "./puzzle-meshes.js";
import { fitCameraToMeshes } from "./camera-framing.js";
import { InspectionProjection } from "./inspection-projection.js";
import { HOME_POSITION, defaultCifRotation } from "./orientation.js";
import { seekCursor } from "../playback-timeline.js";

// A self-contained viewer for checkpoint editing and recorded solves.
export class PuzzleViewer {
  constructor(host, { onSelect = null, showBackStickers = true, fitToView = false } = {}) {
    this.fitToView = fitToView;
    this.host = host;
    this.onSelect = onSelect;
    this.size = 3;
    this.state = solvedState(3);
    this.selection = new Set();
    this.meshes = [];
    this.scene = new THREE.Scene();
    this.bodies = [];
    this.showBackStickers = showBackStickers;
    this.animating = false;
    this.projection = new InspectionProjection(this.scene);
    this.projectionColors = Object.fromEntries(
      FACES.map((f) => [f.name, f.color]),
    );
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    this.camera.position
      .copy(HOME_POSITION)
      .multiplyScalar(showBackStickers ? 0.92 : 0.78);
    this.camera.lookAt(0, 0, 0);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    host.append(this.renderer.domElement);
    this.renderer.domElement.addEventListener("pointerdown", () => this.cancelViewAnimation());
    this.renderer.domElement.addEventListener("wheel", () => this.cancelViewAnimation(), { passive: true });
    this.renderer.domElement.setAttribute(
      "aria-label",
      onSelect
        ? "Orbitable FTO. Drag to orbit; click a piece to select it."
        : "Recorded FTO solve",
    );
    this.materials = FACES.map(
      (face) =>
        new THREE.MeshBasicMaterial({
          color: face.color,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
    );
    this.bodyMaterial = new THREE.MeshBasicMaterial({
      color: OUTLINE_COLOR,
      side: THREE.DoubleSide,
    });
    this.geometry = new PuzzleMeshes(
      this.scene,
      this.materials,
      this.bodyMaterial,
      { gap: 0.93 },
    );
    this.controls = new ViewControls(this.camera, this.renderer.domElement, {
      mode: "legacy",
    });
    this.controls.rotation.copy(defaultCifRotation());
    this.controls.update();
    this.controls.addEventListener("change", () => this.draw());
    this.controls.addEventListener("tap", (event) => {
      if (!this.onSelect) return;
      const box = this.renderer.domElement.getBoundingClientRect(),
        ray = new THREE.Raycaster();
      ray.setFromCamera(
        new THREE.Vector2(
          ((event.x - box.left) / box.width) * 2 - 1,
          (-(event.y - box.top) / box.height) * 2 + 1,
        ),
        this.camera,
      );
      // Pick full sticker triangles, so the decorative gaps are still clickable.
      const point = new THREE.Vector3();
      let picked = null,
        distance = Infinity;
      for (const sticker of this.state) {
        const vertices = sticker.vertices.map((v) =>
          new THREE.Vector3(...v).multiplyScalar(2 / this.size),
        );
        if (ray.ray.intersectTriangle(...vertices, false, point)) {
          const d = point.distanceToSquared(ray.ray.origin);
          if (d < distance) {
            distance = d;
            picked = sticker.id;
          }
        }
      }
      if (picked !== null) this.onSelect(picked, event);
    });
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.render();
  }
  resize() {
    const { width, height } = this.host.getBoundingClientRect();
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.draw();
  }
  setView(view) {
    if (!view) return;
    this.cancelViewAnimation();
    this.controls.rotation.fromArray(view.rotation);
    this.controls.radius = view.radius;
    this.controls.update();
  }
  cancelViewAnimation() {
    cancelAnimationFrame(this.viewAnimation);
    this.viewAnimation = null;
    this.viewTarget = null;
  }
  animateView(view, duration = 350, onComplete = () => {}) {
    if (!view) { onComplete(); return; }
    this.cancelViewAnimation();
    const start = this.controls.rotation.clone(),
      target = new THREE.Quaternion().fromArray(view.rotation),
      radius = this.controls.radius,
      targetRadius = view.radius ?? radius;
    if (start.angleTo(target) < 1e-6 && radius === targetRadius) { onComplete(); return; }
    this.viewTarget = { rotation: target.toArray(), radius: targetRadius };
    let began;
    const tick = (time) => {
      began ??= time;
      const progress = Math.min(1, (time - began) / duration),
        eased = progress * progress * (3 - 2 * progress);
      this.controls.rotation.slerpQuaternions(start, target, eased);
      this.controls.radius = radius + (targetRadius - radius) * eased;
      this.controls.update();
      this.viewAnimation = progress < 1 ? requestAnimationFrame(tick) : null;
      if (progress === 1) { this.viewTarget = null; onComplete(); }
    };
    this.viewAnimation = requestAnimationFrame(tick);
  }
  cancelPlaybackAnimation() {
    cancelAnimationFrame(this.playbackAnimation);
    this.playbackAnimation = null;
  }
  // Use the same forward geometry in both directions, including partial turns.
  animatePlayback(frames, selection, moves, from, to, timing = 450, onUpdate = () => {}, onComplete = () => {}) {
    this.cancelPlaybackAnimation();
    const quick = typeof timing === "object", duration = quick ? timing.duration : timing;
    let previousTime, elapsed = 0;
    const tick = (time) => {
      // A busy preview page must still show each intervening turn rather than
      // consume the whole seek in one delayed animation frame.
      elapsed += previousTime === undefined ? 0
        : Math.min(time - previousTime, quick ? timing.moveDuration / 2 : duration / (2 * Math.max(1, Math.abs(to - from))));
      previousTime = time;
      const progress = duration > 0 ? Math.min(1, elapsed / duration) : 1,
        cursor = quick ? seekCursor(timing, elapsed) : from + (to - from) * progress,
        index = Math.min(frames.length - 1, Math.floor(cursor)), fraction = cursor - index;
      this.setPuzzle(3, frames[index], selection,
        fraction > 0 && moves[index] ? [{ move: moves[index], progress: fraction }] : []);
      onUpdate(cursor);
      const finished = progress === 1;
      this.playbackAnimation = finished ? null : requestAnimationFrame(tick);
      if (finished) onComplete();
    };
    this.playbackAnimation = requestAnimationFrame(tick);
  }
  view() {
    return {
      rotation: this.controls.rotation.toArray(),
      radius: this.controls.radius,
    };
  }
  face(normal) {
    const target = new THREE.Vector3(...normal).normalize().multiplyScalar(10);
    this.controls.setPosition(target);
  }
  setPuzzle(size, state = solvedState(size), selection = null, motions = []) {
    this.size = size;
    this.state = state;
    this.selection = selection;
    this.render(motions);
  }
  // Apply puzzle and camera together, then submit exactly one WebGL render.
  setFrame(size, state, selection, motions, view) {
    this.batching = true;
    try {
      this.setPuzzle(size, state, selection, motions);
      this.setView(view);
    } finally {
      this.batching = false;
    }
    this.draw();
  }
  setBackStickers(visible) {
    this.showBackStickers = visible;
    this.draw();
  }
  setStickerAppearance(appearance) {
    this.appearance = appearance;
    this.render(this.motions ?? []);
  }
  render(motions = []) {
    this.motions = motions;
    this.animating = motions.length > 0;
    this.projectionColors = Object.fromEntries(
      FACES.map((f, i) => [f.name, this.colors?.[i] ?? f.color]),
    );
    this.materials.forEach((material, i) =>
      material.color.set(this.colors?.[i] ?? FACES[i].color),
    );
    this.geometry.update(
      this.size,
      this.state,
      motions.map((m) => m.move),
      this.selection,
      this.appearance,
    );
    this.geometry.refreshDimColors();
    this.geometry.rotate((band) =>
      band.turns.reduce((angle, t) => {
        const motion = motions[t.index],
          p = motion.progress;
        return (
          angle -
          ((t.sign * motion.move.dir * 2 * Math.PI) / 3) * p * p * (3 - 2 * p)
        );
      }, 0),
    );
    this.bodies = this.geometry.bodies;
    this.meshes = this.geometry.pool;
    this.draw();
  }
  draw() {
    if (!this.batching) {
      this.projection.setVisible(this.showBackStickers);
      this.projection.render({
        size: this.size,
        state: this.state,
        colors: this.projectionColors,
        camera: this.camera,
        selection: this.selection,
        animation: this.animating ? this.geometry : null,
        appearance: this.appearance,
      });
      if (this.fitToView) {
        this.scene.updateMatrixWorld(true);
        fitCameraToMeshes(this.camera, [
          ...this.geometry.pool.filter((mesh) => mesh.parent?.visible),
          ...(this.projection.root.visible ? this.projection.activeMeshes ?? [] : []),
        ]);
      }
      this.renderer.render(this.scene, this.camera);
    }
  }
  dispose() {
    this.cancelViewAnimation();
    this.cancelPlaybackAnimation();
    this.controls.cancelAll();
    this.observer.disconnect();
    this.geometry.dispose();
    this.projection.dispose();
    for (const material of this.materials) material.dispose();
    this.bodyMaterial.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.host.replaceChildren();
  }
}

// Stickers on different faces sharing an outside edge belong to one piece.
export function pieceGroups(size) {
  const state = solvedState(size),
    parent = state.map((s) => s.id),
    edges = new Map(),
    root = (id) => (parent[id] === id ? id : (parent[id] = root(parent[id])));
  for (const s of state)
    for (let i = 0; i < 3; i++) {
      const key = [s.vertices[i].join(","), s.vertices[(i + 1) % 3].join(",")]
        .sort()
        .join("|");
      const other = edges.get(key);
      if (other && other.color !== s.color) parent[root(s.id)] = root(other.id);
      else if (!other) edges.set(key, s);
    }
  const groups = new Map();
  for (const s of state) {
    const id = root(s.id);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(s.id);
  }
  return new Map(state.map((s) => [s.id, groups.get(root(s.id))]));
}
