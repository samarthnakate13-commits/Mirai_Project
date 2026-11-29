import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

// Import all 12 cropped, alpha-clean isometric 3D parts
import part01 from '../assets/parts/part-01.png'; // 3D black bar chart block
import part02 from '../assets/parts/part-02.png'; // 3D orange pie slice
import part03 from '../assets/parts/part-03.png'; // 3D white line graph card
import part04 from '../assets/parts/part-04.png'; // 3D cylinder pie
import part05 from '../assets/parts/part-05.png'; // 3D white horizontal bars card
import part06 from '../assets/parts/part-06.png'; // 3D segmented pie
import part07 from '../assets/parts/part-07.png'; // 3D orange line chart block
import part08 from '../assets/parts/part-08.png'; // 3D stacked mini pie
import part09 from '../assets/parts/part-09.png'; // 3D isometric bar clusters
import part10 from '../assets/parts/part-10.png'; // 3D cylinder column
import part11 from '../assets/parts/part-11.png'; // 3D cube block
import part12 from '../assets/parts/part-12.png'; // 3D mini bars & ribbon set

/**
 * ============================================================================
 * FLOATING PARTS CONFIGURATION & POSITIONING GUIDE
 * ============================================================================
 * Coordinates use a clean fullscreen percentage system:
 *
 * - xPercent: 0 to 100% of viewport width (left-to-right).
 *   - 0% to ~52%: Left column content zone (headline, text, collage). KEPT CLEAR.
 *   - 53% to 65%: ZONE 1 (Gap left of card). 35-40% of parts sit here, spaced
 *     vertically, peeking out from behind the card's left edge.
 *   - 66% to 86%: ZONE 2 (Directly above & below the login card). ~25% of parts.
 *   - 87% to 98%: ZONE 3 (Right of the login card). 35-40% of parts.
 *
 * - yPercent: 0 to 100% of viewport height (top-to-bottom).
 *   - Strict Top Margin: top >= 90px reserved for the header & "Learn more" button.
 *     Enforced via `top: max(92px, ${yPercent}%)`.
 *   - Bottom Margin: yPercent <= 86% leaves breathing room above the footer.
 *
 * - size: CSS clamp string. Source images are 600px; display sizes stay <= 180px
 *   (well below the 300px crispness limit).
 * - depth: Multiplier for mouse parallax drift (0.7 = subtle, 1.5 = pronounced).
 * - rotate: Resting tilt angle in degrees.
 * - amp / dur / xDrift: Continuous floating oscillation amplitude (px), cycle time (s),
 *   and gentle horizontal drift.
 * - delay: Staggered entrance animation sequence delay in seconds.
 * ============================================================================
 */
