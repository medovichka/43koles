import { createSignal, onCleanup } from "solid-js";

/** Реактивный matchMedia: `const desktop = useMediaQuery("(min-width: 1024px)")`. */
export function useMediaQuery(query: string): () => boolean {
  const mql = window.matchMedia(query);
  const [matches, setMatches] = createSignal(mql.matches);
  const handler = (e: MediaQueryListEvent) => setMatches(e.matches);
  mql.addEventListener("change", handler);
  onCleanup(() => mql.removeEventListener("change", handler));
  return matches;
}

export const prefersReducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
