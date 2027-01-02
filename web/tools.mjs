import { catalog, fields, title } from './graph.mjs';
import { loadExample, templates } from './runtime-enhanced-examples.mjs';
import { $, el } from './board.mjs';
import { dialog, button } from './panels.mjs';
import { modes } from './camera.mjs';
import { selection } from './selection.mjs';
import { inspect, edit, discover } from './graph-commands.mjs';
import { schemas } from './command-schemas.mjs';
const axis = {
  type: 'array',
  items: { type: 'number', minimum: -1e6, maximum: 1e6 },
  minItems: 3,
  maxItems: 3,
};
const lens = {
  position: axis,
  target: axis,
  focal_mm: { type: 'number', minimum: 1, maximum: 1000 },
  roll: { type: 'number', minimum: -3600, maximum: 3600 },
};
const cameraSpec = {
  type: 'object',
  additionalProperties: false,
  required: ['mode'],
  properties: {
    mode: { type: 'string', enum: Object.keys(modes) },
    ...lens,
    duration: { type: 'number', enum: [6, 10] },
    offset: {
      type: 'object',
      additionalProperties: false,
      description:
        'Optional whole-shot offsets for a moving preset only. Omit for its original motion.',
      required: ['position', 'target', 'focal_mm', 'roll'],
      properties: {
        position: { ...axis, items: { type: 'number', minimum: -2e6, maximum: 2e6 } },
        target: { ...axis, items: { type: 'number', minimum: -2e6, maximum: 2e6 } },
        focal_mm: { type: 'number', minimum: -999, maximum: 999 },
        roll: { type: 'number', minimum: -7200, maximum: 7200 },
      },
    },
  },
};
const str = { type: 'string' },
  pair = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };
const portType = { type: 'string', enum: ['float', 'vec2', 'vec3', 'color', 'mat4'] },
  key = { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_]{0,47}$' },
  inputs = {
    type: 'array',
    maxItems: 32,
    items: {
      type: 'object',
      properties: {
        key,
        type: portType,
        default: { oneOf: [{ type: 'number' }, { ...pair, maxItems: 4 }] },
        range: pair,
        control: {
          type: 'string',
          enum: ['slider', 'checkbox', 'angle', 'popup'],
          description:
            'Float defaults only. Slider takes range, checkbox 0/1, angle degrees, popup 1-based with choices.',
        },
        choices: { type: 'array', minItems: 1, items: str },
        name: str,
        english_name: str,
        id: { type: 'integer', minimum: 1, maximum: 2147483647 },
        expose: { type: 'boolean' },
      },
      required: ['key', 'type'],
      additionalProperties: false,
    },
  },
  outputs = {
    type: 'array',
    minItems: 1,
    maxItems: 16,
    items: {
      type: 'object',
      properties: { key, type: portType, expression: { ...str, maxLength: 2048 } },
      required: ['key', 'type', 'expression'],
      additionalProperties: false,
    },
  };
