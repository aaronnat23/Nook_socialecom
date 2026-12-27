import { describe, expect, it } from 'vitest';
import type { Product } from '../packages/api-client/src/index';
import {
  checkFit,
  halfExtents,
  makeItem,
  moveWith,
  placeNew,
  resizeRoom,
} from '../apps/web/lib/room/layout';
import { KINDS } from '../apps/web/lib/room/models';
import { productItem, refreshProducts } from '../apps/web/lib/room/products';
import { makeRoom, TEMPLATES } from '../apps/web/lib/room/templates';

const vase = {
  slug: 'vase',
  title: 'Vase',
  variants: [
    { id: '1', sku: 'TALL', options: { Size: 'Tall' }, price_minor: 1, stock: 1 },
    { id: '2', sku: 'SMALL', options: { Size: 'Small' }, price_minor: 1, stock: 1 },
  ],
  model: {
    v: 1,
    kind: 'bud-vases',
    w: 32,
    h: 42,
    d: 16,
    color: '#ffffff',
    color2: '#c79a66',
    variants: { SMALL: { h: 20 } },
  },
} as unknown as Product;

describe('real sizes', () => {
  it('places a product at exactly the size the shop gave, per option', () => {
    expect(productItem(vase)?.size).toEqual([0.32, 0.42, 0.16]);
    expect(productItem(vase, 'SMALL')?.size).toEqual([0.32, 0.2, 0.16]);
  });
  it('cannot place a product nobody has measured', () => {
    expect(productItem({ ...vase, model: null })).toBeNull();
  });
  it('restores the shop size if a saved room disagrees with it', () => {
    const doc = makeRoom('empty');
    doc.items = [{ ...productItem(vase)!, size: [3, 3, 3] }];
    const [item] = refreshProducts(doc, new Map([['vase', vase]])).items;
    expect(item!.size).toEqual([0.32, 0.42, 0.16]);
  });
});

describe('templates', () => {
  const sizes = [
    [2.7, 3.3],
    [3.6, 3.6],
    [3.6, 4.4],
    [5, 5],
  ] as const;
  for (const t of TEMPLATES)
    it(`${t.name} fits every common room size`, () => {
      for (const [w, d] of sizes) {
        const doc = makeRoom(t.id, { w, d, h: 2.6 });
        expect([doc.w, doc.d, doc.h]).toEqual([w, d, 2.6]);
        for (const item of doc.items) {
          expect(KINDS[item.kind]).toBeDefined();
          expect(checkFit(doc, item).bumps.map((b) => `${item.kind} in ${b.kind}`)).toEqual([]);
          expect(checkFit(doc, item).tooBig).toBe(false);
        }
        if (t.id !== 'empty') {
          expect(doc.items.some((i) => i.product)).toBe(true);
          // There is always a table top left for something new.
          expect(placeNew(doc, productItem(vase)!).parent).toBeTruthy();
        }
      }
    });
});

describe('layout', () => {
  it('says when something is too big or in the way', () => {
    const doc = makeRoom('empty', { w: 2.5, d: 2.5, h: 2.4 });
    expect(checkFit(doc, makeItem('sofa', { size: [2.9, 0.8, 0.9] })).tooBig).toBe(true);
    const a = makeItem('pouf');
    const b = makeItem('pouf', { x: 0.1 });
    expect(checkFit({ ...doc, items: [a] }, b).bumps).toHaveLength(1);
  });
  it('carries what stands on a table along with it', () => {
    const table = makeItem('coffee-table');
    const cup = makeItem('cups', { parent: table.id, y: 0.4, x: 0.2 });
    const moved = moveWith([table, cup], { ...table, x: 1, rot: Math.PI / 2 })[1]!;
    expect(moved.x).toBeCloseTo(1);
    expect(moved.z).toBeCloseTo(-0.2);
  });
  it('keeps furniture inside when the room shrinks, without changing its size', () => {
    const before = makeRoom('olive', { w: 5, d: 5, h: 2.6 });
    const after = resizeRoom(before, { w: 3.2, d: 3.6, h: 2.4 });
    expect(after.shape).toBe('rectangle');
    for (const i of after.items) {
      expect(i.size).toEqual(before.items.find((o) => o.id === i.id)!.size);
      if (i.mount !== 'floor') continue;
      const [hx, hz] = halfExtents(i);
      expect(Math.abs(i.x) + hx).toBeLessThanOrEqual(1.6 + 1e-6);
      expect(Math.abs(i.z) + hz).toBeLessThanOrEqual(1.8 + 1e-6);
    }
  });
});
