import { useEffect, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isDesktopRuntime } from '../utils/desktop';

function safeMinimize() {
  try {
    void getCurrentWindow().minimize().catch(() => {});
  } catch {
    // Ignore when native Tauri window bridge is mocked in browser tests
  }
}

function safeToggleMaximize() {
  try {
    void getCurrentWindow().toggleMaximize().catch(() => {});
  } catch {
    // Ignore when native Tauri window bridge is mocked in browser tests
  }
}

function safeClose() {
  try {
    void invoke('hide_to_tray').catch(() => {
      try {
        void getCurrentWindow().close().catch(() => {});
      } catch {
        // Ignore when native Tauri window bridge is mocked in browser tests
      }
    });
  } catch {
    try {
      void getCurrentWindow().close().catch(() => {});
    } catch {
      // Ignore when native Tauri window bridge is mocked in browser tests
    }
  }
}

export function WindowTitleControls({ heightClass = 'h-9' }: { heightClass?: string }) {
  const desktop = isDesktopRuntime();
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!desktop) return;
    let active = true;
    let unlistenFn: (() => void) | null = null;

    try {
      const win = getCurrentWindow();
      void win
        .isMaximized()
        .then((val) => {
          if (active) setMaximized(val);
        })
        .catch(() => {});

      void win
        .onResized(() => {
          void win
            .isMaximized()
            .then((val) => {
              if (active) setMaximized(val);
            })
            .catch(() => {});
        })
        .then((fn) => {
          if (active) {
            unlistenFn = fn;
          } else {
            fn();
          }
        })
        .catch(() => {});
    } catch {
      // Ignore if native window internals are unavailable (e.g. simulated desktop preview)
    }

    return () => {
      active = false;
      try {
        unlistenFn?.();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [desktop]);

  if (!desktop) return null;

  return (
    <div
      className={`flex items-stretch shrink-0 border-l border-outline ${heightClass}`}
      aria-label="Kontrol jendela"
    >
      <button
        type="button"
        aria-label="Perkecil jendela"
        title="Minimize"
        onClick={safeMinimize}
        className="inline-flex w-11 items-center justify-center text-on-surface/85 hover:bg-surface-container-high hover:text-on-surface transition-colors duration-state-change ease-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden="true">
          <line x1="1.5" y1="6" x2="10.5" y2="6" />
        </svg>
      </button>
      <button
        type="button"
        aria-label={maximized ? 'Kembalikan ukuran jendela' : 'Perbesar jendela'}
        title={maximized ? 'Restore' : 'Maximize'}
        onClick={safeToggleMaximize}
        className="inline-flex w-11 items-center justify-center text-on-surface/85 hover:bg-surface-container-high hover:text-on-surface transition-colors duration-state-change ease-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
      >
        {maximized ? (
          <svg viewBox="0 0 12 12" className="w-3 h-3" stroke="currentColor" strokeWidth="1.4" fill="none" aria-hidden="true">
            <rect x="1.2" y="3.2" width="7.2" height="7.2" />
            <polyline points="3.2,3.2 3.2,1.2 10.4,1.2 10.4,8.4 8.4,8.4" />
          </svg>
        ) : (
          <svg viewBox="0 0 12 12" className="w-3 h-3" stroke="currentColor" strokeWidth="1.4" fill="none" aria-hidden="true">
            <rect x="1.5" y="1.5" width="9" height="9" />
          </svg>
        )}
      </button>
      <button
        type="button"
        aria-label="Sembunyikan ke background (system tray)"
        title="Sembunyikan ke tray (tetap berjalan di background)"
        onClick={safeClose}
        className="inline-flex w-12 items-center justify-center text-on-surface/85 hover:bg-[#e81123] hover:text-white transition-colors duration-state-change ease-state-change cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#e81123]"
      >
        <svg viewBox="0 0 12 12" className="w-3 h-3" stroke="currentColor" strokeWidth="1.5" fill="none" aria-hidden="true">
          <line x1="2" y1="2" x2="10" y2="10" />
          <line x1="10" y1="2" x2="2" y2="10" />
        </svg>
      </button>
    </div>
  );
}
