import { type PointerEvent as ReactPointerEvent, type RefObject, useEffect, useRef, useState } from 'react';

export const WIKI_SIDEBAR_WIDTH_KEY = 'flowmingo.wiki.sidebarWidth.v1';
export const WIKI_SIDEBAR_HEIGHT_KEY = 'flowmingo.wiki.sidebarHeight.v1';
export const SKILL_SIDEBAR_WIDTH_KEY = 'flowmingo.skills.sidebarWidth.v1';
export const SKILL_SIDEBAR_HEIGHT_KEY = 'flowmingo.skills.sidebarHeight.v1';

export function loadSplitSize(
  storageKey: string,
  fallback: number,
  min: number,
  max: number,
): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return fallback;
    const num = Number(raw);
    if (!Number.isFinite(num)) return fallback;
    return Math.round(Math.min(max, Math.max(min, num)));
  } catch {
    return fallback;
  }
}

export function saveSplitSize(storageKey: string, value: number): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(storageKey, String(Math.round(value)));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function usePersistedSplitSizes(options: {
  widthKey: string;
  heightKey: string;
  defaultWidth: number;
  defaultHeight: number;
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
}) {
  const minW = options.minWidth ?? 200;
  const maxW = options.maxWidth ?? 580;
  const minH = options.minHeight ?? 140;
  const maxH = options.maxHeight ?? 520;

  const [width, setWidth] = useState(() =>
    loadSplitSize(options.widthKey, options.defaultWidth, minW, maxW),
  );
  const [height, setHeight] = useState(() =>
    loadSplitSize(options.heightKey, options.defaultHeight, minH, maxH),
  );

  useEffect(() => {
    saveSplitSize(options.widthKey, width);
  }, [options.widthKey, width]);

  useEffect(() => {
    saveSplitSize(options.heightKey, height);
  }, [options.heightKey, height]);

  return {
    width,
    setWidth,
    height,
    setHeight,
    minWidth: minW,
    maxWidth: maxW,
    minHeight: minH,
    maxHeight: maxH,
    reset: () => {
      setWidth(options.defaultWidth);
      setHeight(options.defaultHeight);
    },
  };
}

interface SplitHandleProps {
  containerRef: RefObject<HTMLDivElement | null>;
  width: number;
  height: number;
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
  minOtherWidth?: number;
  minOtherHeight?: number;
  onChangeWidth: (next: number) => void;
  onChangeHeight: (next: number) => void;
  onReset: () => void;
  label: string;
}

export function SplitHandle({
  containerRef,
  width,
  height,
  minWidth,
  maxWidth,
  minHeight,
  maxHeight,
  minOtherWidth = 260,
  minOtherHeight = 180,
  onChangeWidth,
  onChangeHeight,
  onReset,
  label,
}: SplitHandleProps) {
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{
    pointerId: number;
    axis: 'x' | 'y';
    startPos: number;
    startSize: number;
    maxAllowed: number;
    minAllowed: number;
  } | null>(null);

  function endDrag() {
    dragRef.current = null;
    setDragging(false);
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    const container = containerRef.current;
    const isRow = container
      ? window.getComputedStyle(container).flexDirection === 'row'
      : window.innerWidth >= 768;

    const axis: 'x' | 'y' = isRow ? 'x' : 'y';
    const containerSize = container
      ? axis === 'x'
        ? container.clientWidth
        : container.clientHeight
      : axis === 'x'
        ? window.innerWidth
        : window.innerHeight;
    const minAllowed = axis === 'x' ? minWidth : minHeight;
    const maxCap = axis === 'x' ? maxWidth : maxHeight;
    const reserveOther = axis === 'x' ? minOtherWidth : minOtherHeight;
    const maxAllowed = Math.max(
      minAllowed,
      Math.min(maxCap, containerSize - reserveOther),
    );
    const asideEl = container?.firstElementChild as HTMLElement | null;
    const renderedSize = asideEl
      ? axis === 'x'
        ? asideEl.getBoundingClientRect().width
        : asideEl.getBoundingClientRect().height
      : 0;
    const startSize =
      renderedSize > 0
        ? Math.min(maxAllowed, Math.max(minAllowed, renderedSize))
        : axis === 'x'
          ? width
          : height;

    dragRef.current = {
      pointerId: e.pointerId,
      axis,
      startPos: axis === 'x' ? e.clientX : e.clientY,
      startSize,
      minAllowed,
      maxAllowed,
    };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events in tests
    }
    e.preventDefault();
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const currentPos = drag.axis === 'x' ? e.clientX : e.clientY;
    const delta = currentPos - drag.startPos;
    const clamped = Math.round(
      Math.min(drag.maxAllowed, Math.max(drag.minAllowed, drag.startSize + delta)),
    );
    if (drag.axis === 'x') {
      onChangeWidth(clamped);
    } else {
      onChangeHeight(clamped);
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    endDrag();
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={minWidth}
      aria-valuemax={maxWidth}
      aria-valuenow={width}
      title="Seret untuk mengubah lebar/tinggi panel (klik dua kali untuk reset)"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onDoubleClick={onReset}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          onChangeWidth(Math.max(minWidth, width - 16));
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          onChangeWidth(Math.min(maxWidth, width + 16));
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          onChangeHeight(Math.max(minHeight, height - 16));
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          onChangeHeight(Math.min(maxHeight, height + 16));
        } else if (e.key === 'Home') {
          e.preventDefault();
          onReset();
        }
      }}
      className={`group shrink-0 select-none touch-none flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded ${
        'h-3 w-full cursor-row-resize md:h-auto md:w-3 md:cursor-col-resize'
      }`}
    >
      <span
        aria-hidden="true"
        className={`rounded-full transition-all ${
          dragging
            ? 'h-1 w-14 md:w-1 md:h-16 bg-primary shadow-[0_0_10px_rgba(249,115,22,0.75)]'
            : 'h-1 w-10 md:w-1 md:h-10 bg-outline-variant/70 group-hover:bg-primary group-hover:w-14 md:group-hover:w-1 md:group-hover:h-14'
        }`}
      />
    </div>
  );
}
