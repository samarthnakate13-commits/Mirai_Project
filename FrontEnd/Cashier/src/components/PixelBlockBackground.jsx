import React, { useEffect, useRef, useState } from 'react';

const BLOCK_SIZE = 40;
const BASE_CREAM = '#F3EEE3';

// Discrete burnt orange opacity steps (max 55%)
const ORANGE_STEPS = [0, 0.11, 0.22, 0.33, 0.44, 0.55];
// Discrete dark block opacity steps (#111111, max 12%)
const DARK_STEPS = [0, 0.06, 0.12];

const GROWTH_DURATION_SEC = 13; // Spreads from top-right over ~12-15 seconds
const MIN_STEP_INTERVAL_MS = 850; // Roughly once per second per block
const MAX_STEP_INTERVAL_MS = 1400;
const RESIZE_DEBOUNCE_MS = 150;
const MAX_FRAME_DELTA_MS = 50;

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function smoothstep(edge0, edge1, x) {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t) {
  const u = clamp(t, 0, 1);
  return 1 - Math.pow(1 - u, 3);
}

// Deterministic pseudo-random hash in [0, 1) for organic initial grid variation
function cellHash(row, col) {
  const n = Math.sin(row * 127.1 + col * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

// Local density in [0, 1]: anchored at top-right, grows leftward/downward over ~13s,
// never reaches the left hero zone (xNorm < 0.40), then breathes gently.
function getLocalDensity(xNorm, yNorm, elapsedSec) {
  // Keep left side (behind hero text & illustration) strictly plain cream
  if (xNorm < 0.4) {
    return 0;
  }

  const growth = easeOutCubic(elapsedSec / GROWTH_DURATION_SEC);

  // Slow breathing drift after/near settling (~2-3 blocks in and out)
  const breathX =
    growth *
    (0.03 * Math.sin(elapsedSec * 0.18) +
      0.02 * Math.sin(yNorm * Math.PI * 2 + elapsedSec * 0.11));
  const breathY =
    growth *
    (0.03 * Math.cos(elapsedSec * 0.15) +
      0.02 * Math.cos(xNorm * Math.PI * 2 + elapsedSec * 0.09));

  // Horizontal spread across from right edge: starts ~16% at top-right, settles at ~55-60%
  const baseSpanX = clamp(0.16 + 0.42 * growth + breathX, 0.14, 0.6);
  // Top-heavy profile: wider at the top, gradually narrowing toward the bottom without cutting off
  const localSpanX = baseSpanX * (1 - 0.38 * Math.pow(yNorm, 1.15));
  const xStart = Math.max(0.4, 1 - localSpanX);

  // Wide smoothstep band for a gradual horizontal fade with no hard cut-off edge
  const hx = smoothstep(xStart, Math.min(1, xStart + 0.26), xNorm);

  // Vertical reach from top edge: starts ~28% at top-right, spreads past 1.0 so bottom rows
  // remain visible (~11-22% sparse blocks) with a smooth, gradual top-to-bottom fade
  const ySpread = 0.28 + 1.05 * growth + breathY;
  const vy = 1 - smoothstep(ySpread * 0.35, ySpread, yNorm);

  const topWeight = 1 - 0.25 * yNorm;

  return clamp(hx * vy * topWeight, 0, 1);
}

export const PixelBlockBackground = () => {
  const canvasRef = useRef(null);
  const runtimeRef = useRef({
    rafId: null,
    settleRafId: null,
    resizeTimerId: null,
  });
  const [canvasUnavailable, setCanvasUnavailable] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.getContext !== 'function') {
      setCanvasUnavailable(true);
      return;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setCanvasUnavailable(true);
      return;
    }

    // Cancel any leftover frames/timers from an interrupted mount (e.g. StrictMode)
    const runtime = runtimeRef.current;
    if (runtime.rafId !== null) {
      window.cancelAnimationFrame(runtime.rafId);
      runtime.rafId = null;
    }
    if (runtime.settleRafId !== null) {
      window.cancelAnimationFrame(runtime.settleRafId);
      runtime.settleRafId = null;
    }
    if (runtime.resizeTimerId !== null) {
      window.clearTimeout(runtime.resizeTimerId);
      runtime.resizeTimerId = null;
    }

    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let prefersReducedMotion = motionQuery ? motionQuery.matches : false;
    let isDisposed = false;
    let isHidden = document.visibilityState === 'hidden';
    let lastTimestamp = performance.now();
    let activeElapsedMs = prefersReducedMotion ? GROWTH_DURATION_SEC * 1000 : 0;

    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let grid = [];
    const cellStore = new Map();

    const createCell = (r, c, xNorm, yNorm, elapsedMs) => {
      const elapsedSec = elapsedMs / 1000;
      const density = getLocalDensity(xNorm, yNorm, elapsedSec);
      const jitter = cellHash(r, c);

      let orangeStep = 0;
      let darkStep = 0;

      if (density > 0) {
        const startDark = density > 0.25 && jitter > 0.972;
        if (startDark) {
          darkStep = jitter > 0.985 ? 2 : 1;
        } else {
          const weighted = clamp(density * (0.45 + jitter * 0.75), 0, 1);
          orangeStep = Math.round(weighted * (ORANGE_STEPS.length - 1));
        }
      }

      return {
        r,
        c,
        xNorm,
        yNorm,
        orangeStep,
        darkStep,
        darkDir: 1,
        nextChangeAt:
          elapsedMs +
          MIN_STEP_INTERVAL_MS +
          Math.random() * (MAX_STEP_INTERVAL_MS - MIN_STEP_INTERVAL_MS),
      };
    };

    // Sync grid dimensions while preserving existing block states and elapsed time
    const syncGrid = (preserveExisting) => {
      const nextGrid = [];

      for (let r = 0; r < rows; r++) {
        const yNorm = rows > 1 ? r / (rows - 1) : 0;
        for (let c = 0; c < cols; c++) {
          const xNorm = cols > 1 ? c / (cols - 1) : 1;
          const key = `${r},${c}`;
          const existing = preserveExisting ? cellStore.get(key) : null;

          if (existing) {
            existing.xNorm = xNorm;
            existing.yNorm = yNorm;
            nextGrid.push(existing);
          } else {
            const cell = createCell(r, c, xNorm, yNorm, activeElapsedMs);
            cellStore.set(key, cell);
            nextGrid.push(cell);
          }
        }
      }

      grid = nextGrid;
    };

    const resizeCanvas = (preserveExisting) => {
      const nextWidth = Math.max(1, window.innerWidth);
      const nextHeight = Math.max(1, window.innerHeight);

      if (nextWidth === width && nextHeight === height && grid.length > 0) {
        return false;
      }

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = nextWidth;
      height = nextHeight;
      cols = Math.ceil(width / BLOCK_SIZE);
      rows = Math.ceil(height / BLOCK_SIZE);

      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      syncGrid(preserveExisting);
      return true;
    };

    const stepCell = (cell, elapsedMs) => {
      const elapsedSec = elapsedMs / 1000;
      const density = getLocalDensity(cell.xNorm, cell.yNorm, elapsedSec);

      // Keep left hero area strictly plain cream
      if (density <= 0 && cell.orangeStep === 0 && cell.darkStep === 0) {
        cell.nextChangeAt =
          elapsedMs +
          MIN_STEP_INTERVAL_MS +
          Math.random() * (MAX_STEP_INTERVAL_MS - MIN_STEP_INTERVAL_MS);
        return;
      }

      // If currently a rare dark block, step it smoothly up to 12% then back to 0
      if (cell.darkStep > 0) {
        if (cell.darkDir > 0 && density > 0.15) {
          if (cell.darkStep < DARK_STEPS.length - 1) {
            cell.darkStep += 1;
          } else {
            cell.darkDir = -1;
            cell.darkStep -= 1;
          }
        } else {
          cell.darkStep -= 1;
          if (cell.darkStep <= 0) {
            cell.darkStep = 0;
            cell.darkDir = 1;
          }
        }
      } else if (cell.orangeStep <= 1 && density > 0.25 && Math.random() < 0.018) {
        // Occasionally spawn a rare dark block in the denser top-right region
        cell.orangeStep = 0;
        cell.darkStep = 1;
        cell.darkDir = 1;
      } else {
        // Shift burnt orange shade by at most 1 discrete step toward local density
        const randBias = 0.4 + Math.random() * 0.75;
        const maxStep = ORANGE_STEPS.length - 1;
        const targetStep =
          density <= 0 ? 0 : Math.round(clamp(density * randBias, 0, 1) * maxStep);

        if (targetStep > cell.orangeStep) {
          cell.orangeStep += 1;
        } else if (targetStep < cell.orangeStep) {
          cell.orangeStep -= 1;
        } else if (density > 0.15 && Math.random() < 0.3) {
          // Subtle 1-step breathing when already near target
          const delta = Math.random() < 0.5 ? 1 : -1;
          cell.orangeStep = clamp(cell.orangeStep + delta, 0, maxStep);
        }
      }

      cell.nextChangeAt =
        elapsedMs +
        MIN_STEP_INTERVAL_MS +
        Math.random() * (MAX_STEP_INTERVAL_MS - MIN_STEP_INTERVAL_MS);
    };

    const drawFrame = () => {
      ctx.fillStyle = BASE_CREAM;
      ctx.fillRect(0, 0, width, height);

      for (let i = 0; i < grid.length; i++) {
        const cell = grid[i];
        if (cell.darkStep > 0) {
          ctx.fillStyle = `rgba(17, 17, 17, ${DARK_STEPS[cell.darkStep]})`;
          ctx.fillRect(cell.c * BLOCK_SIZE, cell.r * BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
        } else if (cell.orangeStep > 0) {
          ctx.fillStyle = `rgba(217, 84, 30, ${ORANGE_STEPS[cell.orangeStep]})`;
          ctx.fillRect(cell.c * BLOCK_SIZE, cell.r * BLOCK_SIZE, BLOCK_SIZE, BLOCK_SIZE);
        }
      }
    };

    const stopLoop = () => {
      if (runtime.rafId !== null) {
        window.cancelAnimationFrame(runtime.rafId);
        runtime.rafId = null;
      }
    };

    const tick = (now) => {
      if (isDisposed || isHidden || prefersReducedMotion) {
        runtime.rafId = null;
        return;
      }

      const dt = Math.min(Math.max(0, now - lastTimestamp), MAX_FRAME_DELTA_MS);
      lastTimestamp = now;
      activeElapsedMs += dt;

      let changed = false;
      for (let i = 0; i < grid.length; i++) {
        if (activeElapsedMs >= grid[i].nextChangeAt) {
          stepCell(grid[i], activeElapsedMs);
          changed = true;
        }
      }

      if (changed) {
        drawFrame();
      }

      runtime.rafId = window.requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (isDisposed || runtime.rafId !== null || isHidden || prefersReducedMotion) return;
      lastTimestamp = performance.now();
      runtime.rafId = window.requestAnimationFrame(tick);
    };

    const handleVisibilityChange = () => {
      isHidden = document.visibilityState === 'hidden';
      if (isHidden) {
        stopLoop();
      } else {
        drawFrame();
        startLoop();
      }
    };

    // Debounced resize: keep existing block states and elapsed growth time
    const handleResize = () => {
      if (runtime.resizeTimerId !== null) {
        window.clearTimeout(runtime.resizeTimerId);
      }
      runtime.resizeTimerId = window.setTimeout(() => {
        runtime.resizeTimerId = null;
        if (isDisposed) return;
        if (resizeCanvas(true)) {
          drawFrame();
        }
      }, RESIZE_DEBOUNCE_MS);
    };

    const handleMotionChange = (e) => {
      prefersReducedMotion = e.matches;
      if (prefersReducedMotion) {
        stopLoop();
        activeElapsedMs = GROWTH_DURATION_SEC * 1000;
        cellStore.clear();
        syncGrid(false);
        drawFrame();
      } else {
        startLoop();
      }
    };

    // Initial sizing and static first frame
    cellStore.clear();
    resizeCanvas(false);
    drawFrame();

    // Wait for fonts and all page images to decode before starting the spread loop
    const waitForFonts =
      document.fonts && document.fonts.ready
        ? document.fonts.ready.catch(() => {})
        : Promise.resolve();

    const imageDecodePromises = Array.from(document.querySelectorAll('img')).map((img) => {
      if (typeof img.decode === 'function') {
        return img.decode().catch(() => {});
      }
      if (img.complete) return Promise.resolve();
      return new Promise((resolve) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', resolve, { once: true });
      });
    });

    Promise.allSettled([waitForFonts, ...imageDecodePromises]).then(() => {
      if (isDisposed) return;
      runtime.settleRafId = window.requestAnimationFrame(() => {
        runtime.settleRafId = null;
        if (isDisposed) return;
        if (resizeCanvas(true)) {
          drawFrame();
        }
        if (!prefersReducedMotion && !isHidden) {
          activeElapsedMs = 0;
          startLoop();
        }
      });
    });

    window.addEventListener('resize', handleResize);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (motionQuery) {
      if (typeof motionQuery.addEventListener === 'function') {
        motionQuery.addEventListener('change', handleMotionChange);
      } else if (typeof motionQuery.addListener === 'function') {
        motionQuery.addListener(handleMotionChange);
      }
    }

    return () => {
      isDisposed = true;
      stopLoop();
      if (runtime.settleRafId !== null) {
        window.cancelAnimationFrame(runtime.settleRafId);
        runtime.settleRafId = null;
      }
      if (runtime.resizeTimerId !== null) {
        window.clearTimeout(runtime.resizeTimerId);
        runtime.resizeTimerId = null;
      }
      cellStore.clear();
      grid = [];
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === 'function') {
          motionQuery.removeEventListener('change', handleMotionChange);
        } else if (typeof motionQuery.removeListener === 'function') {
          motionQuery.removeListener(handleMotionChange);
        }
      }
    };
  }, []);

  if (canvasUnavailable) {
    return (
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 0,
          pointerEvents: 'none',
          backgroundColor: BASE_CREAM,
          backgroundImage:
            'radial-gradient(circle, rgba(17, 17, 17, 0.08) 1px, transparent 1px)',
          backgroundSize: '24px 24px',
        }}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 0,
        pointerEvents: 'none',
        display: 'block',
      }}
    />
  );
};
