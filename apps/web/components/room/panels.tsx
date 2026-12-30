'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  Lightbulb,
  LightbulbOff,
  Loader2,
  Plus,
  RotateCcw,
  RotateCw,
  Ruler,
  Search,
  ShoppingBag,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import type { Product, Shop } from '@lilac/api-client';
import { assetPath, money } from '@lilac/renderer';
import { api } from '@/lib/api';
import { KINDS } from '@/lib/room/models';
import { MOODS } from '@/lib/room/moods';
import { checkFit, fitOpening, keepInside, resizeRoom, wallLength } from '@/lib/room/layout';
import { optionLabel, productShape, sizeText, variantFor } from '@/lib/room/products';
import {
  LIMITS,
  type FloorKind,
  type Mood,
  type RoomDoc,
  type RoomItem,
  type Wall,
  type WallKind,
} from '@/lib/room/types';
import { useApp } from '../provider';
import { Length } from './setup';
import { Picture } from '../picture';

export function Panel({
  title,
  onClose,
  onBack,
  children,
}: {
  title: ReactNode;
  onClose: () => void;
  onBack?: () => void;
  children: ReactNode;
}) {
  return (
    <aside className="room-panel" aria-label={typeof title === 'string' ? title : 'Details'}>
      <header>
        {onBack && (
          <button type="button" className="icon-button" onClick={onBack} aria-label="Back">
            <ArrowLeft size={18} />
          </button>
        )}
        <h2>{title}</h2>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Close panel">
          <X size={18} />
        </button>
      </header>
      <div className="room-panel-body">{children}</div>
    </aside>
  );
}

const nameOf = (i: RoomItem, products: Map<string, Product>) =>
  (i.product && products.get(i.product.slug)?.title) || KINDS[i.kind]?.label || 'Something';
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/* ───────────── one piece ───────────── */

