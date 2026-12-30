'use client';
import { useEffect, useRef, useState } from 'react';
import type { Product } from '@lilac/api-client';
import { money } from '@lilac/renderer';
import type { RoomEngine } from '@/lib/room/engine/engine';
import { checkFit, halfExtents } from '@/lib/room/layout';
import { photoFor, variantFor } from '@/lib/room/products';
import type { RoomDoc, RoomItem } from '@/lib/room/types';

type P3 = [number, number, number];
const text = (m: number) =>
  m < 0.1 ? `${(m * 100).toFixed(1).replace(/\.0$/, '')} cm` : `${Math.round(m * 100)} cm`;

/** Measuring lines around the chosen piece, and from it to the nearest walls. */
function measure(svg: SVGSVGElement, engine: RoomEngine, doc: RoomDoc, item: RoomItem) {
  const [w, h, d] = item.size;
  const c = Math.cos(item.rot);
  const s = Math.sin(item.rot);
  const z0 = item.mount === 'wall' ? 0 : -d / 2;
  const at = (lx: number, ly: number, lz: number): P3 => [
    item.x + lx * c + lz * s,
    item.y + ly,
    item.z - lx * s + lz * c,
  ];
  const cam = engine.camera.position;
  const near = (a: P3, b: P3) =>
    Math.hypot(a[0] - cam.x, a[2] - cam.z) - Math.hypot(b[0] - cam.x, b[2] - cam.z);
  const front = near(at(0, 0, z0), at(0, 0, z0 + d)) > 0 ? 1 : 0;
  const side = near(at(-w / 2, 0, 0), at(w / 2, 0, 0)) > 0 ? 1 : -1;
  const fz = z0 + d * front + (front ? 0.05 : -0.05);
  const sx = side * (w / 2 + 0.05);
  const lines: { a: P3; b: P3; label: string; kind: string }[] = [
    { a: at(-w / 2, 0, fz), b: at(w / 2, 0, fz), label: text(w), kind: 'size' },
    { a: at(sx, 0, z0), b: at(sx, 0, z0 + d), label: text(d), kind: 'size' },
    {
      a: at(-side * (w / 2 + 0.04), 0, fz),
      b: at(-side * (w / 2 + 0.04), h, fz),
      label: text(h),
      kind: 'size',
    },
  ];
  // On a small screen the panel gives these distances instead.
  if (item.mount !== 'wall' && item.mount !== 'ceiling' && svg.clientWidth > 520) {
    const { gaps } = checkFit(doc, item);
    const [hx, hz] = halfExtents(item);
    const y = item.y + 0.01;
    const add = (gap: number, a: P3, b: P3) =>
      gap > 0.04 && lines.push({ a, b, label: `${Math.round(gap * 100)} cm`, kind: 'gap' });
    if (cam.x >= 0) add(gaps.w, [item.x - hx, y, item.z], [-doc.w / 2, y, item.z]);
    else add(gaps.e, [item.x + hx, y, item.z], [doc.w / 2, y, item.z]);
    if (cam.z >= 0) add(gaps.n, [item.x, y, item.z - hz], [item.x, y, -doc.d / 2]);
    else add(gaps.s, [item.x, y, item.z + hz], [item.x, y, doc.d / 2]);
  }
  const middle = engine.project(item.x, item.y + h / 2, item.z);
  const taken: { x: number; y: number; w: number }[] = [];
  svg.innerHTML = lines
    .map(({ a, b, label, kind }) => {
      const p = engine.project(...a);
      const q = engine.project(...b);
      if (p.behind || q.behind) return '';
      const len = Math.hypot(q.x - p.x, q.y - p.y);
      const nx = (-(q.y - p.y) / (len || 1)) * 4;
      const ny = ((q.x - p.x) / (len || 1)) * 4;
      const n = (v: number) => v.toFixed(1);
      let mx = (p.x + q.x) / 2;
      let my = (p.y + q.y) / 2;
      // Labels of short edges step away from the piece, then out of each other's way.
      if (kind === 'size' && len < 60) {
        const away = Math.hypot(mx - middle.x, my - middle.y) || 1;
        mx += ((mx - middle.x) / away) * 30;
        my += ((my - middle.y) / away) * 18;
      }
      for (let k = 0; k < 6; k++) {
        const hit = taken.find(
          (t) =>
            Math.abs(t.y - my) < 20 && Math.abs(t.x - mx) < (t.w + label.length * 6.4 + 14) / 2,
        );
        if (!hit) break;
        my = hit.y + (my >= hit.y ? 20.5 : -20.5);
      }
      taken.push({ x: mx, y: my, w: label.length * 6.4 + 12 });
      const wide = label.length * 6.4 + 12;
      return `<g class="measure-${kind}"><path d="M${n(p.x)} ${n(p.y)}L${n(q.x)} ${n(q.y)}"/>${
        kind === 'size'
          ? `<path d="M${n(p.x - nx)} ${n(p.y - ny)}L${n(p.x + nx)} ${n(p.y + ny)}M${n(q.x - nx)} ${n(q.y - ny)}L${n(q.x + nx)} ${n(q.y + ny)}"/>`
          : ''
      }<rect x="${n(mx - wide / 2)}" y="${n(my - 9)}" width="${n(wide)}" height="18" rx="9"/><text x="${n(mx)}" y="${n(my + 4)}">${label}</text></g>`;
    })
    .join('');
}

