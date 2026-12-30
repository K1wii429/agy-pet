import { useEffect, useRef, useState } from 'react';
import {
  PETDEX_CANONICAL_FRAME_H,
  PETDEX_CANONICAL_FRAME_W,
  PETDEX_STATES,
  detectSpriteLayout,
  type DetectedAtlasLayout
} from '@core/petdex-states';
import {
  BUILTIN_DEFAULT_PET_URL,
  type PetdexStateId
} from '@core/types';
import { DefaultChibiPet } from './DefaultChibiPet';

interface PetdexSpriteProps {
  spritesheetUrl: string | null;
  state: PetdexStateId;
  width: number;
  height: number;
  animate?: boolean;
  dragging?: boolean;
  dragTilt?: number;
  className?: string;
}

export function PetdexSprite({
  spritesheetUrl,
  state,
  width,
  height,
  animate = true,
  dragging = false,
  dragTilt = 0,
  className = ''
}: PetdexSpriteProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const layoutRef = useRef<DetectedAtlasLayout>({ mode: 'atlas', cols: 8, rows: 9 });
  const stateRef = useRef<PetdexStateId>(state);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  stateRef.current = state;

  const resolvedUrl =
    !spritesheetUrl || spritesheetUrl === BUILTIN_DEFAULT_PET_URL
      ? './dragon-girl/spritesheet.webp'
      : spritesheetUrl;

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
    imgRef.current = null;
    if (!resolvedUrl) return;

    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (cancelled) return;
      imgRef.current = img;
      layoutRef.current = detectSpriteLayout(img.naturalWidth, img.naturalHeight);
      setLoaded(true);
    };
    img.onerror = () => {
      if (cancelled) return;
      setFailed(true);
    };
    img.src = resolvedUrl;

    return () => {
      cancelled = true;
    };
  }, [resolvedUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !loaded) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(1, Math.round(width * dpr));
    const ch = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }

    const layout = layoutRef.current;

    if (layout.mode === 'single') {
      const drawSingle = (now: number) => {
        ctx.clearRect(0, 0, cw, ch);
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        const pad = 0.08;
        const maxW = cw * (1 - pad * 2);
        const maxH = ch * (1 - pad * 2);
        const scale = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
        const drawW = img.naturalWidth * scale;
        const drawH = img.naturalHeight * scale;
        const cx = cw / 2;
        const bottomY = ch * (1 - pad);

        let tx = 0;
        let ty = 0;
        let rot = 0;
        let sx = 1;
        let sy = 1;

        if (animate) {
          const t = now / 1000;
          const st = stateRef.current;
          if (st === 'jumping') {
            ty = -Math.abs(Math.sin(t * 7)) * ch * 0.07;
            sy = 1 + Math.sin(t * 14) * 0.03;
          } else if (st === 'failed') {
            tx = Math.sin(t * 36) * cw * 0.03;
            rot = Math.sin(t * 28) * 0.06;
          } else if (st === 'running' || st === 'running-left' || st === 'running-right') {
            ty = -Math.abs(Math.sin(t * 10)) * ch * 0.04;
            rot = Math.sin(t * 10) * 0.05;
            if (st === 'running-left') sx = -1;
          } else if (st === 'review' || st === 'waving') {
            ty = -Math.sin(t * 3.5) * ch * 0.025;
            rot = Math.sin(t * 2.6) * 0.04;
          } else {
            // gentle breathing
            sy = 1 + Math.sin(t * 2.2) * 0.02;
            sx = 1 - Math.sin(t * 2.2) * 0.01;
          }
        }

        ctx.translate(cx + tx, bottomY + ty);
        ctx.rotate(rot);
        ctx.scale(sx, sy);
        ctx.drawImage(img, -drawW / 2, -drawH, drawW, drawH);
        ctx.restore();
      };

      if (!animate) {
        drawSingle(0);
        return;
      }

      let rafId = 0;
      const tick = (now: number) => {
        drawSingle(now);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(rafId);
    }

    const frameW = img.naturalWidth / layout.cols;
    const frameH = img.naturalHeight / layout.rows;

    const drawFrame = (frameIndex: number, rowIndex: number) => {
      ctx.clearRect(0, 0, cw, ch);
      ctx.imageSmoothingEnabled = frameW >= PETDEX_CANONICAL_FRAME_W;
      ctx.imageSmoothingQuality = 'high';
      const sx = Math.floor(frameIndex * frameW);
      const sy = Math.floor(rowIndex * frameH);
      ctx.drawImage(img, sx, sy, frameW, frameH, 0, 0, cw, ch);
    };

    if (!animate) {
      const spec = PETDEX_STATES[stateRef.current] ?? PETDEX_STATES.idle;
      drawFrame(0, spec.row);
      return;
    }

    let rafId = 0;
    let startTime = performance.now();
    let lastState = stateRef.current;
    let lastFrame = -1;

    const tick = (now: number) => {
      const curState = stateRef.current;
      if (curState !== lastState) {
        lastState = curState;
        startTime = now;
        lastFrame = -1;
      }
      const spec = PETDEX_STATES[curState] ?? PETDEX_STATES.idle;
      const elapsed = now - startTime;
      const frameDuration = spec.durationMs / spec.frames;
      const frame = Math.floor(elapsed / frameDuration) % spec.frames;

      if (frame !== lastFrame) {
        lastFrame = frame;
        drawFrame(frame, spec.row);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [loaded, width, height, animate, state]);

  if (failed) {
    return (
      <DefaultChibiPet
        state={state}
        width={width}
        height={height}
        animate={animate}
        dragging={dragging}
        dragTilt={dragTilt}
        className={className}
      />
    );
  }

  const clampedTilt = Math.max(-16, Math.min(16, dragTilt));

  return (
    <div
      className={`relative flex items-center justify-center ${dragging ? 'chibi-drag-swing' : ''} ${className}`}
      style={{
        width,
        height,
        aspectRatio: `${PETDEX_CANONICAL_FRAME_W} / ${PETDEX_CANONICAL_FRAME_H}`,
        transform: dragging ? `rotate(${clampedTilt}deg)` : undefined,
        transformOrigin: 'top center',
        transition: dragging ? 'transform 90ms ease-out' : 'transform 220ms ease-out'
      }}
    >
      <canvas
        ref={canvasRef}
        style={{
          width: `${width}px`,
          height: `${height}px`,
          display: loaded ? 'block' : 'none',
          filter: 'drop-shadow(0 6px 12px rgba(0, 0, 0, 0.28))'
        }}
      />
      {!loaded && (
        <div className="h-10 w-10 animate-pulse rounded-full bg-slate-700/50" />
      )}
    </div>
  );
}