export function ItemPanel({
  doc,
  item,
  products,
  change,
  onVariant,
  onRemove,
  onCopy,
  onClose,
}: {
  doc: RoomDoc;
  item: RoomItem;
  products: Map<string, Product>;
  change: (item: RoomItem) => void;
  onVariant: (item: RoomItem, sku: string) => void;
  onRemove: () => void;
  onCopy: () => void;
  onClose: () => void;
}) {
  const { requireAuth, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const p = item.product && products.get(item.product.slug);
  const v = p && variantFor(p, item.product?.sku);
  const fit = checkFit(doc, item);
  const turns = item.mount !== 'wall';
  const degrees = ((Math.round((item.rot * 180) / Math.PI) % 360) + 360) % 360;
  const turn = (deg: number) => change(keepInside(doc, { ...item, rot: (deg * Math.PI) / 180 }));
  const { gaps } = fit;
  return (
    <Panel title={nameOf(item, products)} onClose={onClose}>
      {p && (
        <div className="item-shop">
          <Picture sizes="96px" src={assetPath(p.image)} alt="" />
          <div>
            <Link href={`/shop/${p.shop_slug}`}>
              {p.shop_name} <ArrowUpRight size={13} />
            </Link>
            <strong>{money(v?.price_minor ?? p.price_minor)}</strong>
          </div>
        </div>
      )}
      <p className={`fit-note ${fit.ok ? 'ok' : 'no'}`} role="status">
        {fit.ok ? <Check size={17} strokeWidth={3} /> : <TriangleAlert size={17} />}
        <span>
          {fit.tooBig
            ? 'Too big for this room.'
            : fit.bumps.length
              ? `Bumping into the ${lower(nameOf(fit.bumps[0]!, products))}${fit.bumps.length > 1 ? ` and ${fit.bumps.length - 1} more` : ''}.`
              : 'Fits nicely here.'}
        </span>
      </p>
      <dl className="item-facts">
        <div>
          <dt>
            <Ruler size={14} /> Real size
          </dt>
          <dd>
            {sizeText(item.size)}
            <small>wide × high × deep</small>
          </dd>
        </div>
        {item.mount === 'floor' && (
          <div>
            <dt>Free space</dt>
            <dd>
              {Math.round(Math.min(gaps.w, gaps.e) * 100)} cm to the side wall
              <small>{Math.round(Math.min(gaps.n, gaps.s) * 100)} cm front or back</small>
            </dd>
          </div>
        )}
        {item.mount === 'wall' && (
          <div>
            <dt>Hangs at</dt>
            <dd>
              {Math.round(item.y * 100)} cm<small>from floor to its lowest edge</small>
            </dd>
          </div>
        )}
      </dl>
      {p && p.variants.length > 1 && (
        <fieldset className="panel-field">
          <legend>{Object.keys(p.variants[0]!.options).join(' / ') || 'Options'}</legend>
          <div className="chip-row">
            {p.variants.map((x) => (
              <button
                key={x.id}
                type="button"
                className={`chip ${x.id === v?.id ? 'active' : ''}`}
                aria-pressed={x.id === v?.id}
                onClick={() => onVariant(item, x.sku)}
              >
                {optionLabel(x)}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      {turns && (
        <fieldset className="panel-field">
          <legend>Turn it</legend>
          <div className="turn-row">
            <button
              type="button"
              className="icon-button"
              aria-label="Turn left 45 degrees"
              onClick={() => turn(degrees + 45)}
            >
              <RotateCcw size={18} />
            </button>
            <input
              type="range"
              min={0}
              max={355}
              step={5}
              value={degrees}
              aria-label="Angle"
              aria-valuetext={`${degrees} degrees`}
              onChange={(e) => turn(Number(e.target.value))}
            />
            <button
              type="button"
              className="icon-button"
              aria-label="Turn right 45 degrees"
              onClick={() => turn(degrees - 45)}
            >
              <RotateCw size={18} />
            </button>
          </div>
        </fieldset>
      )}
      {!item.product && (
        <>
          <fieldset className="panel-field">
            <legend>Make it your size</legend>
            <div className="size-boxes">
              {(['Width', 'Height', 'Depth'] as const).map((label, k) => (
                <SizeBox
                  key={label + item.id}
                  label={label}
                  value={item.size[k]!}
                  max={k === 1 ? doc.h : Math.max(doc.w, doc.d)}
                  onChange={(m) => {
                    const size = [...item.size] as RoomItem['size'];
                    size[k] = m;
                    change(keepInside(doc, { ...item, size }));
                  }}
                />
              ))}
            </div>
          </fieldset>
          {item.colors.length > 0 && (
            <fieldset className="panel-field">
              <legend>Colours</legend>
              <div className="swatch-row">
                {item.colors.map((c, k) => (
                  <Swatch
                    key={k}
                    label={`Colour ${k + 1}`}
                    value={c}
                    onChange={(hex) =>
                      change({ ...item, colors: item.colors.map((o, q) => (q === k ? hex : o)) })
                    }
                  />
                ))}
              </div>
            </fieldset>
          )}
        </>
      )}
      {KINDS[item.kind]?.light && (
        <button
          type="button"
          className="button outline wide"
          aria-pressed={item.on !== false}
          onClick={() => change({ ...item, on: item.on === false })}
        >
          {item.on === false ? <LightbulbOff size={17} /> : <Lightbulb size={17} />}
          {item.on === false ? 'Switch it on' : 'Switch it off'}
        </button>
      )}
      {p && (
        <div className="item-buy">
          <button
            type="button"
            className="button primary wide"
            disabled={busy || !v || v.stock === 0}
            onClick={async () => {
              if (!v || !requireAuth()) return;
              setBusy(true);
              try {
                await api(`/cart/items/${v.id}`, {
                  method: 'PUT',
                  body: JSON.stringify({ quantity: 1 }),
                });
                toast('A good find, added to your bag.');
              } catch (e) {
                toast((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 size={17} className="spin" /> : <ShoppingBag size={17} />}
            {v?.stock === 0 ? 'Sold out' : 'Add to bag'}
          </button>
          <Link className="button outline wide" href={`/product/${p.slug}`}>
            See the details <ArrowUpRight size={16} />
          </Link>
        </div>
      )}
      <div className="item-tools">
        <button type="button" className="text-button" onClick={onCopy}>
          <Copy size={15} /> Add another
        </button>
        <button type="button" className="text-button" onClick={onRemove}>
          <Trash2 size={15} /> Take it out
        </button>
      </div>
      <p className="panel-hint">Drag it in the room, or nudge it with the arrow keys.</p>
    </Panel>
  );
}

function SizeBox({
  label,
  value,
  max,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  onChange: (m: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    const v = Number(typed);
    if (typed && Number.isFinite(v) && v > 0) onChange(Math.min(max, Math.max(0.01, v / 100)));
    setTyped(null);
  };
  return (
    <label>
      <span>{label}</span>
      <span className="length-box">
        <input
          inputMode="decimal"
          value={typed ?? String(Math.round(value * 1000) / 10)}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        cm
      </span>
    </label>
  );
}

function Swatch({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
}) {
  return (
    <label className="swatch" style={{ background: value }}>
      <span className="visually-hidden">{label}</span>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

/* ───────────── adding things ───────────── */

const GROUPS = [
  'Seating',
  'Beds',
  'Tables',
  'Storage',
  'Lights',
  'Plants',
  'Rugs',
  'Walls',
  'Little things',
] as const;

export function AddPanel({
  shop,
  setShop,
  onProduct,
  onBasic,
  learn,
  onClose,
}: {
  shop: string | null;
  setShop: (slug: string | null) => void;
  onProduct: (p: Product) => void;
  onBasic: (kind: string) => void;
  learn: (items: Product[]) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'shops' | 'basics'>('shops');
  const [shops, setShops] = useState<Shop[] | null>(null);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<Product[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api<{ shops: Shop[] }>('/discover')
      .then((r) => setShops(r.shops))
      .catch((e: Error) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!shop && !q.trim()) {
      setItems(null);
      return;
    }
    const stop = new AbortController();
    const wait = setTimeout(
      () => {
        const ask = shop
          ? api<{ products: Product[] }>(`/shops/${encodeURIComponent(shop)}`, {
              signal: stop.signal,
            }).then((r) => r.products)
          : api<{ items: Product[] }>(`/search?q=${encodeURIComponent(q.trim())}`, {
              signal: stop.signal,
            }).then((r) => r.items);
        ask
          .then((r) => {
            learn(r);
            setItems(r);
            setError('');
          })
          .catch((e: Error) => e.name !== 'AbortError' && setError(e.message));
      },
      shop ? 0 : 250,
    );
    setItems(null);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [shop, q, learn]);
  const current = shops?.find((s) => s.slug === shop);
  return (
    <Panel
      title={shop ? (current?.name ?? 'Shop') : 'Add something'}
      onClose={onClose}
      onBack={shop ? () => setShop(null) : undefined}
    >
      {!shop && (
        <div className="add-tabs" role="tablist" aria-label="Where from">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'shops'}
            onClick={() => setTab('shops')}
          >
            From the shops
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'basics'}
            onClick={() => setTab('basics')}
          >
            Basics
          </button>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {shop || tab === 'shops' ? (
        <>
          {!shop && (
            <label className="panel-search">
              <Search size={16} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Vase, lamp, print…"
                aria-label="Search products"
              />
            </label>
          )}
          {shop || q.trim() ? (
            <ul className="try-list">
              {items === null && !error && <li className="panel-hint">Having a look…</li>}
              {items?.length === 0 && (
                <li className="panel-hint">Nothing on this shelf just yet.</li>
              )}
              {items?.map((p) => {
                const shape = productShape(p);
                return (
                  <li key={p.id}>
                    <Picture sizes="96px" src={assetPath(p.image)} alt="" loading="lazy" />
                    <div>
                      <strong>{p.title}</strong>
                      <span>
                        {money(p.price_minor)}
                        {shape ? ` · ${sizeText(shape.size)}` : ''}
                      </span>
                      {!shape && <span>The shop hasn’t measured this one yet.</span>}
                    </div>
                    <button
                      type="button"
                      className="icon-button place-button"
                      disabled={!shape}
                      onClick={() => onProduct(p)}
                      aria-label={`Put ${p.title} in my room`}
                    >
                      <Plus size={19} />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <ul className="shop-list">
              {shops?.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => setShop(s.slug)}>
                    <Picture sizes="96px" src={assetPath(s.cover)} alt="" loading="lazy" />
                    <span>
                      <strong>{s.name}</strong>
                      {s.category}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {shop && (
            <Link className="text-button" href={`/shop/${shop}`}>
              Visit the shop <ArrowUpRight size={14} />
            </Link>
          )}
        </>
      ) : (
        GROUPS.map((g) => (
          <fieldset key={g} className="panel-field">
            <legend>{g}</legend>
            <div className="chip-row">
              {Object.entries(KINDS)
                .filter(([, k]) => k.group === g && !k.hidden)
                .map(([id, k]) => (
                  <button key={id} type="button" className="chip" onClick={() => onBasic(id)}>
                    {k.label}
                  </button>
                ))}
            </div>
          </fieldset>
        ))
      )}
    </Panel>
  );
}

/* ───────────── what is in the room ───────────── */

export function ListPanel({
  doc,
  products,
  onSelect,
  onClose,
}: {
  doc: RoomDoc;
  products: Map<string, Product>;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const finds = doc.items.flatMap((item) => {
    const p = item.product && products.get(item.product.slug);
    return p
      ? [{ item, p, price: variantFor(p, item.product?.sku)?.price_minor ?? p.price_minor }]
      : [];
  });
  const rest = doc.items.filter((i) => !(i.product && products.has(i.product.slug)));
  const total = finds.reduce((n, f) => n + f.price, 0);
  return (
    <Panel title="In this room" onClose={onClose}>
      {finds.length > 0 ? (
        <>
          <ul className="try-list">
            {finds.map(({ item, p, price }) => (
              <li key={item.id}>
                <Picture sizes="96px" src={assetPath(p.image)} alt="" loading="lazy" />
                <div>
                  <strong>
                    <button type="button" onClick={() => onSelect(item.id)}>
                      {p.title}
                    </button>
                  </strong>
                  <span>
                    {money(price)} · <Link href={`/shop/${p.shop_slug}`}>{p.shop_name}</Link>
                  </span>
                </div>
              </li>
            ))}
          </ul>
          <p className="room-total">
            <span>All {finds.length} shop finds</span>
            <strong>{money(total)}</strong>
          </p>
        </>
      ) : (
        <p className="panel-hint">
          Nothing from the shops yet. Add something and it will show up here with its price.
        </p>
      )}
      {rest.length > 0 && (
        <fieldset className="panel-field">
          <legend>Basics</legend>
          <div className="chip-row">
            {rest.map((i) => (
              <button key={i.id} type="button" className="chip" onClick={() => onSelect(i.id)}>
                {nameOf(i, products)}
              </button>
            ))}
          </div>
        </fieldset>
      )}
    </Panel>
  );
}

/* ───────────── the room itself ───────────── */

export function MoodPicker({ mood, onChange }: { mood: Mood; onChange: (m: Mood) => void }) {
  return (
    <div className="mood-row" role="radiogroup" aria-label="Lighting">
      {(Object.keys(MOODS) as Mood[]).map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={mood === m}
          className={mood === m ? 'active' : ''}
          onClick={() => onChange(m)}
        >
          <i
            style={{
              background: `radial-gradient(circle at 35% 30%, ${MOODS[m].sunColor}, ${MOODS[m].bgIn} 48%, ${MOODS[m].bgOut})`,
            }}
            aria-hidden="true"
          />
          {MOODS[m].label}
        </button>
      ))}
    </div>
  );
}

const WALL_KINDS: [WallKind, string][] = [
  ['plaster', 'Paint'],
  ['panel', 'Panelling'],
  ['brick', 'Brick'],
];
const FLOOR_KINDS: [FloorKind, string][] = [
  ['planks', 'Wood'],
  ['tile', 'Tile'],
  ['carpet', 'Carpet'],
  ['plain', 'Smooth'],
];
const WALL_NAMES: Record<Wall, string> = { n: 'back', w: 'left', e: 'right', s: 'front' };

export function RoomPanel({
  doc,
  setDoc,
  onStartOver,
  onClose,
}: {
  doc: RoomDoc;
  setDoc: (f: (d: RoomDoc) => RoomDoc, step?: boolean) => void;
  onStartOver: () => void;
  onClose: () => void;
}) {
  const [feet, setFeet] = useState(false);
  const style = (patch: Partial<RoomDoc['style']>) =>
    setDoc((d) => ({ ...d, style: { ...d.style, ...patch } }));
  const size = (patch: Partial<{ w: number; d: number; h: number }>) =>
    setDoc((d) => resizeRoom(d, { w: d.w, d: d.d, h: d.h, ...patch }));
  const colours = useMemo(
    () =>
      [
        ['wall', 'Back wall'],
        ['wall2', 'Left wall'],
        ['floor', 'Floor'],
        ['trim', 'Trim'],
        ['frame', 'Window frames'],
      ] as const,
    [],
  );
  return (
    <Panel title="The room" onClose={onClose}>
      <label className="panel-field">
        <span className="legend">Its name</span>
        <input
          className="room-name"
          value={doc.name}
          maxLength={60}
          onChange={(e) => setDoc((d) => ({ ...d, name: e.target.value || ' ' }), false)}
          onBlur={() => !doc.name.trim() && setDoc((d) => ({ ...d, name: 'My room' }), false)}
        />
      </label>
      <fieldset className="panel-field">
        <legend>
          Size
          <button type="button" className="text-button" onClick={() => setFeet(!feet)}>
            Use {feet ? 'metres' : 'feet'}
          </button>
        </legend>
        {doc.shape === 'square' ? (
          <Length
            label="Each wall"
            value={doc.w}
            {...LIMITS.side}
            feet={feet}
            onChange={(v) => size({ w: v, d: v })}
          />
        ) : (
          <>
            <Length
              label="Width"
              value={doc.w}
              {...LIMITS.side}
              feet={feet}
              onChange={(v) => size({ w: v })}
            />
            <Length
              label="Length"
              value={doc.d}
              {...LIMITS.side}
              feet={feet}
              onChange={(v) => size({ d: v })}
            />
          </>
        )}
        <Length
          label="Ceiling"
          value={doc.h}
          {...LIMITS.height}
          feet={feet}
          onChange={(v) => size({ h: v })}
        />
        {doc.shape === 'square' && (
          <button
            type="button"
            className="text-button"
            onClick={() =>
              size({
                d: Math.min(
                  LIMITS.side.max,
                  Math.round((doc.d + (doc.d > 9.5 ? -0.5 : 0.5)) * 100) / 100,
                ),
              })
            }
          >
            Make it a rectangle
          </button>
        )}
      </fieldset>
      <fieldset className="panel-field">
        <legend>Colours</legend>
        <div className="colour-list">
          {colours.map(([k, label]) => (
            <span key={k}>
              <Swatch label={label} value={doc.style[k]} onChange={(hex) => style({ [k]: hex })} />
              <span aria-hidden="true">{label}</span>
            </span>
          ))}
        </div>
      </fieldset>
      <fieldset className="panel-field">
        <legend>Walls</legend>
        <div className="chip-row">
          {WALL_KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`chip ${doc.style.wallKind === k ? 'active' : ''}`}
              aria-pressed={doc.style.wallKind === k}
              onClick={() => style({ wallKind: k })}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="panel-field">
        <legend>Floor</legend>
        <div className="chip-row">
          {FLOOR_KINDS.map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`chip ${doc.style.floorKind === k ? 'active' : ''}`}
              aria-pressed={doc.style.floorKind === k}
              onClick={() => style({ floorKind: k })}
            >
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="panel-field">
        <legend>
          Windows
          {doc.openings.length < 4 && (
            <button
              type="button"
              className="text-button"
              onClick={() =>
                setDoc((d) => {
                  // The emptier of the two back walls gets it.
                  const wall: Wall =
                    d.openings.filter((o) => o.wall === 'w').length >
                    d.openings.filter((o) => o.wall === 'n').length
                      ? 'n'
                      : 'w';
                  const taken = d.openings.filter((o) => o.wall === wall);
                  const u = taken.length
                    ? (taken[0]!.u > 0 ? -1 : 1) * wallLength(d, wall) * 0.3
                    : 0;
                  return {
                    ...d,
                    openings: [
                      ...d.openings,
                      fitOpening(d, { wall, u, sill: 0.9, w: 1.1, h: 1.3, arch: false }),
                    ],
                  };
                })
              }
            >
              <Plus size={14} /> Add one
            </button>
          )}
        </legend>
        {doc.openings.map((o, i) => {
          const edit = (patch: Partial<typeof o>) =>
            setDoc((d) => ({
              ...d,
              openings: d.openings.map((x, k) => (k === i ? fitOpening(d, { ...x, ...patch }) : x)),
            }));
          const reach = wallLength(doc, o.wall) / 2;
          return (
            <details key={i} className="window-edit">
              <summary>
                Window on the {WALL_NAMES[o.wall]} wall<small>{sizeText([o.w, o.h])}</small>
              </summary>
              <label>
                Along the wall
                <input
                  type="range"
                  min={-reach}
                  max={reach}
                  step={0.05}
                  value={o.u}
                  onChange={(e) => edit({ u: Number(e.target.value) })}
                />
              </label>
              <label>
                Width
                <input
                  type="range"
                  min={0.4}
                  max={Math.max(0.5, reach * 2 - 0.4)}
                  step={0.05}
                  value={o.w}
                  onChange={(e) => edit({ w: Number(e.target.value) })}
                />
              </label>
              <label>
                Height
                <input
                  type="range"
                  min={0.4}
                  max={doc.h - 0.4}
                  step={0.05}
                  value={o.h}
                  onChange={(e) => edit({ h: Number(e.target.value) })}
                />
              </label>
              <label>
                Up from the floor
                <input
                  type="range"
                  min={0.1}
                  max={doc.h - 0.8}
                  step={0.05}
                  value={o.sill}
                  onChange={(e) => edit({ sill: Number(e.target.value) })}
                />
              </label>
              <div className="chip-row">
                <button
                  type="button"
                  className={`chip ${o.arch ? 'active' : ''}`}
                  aria-pressed={o.arch}
                  onClick={() => edit({ arch: !o.arch })}
                >
                  Arched
                </button>
                <button
                  type="button"
                  className={`chip ${o.curtain ? 'active' : ''}`}
                  aria-pressed={!!o.curtain}
                  onClick={() => edit({ curtain: o.curtain ? undefined : '#f6ecd9' })}
                >
                  Curtains
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() => edit({ wall: o.wall === 'n' ? 'w' : 'n' })}
                >
                  Other wall
                </button>
                <button
                  type="button"
                  className="chip"
                  onClick={() =>
                    setDoc((d) => ({ ...d, openings: d.openings.filter((_, k) => k !== i) }))
                  }
                >
                  Brick it up
                </button>
              </div>
            </details>
          );
        })}
      </fieldset>
      <button type="button" className="button outline wide" onClick={onStartOver}>
        Start from another room
      </button>
    </Panel>
  );
}
