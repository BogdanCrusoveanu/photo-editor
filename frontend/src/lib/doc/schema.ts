// Runtime checks for the types in `types.ts`, used on every document that comes from outside.

import { z } from 'zod';
import { cutName } from './names.ts';
import { DOC_VERSION, type DesignDoc } from './types.ts';

const color = z.string().regex(/^#([0-9a-f]{6}|[0-9a-f]{8})$/i);
const count = z.number().int().min(3).max(12);
const amount = z.number().min(-100).max(100);
const pan = z.number().min(-1).max(1);
const length = z.number().min(0);
const side = z.number().int().min(16).max(8000);

export const shapeSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('rect'), radius: z.number().min(0).max(1) }),
  z.object({ kind: z.literal('ellipse') }),
  z.object({ kind: z.literal('polygon'), sides: count }),
  z.object({ kind: z.literal('star'), points: count, inner: z.number().min(0.1).max(0.9) }),
  z.object({ kind: z.literal('heart') })
]);

const fill = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('solid'), color }),
  z.object({ kind: z.literal('linear'), angle: z.number(), from: color, to: color })
]);

const stroke = z.object({ width: length, color }).nullable();
const shadow = z.object({ x: z.number(), y: z.number(), blur: length, color }).nullable();

const base = {
  id: z.string().min(1),
  // Cut and not refused, because a long name is no reason to keep a design closed.
  name: z.string().transform(cutName),
  x: z.number(),
  y: z.number(),
  w: z.number().min(4),
  h: z.number().min(4),
  rotation: z.number().gt(-180).max(180),
  opacity: z.number().min(0).max(1),
  visible: z.boolean(),
  lock: z.enum(['none', 'position', 'all']),
  flipX: z.boolean(),
  flipY: z.boolean(),
  groupId: z.string().min(1).nullable()
};

const photo = z.object({
  ...base,
  kind: z.literal('photo'),
  shape: shapeSchema,
  content: z
    .object({
      assetId: z.string().min(1),
      fit: z.enum(['cover', 'contain']),
      zoom: z.number().min(1).max(10),
      panX: pan,
      panY: pan
    })
    .nullable(),
  adjust: z.object({ brightness: amount, contrast: amount, saturation: amount, warmth: amount }),
  stroke,
  shadow,
  cell: z.string().min(1).nullable()
});

const shapeItem = z.object({
  ...base,
  kind: z.literal('shape'),
  shape: shapeSchema,
  fill,
  stroke,
  shadow
});

const text = z.object({
  ...base,
  kind: z.literal('text'),
  text: z.string(),
  font: z.object({ source: z.enum(['builtin', 'own']), family: z.string().min(1) }),
  size: z.number().min(4).max(2000),
  weight: z.number().min(100).max(900),
  italic: z.boolean(),
  align: z.enum(['left', 'center', 'right']),
  lineHeight: z.number().positive(),
  color,
  stroke,
  shadow
});

export const itemsSchema = z
  .array(z.discriminatedUnion('kind', [photo, shapeItem, text]))
  .superRefine((items, ctx) => {
    const seen = new Set<string>();
    items.forEach(({ id }, i) => {
      if (seen.has(id)) {
        ctx.addIssue({ code: 'custom', path: [i, 'id'], message: 'Two items have the same id.' });
      }
      seen.add(id);
    });
  });

export const designSchema = z.object({
  version: z.literal(DOC_VERSION),
  width: side,
  height: side,
  dpi: z.number().positive(),
  shape: shapeSchema,
  lockRatio: z.boolean(),
  background: fill,
  collage: z.object({ layoutId: z.string().min(1), gap: length, padding: length }).nullable(),
  items: itemsSchema
});

export class DocError extends Error {
  /** Where the problem is, such as `items.2.w`. Empty when the whole value is wrong. */
  readonly field: string;

  constructor(field: string, problem: string) {
    super(field ? `${field}: ${problem}` : problem);
    this.name = 'DocError';
    this.field = field;
  }
}

/** The document is fine, but this page is older than the app that made it. */
export class NewerDocError extends DocError {
  override name = 'NewerDocError';
}

/** `migrations[n]` turns a version `n` document into version `n + 1`. */
const migrations: Record<number, (doc: object) => object> = {};

function upgrade(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value;
  let doc: object = value;
  let version = (doc as { version?: unknown }).version;
  if (typeof version === 'number' && Number.isInteger(version) && version > DOC_VERSION) {
    throw new NewerDocError('version', 'This design was made with a newer version of the app.');
  }
  while (typeof version === 'number' && version < DOC_VERSION) {
    const migrate = migrations[version];
    if (!migrate) break; // the schema reports the version
    doc = migrate(doc);
    version += 1;
  }
  return doc;
}

/** The document in `value`, upgraded to the current version. Throws `DocError`. */
export function parseDoc(value: unknown): DesignDoc {
  const result = designSchema.safeParse(upgrade(value));
  if (result.success) return result.data;
  const issue = result.error.issues[0]!;
  throw new DocError(issue.path.join('.'), issue.message);
}
