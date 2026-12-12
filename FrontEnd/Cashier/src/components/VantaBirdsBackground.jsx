import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import BIRDS from 'vanta/dist/vanta.birds.min';

const BASE_CREAM = '#F3EEE3';

function isWebGLAvailable() {
  try {
    const canvas = document.createElement('canvas');
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext('webgl') || canvas.getContext('experimental-webgl'))
    );
  } catch {
    return false;
  }
}

export const VantaBirdsBackground = () => {
  const containerRef = useRef(null);
  const vantaRef = useRef(null);
  const [showFallback, setShowFallback] = useState(false);

  useEffect(() => {
    const motionQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    if ((motionQuery && motionQuery.matches) || !isWebGLAvailable()) {
      setShowFallback(true);
      return;
    }

    let isDisposed = false;

    const destroyEffect = () => {
      if (vantaRef.current) {
        try {
          vantaRef.current.destroy();
        } catch {
          // Ignore teardown errors if WebGL context already lost
        }
        vantaRef.current = null;
      }
    };

    const handleVisibilityChange = () => {
      const effect = vantaRef.current;
      if (!effect) return;
      if (document.visibilityState === 'hidden') {
        if (effect.req) {
          window.cancelAnimationFrame(effect.req);
          effect.req = null;
        }
      } else if (!effect.req && typeof effect.animationLoop === 'function') {
        effect.animationLoop();
      }
    };

    const handleMotionChange = (e) => {
      if (e.matches) {
        destroyEffect();
        setShowFallback(true);
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    if (motionQuery) {
      if (typeof motionQuery.addEventListener === 'function') {
        motionQuery.addEventListener('change', handleMotionChange);
      } else if (typeof motionQuery.addListener === 'function') {
        motionQuery.addListener(handleMotionChange);
      }
    }

    // Wait for fonts and page images to decode before initializing WebGL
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
      if (isDisposed || !containerRef.current) return;

      // Guarantee single instance even under React StrictMode double-mount
      destroyEffect();

      try {
        const BirdsEffect = typeof BIRDS === 'function' ? BIRDS : BIRDS.default;
        vantaRef.current = BirdsEffect({
          el: containerRef.current,
          THREE,
          mouseControls: true,
          touchControls: true,
          gyroControls: false,
          minHeight: 200.0,
          minWidth: 200.0,
          scale: 1.0,
          scaleMobile: 1.0,
          backgroundColor: 0xf3eee3,
          backgroundAlpha: 0.0,
          color1: 0xd9541e,
          color2: 0x111111,
          colorMode: 'lerpGradient',
          birdSize: 1.0,
          wingSpan: 20.0,
          speedLimit: 3.5,
          separation: 70.0,
          alignment: 10.0,
          cohesion: 5.0,
          quantity: 4.0,
        });

        // Bring camera closer so the [-400, 400] flight bounds fill all viewport corners
        if (vantaRef.current?.camera) {
          vantaRef.current.camera.position.z = 260;
          vantaRef.current.camera.updateProjectionMatrix();
        }

        const canvas = containerRef.current.querySelector('canvas');
        if (canvas) {
          canvas.style.pointerEvents = 'none';
        }

        if (document.visibilityState === 'hidden' && vantaRef.current?.req) {
          window.cancelAnimationFrame(vantaRef.current.req);
          vantaRef.current.req = null;
        }
      } catch {
        destroyEffect();
        setShowFallback(true);
      }
    });

    return () => {
      isDisposed = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (motionQuery) {
        if (typeof motionQuery.removeEventListener === 'function') {
          motionQuery.removeEventListener('change', handleMotionChange);
        } else if (typeof motionQuery.removeListener === 'function') {
          motionQuery.removeListener(handleMotionChange);
        }
      }
      destroyEffect();
    };
  }, []);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        width: '100vw',
        height: '100dvh',
        overflow: 'hidden',
        zIndex: 0,
        pointerEvents: 'none',
        opacity: showFallback ? 1 : 0.75,
        ...(showFallback
          ? {
              backgroundColor: BASE_CREAM,
              backgroundImage:
                'radial-gradient(circle, rgba(17, 17, 17, 0.08) 1px, transparent 1px)',
              backgroundSize: '24px 24px',
            }
          : {}),
      }}
    />
  );
};
