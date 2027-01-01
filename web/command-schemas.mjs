import { definitions } from './command-catalog.mjs';

const object = properties => ({
  type: 'object', properties, required: Object.keys(properties), additionalProperties: false,
});
const id = { type: 'string', pattern: '^[A-Za-z0-9_.-]{1,128}$' };
const endpoint = object({ node: id, port: { type: 'string', minLength: 1 } });
const number = { type: 'number', minimum: -1e7, maximum: 1e7 };
const vector = { type: 'array', items: number, minItems: 2, maxItems: 4 };
const document = {
  type: 'object',
  description: 'Complete explicit baegraph or local.node-canvas.workspace v1. No implicit editor state.',
};
const operation = {
  oneOf: [
    object({
      op: { type: 'string', enum: ['add'] },
      key: { type: 'string', enum: definitions.filter(d => d.role === 'palette').map(d => d.key) },
      id, position: { ...vector, maxItems: 2 },
    }),
    object({ op: { type: 'string', enum: ['connect', 'disconnect'] }, from: endpoint, to: endpoint }),
    object({
      op: { type: 'string', enum: ['set'] }, node: id, key: { type: 'string', minLength: 1 },
      value: { oneOf: [number, vector, { type: 'string', enum: ['linear', 'radial', 'conic'] }] },
    }),
  ],
};
export const schemas = {
  inspect: object({ document }),
  edit: object({ document, ops: { type: 'array', minItems: 1, maxItems: 128, items: operation } }),
};
