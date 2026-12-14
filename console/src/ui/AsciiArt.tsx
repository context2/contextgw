// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { useEffect, useRef } from 'react';

type Scene = (x: number, y: number, t: number) => number;

const COLS = 32, ROWS = 11, CELL_W = 3.6, CELL_H = 5.6, RAMP = " .'`,:;-~=+*x#%@", HOT = 0.6;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const sm = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const cell = (x: number, y: number) => hash(x * 57 + y * 113);
const vnoise = (x: number, y: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return mix(mix(cell(xi, yi), cell(xi + 1, yi), u), mix(cell(xi, yi + 1), cell(xi + 1, yi + 1), u), v);
};
const fbm = (x: number, y: number) => vnoise(x, y) * 0.55 + vnoise(x * 2.1, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3) * 0.15;
const circle = (x: number, y: number, cx: number, cy: number, r: number) => Math.hypot(x - cx, y - cy) - r;
const rbox = (x: number, y: number, cx: number, cy: number, hw: number, hh: number, r = 0) => {
  const qx = Math.abs(x - cx) - hw + r, qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const seg = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy || 1, t = clamp(((x - ax) * dx + (y - ay) * dy) / l);
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};
const fill = (d: number) => sm(0.05, -0.05, d);
const line = (d: number, w = 0.045) => sm(w + 0.05, w - 0.01, Math.abs(d));
const halo = (d: number, k = 0.35) => Math.exp(-Math.max(d, 0) * 5) * k;
const ease = (t: number) => t * t * (3 - 2 * t);
const along = (pts: number[][], t: number) => {
  const n = pts.length - 1, f = clamp(t) * n, i = Math.min(n - 1, Math.floor(f)), u = f - i;
  return [mix(pts[i][0], pts[i + 1][0], u), mix(pts[i][1], pts[i + 1][1], u)];
};

// The corners of a turning cube, with depth
function cubeEdges(t: number) {
  const ry = t * 0.9, rx = 0.5 + Math.sin(t * 0.6) * 0.25, corners: number[][] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const x1 = sx * Math.cos(ry) + sz * Math.sin(ry), z1 = -sx * Math.sin(ry) + sz * Math.cos(ry);
    corners.push([x1 * 0.5, (sy * Math.cos(rx) - z1 * Math.sin(rx)) * 0.5, sy * Math.sin(rx) + z1 * Math.cos(rx)]);
  }
  const edges: number[][][] = [];
  for (let a = 0; a < 8; a++) for (let b = a + 1; b < 8; b++) { const d = a ^ b; if (d === 1 || d === 2 || d === 4) edges.push([corners[a], corners[b]]); }
  return edges;
}

