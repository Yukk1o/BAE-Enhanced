import { definitions, portTypes } from './command-catalog.mjs';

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
  discover: {
    type: 'object', additionalProperties: false, required: [],
    properties: {
      key: { type: 'string', pattern: '^[a-zA-Z0-9_.:-]{1,128}$', description: 'Exact catalogue key, including variant.' },
      input_type: { type: 'string', enum: portTypes, description: 'Candidate must accept this type.' },
      output_type: { type: 'string', enum: portTypes, description: 'Candidate must produce this type.' },
      format_version: { type: 'integer', minimum: 1, maximum: 16, description: 'Defaults to supplied graph version or 16.' },
      creatable: { type: 'boolean', description: 'True for add candidates only. Omit for all roles.' },
      document,
      from: { ...endpoint, description: 'Source output on explicit document. Filters candidate inputs.' },
      to: { ...endpoint, description: 'Target input on explicit document. Filters candidate outputs.' },
      offset: { type: 'integer', minimum: 0, maximum: Number.MAX_SAFE_INTEGER },
      limit: { type: 'integer', minimum: 1, maximum: 32, default: 16 },
    },
  },
};
