import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';

/*
  Glass loading layout. Every photo that comes from the shop's data goes through
  GlassImg: a pane of frosted glass holds the photo's exact place until the photo
  itself has loaded. No stand-in picture is ever shown.
  Styles: styles/glass.css
*/

// An <img> with nothing to show yet still fills its frame, so the layout never jumps.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/**
 * src      the photo
 * full     full-size copy of the same photo, tried if `src` (a thumbnail) is missing
 * sources  or a list of { src, srcSet } to try in order
 * pending  the address itself is still on its way from the API
 */
export default function GlassImg({ src, full, sources, pending = false, ...rest }) {
  const list = pending ? [] : (sources || [{ src }, { src: full }]).filter((s) => s.src);
  // A different photo starts again from glass
  return <Pane key={list.map((s) => `${s.src} ${s.srcSet || ''}`).join('|')} list={list} pending={pending} {...rest} />;
}

function Pane({ list, pending, ref, sizes, ...rest }) {
  const el = useRef(null);
  const [step, setStep] = useState(0);
  const [phase, setPhase] = useState('loading'); // loading | cached | loaded
  const current = list[step];

  const setRef = useCallback(
    (node) => {
      el.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref]
  );

  // Already in the browser's cache: show it straight away, without the fade
  useLayoutEffect(() => {
    if (current && el.current?.complete && el.current.naturalWidth > 0) setPhase('cached');
  }, []);

  let glass = 'done';
  if (!current) glass = pending ? 'loading' : 'empty';
  else if (phase === 'loading') glass = 'loading';

  return (
    <img
      {...rest}
      ref={setRef}
      data-glass={glass}
      data-glass-fade={phase === 'loaded' ? '' : undefined}
      srcSet={current?.srcSet}
      sizes={current?.srcSet ? sizes : undefined}
      src={current?.src || BLANK}
      onLoad={() => current && setPhase((p) => (p === 'loading' ? 'loaded' : p))}
      onError={() => current && setStep(step + 1)}
    />
  );
}

/** A line of text that has not arrived yet. */
export function GlassLine({ width = '100%', height = 14, style }) {
  return <span className="ds-glass-line" aria-hidden="true" style={{ width, height, ...style }} />;
}

/** Same shape as ProductCard, so the grid does not move when the products arrive. */
export function ProductCardGlass() {
  return (
    <div className="ds-card" aria-hidden="true" style={{ cursor: 'default' }}>
      <div className="ds-card__media">
        <GlassImg pending alt="" />
      </div>
      <div className="ds-card__body">
        <GlassLine width="38%" height={12} />
        <GlassLine width="82%" height={18} />
        <GlassLine width="46%" height={18} />
      </div>
    </div>
  );
}

export function ProductCardsGlass({ count = 8 }) {
  return Array.from({ length: count }, (_, i) => <ProductCardGlass key={i} />);
}
