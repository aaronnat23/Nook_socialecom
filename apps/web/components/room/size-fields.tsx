'use client';
import { useEffect, useState } from 'react';
import type { ProductModel } from '@lilac/api-client';

type Kinds = typeof import('@/lib/room/models').KINDS;

/** Lets a shop say what shape and size a product is, so people can try it in their room. */
export function SizeFields({
  model,
  onChange,
}: {
  model: ProductModel | null;
  onChange: (m: ProductModel | null) => void;
}) {
  const [kinds, setKinds] = useState<Kinds | null>(null);
  useEffect(() => {
    // The shapes come with the 3D library, so only fetch them once this form is open.
    void import('@/lib/room/models').then((m) => setKinds(m.KINDS));
  }, []);
  const groups = [...new Set(Object.values(kinds ?? {}).map((k) => k.group))];
  const pick = (kind: string) => {
    const def = kinds?.[kind];
    if (!def) return onChange(null);
    const [w, h, d] = def.size.map((m) => Math.max(0.2, Math.round(m * 1000) / 10));
    onChange({
      v: 1,
      kind,
      w: w!,
      h: h!,
      d: d!,
      color: def.colors[0] ?? '#d8b98e',
      color2: def.colors[1] ?? '#fffbf3',
      variants: {},
    });
  };
  return (
    <fieldset className="size-fieldset">
      <legend>Its real size</legend>
      <p>
        People can try this in their own 3D room. Measure the thing itself, not the box it ships in.
      </p>
      <label>
        Closest shape
        <select value={model?.kind ?? ''} disabled={!kinds} onChange={(e) => pick(e.target.value)}>
          <option value="">Not for rooms</option>
          {model && kinds && !kinds[model.kind] && <option value={model.kind}>{model.kind}</option>}
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {Object.entries(kinds!)
                .filter(([, k]) => k.group === g)
                .map(([id, k]) => (
                  <option key={id} value={id}>
                    {k.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {model && (
        <div className="size-grid">
          {(
            [
              ['w', 'Width'],
              ['h', 'Height'],
              ['d', 'Depth'],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              {label} (cm)
              <input
                type="number"
                min={0.2}
                max={600}
                step={0.1}
                required
                value={model[k] || ''}
                onChange={(e) => onChange({ ...model, [k]: Number(e.target.value) })}
              />
            </label>
          ))}
          {(
            [
              ['color', 'Main colour'],
              ['color2', 'Second colour'],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                type="color"
                value={model[k]}
                onChange={(e) => onChange({ ...model, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}
