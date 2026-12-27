'use client';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Box,
  Camera,
  CloudOff,
  Loader2,
  PanelTop,
  Plus,
  Redo2,
  Settings2,
  Tag,
  Undo2,
  Check,
  CircleAlert,
  Sofa,
} from 'lucide-react';
import type { Product } from '@lilac/api-client';
import type { RoomEngine } from '@/lib/room/engine/engine';
import {
  keepInside,
  makeItem,
  moveWith,
  newId,
  onWall,
  placeNew,
  wallU,
  dependants,
} from '@/lib/room/layout';
import { productItem, productShape, variantFor } from '@/lib/room/products';
import { makeRoom } from '@/lib/room/templates';
import { LIMITS, type RoomDoc, type RoomItem } from '@/lib/room/types';
import { useApp } from '../provider';
import { RoomCanvas } from './canvas';
import { AddPanel, ItemPanel, ListPanel, MoodPicker, RoomPanel } from './panels';
import { RoomSetup, type Choice } from './setup';
import { useRoom } from './use-room';

const NARROW = '(max-width: 860px)';
const watchNarrow = (tell: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener('change', tell);
  return () => m.removeEventListener('change', tell);
};
type Open = 'add' | 'list' | 'room' | null;

export function RoomPage() {
  const room = useRoom();
  const { doc, setDoc, products, load } = room;
  const { me, openAuth, toast } = useApp();
  const router = useRouter();
  const query = useSearchParams();
  const [selected, setSelected] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [shop, setShop] = useState<string | null>(null);
  const [pins, setPins] = useState(true);
  const [redo, setRedo] = useState(false);
  const [photo, setPhoto] = useState<number | null>(null);
  const [plan, setPlan] = useState(false);
  const engine = useRef<RoomEngine | null>(null);
  const narrow = useSyncExternalStore(
    watchNarrow,
    () => window.matchMedia(NARROW).matches,
    () => false,
  );
  const item = doc?.items.find((i) => i.id === selected) ?? null;
  const add = query.get('add');
  const sku = query.get('sku');
  const fromShop = query.get('shop');
  const wanted = query.get('template');

  const place = useCallback(
    (fresh: RoomItem) => {
      if (!doc) return;
      if (doc.items.length >= LIMITS.items) {
        toast('This room is full. Take something out first.');
        return;
      }
      const put = placeNew(doc, fresh);
      setDoc((d) => ({ ...d, items: [...d.items, put] }));
      setSelected(put.id);
      setOpen(null);
    },
    [doc, setDoc, toast],
  );

  // Arriving from a product or shop page.
  const handled = useRef('');
  useEffect(() => {
    if (!room.ready || !doc || redo) return;
    const key = `${add}|${sku}|${fromShop}`;
    if ((!add && !fromShop) || handled.current === key) return;
    handled.current = key;
    if (fromShop) {
      setShop(fromShop);
      setOpen('add');
    }
    if (add)
      void load([add])
        .then((all) => {
          const p = all.get(add);
          const fresh = p && productItem(p, sku ?? undefined);
          if (fresh) place(fresh);
          else
            toast(
              p
                ? 'This shop hasn’t shared a size for that yet, so it can’t go in a room.'
                : 'That find is no longer on the shelf.',
            );
        })
        .catch((e: Error) => toast(e.message));
    router.replace('/me/room', { scroll: false });
  }, [room.ready, doc, redo, add, sku, fromShop, load, place, router, toast]);

  const change = useCallback(
    (next: RoomItem) => setDoc((d) => ({ ...d, items: moveWith(d.items, next) })),
    [setDoc],
  );
  const remove = useCallback(
    (id: string) => {
      setDoc((d) => {
        const target = d.items.find((i) => i.id === id);
        if (!target) return d;
        const riders = new Set(dependants(d.items, id).map((i) => i.id));
        // Whatever stood on it is set down on the floor rather than lost.
        const items = d.items
          .filter((i) => i.id !== id)
          .map((i) =>
            i.parent === id ? { ...i, parent: undefined, y: Math.max(0, i.y - target.size[1]) } : i,
          );
        return {
          ...d,
          items: items.map((i) =>
            riders.has(i.id) && !i.parent ? keepInside(d, { ...i, y: 0 }) : i,
          ),
        };
      });
      setSelected(null);
    },
    [setDoc],
  );

  useEffect(() => {
    if (!doc || redo) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest('input, textarea, select, [contenteditable]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) room.redo();
        else room.undo();
        return;
      }
      if (e.key === 'Escape') {
        setSelected(null);
        setOpen(null);
        return;
      }
      if (!item || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        remove(item.id);
        return;
      }
      if (e.key.toLowerCase() === 'r' && item.mount !== 'wall') {
        change(keepInside(doc, { ...item, rot: item.rot + (e.shiftKey ? 1 : -1) * (Math.PI / 4) }));
        return;
      }
      const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
        e.key
      ];
      if (!dir) return;
      e.preventDefault();
      const s = e.shiftKey ? 0.01 : 0.05;
      const [a, b] = [dir[0]! * s, dir[1]! * s];
      if (item.mount === 'wall' && item.wall) {
        const flip = item.wall === 'w' || item.wall === 's' ? -1 : 1;
        change(
          keepInside(doc, {
            ...item,
            y: item.y - b,
            ...onWall(doc, item.wall, wallU(item) + a * flip),
          }),
        );
      } else change(keepInside(doc, { ...item, x: item.x + a, z: item.z + b }));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doc, redo, item, change, remove, room]);

  const finds = useMemo(
    () => doc?.items.filter((i) => i.product && products.has(i.product.slug)).length ?? 0,
    [doc, products],
  );

  if (room.error && !doc)
    return (
      <div className="page-wrap" id="page-content">
        <div className="empty-state">
          <Sofa size={34} />
          <h3>We couldn’t open your room.</h3>
          <p>{room.error}</p>
          <button type="button" className="button primary" onClick={() => void room.retry()}>
            Try again
          </button>
        </div>
      </div>
    );
  if (!room.ready)
    return (
      <div className="room-stage is-waiting" id="page-content">
        <p className="room-wait" role="status">
          finding your keys…
        </p>
      </div>
    );
  if (!doc || redo || wanted)
    return (
      <RoomSetup
        start={wanted ?? undefined}
        onCancel={
          doc
            ? () => {
                setRedo(false);
                if (wanted) router.replace('/me/room', { scroll: false });
              }
            : undefined
        }
        onDone={async (c: Choice) => {
          const fresh = await room.furnish(makeRoom(c.template, c));
          setSelected(null);
          setOpen(null);
          setDoc(fresh);
          setRedo(false);
          if (wanted) router.replace('/me/room', { scroll: false });
          window.scrollTo(0, 0);
        }}
      />
    );

  const pickVariant = (i: RoomItem, next: string) => {
    const p = i.product && products.get(i.product.slug);
    const shape = p && productShape(p, next);
    if (!p || !shape) return;
    change(
      keepInside(doc, { ...i, ...shape, product: { slug: p.slug, sku: variantFor(p, next)!.sku } }),
    );
  };
  const toggle = (o: Exclude<Open, null>) => {
    setSelected(null);
    setOpen(open === o ? null : o);
  };
  const addProduct = (p: Product) => {
    const fresh = productItem(p);
    if (fresh) place(fresh);
  };
  const shoot = async () => {
    if (!engine.current || photo !== null) return;
    setPhoto(0);
    setSelected(null);
    try {
      const blob = await engine.current.photo(1600, 1200, 240, setPhoto);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${
        doc.name
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-') || 'my-room'
      }.webp`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setPhoto(null);
    }
  };

  return (
    <section
      className={`room-stage ${item || open ? 'has-panel' : ''}`}
      id="page-content"
      aria-label="Your room"
    >
      <div className="room-view">
        <RoomCanvas
          doc={doc}
          products={products}
          selected={selected}
          showPins={pins && photo === null}
          onSelect={(id) => {
            setSelected(id);
            if (id) setOpen(null);
          }}
          inset={narrow ? (item || open ? [38, 0] : [80, 50]) : [34, 66]}
          onDragStart={room.checkpoint}
          onDrag={(next) =>
            setDoc((d: RoomDoc) => ({ ...d, items: moveWith(d.items, next) }), false)
          }
          onEngine={(e) => {
            engine.current = e;
            // For redrawing public/images/rooms from the browser console; see docs/ROOMS.md.
            if (process.env.NODE_ENV === 'development')
              Object.assign(window, {
                nookRoom: e,
                nookOpen: async (id: string) => setDoc(await room.furnish(makeRoom(id)), false),
              });
          }}
        />
        <div className="room-top">
          <div className="room-title">
            <h1>{doc.name}</h1>
            <p>
              {doc.w.toFixed(2).replace(/0$/, '')} × {doc.d.toFixed(2).replace(/0$/, '')} m
              <SaveNote state={room.save} signedIn={!!me} onSignIn={openAuth} />
            </p>
          </div>
          <MoodPicker mood={doc.mood} onChange={(mood) => setDoc((d) => ({ ...d, mood }))} />
        </div>
        {room.save === 'conflict' && (
          <div
            className="room-clash"
            role="alertdialog"
            aria-label="Your room changed somewhere else"
          >
            <strong>Your room changed on another device.</strong>
            <p>Which one would you like to keep?</p>
            <div>
              <button
                type="button"
                className="button primary small-button"
                onClick={() => void room.settle('mine')}
              >
                This one
              </button>
              <button
                type="button"
                className="button outline small-button"
                onClick={() => void room.settle('theirs')}
              >
                The other one
              </button>
            </div>
          </div>
        )}
        <div className="room-bar" role="toolbar" aria-label="Room tools">
          <button
            type="button"
            className="bar-main"
            aria-pressed={open === 'add'}
            onClick={() => toggle('add')}
          >
            <Plus size={19} strokeWidth={2.6} /> <span>Add things</span>
          </button>
          <button
            type="button"
            aria-pressed={open === 'list'}
            onClick={() => toggle('list')}
            aria-label={`In this room, ${finds} shop finds`}
          >
            <Sofa size={19} /> <b>{finds}</b>
          </button>
          <button
            type="button"
            aria-pressed={open === 'room'}
            onClick={() => toggle('room')}
            aria-label="Change the room"
          >
            <Settings2 size={19} />
          </button>
          <i aria-hidden="true" />
          <button type="button" onClick={room.undo} disabled={!room.canUndo} aria-label="Undo">
            <Undo2 size={19} />
          </button>
          <button type="button" onClick={room.redo} disabled={!room.canRedo} aria-label="Redo">
            <Redo2 size={19} />
          </button>
          <i aria-hidden="true" />
          <button
            type="button"
            aria-pressed={pins}
            onClick={() => setPins(!pins)}
            aria-label="Show price tags"
          >
            <Tag size={19} />
          </button>
          <button
            type="button"
            aria-label={plan ? 'See it from the corner' : 'See it from above'}
            onClick={() => {
              engine.current?.setView(plan ? 'corner' : 'plan');
              setPlan(!plan);
            }}
          >
            {plan ? <Box size={19} /> : <PanelTop size={19} />}
          </button>
          <button
            type="button"
            onClick={() => void shoot()}
            disabled={photo !== null}
            aria-label="Take a photo of your room"
          >
            {photo === null ? <Camera size={19} /> : <Loader2 size={19} className="spin" />}
          </button>
        </div>
      </div>
      {item ? (
        <ItemPanel
          key={item.id}
          doc={doc}
          item={item}
          products={products}
          change={change}
          onVariant={pickVariant}
          onRemove={() => remove(item.id)}
          onCopy={() => place({ ...item, id: newId(), parent: undefined })}
          onClose={() => setSelected(null)}
        />
      ) : open === 'add' ? (
        <AddPanel
          shop={shop}
          setShop={setShop}
          learn={room.learn}
          onProduct={addProduct}
          onBasic={(kind) => place(makeItem(kind))}
          onClose={() => setOpen(null)}
        />
      ) : open === 'list' ? (
        <ListPanel
          doc={doc}
          products={products}
          onSelect={setSelected}
          onClose={() => setOpen(null)}
        />
      ) : open === 'room' ? (
        <RoomPanel
          doc={doc}
          setDoc={setDoc}
          onStartOver={() => setRedo(true)}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}

function SaveNote({
  state,
  signedIn,
  onSignIn,
}: {
  state: string;
  signedIn: boolean;
  onSignIn: () => void;
}) {
  if (!signedIn)
    return (
      <button type="button" className="text-button" onClick={onSignIn}>
        Sign in to keep it
      </button>
    );
  return (
    <span className="save-note" role="status">
      {state === 'saving' ? (
        <>
          <Loader2 size={13} className="spin" /> Saving
        </>
      ) : state === 'offline' ? (
        <>
          <CloudOff size={13} /> Not saved yet, still trying
        </>
      ) : state === 'conflict' ? (
        <>
          <CircleAlert size={13} /> Not saved
        </>
      ) : (
        <>
          <Check size={13} strokeWidth={3} /> Saved
        </>
      )}
    </span>
  );
}