const SCENES: Record<string, Scene> = {
  marketplace: (x, y, t) => {
    const win = rbox(x, y, 0, 0, 1.0, 0.85, 0.12);
    let b = line(win) * 0.8 + fill(win) * 0.1;
    b = Math.max(b, line(seg(x, y, -1.0, -0.5, 1.0, -0.5), 0.02) * 0.6);
    for (let k = 0; k < 3; k++) b = Math.max(b, fill(circle(x, y, -0.8 + k * 0.17, -0.68, 0.045)) * (0.5 + 0.15 * k));
    for (let k = 0; k < 6; k++) {
      const on = Math.exp(-Math.pow((((t * 1.3 - k) % 6) + 6) % 6 - 0.3, 2) * 1.4), d = rbox(x, y, (k % 3 - 1) * 0.58, k < 3 ? -0.12 : 0.34, 0.22, 0.17, 0.06);
      b = Math.max(b, line(d, 0.03) * (0.35 + 0.65 * on) + fill(d) * (0.12 + 0.75 * on) + halo(d) * on * 0.5);
    }
    return b;
  },
  agents: (x, y, t) => {
    const head = rbox(x, y, 0, 0.12, 0.62, 0.5, 0.16), blink = t % 3.2 > 3.05 ? 0.02 : 0.1;
    let b = line(head) * 0.85 + fill(head) * 0.14;
    for (const sx of [-1, 1]) {
      const eye = circle(x, y, sx * 0.27, 0.08, blink + 0.04);
      b = Math.max(b, fill(eye) * (0.7 + 0.3 * Math.sin(t * 3)) + halo(eye) * 0.6, fill(rbox(x, y, sx * 0.72, 0.12, 0.05, 0.16, 0.04)) * 0.6);
    }
    b = Math.max(b, line(seg(x, y, -0.22, 0.36, 0.22, 0.36), 0.03) * (0.4 + 0.4 * Math.sin(t * 4 + x * 6)), line(seg(x, y, 0, -0.38, 0, -0.68), 0.03) * 0.7);
    const tip = circle(x, y, 0, -0.74, 0.07 + 0.03 * Math.sin(t * 4));
    return Math.max(b, fill(tip) + halo(tip, 0.7));
  },
  tokens: (x, y, t) => {
    const shape = Math.min(circle(x, y, 0, -0.3, 0.3), rbox(x, y, 0, 0.65, 0.72, 0.5, 0.35));
    const flow = fbm(x * 2.2 + t * 0.5, y * 2.2 - t * 0.7), p = (t * 0.55) % 1.2;
    const wave = line(Math.hypot(x, y + 0.1) - 0.5 - p * 1.1, 0.04) * (1 - p / 1.2) * 0.8;
    return Math.max(fill(shape) * (0.25 + 0.65 * flow) + line(shape) * 0.7, wave * (1 - fill(shape)));
  },
  spaces: (x, y, t) => {
    let b = 0;
    for (const [p, q] of cubeEdges(t)) {
      b = Math.max(b, line(seg(x, y, p[0], p[1], q[0], q[1]), 0.04) * (0.55 + 0.225 * (p[2] + q[2] + 2)));
      for (const v of [p, q]) b = Math.max(b, fill(circle(x, y, v[0], v[1], 0.06)) * (0.6 + 0.2 * (v[2] + 1)));
    }
    return b;
  },
  documents: (x, y, t) => {
    const page = rbox(x, y, 0, 0, 0.62, 0.9, 0.08);
    let b = line(page) * 0.85 + fill(page) * 0.1;
    b = Math.max(b, line(seg(x, y, 0.62, -0.5, 0.3, -0.9), 0.03) * 0.6);
    const typed = (t * 0.45) % 1.3;
    for (let k = 0; k < 5; k++) {
      const yy = -0.4 + k * 0.28, len = 0.2 + 0.54 * hash(k + 3) + 0.2;
      b = Math.max(b, line(seg(x, y, -0.42, yy, -0.42 + clamp(typed * 5 - k) * len, yy), 0.035) * 0.8);
    }
    return b + (page < 0 ? Math.exp(-Math.pow((y - (((t * 0.7) % 2.2) - 1.1)) * 4, 2)) * 0.4 : 0);
  },
  versions: (x, y, t) => {
    let b = 0;
    for (let k = 0; k < 3; k++) {
      const cy = 0.5 - k * 0.5 + Math.sin(t * 1.6 + k * 1.4) * 0.035 * (k + 1), d = Math.abs(x) + Math.abs(y - cy) * 2.1 - 0.95;
      b = Math.max(b, line(d, 0.04) * (0.5 + 0.25 * k) + fill(d) * (0.1 + 0.05 * k));
    }
    return b;
  },
  connectors: (x, y, t) => {
    const a = rbox(x, y, -1.0, 0, 0.3, 0.3, 0.1), c = rbox(x, y, 1.0, 0, 0.3, 0.3, 0.1), wave = Math.sin(x * 4 + t * 2) * 0.06, p = (t * 0.55) % 1;
    const px = -0.7 + p * 1.4, near = Math.hypot(x - px, y - Math.sin(px * 4 + t * 2) * 0.06) - 0.1;
    const b = Math.max(line(a) * 0.85 + fill(a) * 0.2, line(c) * 0.85 + fill(c) * 0.2, x > -0.7 && x < 0.7 ? line(y - wave, 0.025) * 0.45 : 0);
    return Math.max(b, fill(near) + halo(near, 0.8), fill(c) * Math.exp(-Math.pow((p - 1) * 6, 2)) * 0.6);
  },
  files: (x, y, t) => {
    const body = rbox(x, y, 0, 0.32, 0.95, 0.5, 0.08), folder = Math.min(body, rbox(x, y, -0.55, -0.22, 0.38, 0.12, 0.05));
    const k = (t * 0.6) % 1, sheet = rbox(x, y - (-0.95 + ease(k) * 1.05), 0.1, 0, 0.26, 0.34, 0.04);
    const b = Math.max(line(folder) * 0.85 + fill(folder) * 0.14, y < 0.05 ? (line(sheet, 0.035) * 0.9 + fill(sheet) * 0.35) * (body > 0 ? 0.4 : 1) : 0);
    return Math.max(b, fill(body) * Math.exp(-Math.pow((k - 0.95) * 8, 2)) * 0.5);
  },
  uploadsOff: (x, y, t) => {
    const arrow = Math.min(seg(x, y, 0, 0.45, 0, -0.45), seg(x, y, 0, -0.45, -0.3, -0.12), seg(x, y, 0, -0.45, 0.3, -0.12));
    const prog = clamp(((t * 0.5) % 1.6) * 1.4), ex = mix(-0.57, 0.57, prog);
    const b = line(circle(x, y, 0, 0, 0.8)) * 0.4 + line(arrow, 0.06) * (0.3 + 0.1 * Math.sin(t * 2));
    return Math.max(b, line(seg(x, y, -0.57, -0.57, ex, ex), 0.06) * 0.95, halo(circle(x, y, ex, ex, 0.04), 0.7));
  },
  traces: (x, y, t) => {
    const rows = [[-1.2, 1.2], [-0.9, 0.2], [-0.5, 0.9], [0.0, 0.7], [-0.2, 1.1]], cx = ((t * 0.45) % 1.7) * 2.6 - 1.4;
    let b = 0;
    rows.forEach(([s, e], k) => {
      const d = rbox(x, y, (s + e) / 2, -0.7 + k * 0.35, (e - s) / 2, 0.075, 0.04), done = clamp((cx - s) / (e - s));
      b = Math.max(b, line(d, 0.02) * 0.6 + (x < s + (e - s) * done ? fill(d) * 0.75 : 0));
    });
    return Math.max(b, line(x - cx, 0.03) * 0.8 + Math.exp(-Math.pow((x - cx) * 3, 2)) * 0.12);
  },
  audit: (x, y, t) => {
    const s = (y + 1) * 2.4 + t, row = Math.floor(s), cy = (s - row - 0.5) * 0.36, edge = sm(1.05, 0.55, Math.abs(y)), len = 0.5 + hash(row * 3.7) * 0.8;
    const b = Math.max(fill(circle(x, cy, -1.05, 0, 0.09)) * 0.9, line(seg(x, cy, -0.8, 0, -0.8 + len, 0), 0.04) * 0.8, fill(rbox(x, cy, 1.0, 0, 0.18, 0.06, 0.03)) * 0.5);
    return b * edge * (0.6 + 0.4 * Math.sin(row));
  },
  search: (x, y, t) => {
    const cx = -0.12 + Math.sin(t * 1.3) * 0.12, cy = -0.12 + Math.cos(t * 1.7) * 0.08, lens = circle(x, y, cx, cy, 0.55);
    const glint = Math.exp(-Math.pow(((((Math.atan2(y - cy, x - cx) - t * 2) % 6.283) + 9.425) % 6.283) - 3.14, 2) * 3);
    const b = line(lens, 0.06) * (0.5 + 0.5 * glint) + line(seg(x, y, cx + 0.4, cy + 0.4, cx + 0.88, cy + 0.88), 0.07) * 0.8;
    return Math.max(b, lens < -0.06 ? fbm(x * 4 + t * 0.6, y * 4) * 0.4 : 0, halo(lens, 0.25) * glint);
  },
  graph: (x, y, t) => {
    const nodes = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos(t * 0.45 + k * 1.047) * (0.75 + 0.2 * Math.sin(t * 0.8 + k)) * 1.25, Math.sin(t * 0.38 + k * 1.047) * (0.6 + 0.12 * Math.cos(t + k))]);
    let b = 0;
    nodes.forEach(([nx, ny], k) => {
      const [mx, my] = nodes[(k + 1) % 6], [ox, oy] = nodes[(k + 2) % 6], pt = along([[nx, ny], [mx, my]], (t * 0.4 + k * 0.17) % 1);
      b = Math.max(b, line(seg(x, y, nx, ny, mx, my), 0.02) * 0.5, line(seg(x, y, nx, ny, ox, oy), 0.02) * 0.28, fill(circle(x, y, pt[0], pt[1], 0.045)) * 0.95);
    });
    nodes.forEach(([nx, ny], k) => { const c = circle(x, y, nx, ny, 0.11 + 0.03 * Math.sin(t * 2 + k)); b = Math.max(b, fill(c) + halo(c, 0.5)); });
    return b;
  },
  guardrails: (x, y, t) => {
    const d = y < 0.05 ? rbox(x, y, 0, -0.25, 0.68, 0.6, 0.08) : Math.max(Math.hypot(x * 1.1, y - 0.05) - 0.76, rbox(x, y, 0, -0.25, 0.68, 0.6, 0.08));
    const sheen = Math.exp(-Math.pow((x * 0.8 + y * 0.6 - (((t * 0.55) % 2.4) - 1.2)) * 3.2, 2)), prog = clamp(((t * 0.6) % 2) * 1.3);
    const p = along([[-0.3, 0], [-0.08, 0.24], [0.34, -0.26]], prog);
    const tick = Math.min(seg(x, y, -0.3, 0, Math.min(p[0], -0.08), Math.min(p[1], 0.24)), prog > 0.5 ? seg(x, y, -0.08, 0.24, p[0], p[1]) : 9);
    return Math.max(line(d, 0.055) * 0.9 + fill(d) * (0.14 + sheen * 0.55), line(tick, 0.06) * 0.95);
  },
  modules: (x, y, t) => {
    let b = 0;
    [[-0.5, -0.42], [0.5, -0.42], [-0.5, 0.42]].forEach(([cx, cy], k) => {
      const d = rbox(x, y, cx, cy, 0.4, 0.3, 0.07);
      b = Math.max(b, line(d, 0.035) * 0.8 + fill(d) * (0.16 + 0.08 * Math.sin(t * 2 + k)));
    });
    const k = (t * 0.5) % 1, e = ease(clamp(k * 1.4)), d = rbox(x, y, 0.5 + (1 - e) * 1.3, 0.42 - (1 - e) * 0.9, 0.4, 0.3, 0.07), snap = Math.exp(-Math.pow((k - 0.72) * 9, 2));
    return Math.max(b, line(d, 0.04) * (0.5 + 0.5 * e) + fill(d) * (0.2 + 0.7 * snap) + halo(d, 0.5) * snap);
  },
  noMatches: (x, y, t) => {
    const Y = y + Math.sin(t * 2.4) * 0.05, r = Math.hypot(x, Y + 0.3), hook = Y + 0.3 < 0.1 || (x > 0 && Y + 0.3 < 0.12);
    const q = Math.max(hook ? line(r - 0.38, 0.065) : 0, line(seg(x, Y, 0.38, -0.3, 0.38, -0.12), 0.065), line(seg(x, Y, 0.38, -0.12, 0, 0.12), 0.065), line(seg(x, Y, 0, 0.12, 0, 0.3), 0.065));
    return Math.max(q * 0.95, fill(circle(x, Y, 0, 0.62, 0.085)));
  },
};