const port = {
  type: 'object',
  properties: { node: str, port: str },
  required: ['node', 'port'],
  additionalProperties: false,
};
const change = {
  type: 'object',
  required: ['op', 'node'],
  additionalProperties: false,
  properties: {
    op: { type: 'string', enum: ['set', 'expression', 'extract'] },
    node: str,
    key,
    output: key,
    value: { oneOf: [{ type: 'number' }, { ...pair, maxItems: 4 }] },
    expression: { ...str, maxLength: 2048 },
    literal: { ...str, maxLength: 2048 },
    occurrence: { type: 'integer', minimum: 1 },
    name: str,
    english_name: str,
    range: pair,
  },
};
export function tools(editor, preview, download, scope = selection(editor, preview)) {
  const list = [];
  function tool(
    name,
    description,
    properties,
    run,
    required = Object.keys(properties),
    readOnly = false,
  ) {
    list.push({
      name,
      description,
      inputSchema: { type: 'object', properties, required, additionalProperties: false },
      annotations: { readOnlyHint: readOnly, untrustedContentHint: true },
      async execute(args = {}, ctx = {}) {
        try {
          if (ctx.signal?.aborted) throw Error('操作已取消');
          for (const key of required) if (!Object.hasOwn(args, key)) throw Error('缺少参数 ' + key);
          if (
            args.camera &&
            (name === 'camera_set' || name === 'graph_replace') &&
            (args.camera.mode === 'keys' || Object.hasOwn(args.camera, 'keys'))
          )
            throw Error('网页不编辑运镜关键帧，请使用手动或示例镜头');
          const result = await run(structuredClone(args), ctx);
          return JSON.stringify(result);
        } catch (e) {
          return JSON.stringify({ error: e.message, ...editor.status() });
        }
      },
    });
  }
  tool(
    'graph_get',
    'Read the complete editable BAE graph, profile, camera and revision. For edits to the user selection prefer selection_get, selection_preview and selection_apply.',
    {},
    () => ({ ...editor.status(), ...editor.current }),
    [],
    true,
  );
  tool(
    'selection_get',
    'Read only the nodes selected by the user on the canvas, their typed ports, incident wires and public controls. Use selectionId with selection_preview. Adjacent nodes are read-only. If empty, ask the user to select nodes.',
    {},
    scope.read,
    [],
    true,
  );
  tool(
    'selection_preview',
    'Stage up to 64 edits only on nodes returned by selection_get. No project mutation. Returns before/after PNGs, new controls and a previewId. Allowed edits: {op:"set",node,key,value} for numeric defaults, {op:"expression",node,output,expression} changes one WGSL output (legacy: color), {op:"extract",node,output,literal,key,name,english_name?,range?,occurrence?} turns a number or constant vec2f/vec3f/vec4f literal into a public BAE control, preserving wires. Count identical whole literals from 1. Apply edits in order. WGSL outputs use named inputs, time and uv, one typed expression. Call selection_apply only to commit this preview.',
    {
      selectionId: str,
      edits: { type: 'array', items: change, minItems: 1, maxItems: 64 },
      seconds: { type: 'number', minimum: 0, maximum: 10 },
      output: port,
      divisor: { type: 'integer', enum: [1, 2, 4] },
    },
    scope.preview,
    ['selectionId', 'edits'],
  );
  tool(
    'selection_apply',
    'Apply the staged selection_preview as one undoable edit. Fails if the selection or graph has changed or the preview has been dismissed.',
    { previewId: str },
    scope.apply,
  );
  tool(
    'node_list',
    'List supported operations and typed ports. Math also accepts vec2 and vec3. Use wgsl_set for WGSL ports. The camera node reads a live composition in BAE Enhanced and a simulated 960x540 camera on the web (camera_set). Wire view_projection to project_point.matrix and a vec3 world point to project_point.point for top-left UV and visibility. Camera graphs are nativeOnly and cannot export a stock plugin.',
    {},
    () =>
      catalog.map((operation) => ({
        name: title(operation),
        operation,
        ...editor.ports(operation),
      })),
    [],
    true,
  );
  tool(
    'graph_validate',
    'Check the graph. On exportable graphs wgslControls.id is the plugin disk ID, native_id belongs to the desktop graph. Keep the options.wgsl_ids map from graph_get for later edits.',
    {},
    editor.status,
    [],
    true,
  );
  tool(
    'graph_template',
    'Replace the canvas with a built-in template. Undo is available.',
    { name: { type: 'string', enum: Object.keys(templates) } },
    async ({ name }, { signal }) => {
      const rev = editor.status().revision,
        next = await loadExample(name);
      if (signal?.aborted || rev !== editor.status().revision) throw Error('图已更改或操作已取消');
      editor.load(next);
      return editor.status();
    },
  );
  tool(
    'graph_replace',
    'Atomically replace the canvas with a complete valid .baegraph object and optional export options.',
    { graph: { type: 'object' }, options: { type: 'object' }, camera: cameraSpec },
    ({ graph, options = {}, camera }) => {
      editor.load({ graph, options, ...(camera !== undefined ? { camera } : {}) });
      return editor.status();
    },
    ['graph'],
  );
  for (const [name, desc, props, required] of [
    [
      'camera_set',
      'Set the web preview camera for all camera nodes. This never changes the desktop camera or .baegraph. Use {camera:{mode:"manual",position:[480,180,-900],target:[480,270,0],focal_mm:40,roll:0}} (roll is optional in degrees), a preset mode target/grid/pulse, default for the inactive 50 mm view, or offset to shift an entire moving preset. Web cameras do not edit animation keys. Sample with graph_preview.',
      { camera: cameraSpec },
    ],
    [
      'node_create',
      'Add a node using an operation from node_list and [x,y]. A disconnected draft is allowed.',
      { id: str, operation: { type: 'object' }, position: pair },
      ['operation', 'position'],
    ],
    [
      'wgsl_set',
      'Replace all named WGSL ports atomically. For the user selection prefer selection_preview. Keep keys for existing wires. One typed expression per output using inputs, uv:vec2f or time:f32, no statements or output references. Unwired defaults become BAE controls unless expose:false. Omit default for required wires. mat4 inputs must be connected with no default, exposure or id. Use matrix * vec4f(world,1.0) or matrix[0].xyz. Float range is [min,max], color is RGBA 0..1. Keep node and input keys stable. Input id is the native ID. Preserve options.wgsl_ids for plugin updates. Use node_set to change one default.',
      { id: str, inputs, outputs },
    ],
    [
      'node_set',
      'Change a named WGSL input default by key, legacy WGSL expression (key expression), a constant value, gradient mode/a/b/start/end/falloff, mapping input, coordinates or value_type. Colors are straight sRGB RGBA in 0..1.',
      {
        id: str,
        key: str,
        value: { oneOf: [{ type: 'number' }, str, { type: 'array', items: { type: 'number' } }] },
      },
    ],
    ['node_move', 'Move a node to [x,y].', { id: str, position: pair }],
    ['node_remove', 'Remove a node and its attached wires.', { id: str }],
    [
      'node_connect',
      'Connect typed ports, replacing the wire entering the destination.',
      { from: port, to: port },
    ],
    ['node_disconnect', 'Disconnect an input.', { to: port }],
    [
      'parameter_publish',
      'Show or hide a gradient control on the exported BAE effect.',
      { key: { type: 'string', enum: Object.keys(fields) }, enabled: { type: 'boolean' } },
    ],
    [
      'profile_set',
      'Update export options. Plugin ID, slash and effect ID must fit in 31 ASCII characters. Use disk IDs 1–9999999. Omitted fields are preserved, including wgsl_ids. To clear manual controls pass controls:[]. Example {"id":"com.example.demo","version":"1.0.0","controls":[{"node":"rate","id":6,"name":"速度","english_name":"Speed","range":[0,10],"multiplier":true}]}',
      { options: { type: 'object' } },
    ],
  ])
    tool(name, desc, props, (args) => editor.apply(name, args), required);
  tool('graph_undo', 'Undo the last graph edit.', {}, () => {
    editor.undo();
    return editor.status();
  });
  tool(
    'graph_preview',
    'Render a PNG thumbnail of the committed graph at seconds (0..10). Optionally select an output by {node,port}, even on a disconnected branch. Float ports display as grayscale, vectors as RG or RGB. Image filters use a demonstration input. The editor selection and timeline stay unchanged.',
    {
      seconds: { type: 'number', minimum: 0, maximum: 10 },
      output: port,
      divisor: { type: 'integer', enum: [1, 2, 4] },
    },
    ({ seconds, output, divisor }) => preview(seconds, output, divisor),
    [],
    true,
  );
  tool(
    'plugin_export',
    'Download the current validated .baeplugin in this browser. Does not install or publish it.',
    {},
    () => download(),
  );
  // Unlike the live selection tools these must never read editor.status(), even on failure.
  for (const [name, run, description] of [
    ['inspect', inspect, 'Inspect an explicit graph or workspace. Returns typed nodes, public parameters and wires.'],
    ['edit', edit, 'Edit a supplied graph or workspace copy atomically. Returns a new document without applying it.'],
    ['discover', discover, 'List node creation keys, fields and compatible ports without opening a project. Use creatable=true for add candidates, and next_offset to page.'],
  ]) {
    list.push({
      name: `graph_${name}`, description, inputSchema: structuredClone(schemas[name]),
      annotations: { readOnlyHint: true, untrustedContentHint: true },
      async execute(args, ctx = {}) {
        return JSON.stringify(ctx.signal?.aborted
          ? { ok: false, error: { code: 'E_CANCELLED', path: '$', message: 'Cancelled' } }
          : run(args));
      },
    });
  }
  return list;
}
export async function register(list) {
  const api = document.modelContext ?? navigator.modelContext;
  if (!api?.registerTool) return 0;
  let count = 0;
  for (const spec of list) {
    try {
      await api.registerTool(spec);
      count++;
    } catch (err) {
      console.warn(spec.name, err.message);
    }
  }
  return count;
}

