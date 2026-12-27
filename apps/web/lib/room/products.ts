import type { Product, Variant } from '@lilac/api-client';
import { assetPath } from '@lilac/renderer';
import { KINDS } from './models';
import { makeItem } from './layout';
import type { RoomDoc, RoomItem } from './types';

export const optionLabel = (v: Variant) => Object.values(v.options).join(' / ') || v.sku;
export const variantFor = (p: Product, sku?: string) =>
  p.variants.find((v) => v.sku === sku) ?? p.variants[0];

export interface Shape {
  kind: string;
  /** Metres. */
  size: [number, number, number];
  colors: string[];
}

/** A product's true shape, size and colours for one of its options. Null until the shop has measured it. */
export function productShape(p: Product, sku?: string): Shape | null {
  if (!p.model) return null;
  const m = { ...p.model, ...(p.model.variants[variantFor(p, sku)?.sku ?? ''] ?? {}) };
  const kind = KINDS[m.kind] ? m.kind : 'box';
  const rest = KINDS[kind]!.colors.slice(2);
  return { kind, size: [m.w / 100, m.h / 100, m.d / 100], colors: [m.color, m.color2, ...rest] };
}

export function productItem(p: Product, sku?: string): RoomItem | null {
  const shape = productShape(p, sku);
  if (!shape) return null;
  const v = variantFor(p, sku);
  return makeItem(shape.kind, {
    size: shape.size,
    colors: shape.colors,
    product: { slug: p.slug, ...(v ? { sku: v.sku } : {}) },
  });
}

/** Brings every shop piece in a room back to the size the shop gives today, and unlinks what is no longer sold. */
export function refreshProducts(doc: RoomDoc, products: Map<string, Product>): RoomDoc {
  let changed = false;
  const items = doc.items.map((i) => {
    if (!i.product) return i;
    const p = products.get(i.product.slug);
    const shape = p && productShape(p, i.product.sku);
    if (!shape) {
      changed = true;
      const { product: _gone, ...rest } = i;
      return rest;
    }
    const same =
      i.kind === shape.kind &&
      i.size.every((v, k) => Math.abs(v - shape.size[k]!) < 1e-4) &&
      i.colors.join() === shape.colors.join();
    if (same) return i;
    changed = true;
    return { ...i, ...shape, mount: KINDS[shape.kind]!.mount };
  });
  return changed ? { ...doc, items } : doc;
}

const PHOTO_KINDS = new Set(['print', 'sheet', 'standee']);
/** Prints and cut-outs show the product's own photo. */
export function photoFor(item: RoomItem, products: Map<string, Product>): string | undefined {
  const p = item.product && products.get(item.product.slug);
  if (!p || !PHOTO_KINDS.has(item.kind)) return undefined;
  return assetPath(item.kind === 'standee' ? (p.stage?.cutout ?? p.image) : p.image);
}

export const sizeText = (size: readonly number[]) =>
  size
    .map((v) => (v < 0.1 ? (v * 100).toFixed(1).replace(/\.0$/, '') : String(Math.round(v * 100))))
    .join(' × ') + ' cm';
