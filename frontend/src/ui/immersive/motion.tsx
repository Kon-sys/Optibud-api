"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { IconAlertCircle, IconAlertTriangle, IconCheck, IconInfoCircle, IconX } from "@tabler/icons-react";
import { money } from "../api";

const demoKey = "optibud-demo-effects";
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => { listeners.delete(listener); window.removeEventListener("storage", listener); };
}
function demoEnabled() { return localStorage.getItem(demoKey) === "on"; }
export function useDemo() {
  return useSyncExternalStore(subscribe, demoEnabled, () => false);
}

export function useFullscreen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    function change() { setExpanded(Boolean(ref.current && document.fullscreenElement === ref.current)); }
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.fullscreenElement) setExpanded(false);
    }
    document.addEventListener("fullscreenchange", change);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  async function toggle() {
    if (document.fullscreenElement === ref.current) await document.exitFullscreen().catch(() => setExpanded(false));
    else if (expanded) setExpanded(false);
    else if (ref.current?.requestFullscreen) await ref.current.requestFullscreen().catch(() => setExpanded(true));
    else setExpanded(true);
  }
  return { ref, expanded, toggle };
}

export function DemoSwitch() {
  const enabled = useDemo();
  return <div className="demo-setting"><div><h3>Демонстрационный режим</h3><p className="muted">Подсветка кликов и более выразительные переходы. Настройка хранится в этом браузере.</p></div>
    <button type="button" role="switch" aria-checked={enabled} aria-label="Демонстрационный режим"
      onClick={() => { localStorage.setItem(demoKey, enabled ? "off" : "on"); listeners.forEach(listener => listener()); }}><span/></button>
  </div>;
}

export function InterfaceEffects() {
  const demo = useDemo();
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    const effects = new Map<Animation, () => void>();
    const interactives = "button:not(:disabled), a[href].button, .sidebar a, .mobile-navigation a, .tabs a, .signal-list a, .category-chart a, .balance-facts a, .activity-list a, summary";
    function animate(node: HTMLElement, frames: Keyframe[], duration: number, remove: () => void) {
      const effect = node.animate(frames, { duration, easing: "cubic-bezier(.16,.8,.28,1)" });
      function clear() {
        effects.delete(effect);
        remove();
      }
      effects.set(effect, clear);
      effect.onfinish = effect.oncancel = clear;
      if (effects.size > 16) {
        const oldest = effects.keys().next().value;
        if (oldest) {
          effects.get(oldest)?.();
          oldest.cancel();
        }
      }
    }
    function click(event: MouseEvent) {
      if (motion.matches || !(event.target instanceof Element)) return;
      const button = event.target.closest<HTMLElement>(interactives);
      const keyboard = event.detail === 0;
      if (button) {
        const bounds = button.getBoundingClientRect();
        const x = keyboard ? bounds.width / 2 : event.clientX - bounds.left;
        const y = keyboard ? bounds.height / 2 : event.clientY - bounds.top;
        const radius = Math.hypot(Math.max(x, bounds.width - x), Math.max(y, bounds.height - y));
        const clip = document.createElement("span");
        const wave = document.createElement("i");
        clip.className = "ripple-clip";
        clip.style.borderRadius = getComputedStyle(button).borderRadius;
        wave.style.cssText = `width:${radius * 2}px;height:${radius * 2}px;left:${x - radius}px;top:${y - radius}px`;
        clip.append(wave);
        button.append(clip);
        animate(wave, [{ opacity: .38, scale: ".05" }, { opacity: 0, scale: "1" }], demo ? 680 : 475, () => clip.remove());
      }
      if (demo && !keyboard) {
        const pulse = document.createElement("i");
        pulse.className = "presentation-pulse";
        pulse.style.left = event.clientX + "px";
        pulse.style.top = event.clientY + "px";
        document.body.append(pulse);
        animate(pulse, [{ opacity: .76, scale: ".4" }, { opacity: 0, scale: "2.7" }], 500, () => pulse.remove());
      }
    }
    let lit: HTMLElement | null = null;
    let frame = 0;
    let pending: PointerEvent | null = null;
    function dim() {
      lit?.removeAttribute("data-lit");
      lit = null;
    }
    function light() {
      frame = 0;
      if (!pending || !fine.matches || motion.matches || !(pending.target instanceof Element)) return;
      const panel = pending.target.closest<HTMLElement>("[data-spotlight]");
      if (panel !== lit) { dim(); lit = panel; }
      if (!panel) return;
      const box = panel.getBoundingClientRect();
      const x = Math.min(1, Math.max(0, (pending.clientX - box.left) / box.width));
      const y = Math.min(1, Math.max(0, (pending.clientY - box.top) / box.height));
      panel.style.setProperty("--spot-x", x * 100 + "%");
      panel.style.setProperty("--spot-y", y * 100 + "%");
      if (panel.hasAttribute("data-tilt")) {
        panel.style.setProperty("--tilt-x", (0.5 - y) * 6 + "deg");
        panel.style.setProperty("--tilt-y", (x - 0.5) * 7 + "deg");
        panel.style.setProperty("--shadow-x", (0.5 - x) * 26 + "px");
      }
      panel.dataset.lit = "";
    }
    function pointer(event: PointerEvent) {
      if (event.pointerType !== "mouse") return;
      pending = event;
      if (!frame) frame = requestAnimationFrame(light);
    }
    document.documentElement.toggleAttribute("data-demo-effects", demo);
    document.addEventListener("click", click, true);
    document.addEventListener("pointermove", pointer, { passive: true });
    document.addEventListener("pointerleave", dim);
    return () => {
      document.removeEventListener("click", click, true);
      document.removeEventListener("pointermove", pointer);
      document.removeEventListener("pointerleave", dim);
      if (frame) cancelAnimationFrame(frame);
      for (const [effect, clear] of effects) { clear(); effect.cancel(); }
      dim();
    };
  }, [demo]);
  return null;
}

