import * as graph from './graph.mjs';
import { pack } from './compiler.mjs';
import { checkedCamera } from './camera.mjs';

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
    const cameraOnly = project && next.graph === project.graph && next.options === project.options;
    if (next.graph.nodes?.some((n) => n.operation?.kind === 'camera')) {
      next = {
        ...next,
        camera: checkedCamera(next.camera === undefined ? { mode: 'default' } : next.camera),
      };
    } else if (next.camera !== undefined) {
      if (mode === 'load') throw Error('当前节点图不含合成摄影机');
      next = { graph: next.graph, options: next.options };
    }
    const checked = cameraOnly ? { source, problem: issue } : inspect(next);
    if (mode === 'load' && checked.problem) throw Error(checked.problem);
    if (project) {
      if (mode === 'undo') future.push(project);
      else {
        past.push(project);
        if (past.length > 60) past.shift();
      }
      if (!['undo', 'redo'].includes(mode)) future.length = 0;
    }
    // Keep the plugin's disk IDs in the web project, separate from the
    // native graph. A retired or temporarily wired port keeps its number.
    const ids = checked.source?.wgslIds;
    project = ids?.length ? { ...next, options: { ...next.options, wgsl_ids: ids } } : next;
    source = checked.source;
    issue = checked.problem;
    revision++;
    changed?.(cameraOnly ? 'camera' : mode, label);
  }
  function apply(action, params) {
    if (action === 'camera_set') {
      if (!project.camera) throw Error('当前节点图不含合成摄影机');
      if (params.camera === undefined) throw Error('请提供预览摄影机参数');
      commit({ ...project, camera: params.camera });
      return status();
    }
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
        graph.updateVersion(g, node.operation);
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
        if (source?.nativeOnly) throw Error('实时摄影机需要 BAE 增强版，请保存 .baegraph');
        if (!params.options || typeof params.options !== 'object' || Array.isArray(params.options))
          throw Error('请提供导出配置对象');
        draft.options = { ...draft.options, ...structuredClone(params.options) };
        core.compile(g, draft.options);
        break;
      case 'rename':
        g.name = params.name;
        g.english_name = params.name;
        break;
      default:
        throw Error('未知操作');
    }
    const mode = action === 'node_move' ? 'move' : action === 'node_create' ? 'create' : 'edit';
    commit(draft, mode, selected);
    return { id: selected, ...status() };
  }
  function status() {
    return {
      revision,
      valid: !issue,
      nativeOnly: !!source?.nativeOnly,
      issue,
      matchName: source?.matchName,
      controlCount: source?.controlCount,
      wgslControls: structuredClone(source?.wgslControls ?? []),
    };
  }
  function plugin() {
    if (issue) throw Error(issue);
    if (source.nativeOnly)
      throw Error('原版插件读不到实时摄影机，请保存 .baegraph 并在 BAE 增强版中使用');
    return pack(source);
  }
  // A drag or an unfinished expression is never a revision or an undo step.
  function preview(target = [], edit) {
    if (!edit) return core.preview(project.graph, target);
    const g = structuredClone(project.graph);
    if (edit.operation) {
      graph.updateVersion(g, edit.operation);
      graph.node(g, edit.id).operation = edit.operation;
    } else graph.setValue(g, edit.id, edit.key, edit.value);
    return core.preview(g, target);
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
