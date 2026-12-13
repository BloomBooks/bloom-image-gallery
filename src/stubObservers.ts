import { vi } from "vite-plus/test";

// For component tests: jsdom has neither IntersectionObserver nor ResizeObserver, which the
// results grid uses for paging and layout. Undo with vi.unstubAllGlobals().
export function stubObservers(): void {
  class NoObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal("IntersectionObserver", NoObserver);
  vi.stubGlobal("ResizeObserver", NoObserver);
}
