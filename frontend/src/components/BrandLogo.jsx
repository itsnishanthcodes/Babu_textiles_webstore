import React from 'react';

/**
 * Babu Textiles oval emblem.
 * The logo is an oval with a transparent background, so it is shown whole
 * and stays readable on dark and light surfaces.
 * `variant` is kept for compatibility with existing callers.
 */
// eslint-disable-next-line no-unused-vars
export default function BrandLogo({ variant = 'dark', className = 'h-10 w-auto', alt = 'Babu Textiles' }) {
  return (
    <img
      src="/babu-logo.png"
      alt={alt}
      className={`object-contain flex-shrink-0 select-none ${className}`}
      loading="eager"
    />
  );
}
