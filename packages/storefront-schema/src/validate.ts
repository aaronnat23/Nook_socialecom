import Ajv, { type ValidateFunction } from 'ajv';
import schema from '../storefront.v1.json';
import type { Block, Document } from './index';

let compiled: ValidateFunction<Document> | undefined;
export function validateDocument(value: unknown): { valid: boolean; errors: string[] } {
  // Preparing the checker takes a phone over half a second, so it waits until something needs checking.
  const check = (compiled ??= new Ajv({ allErrors: true, strict: false }).compile<Document>(
    schema,
  ));
  const valid = check(value);
  const errors = (check.errors || []).map((e) => `${e.instancePath} ${e.message}`);
  if (!valid) return { valid: false, errors };
  const doc = value as Document;
  const ids = new Set<string>();
  let count = 0;
  const walk = (blocks: Block[], depth: number) => {
    if (depth > 3) errors.push('Maximum nesting depth is 3');
    for (const b of blocks) {
      count++;
      if (ids.has(b.id)) errors.push('Block IDs must be unique');
      ids.add(b.id);
      for (const v of Object.values(b.props)) {
        if (typeof v === 'string' && /<\/?[a-z]|javascript:|data:text\/html/i.test(v))
          errors.push('Unsafe content is not allowed');
      }
      if (b.children) walk(b.children, depth + 1);
    }
  };
  for (const section of doc.sections) walk(section.children, 1);
  if (count > 80) errors.push('Maximum 80 blocks');
  if (JSON.stringify(doc).length > 250000) errors.push('Document is too large');
  return { valid: errors.length === 0, errors };
}
export { schema };
