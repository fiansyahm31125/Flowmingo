import { memo, type PointerEvent as ReactPointerEvent, useCallback, useLayoutEffect, useRef } from 'react';
import { Cpu, GripVertical, User } from 'lucide-react';

/** Function identity that never changes but always runs the latest closure, so memoised rows stay memoised. */
export function useStableCallback<A extends unknown[]>(fn: (...args: A) => void): (...args: A) => void {
  const latest = useRef(fn);
  useLayoutEffect(() => {
    latest.current = fn;
  });
  return useCallback((...args: A) => latest.current(...args), []);
}

interface TreeItemRowProps {
  /** Decides the data attributes the drag-and-drop hit test looks for. */
  kind: 'skill' | 'wiki';
  id: string;
  folder: string;
  label: string;
  subtitle?: string;
  fromMcp: boolean;
  active: boolean;
  dragging: boolean;
  dropPosition?: 'before' | 'after';
  onSelect: (id: string) => void;
  onGestureStart: (e: ReactPointerEvent<HTMLDivElement>, id: string, label: string) => void;
}

/** One skill or note in a sidebar tree. Memoised: typing in the editor must not re-render the whole list. */
export const TreeItemRow = memo(function TreeItemRow({
  kind,
  id,
  folder,
  label,
  subtitle,
  fromMcp,
  active,
  dragging,
  dropPosition,
  onSelect,
  onGestureStart,
}: TreeItemRowProps) {
  const dropAttrs =
    kind === 'skill'
      ? { 'data-skill-item-drop': id, 'data-skill-item-folder': folder }
      : { 'data-wiki-note-drop': id, 'data-wiki-note-folder': folder };
  return (
    <div
      {...dropAttrs}
      onPointerDown={(e) => onGestureStart(e, id, label)}
      className={`offscreen-skip shrink-0 relative ${dragging ? 'opacity-40' : ''}`}
    >
      {dropPosition && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-1 right-1 h-0.5 bg-primary rounded-full z-10 ${
            dropPosition === 'before' ? 'top-0' : 'bottom-0'
          }`}
        />
      )}
      <button
        type="button"
        title={label}
        aria-current={active ? 'true' : undefined}
        onClick={() => onSelect(id)}
        className={`w-full text-left rounded-md px-2 py-1.5 border transition-colors cursor-grab active:cursor-grabbing touch-none group focus-visible:outline-none focus-visible:border-primary ${
          active
            ? 'bg-surface-container-high border-primary/70 text-on-surface'
            : 'border-transparent text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
        }`}
      >
        <span className="flex items-center justify-between gap-1.5">
          <span className="flex items-center gap-1 min-w-0">
            <GripVertical
              className="w-3 h-3 text-on-surface-variant/40 group-hover:text-on-surface-variant shrink-0"
              aria-hidden="true"
            />
            <span
              className={`truncate ${kind === 'skill' ? 'font-code text-label-sm' : 'font-title text-[12.5px]'}`}
            >
              {label}
            </span>
          </span>
          {fromMcp ? (
            <Cpu className="w-3 h-3 text-primary shrink-0" aria-hidden="true" />
          ) : (
            <User className="w-3 h-3 text-on-surface-variant/60 shrink-0" aria-hidden="true" />
          )}
        </span>
        {subtitle && (
          <span className="block font-body text-[11px] text-on-surface-variant truncate mt-0.5 pl-4">
            {subtitle}
          </span>
        )}
      </button>
    </div>
  );
});
