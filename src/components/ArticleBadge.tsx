import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import type { Gender } from '../types/vocab';

interface ArticleBadgeProps {
  article: Gender;
  size?: 'sm' | 'md';
  align?: 'left' | 'center';
}

const GENDER_STYLE: Record<Gender, CSSProperties> = {
  der: {
    backgroundColor: 'var(--der-bg)',
    color: 'var(--der-text)',
    borderColor: 'var(--der-border)',
  },
  die: {
    backgroundColor: 'var(--die-bg)',
    color: 'var(--die-text)',
    borderColor: 'var(--die-border)',
  },
  das: {
    backgroundColor: 'var(--das-bg)',
    color: 'var(--das-text)',
    borderColor: 'var(--das-border)',
  },
};

const GENDER_EXPLANATION: Record<Gender, string> = {
  der: 'der = "the" · Masculine',
  die: 'die = "the" · Feminine / Plural',
  das: 'das = "the" · Neuter',
};

function canHoverFine(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  );
}

export function ArticleBadge({
  article,
  size = 'sm',
  align = 'left',
}: ArticleBadgeProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLSpanElement>(null);
  const tooltipId = useId();

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const sizeClass =
    size === 'md' ? 'px-2.5 py-0.5 text-sm' : 'px-2 py-0.5 text-xs';
  const alignClass =
    align === 'center' ? 'left-1/2 -translate-x-1/2' : 'left-0';

  return (
    <span
      ref={wrapRef}
      className="relative inline-flex items-center"
      onMouseEnter={() => {
        if (canHoverFine()) setOpen(true);
      }}
      onMouseLeave={() => {
        if (canHoverFine()) setOpen(false);
      }}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
        }}
        onFocus={(e) => {
          if (e.currentTarget.matches(':focus-visible')) {
            setOpen(true);
          }
        }}
        onBlur={(e) => {
          if (wrapRef.current && !wrapRef.current.contains(e.relatedTarget as Node)) {
            setOpen(false);
          }
        }}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        aria-label={GENDER_EXPLANATION[article]}
        style={GENDER_STYLE[article]}
        className={`pressable inline-flex cursor-pointer items-center rounded-full border font-medium focus:outline-none ${sizeClass}`}
      >
        {article}
      </button>

      {open ? (
        <span
          id={tooltipId}
          role="tooltip"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
            boxShadow: 'var(--card-shadow)',
          }}
          className={`popover-enter pointer-events-none absolute top-full z-20 mt-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap ${alignClass}`}
        >
          {GENDER_EXPLANATION[article]}
        </span>
      ) : null}
    </span>
  );
}