export function AnimatedNumber({ value, format = money }: { value: number; format?: (number: number) => string }) {
  const from = useRef(value);
  const node = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const output = node.current;
    const previous = from.current;
    if (!output) return;
    if (previous === value || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      output.textContent = format(value);
      from.current = value;
      return;
    }
    output.textContent = format(previous);
    const begin = performance.now();
    let frame: number;
    const step = (time: number) => {
      const ratio = Math.min(1, (time - begin) / 490);
      const current = previous + (value - previous) * (1 - (1 - ratio) ** 3);
      from.current = current;
      output.textContent = format(current);
      if (ratio < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, format]);
  return <span className="number-ink"><span className="sr-finite">{format(value)}</span><span ref={node} aria-hidden="true">{format(value)}</span></span>;
}

export type ToastTone = "success" | "error" | "warning" | "info";
export type Notice = (text: string, tone?: ToastTone) => void;
export type ToastData = { id: number; text: string; tone: ToastTone };
const toastIcons = { success: IconCheck, error: IconAlertCircle, warning: IconAlertTriangle, info: IconInfoCircle };

export function Toast({ message, dismiss }: { message: ToastData; dismiss: () => void }) {
  const [closing, setClosing] = useState(false);
  const dismissRef = useRef(dismiss);
  const Icon = toastIcons[message.tone];
  useEffect(() => { dismissRef.current = dismiss; }, [dismiss]);
  const duration = message.tone === "error" ? 9000 : 6500;
  useEffect(() => {
    const timer = setTimeout(() => setClosing(true), duration);
    return () => clearTimeout(timer);
  }, [duration]);
  useEffect(() => {
    if (!closing) return;
    const timer = setTimeout(() => dismissRef.current(), 200);
    return () => clearTimeout(timer);
  }, [closing]);
  return <div className="toast immersive-toast" role={message.tone === "error" ? "alert" : "status"} data-tone={message.tone} data-closing={closing}>
    <Icon size={21}/><span>{message.text}</span><button type="button" onClick={() => setClosing(true)} aria-label="Закрыть уведомление"><IconX size={17}/></button>
    <i aria-hidden="true" style={{ animationDuration: duration + "ms" }}/>
  </div>;
}

export function GoalProgress({ value, children }: { value: number; children?: ReactNode }) {
  const bounded = Math.max(0, Math.min(100, value));
  const prior = useRef(bounded);
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    const reached = bounded >= 100 && prior.current < 100;
    prior.current = bounded;
    const frame = requestAnimationFrame(() => setCelebrate(reached));
    return () => cancelAnimationFrame(frame);
  }, [bounded]);
  return <div className="goal-progress" data-celebrate={celebrate} onAnimationEnd={() => setCelebrate(false)}>
    <div className="goal-meter" role="progressbar" aria-label="Прогресс цели" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bounded}
      style={{ "--goal-progress": bounded / 100 } as React.CSSProperties}><i/></div>
    <strong><AnimatedNumber value={value} format={formatProgress}/></strong>{children}
  </div>;
}

function formatProgress(value: number) {
  return value.toLocaleString("ru-BY", { maximumFractionDigits: 1 }) + "%";
}
