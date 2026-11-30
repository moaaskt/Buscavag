'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type ViewMode = 'list' | 'grid';

export const VIEW_MODE_STORAGE_KEY = 'buscavag_view_mode';
export const VIEW_MODE_CHANGE_EVENT = 'buscavag_view_mode_change';

function subscribe(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', callback);
  window.addEventListener(VIEW_MODE_CHANGE_EVENT, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(VIEW_MODE_CHANGE_EVENT, callback);
  };
}

export function getViewModeSnapshot(): ViewMode {
  try {
    const val = globalThis.localStorage?.getItem(VIEW_MODE_STORAGE_KEY);
    return val === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

export function getViewModeServerSnapshot(): ViewMode {
  return 'list';
}

export function useViewMode(): { viewMode: ViewMode; setViewMode: (next: ViewMode) => void } {
  const viewMode = useSyncExternalStore(subscribe, getViewModeSnapshot, getViewModeServerSnapshot);

  const setViewMode = useCallback((next: ViewMode) => {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Storage unavailable (privacy mode): preference is not persisted.
    }
    window.dispatchEvent(new Event(VIEW_MODE_CHANGE_EVENT));
  }, []);

  return { viewMode, setViewMode };
}