export function connectionHelp(count, selected = []) {
  const body = dialog('WebMCP · 浏览器工具');
  const config = {
    mcpServers: {
      'chrome-devtools': {
        command: 'npx',
        args: [
          '-y',
          'chrome-devtools-mcp@1.17.0',
          '--isolated',
          '--categoryExperimentalWebmcp',
          '--chromeArg=--enable-features=WebMCP',
          '--no-usage-statistics',
          '--no-performance-crux',
        ],
      },
    },
  };
  const code = JSON.stringify(config, null, 2);
  if (selected.length) {
    const prompt =
      '请用当前标签页的 WebMCP 读取 selection_get，仅修改我在画布上选中的节点。用 selection_preview 比较修改前后的同一帧，保留其他节点、连线和控件编号。请先让我在网页里查看预览，等我确认后再用 selection_apply 应用。我的需求是';
    const line = el('div', 'scope-prompt');
    const copy = button('复制局部编辑指令', async () => {
      try {
        await navigator.clipboard.writeText(prompt);
        copy.textContent = '已复制，粘贴后补充需求';
      } catch {
        if (!line.querySelector('pre')) line.append(el('pre', '', prompt));
      }
    });
    line.append(
      el('strong', '', '选中 ' + selected.length + ' 个节点'),
      el('p', '', selected.join(' · ')),
      copy,
    );
    body.append(line);
  }
  body.append(
    el('strong', '', count ? `当前页面已注册 ${count} 个工具` : '此浏览器尚未启用 WebMCP'),
    el(
      'p',
      '',
      '将下列配置合入支持 stdio 的 MCP 客户端。重启客户端，要求助手在它启动的独立 Chrome 窗口中打开本页。工具仅操作该标签页中的节点图。',
    ),
    el('pre', '', code),
    button('复制配置', async (e) => {
      try {
        await navigator.clipboard.writeText(code);
        e.target.textContent = '已复制';
      } catch {
        e.target.textContent = '请手动复制上方配置';
      }
    }),
    el(
      'p',
      '',
      `示例指令　打开 ${location.origin + location.pathname}?template=tidal-light，用 list_webmcp_tools 查看工具，再用 execute_webmcp_tool 将环形坐标的半径改成 0.32。`,
    ),
    el('p', '', '工具注册状态不代表已有 AI 连接。请仅向信任的客户端开放浏览器操作权限。'),
  );
}
