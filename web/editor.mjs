import * as graph from './graph.mjs';
import { compose, switchChannel } from './node-actions.mjs';
import { checkedCamera } from './camera.mjs';

function blankProject(next) {
  return graph.isBlankDocument(next.graph) && next.camera === undefined &&
    next.options && typeof next.options === 'object' && !Array.isArray(next.options) &&
    Object.keys(next.options).length === 0;
}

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
  // Adding the first public WGSL port changes the compiler's default
  // namespace. Keep an existing effect address stable when editing in place.
  function inspectEdit(next) {
    // A live edit can allocate IDs for *new* controls. Loading a legacy
    // profile still goes through inspect() and must supply its own mapping.
    const id = next.options.id ?? source?.matchName?.split('/')[0];
    const legacy = id?.startsWith('local.baegraph.') || id?.startsWith('local.baegraph-x.g');
    // Previously validated IDs, including retired ports, stay reserved while
    // the compiler assigns unused numbers to additions. Never infer on load.
    const checked = inspect(legacy ? { ...next, options: { ...next.options, id: undefined } } : next);
    if (!id || checked.source?.nativeOnly) return checked;
    if (checked.problem) {
      if (legacy) next.options.id = id;
      return checked;
    }
    if (!legacy && (next.options.id || checked.source.matchName.split('/')[0] === id))
      return checked;
    next.options = { ...next.options, id, wgsl_ids: checked.source.wgslIds };
    return inspect(next);
  }
  function commit(next, mode = 'edit', label = '', prepared) {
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
    const checked = prepared ?? (cameraOnly ? { source, problem: issue } : inspect(next));
    if (mode === 'load' && checked.problem) throw Error(checked.problem);
    if (mode === 'new') {
      past.length = 0;
      future.length = 0;
    } else if (project) {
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
    let selected = params.id,
      pasted;
    switch (action) {
      case 'channel_type':
        if (params.revision !== revision) throw Error('节点图已更改 / Graph changed');
        switchChannel(g, params.id, params.kind, core.ports);
        break;
      case 'insert_linked': {
        if (params.revision !== revision) throw Error('节点图已更改 / Graph changed');
        const { from, to, input, output } = params;
        if (to && g.connections.some(c => c.to.node === to.node && c.to.port === to.port))
          throw Error('请先断开已有输入 / Disconnect the existing input first');
        selected = graph.create(g, params.operation, params.position);
        if (from) graph.connect(g, from, { node: selected, port: input });
        if (to) graph.connect(g, { node: selected, port: output }, to);
        break;
      }
      case 'node_create':
        selected = graph.create(g, params.operation, params.position, params.id);
        break;
      case 'paste':
        pasted = graph.paste(draft, params.part, params.dy);
        selected = pasted.at(-1);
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
      case 'swap_colors': {
        const { a, b } = graph.node(g, params.id).input_defaults;
        const first = a.value;
        graph.setValue(g, params.id, 'a', b.value);
        graph.setValue(g, params.id, 'b', first);
        break;
      }
      case 'node_move':
        graph.node(g, params.id).position = params.position;
        break;
      case 'move_selection':
        for (const [id, position] of params.positions) graph.node(g, id).position = position;
        break;
      case 'fold_node': {
        const node = graph.node(g, params.id);
        node.collapsed = !node.collapsed;
        break;
      }
      case 'delete_selection':
        for (const id of params.ids) graph.remove(draft, id);
        selected = null;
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
    const mode = ['node_move', 'move_selection', 'fold_node'].includes(action)
      ? 'move'
      : ['node_create', 'insert_linked'].includes(action)
        ? 'create'
        : 'edit';
    const editsPorts = ['wgsl_set', 'node_create', 'node_connect', 'paste', 'insert_linked', 'channel_type'].includes(action);
    commit(draft, mode, selected, editsPorts ? inspectEdit(draft) : undefined);
    return { id: selected, pasted, ...status() };
  }
  function status() {
    return {
      revision,
      valid: !issue,
      blank: !!blankProject(project),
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
    if (!core.packPlugin) throw Error('当前运行时不支持导出效果插件');
    return core.packPlugin(source);
  }
  // Compile a detached candidate. The same checked program is used when
  // accepting the preview, without committing intermediate graph states.
  function propose(editGraph) {
    const base = revision,
      draft = structuredClone(project);
    editGraph(draft.graph);
    const checked = inspectEdit(draft);
    if (checked.problem) throw Error(checked.problem);
    return {
      preview: (target) => core.preview(draft.graph, target),
      controls: structuredClone(checked.source.wgslControls ?? []),
      apply() {
        if (base !== revision) throw Error('节点图已更改，请重新预览');
        commit(draft, 'selection', '', checked);
        return status();
      },
    };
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
    composeWire(choice, base, confirm) {
      if (base !== revision) throw Error('节点图已更改 / Graph changed');
      const draft = structuredClone(project);
      const output = compose(draft, core.ports, choice, confirm);
      if (!output) return;
      const checked = inspectEdit(draft);
      if (checked.problem) throw Error(checked.problem);
      if (base !== revision) throw Error('节点图已更改 / Graph changed');
      commit(draft, 'create', output.node, checked);
      return output;
    },
    apply,
    propose,
    plugin,
    preview,
    undo() {
      if (past.length) commit(past.pop(), 'undo');
    },
    redo() {
      if (future.length) commit(future.pop(), 'redo');
    },
    load: (next) => commit(next, blankProject(next) ? 'new' : 'load'),
    newBlank(base) {
      if (base !== revision) throw Error('节点图已更改，请重新确认 / Graph changed. Confirm again.');
      if (project.graph.format !== 'baegraph') throw Error('仅普通图可新建 / Open an editable graph first.');
      commit({graph:graph.blankDocument(), options:{}}, 'new');
      return status();
    },
    ports: core.ports,
  };
}
