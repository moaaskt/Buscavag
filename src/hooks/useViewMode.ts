'use client';

import { useCallback, useSyncExternalStore } from 'react';

export type ViewMode = 'list' | 'grid';

export const VIEW_MODE_STORAGE_KEY = 'buscavag_view_mode';
export const VIEW_MODE_CHANGE_EVENT = 'buscavag_view_mode_change';
export const DESKTOP_MEDIA_QUERY = '(min-width: 1024px)';
export const DESKTOP_MIN_WIDTH = 1024;

function subscribe(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};

  window.addEventListener('storage', callback);
  window.addEventListener(VIEW_MODE_CHANGE_EVENT, callback);
  window.addEventListener('resize', callback);

  let mql: MediaQueryList | null = null;
  if (typeof window.matchMedia === 'function') {
    try {
      mql = window.matchMedia(DESKTOP_MEDIA_QUERY);
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', callback);
      } else if (typeof (mql as any).addListener === 'function') {
        (mql as any).addListener(callback);
      }
    } catch {
      // Ignore matchMedia errors in environments with limited mock support
    }
  }

  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(VIEW_MODE_CHANGE_EVENT, callback);
    window.removeEventListener('resize', callback);
    if (mql) {
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', callback);
      } else if (typeof (mql as any).removeListener === 'function') {
        (mql as any).removeListener(callback);
      }
    }
  };
}

export function isDesktopViewport(): boolean {
  if (typeof window === 'undefined') {
    // In headless test environments or SSR without window, default to true for unit test consistency
    return true;
  }
  if (typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia(DESKTOP_MEDIA_QUERY).matches;
    } catch {
      // Fallback to innerWidth if matchMedia fails
    }
  }
  if (typeof window.innerWidth === 'number') {
    return window.innerWidth >= DESKTOP_MIN_WIDTH;
  }
  return true;
}

export function getStoredViewMode(): ViewMode {
  try {
    const val = globalThis.localStorage?.getItem(VIEW_MODE_STORAGE_KEY);
    return val === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
}

export function getViewModeSnapshot(): ViewMode {
  // Mobile and tablet (< 1024px) are forced to vertical list, preserving any stored preference in localStorage
  if (!isDesktopViewport()) {
    return 'list';
  }
  return getStoredViewMode();
}

export function getViewModeServerSnapshot(): ViewMode {
  return 'list';
}

export function useViewMode(): {
  viewMode: ViewMode;
  storedViewMode: ViewMode;
  isDesktop: boolean;
  setViewMode: (next: ViewMode) => void;
} {
  const viewMode = useSyncExternalStore(subscribe, getViewModeSnapshot, getViewModeServerSnapshot);

  const setViewMode = useCallback((next: ViewMode) => {
    try {
      window.localStorage.setItem(VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Storage unavailable (privacy mode): preference is not persisted.
    }
    window.dispatchEvent(new Event(VIEW_MODE_CHANGE_EVENT));
  }, []);

  return {
    viewMode,
    storedViewMode: getStoredViewMode(),
    isDesktop: isDesktopViewport(),
    setViewMode,
  };
}
