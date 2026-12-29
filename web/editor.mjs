import * as graph from './graph.mjs';
import { pack } from './compiler.mjs';

export function editor(core, initial, changed) {
  let project,
    revision = 0,
    issue,
    source;
  const past = [],
    future = [];
  function inspect(next) {
    const problem = graph.checkDraft(next.graph, core.ports);
    return problem ? { problem } : { source: core.compile(next.graph, next.options) };
  }
  function commit(next, mode = 'edit', label = '') {
    if (mode === 'load') core.compile(next.graph, next.options);
    const checked = inspect(next);
    if (mode === 'load' && checked.problem) throw Error(checked.problem);
    if (project) {
      if (mode === 'undo') future.push(project);
      else {
        past.push(project);
        if (past.length > 60) past.shift();
      }
      if (!['undo', 'redo'].includes(mode)) future.length = 0;
    }
    project = next;
    source = checked.source;
    issue = checked.problem;
    revision++;
    changed?.(mode, label);
  }
  function apply(action, params) {
    const draft = structuredClone(project),
      g = draft.graph;
    let selected = params.id;
    switch (action) {
      case 'node_create':
        selected = graph.create(g, params.operation, params.position, params.id);
        break;
      case 'wgsl_set': {
        const node = graph.node(g, params.id);
        if (node.operation.kind !== 'wgsl') throw Error('请选择 WGSL 节点');
        if (!Array.isArray(params.inputs) || !Array.isArray(params.outputs))
          throw Error('请提供 inputs 与 outputs 数组');
        node.operation = structuredClone({
          kind: 'wgsl',
          inputs: params.inputs,
          outputs: params.outputs,
        });
        g.format_version = 5;
        break;
      }
      case 'node_set':
        graph.setValue(g, params.id, params.key, params.value);
        break;
      case 'node_move':
        graph.node(g, params.id).position = params.position;
        break;
      case 'node_remove':
        graph.remove(draft, params.id);
        selected = null;
        break;
      case 'node_connect':
        graph.connect(g, params.from, params.to);
        selected = params.to.node;
        break;
      case 'node_disconnect': {
        const { node, port } = params.to;
        graph.node(g, node);
        if (!core.ports(graph.node(g, node).operation).inputs.some(([k]) => k === port))
          throw Error('输入端口不存在');
        g.connections = g.connections.filter((c) => c.to.node !== node || c.to.port !== port);
        selected = node;
        break;
      }
      case 'parameter_publish':
        graph.publish(g, params.key, params.enabled);
        break;
      case 'profile_set':
        core.compile(g, params.options);
        draft.options = params.options;
        break;
      case 'rename':
        g.name = params.name;
        g.english_name = params.name;
        break;
      default:
        throw Error('未知操作');
    }
    commit(draft, action === 'node_move' ? 'move' : 'edit', selected);
    return { id: selected, ...status() };
  }
  function status() {
    return {
      revision,
      valid: !issue,
      issue,
      matchName: source?.matchName,
      controlCount: source?.controlCount,
      wgslControls: structuredClone(source?.wgslControls ?? []),
    };
  }
  function plugin() {
    if (issue) throw Error(issue);
    return pack(source);
  }
  function preview() {
    if (issue) throw Error(issue);
    if (!source.controlCount) return source.shader;
    const g = structuredClone(project.graph);
    for (const n of g.nodes)
      if (n.operation.kind === 'wgsl')
        for (const p of n.operation.inputs ?? []) if (p.default != null) p.expose = false;
    for (const p of [...g.public_parameters]) graph.publish(g, p.id, false);
    return core.compile(g, { id: project.options.id }).shader;
  }
  commit(initial, 'load');
  return {
    get current() {
      return project;
    },
    get undoable() {
      return !!past.length;
    },
    get redoable() {
      return !!future.length;
    },
    status,
    apply,
    plugin,
    preview,
    undo() {
      if (past.length) commit(past.pop(), 'undo');
    },
    redo() {
      if (future.length) commit(future.pop(), 'redo');
    },
    load: (next) => commit(next, 'load'),
    ports: core.ports,
  };
}
