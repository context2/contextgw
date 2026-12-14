import React, { useEffect, useRef } from 'react';

// ASCII motion from the console (console/src/ui/Ascii.tsx): character fields in the accent gradient, paused off screen and still for reduced motion.
const RAMP = ' .·:-=+*#%';

function still() {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// One frame of a field: each cell picks a character from the ramp by a value between 0 and 1
function frame(variant, cols, rows, t) {
  const lines = [];
  for (let y = 0; y < rows; y++) {
    let line = '';
    for (let x = 0; x < cols; x++) {
      let v;
      if (variant === 'wave') {
        v = (Math.sin(x * 0.18 + t * 1.6) + Math.sin(y * 0.35 - t * 1.1) + Math.sin((x + y) * 0.09 + t * 0.7)) / 6 + 0.5;
      } else if (variant === 'scan') {
        const head = (t * 18) % (cols + 40) - 20;
        const d = head - x;
        v = d >= 0 && d < 24 ? 1 - d / 24 : 0.2 + 0.06 * Math.sin(x * 0.4 + t);
      } else {
        v = (Math.sin(x * 0.12 - t * 1.4 + Math.sin(y * 0.4 + t * 0.6) * 1.6) + 1) / 2 * (0.45 + 0.55 * ((y + 1) / rows));
      }
      line += RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.floor(v * RAMP.length)))];
    }
    lines.push(line);
  }
  return lines.join('\n');
}

export function AsciiField({ cols = 72, rows = 12, variant = 'wave', fps = 14, className, style, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.textContent = frame(variant, cols, rows, 0.8);
    if (still()) return;
    let visible = true, last = 0, raf = 0;
    const start = performance.now();
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; });
    seen.observe(el);
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      if (!visible || document.hidden || now - last < 1000 / fps) return;
      last = now;
      el.textContent = frame(variant, cols, rows, (now - start) / 1000);
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); seen.disconnect(); };
  }, [variant, cols, rows, fps]);
  return <pre ref={ref} className={`ascii-field${className ? ` ${className}` : ''}`} style={style} role={label ? 'img' : undefined}
    aria-label={label} aria-hidden={label ? undefined : true} />;
}
