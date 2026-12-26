import { useEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from './motion';

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

// Open dialogs, last one on top. Only the top one reacts to the keyboard.
const stack = [];

const focusableIn = (node) =>
  [...node.querySelectorAll(FOCUSABLE)].filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0);

/**
 * Keyboard behaviour for anything that covers the page: Escape closes it, Tab
 * stays inside, the page behind stops scrolling, and focus goes back to the
 * button that opened it. Put the returned ref on the panel, with tabIndex={-1}.
 * Focus starts on the [data-autofocus] element if there is one, else the panel.
 */
export default function useDialog(open, onClose) {
  const panelRef = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return undefined;

    const opener = document.activeElement;
    const root = document.documentElement;
    const entry = {};
    stack.push(entry);
    root.style.overflow = 'hidden';
    (panel.querySelector('[data-autofocus]') || panel).focus({ preventScroll: true });

    const onKeyDown = (e) => {
      if (stack[stack.length - 1] !== entry) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRef.current?.();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusableIn(panel);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      const outside = !panel.contains(at);
      if (e.shiftKey && (at === first || at === panel || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('keydown', onKeyDown);
      stack.splice(stack.indexOf(entry), 1);
      if (!stack.length) root.style.overflow = '';
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  return panelRef;
}

/** Keeps a closing element on the page long enough for its exit animation to play. */
export function usePresence(open, ms = 240) {
  const [lingering, setLingering] = useState(open);
  useEffect(() => {
    if (open) {
      setLingering(true);
      return undefined;
    }
    const t = setTimeout(() => setLingering(false), prefersReducedMotion() ? 0 : ms);
    return () => clearTimeout(t);
  }, [open, ms]);
  return { mounted: open || lingering, closing: !open && lingering };
}
