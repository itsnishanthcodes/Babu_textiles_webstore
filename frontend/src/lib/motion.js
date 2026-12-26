// Shared motion helpers. CSS timings live in styles/motion.css as --ds-dur-*.

export const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Scroll behaviour for window.scrollTo: no gliding for people who asked for less motion. */
export const scrollBehavior = () => (prefersReducedMotion() ? 'auto' : 'smooth');
