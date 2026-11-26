"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { PlotDatum, PlotKind, SceneProps } from "./scene-types";

type Mark = { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; x: number; z: number; id: string };
const turn = Math.PI * 2;

function dispose(group: THREE.Object3D) {
  group.traverse(object => {
    if (!(object instanceof THREE.Mesh) && !(object instanceof THREE.Line)) return;
    object.geometry.dispose();
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach(material => material.dispose());
  });
  group.clear();
}

function arc(start: number, sweep: number, detail: number) {
  const outer = 2.62;
  const inner = 1.61;
  const end = start + sweep;
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, start, end, false);
  shape.lineTo(inner * Math.cos(end), inner * Math.sin(end));
  shape.absarc(0, 0, inner, end, start, true);
  shape.closePath();
  const bevel = Math.min(.072, sweep * .11);
  return new THREE.ExtrudeGeometry(shape, {
    depth: .48, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: detail,
  }).rotateX(-Math.PI / 2);
}

function makeMarks(kind: PlotKind, data: PlotDatum[], group: THREE.Group, economical: boolean): Mark[] {
  const items: Mark[] = [];
  const add = (item: PlotDatum, geometry: THREE.BufferGeometry, x: number, z: number) => {
    const material = new THREE.MeshStandardMaterial({ color: item.color, metalness: .31, roughness: .29 });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, 0, z);
    group.add(mesh);
    items.push({ mesh, x, z, id: item.id });
  };

  if (kind === "signature") {
    for (const [index, [size, width, color]] of [[2.45, .17, "#86efbd"], [1.9, .12, "#2db69b"], [1.38, .1, "#9cb7ff"]].entries()) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(Number(size), Number(width), economical ? 8 : 14, economical ? 56 : 88),
        new THREE.MeshStandardMaterial({ color, roughness: .27, metalness: .52 }));
      ring.rotation.set(.75 + index * .38, -.36 + index * .22, index * .41);
      group.add(ring);
    }
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(.79, 2),
      new THREE.MeshStandardMaterial({ color: "#d4f6ce", roughness: .31, metalness: .38 }));
    group.add(core);
    return items;
  }

  if (kind === "orbit") {
    const sum = data.reduce((acc, item) => acc + item.value, 0);
    let position = -Math.PI / 2;
    for (const item of data) {
      const sweep = item.value / sum * turn;
      if (sweep <= 0) continue;
      const middle = position + sweep / 2;
      const gap = data.length > 1 ? sweep * .018 : .001;
      add(item, arc(position + gap / 2, sweep - gap, economical ? 20 : 36), 0, 0);
      items.at(-1)!.mesh.userData.direction = new THREE.Vector3(Math.cos(middle), 0, -Math.sin(middle));
      position += sweep;
    }
    return items;
  }
  const columns = 1 + Math.max(0, ...data.map(item => item.column ?? 0));
  const rows = 1 + Math.max(0, ...data.map(item => item.row ?? 0));
  const max = Math.max(1, ...data.map(item => Math.abs(item.value)));
  const dx = Math.min(1.05, 9 / columns);
  const dz = Math.min(1.2, 5.2 / rows);
  const grid = new THREE.GridHelper(1, 12, 0x608b88, 0x608b88);
  grid.scale.set(columns * dx + .64, 1, rows * dz + .8);
  grid.material.transparent = true;
  grid.material.opacity = .42;
  group.add(grid);

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(columns * dx + .72, .12, rows * dz + .88),
    new THREE.MeshStandardMaterial({ color: "#31535a", transparent: true, opacity: .35, depthWrite: false }));
  plinth.position.y = -.09;
  group.add(plinth);
  const simple = economical || data.length > 90;
  for (const item of data) {
    if (!item.value) continue;
    const height = Math.abs(item.value) / max * 3.35;
    const geometry = simple ? new THREE.BoxGeometry(dx * .58, height, dz * .6)
      : new RoundedBoxGeometry(dx * .58, height, dz * .6, 1, Math.min(.09, height / 5));
    geometry.translate(0, Math.sign(item.value) * height / 2, 0);
    add(item, geometry, ((item.column ?? 0) - (columns - 1) / 2) * dx,
      ((item.row ?? 0) - (rows - 1) / 2) * dz);
  }
  return items;
}

