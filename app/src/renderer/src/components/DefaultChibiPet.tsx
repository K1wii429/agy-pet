import type { PetdexStateId } from '@core/types';

interface DefaultChibiPetProps {
  state: PetdexStateId;
  width: number;
  height: number;
  animate?: boolean;
  dragging?: boolean;
  dragTilt?: number;
  className?: string;
}

export function DefaultChibiPet({
  state,
  width,
  height,
  animate = true,
  dragging = false,
  dragTilt = 0,
  className = ''
}: DefaultChibiPetProps) {
  const isDrag = dragging;
  const isJumping = !isDrag && state === 'jumping';
  const isFailed = !isDrag && state === 'failed';
  const isRunning = !isDrag && state === 'running';
  const isWalkLeft = !isDrag && state === 'running-left';
  const isWalkRight = !isDrag && state === 'running-right';
  const isWalking = isWalkLeft || isWalkRight;
  const isReview = !isDrag && state === 'review';
  const isWaiting = !isDrag && state === 'waiting';

  const bodyAnimClass = !animate
    ? ''
    : isDrag
      ? 'chibi-drag-swing'
      : isJumping
        ? 'chibi-jump'
        : isFailed
          ? 'chibi-shake'
          : isWalking
            ? 'chibi-walk-stride'
            : isRunning
              ? 'chibi-work'
              : isReview
                ? 'chibi-think'
                : isWaiting
                  ? 'chibi-sleep'
                  : 'chibi-breathe';

  const clampedTilt = Math.max(-18, Math.min(18, dragTilt));

  return (
    <div
      className={`relative flex items-end justify-center select-none ${className}`}
      style={{
        width,
        height,
        transform: isDrag ? `rotate(${clampedTilt}deg)` : undefined,
        transformOrigin: 'top center',
        transition: isDrag
          ? 'transform 90ms ease-out'
          : 'transform 240ms cubic-bezier(0.22, 1, 0.36, 1)'
      }}
    >
      <div
        className={`relative flex h-full w-full items-end justify-center ${bodyAnimClass}`}
        style={{ transformOrigin: isDrag ? '50% 12%' : '50% 96%' }}
      >
        <div
          className="relative flex h-full w-full items-end justify-center"
          style={{
            transform: isWalkLeft ? 'scaleX(-1)' : undefined,
            transition: 'transform 180ms ease'
          }}
        >
          <img
            src="./dragon-girl/chibi-idle.png"
            alt="Gemini Chibi Dragon Girl"
            draggable={false}
            className="pointer-events-none max-h-full max-w-full object-contain"
            style={{
              filter: isWaiting
                ? 'brightness(0.93) drop-shadow(0 6px 12px rgba(15, 23, 42, 0.34))'
                : 'drop-shadow(0 8px 14px rgba(15, 23, 42, 0.34))'
            }}
          />
        </div>
      </div>

      {animate && isWaiting && (
        <span
          className="chibi-zzz pointer-events-none absolute right-2 top-3 text-[11px] font-bold text-indigo-200"
          style={{ textShadow: '0 1px 4px rgba(15, 23, 42, 0.85)' }}
        >
          Zzz
        </span>
      )}
    </div>
  );
}
