import React from 'react';
import { createPortal } from 'react-dom';
import useDialog, { usePresence } from '../lib/useDialog';

/**
 * One shell for every drawer, sheet and pop-up in the shop: backdrop, entrance
 * and exit motion, and keyboard behaviour (see lib/useDialog).
 *
 * side: 'right' | 'left' | 'bottom' | 'center' | 'top'
 * className styles the panel itself.
 */
export default function Dialog({ open, onClose, label, side = 'center', className = '', children }) {
  const { mounted, closing } = usePresence(open);
  const panelRef = useDialog(open, onClose);
  if (!mounted) return null;

  return createPortal(
    <div className={`ds-dialog ds-dialog--${side} ${closing ? 'is-closing' : ''}`} inert={closing}>
      <div className="ds-dialog__backdrop" onClick={onClose} aria-hidden="true" />
      <div ref={panelRef} className={`ds-dialog__panel ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
        {children}
      </div>
    </div>,
    document.body
  );
}