export interface CanvasProps {
  doc: RoomDoc;
  products: Map<string, Product>;
  selected: string | null;
  showPins: boolean;
  onSelect: (id: string | null) => void;
  onDragStart: () => void;
  onDrag: (item: RoomItem) => void;
  onEngine: (engine: RoomEngine | null) => void;
  /** Height taken by controls above and below, in pixels. */
  inset?: [number, number];
}

/** The live 3D view, with price tags and measurements drawn over it. */
export function RoomCanvas(props: CanvasProps) {
  const host = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const pins = useRef<HTMLDivElement>(null);
  const engine = useRef<RoomEngine | null>(null);
  const live = useRef(props);
  live.current = props;
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [dragging, setDragging] = useState(false);
  const { doc, products, selected, showPins } = props;

  useEffect(() => {
    let gone = false;
    let made: RoomEngine | null = null;
    let moving = false;
    void import('@/lib/room/engine/engine')
      .then(async ({ RoomEngine, warmPatterns }) => {
        await warmPatterns();
        if (gone || !canvas.current) return;
        made = new RoomEngine(canvas.current, {
          events: {
            onSelect: (id) => live.current.onSelect(id),
            onDrag: (item) => {
              if (!moving) {
                moving = true;
                setDragging(true);
                live.current.onDragStart();
              }
              live.current.onDrag(item);
            },
            onDrop: () => {
              moving = false;
              setDragging(false);
            },
            onFrame: () => draw(),
            onReady: () => !gone && setState('ready'),
          },
        });
        made.imageFor = (item) => photoFor(item, live.current.products);
        made.setInset(...(live.current.inset ?? [0, 0]));
        await made.prepare(live.current.doc);
        if (gone) return;
        engine.current = made;
        made.setRoom(live.current.doc);
        made.select(live.current.selected);
        live.current.onEngine(made);
      })
      .catch((e: unknown) => {
        console.error(e);
        if (!gone) setState('failed');
      });
    const draw = () => {
      const e = engine.current;
      const { doc: d, selected: id } = live.current;
      if (!e) return;
      const item = d.items.find((i) => i.id === (e.moving ?? id));
      if (svg.current) {
        if (item && e.isVisible(item.id)) measure(svg.current, e, d, item);
        else if (svg.current.childNodes.length) svg.current.innerHTML = '';
      }
      for (const el of Array.from(pins.current?.children ?? [])) {
        const pin = el as HTMLElement;
        const i = d.items.find((x) => x.id === pin.dataset.id);
        const show = i && e.isVisible(i.id);
        pin.style.visibility = show ? 'visible' : 'hidden';
        if (!i || !show) continue;
        const p = e.project(i.x, i.y + i.size[1] * (i.mount === 'wall' ? 0.5 : 1) + 0.03, i.z);
        pin.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      }
    };
    const watch = new IntersectionObserver(([x]) =>
      engine.current?.setVisible(!!x?.isIntersecting),
    );
    if (host.current) watch.observe(host.current);
    return () => {
      gone = true;
      watch.disconnect();
      made?.dispose();
      engine.current = null;
      live.current.onEngine(null);
    };
  }, []);

  useEffect(() => engine.current?.setRoom(doc), [doc, products]);
  useEffect(() => engine.current?.select(selected), [selected]);
  const [insetTop, insetBottom] = props.inset ?? [0, 0];
  useEffect(() => engine.current?.setInset(insetTop, insetBottom), [insetTop, insetBottom]);
  const tagged =
    showPins && !selected && !dragging
      ? doc.items.filter((i) => i.product && products.has(i.product.slug))
      : [];
  useEffect(() => engine.current?.redraw(), [tagged.length]);

  return (
    <div className={`room-canvas ${state}`} ref={host}>
      <canvas
        ref={canvas}
        role="img"
        aria-label={`${doc.name}, a 3D room with ${doc.items.length} things in it`}
      />
      <svg ref={svg} className="room-measure" aria-hidden="true" />
      <div ref={pins} className="room-pins">
        {tagged.map((i) => {
          const p = products.get(i.product!.slug)!;
          return (
            <span key={i.id} data-id={i.id} className="room-pin">
              <button
                type="button"
                onClick={() => props.onSelect(i.id)}
                aria-label={`${p.title} by ${p.shop_name}`}
              >
                <i aria-hidden="true" />
                <span>
                  <b>{p.title}</b>
                  {money(variantFor(p, i.product!.sku)?.price_minor ?? p.price_minor)}
                </span>
              </button>
            </span>
          );
        })}
      </div>
      {state === 'loading' && (
        <p className="room-wait" role="status">
          turning the lights on…
        </p>
      )}
      {state === 'failed' && (
        <div className="room-failed" role="alert">
          <h2>This browser can’t draw your room.</h2>
          <p>
            Rooms need WebGL 2. Try turning on hardware acceleration, or open Nook in another
            browser. Your room is safe and the lists still work.
          </p>
        </div>
      )}
    </div>
  );
}