export const PARTS_CONFIG = [
  // ==========================================================================
  // ZONE 1: GAP LEFT OF THE LOGIN CARD (~35-40% -> 5 parts: 41.7%)
  // Spanning top gap, card left-edge peeking, center gap, and lower gap
  // ==========================================================================
  {
    id: 'part-04',
    name: 'Cylinder pie',
    src: part04,
    xPercent: 54,
    yPercent: 14,
    size: 'clamp(75px, 5.8vw, 110px)',
    depth: 0.9,
    rotate: -3,
    amp: 10,
    dur: 5.0,
    delay: 2.58,
    xDrift: 3,
  },
  {
    id: 'part-11',
    name: 'Cube block (peeking behind card top-left)',
    src: part11,
    xPercent: 61,
    yPercent: 28,
    size: 'clamp(65px, 4.8vw, 90px)',
    depth: 0.7,
    rotate: -2,
    amp: 8,
    dur: 4.5,
    delay: 2.76,
    xDrift: 2,
  },
  {
    id: 'part-06',
    name: 'Segmented pie (mid-gap left of card)',
    src: part06,
    xPercent: 53,
    yPercent: 48,
    size: 'clamp(90px, 7.0vw, 130px)',
    depth: 1.2,
    rotate: -3,
    amp: 14,
    dur: 5.8,
    delay: 2.94,
    xDrift: 3,
  },
  {
    id: 'part-10',
    name: 'Cylinder column (peeking behind card lower-left)',
    src: part10,
    xPercent: 59,
    yPercent: 68,
    size: 'clamp(70px, 5.2vw, 95px)',
    depth: 0.8,
    rotate: 1,
    amp: 10,
    dur: 5.2,
    delay: 3.12,
    xDrift: 2,
  },
  {
    id: 'part-12',
    name: 'Mini bars & ribbon set (bottom gap)',
    src: part12,
    xPercent: 54,
    yPercent: 84,
    size: 'clamp(95px, 7.5vw, 140px)',
    depth: 1.2,
    rotate: -1,
    amp: 15,
    dur: 6.0,
    delay: 3.39,
    xDrift: 3,
  },

  // ==========================================================================
  // ZONE 2: DIRECTLY ABOVE AND BELOW THE CARD (~25% -> 3 parts: 25.0%)
  // Top band (above card) and bottom band (below card)
  // ==========================================================================
  {
    id: 'part-01',
    name: 'Black bar chart block (above card top-center)',
    src: part01,
    xPercent: 73,
    yPercent: 12,
    size: 'clamp(100px, 7.8vw, 150px)',
    depth: 1.1,
    rotate: 2,
    amp: 12,
    dur: 5.6,
    delay: 2.49,
    xDrift: -3,
  },
  {
    id: 'part-08',
    name: 'Stacked mini pie (above card top-right)',
    src: part08,
    xPercent: 85,
    yPercent: 13,
    size: 'clamp(55px, 4.2vw, 80px)',
    depth: 0.8,
    rotate: 4,
    amp: 9,
    dur: 4.8,
    delay: 2.67,
    xDrift: -2,
  },
  {
    id: 'part-09',
    name: 'Isometric bar clusters (below card bottom-center)',
    src: part09,
    xPercent: 71,
    yPercent: 86,
    size: 'clamp(85px, 6.5vw, 120px)',
    depth: 0.9,
    rotate: 3,
    amp: 11,
    dur: 5.5,
    delay: 3.30,
    xDrift: -2,
  },

  // ==========================================================================
  // ZONE 3: RIGHT OF THE LOGIN CARD (~35-40% -> 4 parts: 33.3%)
  // Top-right, mid-right, and bottom-right edges
  // ==========================================================================
  {
    id: 'part-02',
    name: 'Orange pie slice (prominent top-right)',
    src: part02,
    xPercent: 89,
    yPercent: 18,
    size: 'clamp(120px, 9.5vw, 180px)',
    depth: 1.4,
    rotate: -4,
    amp: 16,
    dur: 6.2,
    delay: 2.40,
    xDrift: 4,
  },
  {
    id: 'part-03',
    name: 'White line graph card (mid-right peeking edge)',
    src: part03,
    xPercent: 90,
    yPercent: 40,
    size: 'clamp(115px, 8.8vw, 165px)',
    depth: 1.3,
    rotate: 3,
    amp: 18,
    dur: 6.8,
    delay: 2.85,
    xDrift: -4,
  },
  {
    id: 'part-07',
    name: 'Orange line chart block (lower-mid-right)',
    src: part07,
    xPercent: 91,
    yPercent: 61,
    size: 'clamp(95px, 7.2vw, 135px)',
    depth: 1.0,
    rotate: 2,
    amp: 13,
    dur: 5.4,
    delay: 3.03,
    xDrift: -3,
  },
  {
    id: 'part-05',
    name: 'White horizontal bars card (bottom-right)',
    src: part05,
    xPercent: 88,
    yPercent: 82,
    size: 'clamp(120px, 9.5vw, 180px)',
    depth: 1.5,
    rotate: -2,
    amp: 20,
    dur: 7.2,
    delay: 3.21,
    xDrift: 4,
  },
];

export const FloatingParts = ({ mousePos = { x: 0, y: 0 }, isPageVisible = true }) => {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      className="login-floating-parts-container"
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        pointerEvents: 'none',
        zIndex: 0,
        overflow: 'hidden',
      }}
      aria-hidden="true"
    >
      {PARTS_CONFIG.map((part) => {
        const posX = mousePos.x * -part.depth * 10;
        const posY = mousePos.y * -part.depth * 10;

        // Floating continuous loop (paused if hidden or reduced motion)
        const floatAnimation =
          prefersReducedMotion || !isPageVisible
            ? { y: 0, x: 0, rotate: part.rotate }
            : {
                y: [0, -part.amp, 0],
                x: [0, part.xDrift, 0],
                rotate: [part.rotate - 1.5, part.rotate + 1.5, part.rotate - 1.5],
              };

        return (
          <motion.div
            key={part.id}
            initial={
              prefersReducedMotion
                ? { opacity: 1, x: 0, y: 0 }
                : { opacity: 0, x: 35, y: -35 }
            }
            animate={{
              opacity: 1,
              x: 0,
              y: 0,
            }}
            transition={{
              duration: 0.75,
              delay: part.delay,
              ease: [0.22, 1, 0.36, 1],
            }}
            style={{
              position: 'absolute',
              left: `${part.xPercent}%`,
              top: `max(92px, ${part.yPercent}%)`,
              width: part.size,
              willChange: 'transform',
            }}
          >
            {/* Inner continuous float + mouse parallax container */}
            <motion.div
              style={{
                x: posX,
                y: posY,
                willChange: 'transform',
              }}
              animate={floatAnimation}
              transition={
                prefersReducedMotion || !isPageVisible
                  ? { duration: 0.3 }
                  : {
                      y: {
                        duration: part.dur,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      },
                      x: {
                        duration: part.dur * 1.2,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      },
                      rotate: {
                        duration: part.dur * 1.1,
                        repeat: Infinity,
                        ease: 'easeInOut',
                      },
                    }
              }
            >
              <img
                src={part.src}
                alt=""
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  userSelect: 'none',
                  pointerEvents: 'none',
                  filter: 'drop-shadow(0 4px 12px rgba(17, 17, 17, 0.04))',
                }}
              />
            </motion.div>
          </motion.div>
        );
      })}
    </div>
  );
};
