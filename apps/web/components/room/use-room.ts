'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Product } from '@lilac/api-client';
import { api } from '@/lib/api';
import { refreshProducts } from '@/lib/room/products';
import type { RoomDoc } from '@/lib/room/types';
import { useApp } from '../provider';

const KEY = 'nook-room';
interface Stored {
  owner: string | null;
  document: RoomDoc;
}
interface Saved {
  document: RoomDoc | null;
  revision: number;
}
export type SaveState = 'saved' | 'saving' | 'local' | 'offline' | 'conflict';

function readLocal(): Stored | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Stored | null;
    return v?.document?.v === 1 ? v : null;
  } catch {
    return null;
  }
}
function writeLocal(v: Stored | null) {
  try {
    if (v) localStorage.setItem(KEY, JSON.stringify(v));
    else localStorage.removeItem(KEY);
  } catch {
    // Private windows can refuse storage; the room still works until the tab closes.
  }
}

/** The visitor's room: loading, undo, and saving to their account (or this browser until they sign in). */
export function useRoom() {
  const { me, loading, toast } = useApp();
  const [doc, setDocState] = useState<RoomDoc | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [save, setSave] = useState<SaveState>('saved');
  const [products, setProducts] = useState<Map<string, Product>>(new Map());
  const [history, setHistory] = useState({ back: 0, forward: 0 });
  const past = useRef<RoomDoc[]>([]);
  const future = useRef<RoomDoc[]>([]);
  const current = useRef<RoomDoc | null>(null);
  const revision = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastStep = useRef(0);
  const keep = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);
  const dirty = useRef(false);
  const known = useRef(new Map<string, Product>());
  const loads = useRef(0);
  const owner = me?.id ?? null;
  const ownerRef = useRef(owner);
  ownerRef.current = owner;

  const push = useCallback(async () => {
    timer.current = null;
    if (busy.current || !dirty.current || !current.current || !ownerRef.current) return;
    busy.current = true;
    dirty.current = false;
    setSave('saving');
    try {
      const r = await api<Saved>('/me/room', {
        method: 'PUT',
        body: JSON.stringify({ document: current.current, baseRevision: revision.current }),
      });
      revision.current = r.revision;
      setSave('saved');
    } catch (e) {
      dirty.current = true;
      const status = (e as { status?: number }).status;
      setSave(status === 409 ? 'conflict' : 'offline');
      busy.current = false;
      if (status !== 409) timer.current = setTimeout(() => void push(), 8000);
      return;
    }
    busy.current = false;
    if (dirty.current) void push();
  }, []);

  /** Copies the room into this browser, now or once a drag pauses for breath. */
  const store = useCallback((later = false) => {
    if (keep.current) clearTimeout(keep.current);
    keep.current = null;
    if (later) keep.current = setTimeout(() => store(), 250);
    else if (current.current) writeLocal({ owner: ownerRef.current, document: current.current });
  }, []);

  /** Replaces the room. `step` keeps the previous one so it can be undone. */
  const setDoc = useCallback(
    (next: RoomDoc | ((d: RoomDoc) => RoomDoc), step = true) => {
      const before = current.current;
      const after = typeof next === 'function' ? (before ? next(before) : null) : next;
      if (!after || after === before) return;
      // A slider sends many small changes; undo treats a quick run of them as one.
      const now = Date.now();
      const run = now - lastStep.current < 450;
      if (step) lastStep.current = now;
      if (step && before && !(run && past.current.length)) {
        past.current = [...past.current.slice(-59), before];
        future.current = [];
      }
      current.current = after;
      setDocState(after);
      setHistory({ back: past.current.length, forward: future.current.length });
      store(!step);
      dirty.current = true;
      if (!ownerRef.current) {
        setSave('local');
        return;
      }
      setSave((s) => (s === 'conflict' ? s : 'saving'));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void push(), 900);
    },
    [push, store],
  );
  /** Remembers the room as it is now, before a run of small live changes such as a drag. */
  const checkpoint = useCallback(() => {
    if (!current.current) return;
    past.current = [...past.current.slice(-59), current.current];
    future.current = [];
    setHistory({ back: past.current.length, forward: 0 });
  }, []);
  const travel = (from: typeof past, to: typeof past) => {
    const next = from.current.pop();
    if (!next || !current.current) return;
    to.current.push(current.current);
    setDoc(next, false);
    setHistory({ back: past.current.length, forward: future.current.length });
  };

  const load = useCallback(async (slugs: string[]) => {
    const missing = [...new Set(slugs)].filter((s) => !known.current.has(s));
    if (!missing.length) return known.current;
    const r = await api<{ items: Product[] }>(
      `/products?slugs=${encodeURIComponent(missing.join(','))}`,
    );
    const next = new Map(known.current);
    for (const p of r.items) next.set(p.slug, p);
    known.current = next;
    setProducts(next);
    return next;
  }, []);
  const learn = useCallback((items: Product[]) => {
    const next = new Map(known.current);
    for (const p of items) next.set(p.slug, p);
    known.current = next;
    setProducts(next);
  }, []);

  /** Checks a room's shop pieces against the shops before showing it. */
  const furnish = useCallback(
    async (d: RoomDoc) => {
      const slugs = d.items.flatMap((i) => (i.product ? [i.product.slug] : []));
      if (!slugs.length) return d;
      try {
        return refreshProducts(d, await load(slugs));
      } catch {
        return d;
      }
    },
    [load],
  );

  const open = useCallback((d: RoomDoc | null) => {
    past.current = [];
    future.current = [];
    current.current = d;
    setDocState(d);
    setHistory({ back: 0, forward: 0 });
  }, []);

  const fetchSaved = useCallback(async () => {
    // Two loads can overlap. Only the newest counts: a late one would undo what was changed since.
    const turn = ++loads.current;
    const late = () => loads.current !== turn;
    setError('');
    try {
      const local = readLocal();
      if (!owner) {
        // Someone who signed out on a shared computer should not leave their room behind.
        const mine = local && local.owner === null ? local.document : null;
        const room = mine && (await furnish(mine));
        if (late()) return;
        open(room);
        setSave('local');
        setReady(true);
        return;
      }
      const saved = await api<Saved>('/me/room');
      const moving = local && (local.owner === null || local.owner === owner) && local.document;
      const found = saved.document || moving || null;
      const room = found && (await furnish(found));
      if (late()) return;
      revision.current = saved.revision;
      open(room);
      if (saved.document) {
        dirty.current = false;
        setSave('saved');
      } else if (room) {
        dirty.current = true;
        void push();
        toast('Your room has moved in with you. It’s saved to your account now.');
      }
      setReady(true);
    } catch (e) {
      if (!late()) setError((e as Error).message);
    }
  }, [owner, furnish, open, push, toast]);
  const latest = useRef(fetchSaved);
  latest.current = fetchSaved;
  useEffect(() => {
    if (loading) return;
    setReady(false);
    void latest.current();
  }, [loading, owner]);

  useEffect(() => {
    // Send the last few seconds of changes before the page goes away.
    const flush = () => {
      if (keep.current) store();
      if (document.visibilityState === 'hidden' && dirty.current) void push();
    };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
      if (keep.current) store();
      if (timer.current) clearTimeout(timer.current);
      if (dirty.current) void push();
    };
  }, [push, store]);

  return {
    doc,
    ready,
    error,
    retry: fetchSaved,
    save,
    products,
    load,
    learn,
    furnish,
    setDoc,
    checkpoint,
    undo: () => travel(past, future),
    redo: () => travel(future, past),
    canUndo: history.back > 0,
    canRedo: history.forward > 0,
    /** After a clash: take the other device's room, or keep this one. */
    settle: async (keep: 'mine' | 'theirs') => {
      if (keep === 'theirs') return fetchSaved();
      try {
        revision.current = (await api<Saved>('/me/room')).revision;
        dirty.current = true;
        setSave('saving');
        await push();
      } catch (e) {
        toast((e as Error).message);
      }
    },
  };
}
export type RoomStore = ReturnType<typeof useRoom>;
