import React from 'react';

interface ChronoRingProps {
  /** Fraction remaining from 1 (full) down to 0 (expired) */
  remainingRatio: number;
  remainingSeconds: number;
  size?: number;
  strokeWidth?: number;
  showLabel?: boolean;
}

export function getCountdownColor(remainingSeconds: number): string {
  if (remainingSeconds <= 3) return 'var(--danger)';
  if (remainingSeconds <= 7) return 'var(--warning)';
  return 'var(--accent)';
}

export function ChronoRing({
  remainingRatio,
  remainingSeconds,
  size = 42,
  strokeWidth = 3.5,
  showLabel = true,
}: ChronoRingProps) {
  const clamped = Math.max(0, Math.min(1, remainingRatio));
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped);
  const color = getCountdownColor(remainingSeconds);
  const ceilSec = Math.max(0, Math.ceil(remainingSeconds));

  return (
    <div
      className="relative inline-flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
      aria-label={`剩余 ${ceilSec} 秒`}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--border)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          style={{ transition: 'stroke 0.25s ease' }}
        />
      </svg>
      {showLabel && (
        <span
          className="absolute text-[11px] font-semibold otp-digits tracking-normal"
          style={{ color }}
        >
          {ceilSec}
        </span>
      )}
    </div>
  );
}

interface ChronoBarProps {
  remainingRatio: number;
  remainingSeconds: number;
  height?: number;
}

export function ChronoBar({
  remainingRatio,
  remainingSeconds,
  height = 3,
}: ChronoBarProps) {
  const clamped = Math.max(0, Math.min(1, remainingRatio));
  const color = getCountdownColor(remainingSeconds);

  return (
    <div
      className="w-full overflow-hidden rounded-full bg-[var(--surface-subtle)]"
      style={{ height }}
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${clamped * 100}%`,
          backgroundColor: color,
          transition: 'background-color 0.25s ease',
        }}
      />
    </div>
  );
}