export default function Scene(props: SceneProps) {
  const host = useRef<HTMLDivElement>(null);
  const current = useRef(props);
  const update = useRef<(() => void) | null>(null);

  useEffect(() => {
    current.current = props;
    update.current?.();
  }, [props]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    } catch {
      current.current.onUnavailable();
      return;
    }
    const gl = renderer.getContext();
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const software = debug && /SwiftShader|llvmpipe|software/i.test(String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)));
    const economical = Boolean(software) || window.innerWidth < 768;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, software ? .95 : economical ? 1.15 : 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.42;
    const canvas = renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    element.append(canvas);

    const scene = new THREE.Scene();
    const group = new THREE.Group();
    scene.add(group, new THREE.HemisphereLight(0xf2fff3, 0x18364e, 1.85));
    const key = new THREE.DirectionalLight(0xeaffed, 3.2);
    key.position.set(-4, 8, 7);
    const fill = new THREE.DirectionalLight(0xa9baff, 2.2);
    fill.position.set(6, 2, -7);
    scene.add(key, fill);
    const camera = new THREE.OrthographicCamera(-5, 5, 5, -5, .1, 70);
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false;
    controls.minZoom = .66;
    controls.maxZoom = 2.1;
    controls.enableZoom = false;
    controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
    controls.minPolarAngle = .16;
    controls.maxPolarAngle = Math.PI * .72;

    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const ray = new THREE.Raycaster();
    const point = new THREE.Vector2();
    let marks: Mark[] = [];
    let data: PlotDatum[] | undefined;
    let kind: PlotKind | undefined;
    let visible = false;
    let disposed = false;
    let frame = 0;
    let started = 0;
    let reset: number | undefined;
    let zoom: number | undefined;
    let hovered: string | null = null;
    let pointerDown: [number, number] | null = null;

    const render = (time: number) => {
      frame = 0;
      if (!visible || document.hidden || disposed) return;
      const elapsed = time - started;
      const progress = motion.matches || !started ? 1 : Math.min(1, elapsed / 460);
      const eased = 1 - (1 - progress) ** 3;
      let changing = progress < 1;
      for (const mark of marks) {
        const direction: THREE.Vector3 | undefined = mark.mesh.userData.direction;
        const selected = current.current.selected === mark.id;
        const hoveredMark = hovered === mark.id;
        const shade = selected ? .28 : hoveredMark ? .15 : 0;
        const next = direction ? mark.x + direction.x * shade * 1.8 : mark.x;
        const depth = direction ? mark.z + direction.z * shade * 1.8 : mark.z;
        const blend = motion.matches ? 1 : .28;
        if (Math.abs(next - mark.mesh.position.x) + Math.abs(depth - mark.mesh.position.z) > .005) changing = true;
        mark.mesh.position.x += (next - mark.mesh.position.x) * blend;
        mark.mesh.position.z += (depth - mark.mesh.position.z) * blend;
        mark.mesh.material.emissive.copy(mark.mesh.material.color);
        mark.mesh.material.emissiveIntensity = shade;
        if (direction) mark.mesh.scale.setScalar(.82 + .18 * eased);
        else mark.mesh.scale.y = Math.max(.002, eased);
      }
      renderer.render(scene, camera);
      if (changing) schedule();
    };
    function schedule() {
      if (!frame && visible && !document.hidden && !disposed) frame = requestAnimationFrame(render);
    }

    function resize() {
      const width = element!.clientWidth;
      const height = element!.clientHeight;
      if (!width || !height) return;
      const ratio = width / height;
      const size = kind === "orbit" || kind === "signature" ? 3.34 : 4.8;
      const h = size * Math.max(1, 1.16 / ratio);
      camera.left = -h * ratio;
      camera.right = h * ratio;
      camera.top = h;
      camera.bottom = -h;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      schedule();
    }

    update.current = () => {
      const input = current.current;
      if (input.kind !== kind || input.data !== data) {
        kind = input.kind;
        data = input.data;
        hovered = null;
        dispose(group);
        marks = makeMarks(kind, data, group, economical);
        started = performance.now();
        resize();
      }
      if (reset !== input.reset) {
        reset = input.reset;
        const [x, y, z] = kind === "orbit" ? [1, 8, 6] : kind === "signature" ? [1, 2.2, 9] : [7, 6, 10];
        camera.position.set(x, y, z);
        controls.target.set(0, kind === "orbit" ? .15 : kind === "signature" ? 0 : .65, 0);
        controls.update();
        zoom = undefined;
      }
      controls.enabled = input.controls;
      controls.enableZoom = Boolean(input.pinch && input.controls);
      canvas.style.touchAction = input.controls ? "none" : "pan-y";
      if (zoom !== input.zoom) {
        zoom = input.zoom;
        camera.zoom = input.zoom;
        camera.updateProjectionMatrix();
      }
      schedule();
    };

    const pick = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height || !marks.length) return null;
      point.set((event.clientX - box.left) / box.width * 2 - 1, 1 - (event.clientY - box.top) / box.height * 2);
      ray.setFromCamera(point, camera);
      const mesh = ray.intersectObjects(marks.map(mark => mark.mesh), false)[0]?.object;
      return marks.find(mark => mark.mesh === mesh)?.id ?? null;
    };
    const move = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || pointerDown) return;
      const next = pick(event);
      if (hovered === next) return;
      hovered = next;
      canvas.dataset.hovered = String(Boolean(next));
      schedule();
    };
    const leave = () => { hovered = null; pointerDown = null; schedule(); };
    const down = (event: PointerEvent) => { pointerDown = [event.clientX, event.clientY]; };
    const up = (event: PointerEvent) => {
      const origin = pointerDown;
      pointerDown = null;
      if (origin && Math.hypot(origin[0] - event.clientX, origin[1] - event.clientY) < 6) {
        const id = pick(event);
        if (id) current.current.onSelect(id);
      }
    };
    const contextLost = (event: Event) => { event.preventDefault(); current.current.onUnavailable(); };
    const intersection = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) schedule();
      else if (frame) { cancelAnimationFrame(frame); frame = 0; }
    });
    const size = new ResizeObserver(resize);
    intersection.observe(element);
    size.observe(element);
    controls.addEventListener("change", schedule);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("pointercancel", leave);
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("webglcontextlost", contextLost);
    document.addEventListener("visibilitychange", schedule);
    update.current();

    return () => {
      disposed = true;
      update.current = null;
      if (frame) cancelAnimationFrame(frame);
      intersection.disconnect();
      size.disconnect();
      controls.dispose();
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointercancel", leave);
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("webglcontextlost", contextLost);
      document.removeEventListener("visibilitychange", schedule);
      dispose(group);
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, []);

  return <div className="spatial-canvas" ref={host} data-kind={props.kind}/>;
}
