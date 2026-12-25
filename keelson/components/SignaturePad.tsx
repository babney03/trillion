"use client";

// Sign with a finger (or mouse). Strokes are kept as one SVG path, so the
// signature stays small in the records and prints crisp at any size.

import { useRef, useState } from "react";
import type { Signature } from "@/lib/store";

const W = 600;
const H = 200;

type Pt = [number, number];

function strokePath(pts: Pt[]): string {
  if (pts.length === 0) return "";
  const [x0, y0] = pts[0];
  if (pts.length === 1) return `M${x0} ${y0}l0.1 0`;
  let d = `M${x0} ${y0}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y] = pts[i];
    const [nx, ny] = pts[i + 1];
    d += `Q${x} ${y} ${Math.round((x + nx) / 2)} ${Math.round((y + ny) / 2)}`;
  }
  const [lx, ly] = pts[pts.length - 1];
  return d + `L${lx} ${ly}`;
}

export const validSignature = (s?: Signature) => !!s && s.d.length >= 12;

export default function SignaturePad({ value, onChange, label = "Sign here" }: { value?: Signature; onChange: (s?: Signature) => void; label?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const strokes = useRef<Pt[][]>([]);
  const drawing = useRef(false);
  const [live, setLive] = useState(value?.d ?? "");

  const point = (e: React.PointerEvent): Pt => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * W), Math.round(((e.clientY - r.top) / r.height) * H)];
  };

  const render = () => strokes.current.map(strokePath).join("");

  const down = (e: React.PointerEvent) => {
    e.preventDefault();
    ref.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    strokes.current.push([point(e)]);
    setLive(render());
  };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const s = strokes.current[strokes.current.length - 1];
    const p = point(e);
    const last = s[s.length - 1];
    if (Math.abs(p[0] - last[0]) + Math.abs(p[1] - last[1]) < 3) return;
    s.push(p);
    setLive(render());
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    const d = render();
    onChange(d.length >= 12 ? { d, w: W, h: H } : undefined);
  };
  const clear = () => {
    strokes.current = [];
    setLive("");
    onChange(undefined);
  };

  return (
    <div className="sigpad">
      <div className="sigpad__head">
        <span className="sigpad__label">{label}</span>
        {live && (
          <button type="button" className="btn btn--quiet btn--small" onClick={clear}>
            Clear
          </button>
        )}
      </div>
      <svg
        ref={ref}
        className="sigpad__box"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={live ? "Your signature" : "Signature box. Draw your signature with your finger or a mouse."}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <line x1="24" x2={W - 24} y1={H - 44} y2={H - 44} className="sigpad__line" />
        {!live && (
          <text x="24" y={H - 56} className="sigpad__hint">
            Draw your signature here
          </text>
        )}
        {live && <path d={live} className="sigpad__ink" />}
      </svg>
    </div>
  );
}

export function SignatureView({ sig, name }: { sig: Signature; name?: string }) {
  return (
    <svg className="sigview" viewBox={`0 0 ${sig.w} ${sig.h}`} role="img" aria-label={name ? `Signature of ${name}` : "Signature"}>
      <path d={sig.d} fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