export const hasAscii = (art?: string): art is string => !!art && art in SCENES;

// A small animated picture drawn in shaded characters; one frame when motion is reduced
export function AsciiArt({ art, className }: { art: string; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current, scene = SCENES[art], ctx = el?.getContext('2d');
    if (!el || !scene || !ctx) return;
    const scale = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
    el.width = COLS * CELL_W * scale; el.height = ROWS * CELL_H * scale;
    ctx.setTransform(scale, 0, 0, scale, 0, 0); ctx.font = '700 6px ui-monospace, Menlo, monospace'; ctx.textBaseline = 'top';
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0, last = 0, visible = true;
    const draw = (t: number) => {
      const css = getComputedStyle(el), pick = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
      const gradient = ctx.createLinearGradient(0, 0, COLS * CELL_W, 0);
      gradient.addColorStop(0, pick('--pi-from', '#2f55ff')); gradient.addColorStop(0.55, pick('--pi-mid', '#2fb7e8')); gradient.addColorStop(1, pick('--pi-to', '#5ff2b0'));
      const grey = pick('--app-muted', '#8a93a3');
      ctx.clearRect(0, 0, COLS * CELL_W, ROWS * CELL_H);
      for (let j = 0; j < ROWS; j++) for (let i = 0; i < COLS; i++) {
        const ux = ((i - COLS / 2 + 0.5) / (ROWS / 2)) * 0.5, uy = (j - ROWS / 2 + 0.5) / (ROWS / 2);
        const glow = clamp((fbm(ux * 2.6 + t * 0.25, uy * 2.6 - t * 0.55) - 0.32) * 1.6) * 0.42 * (1 - sm(0.55, 1.5, Math.hypot(ux * 0.75, uy)));
        const v = clamp(Math.max(clamp(scene(ux * 0.78, uy * 0.9, t)), glow));
        if (v < 0.05) continue;
        const hot = v >= HOT;
        ctx.globalAlpha = hot ? 1 : 0.55;
        ctx.fillStyle = hot ? gradient : grey;
        ctx.fillText(RAMP[Math.min(RAMP.length - 1, Math.floor(v * (RAMP.length - 1) + 0.5))], i * CELL_W, j * CELL_H);
      }
      ctx.globalAlpha = 1;
    };
    const tick = (ms: number) => {
      if (visible && ms - last > 60) { last = ms; draw(ms / 1000); }
      frame = requestAnimationFrame(tick);
    };
    const watch = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    watch.observe(el);
    if (still) draw(1.5); else frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); watch.disconnect(); };
  }, [art]);
  return <canvas ref={canvas} className={className} role="img" aria-hidden="true" style={{ width: COLS * CELL_W, height: ROWS * CELL_H }} />;
}
