import React, { useEffect, useRef, useState } from 'react';

/*
  Fabric loupe: a round, gold-rimmed magnifier that follows the pointer over
  the main product photo, so shoppers can look at the weave and zari up close.
  Mouse and pen only; on phones the gallery keeps its swipe.
  The photo is drawn with object-fit: contain, so the loupe works out where the
  picture actually sits inside its frame before mapping the pointer onto it.
*/
const ZOOM = 2.6;

export default function FabricLoupe({ hostRef, imgRef, src }) {
  const lens = useRef(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    const img = imgRef.current;
    if (!host || !img) return undefined;
    if (!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches) return undefined;

    const fitted = () => {
      const box = img.getBoundingClientRect();
      const nw = img.naturalWidth || box.width;
      const nh = img.naturalHeight || box.height;
      const scale = Math.min(box.width / nw, box.height / nh);
      const w = nw * scale;
      const h = nh * scale;
      return { left: box.left + (box.width - w) / 2, top: box.top + (box.height - h) / 2, w, h, box };
    };

    const move = (e) => {
      if (e.pointerType === 'touch') return;
      const f = fitted();
      const x = e.clientX - f.left;
      const y = e.clientY - f.top;
      const inside = x >= 0 && y >= 0 && x <= f.w && y <= f.h;
      setOn(inside);
      if (!inside || !lens.current) return;
      const hostBox = host.getBoundingClientRect();
      const el = lens.current;
      const half = el.offsetWidth / 2;
      el.style.left = `${e.clientX - hostBox.left}px`;
      el.style.top = `${e.clientY - hostBox.top}px`;
      el.style.backgroundSize = `${f.w * ZOOM}px ${f.h * ZOOM}px`;
      el.style.backgroundPosition = `${half - x * ZOOM}px ${half - y * ZOOM}px`;
    };
    const leave = () => setOn(false);
    host.addEventListener('pointermove', move);
    host.addEventListener('pointerleave', leave);
    return () => {
      host.removeEventListener('pointermove', move);
      host.removeEventListener('pointerleave', leave);
    };
  }, [hostRef, imgRef, src]);

  return (
    <>
      <span ref={lens} className={`ds-loupe ${on ? 'is-on' : ''}`} style={{ backgroundImage: src ? `url("${src}")` : undefined }} aria-hidden="true" />
      <span className="ds-loupe__hint" aria-hidden="true">Hover to see the weave</span>
    </>
  );
}
