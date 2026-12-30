import * as graph from './graph.mjs';
import { changeExpression, extractControl } from './wgsl-edit.mjs';

// Only the canvas chooses the scope. Tools receive a handle, never a setter.
// The scope also expires on undo, reselect, load or any committed edit.
export function selection(editor, snapshot, review = () => {}, editing = () => false) {
  let ids = [],
    revision = -1,
    serial = 0,
    pending,
    request = 0;
  function discard() {
    request++;
    if (pending) {
      pending = undefined;
      review();
    }
  }
  function select(list) {
    const now = editor.status().revision;
    const next = [...new Set(list)];
    if (now === revision && next.length === ids.length && next.every((id, i) => id === ids[i]))
      return;
    for (const id of next) graph.node(editor.current.graph, id);
    ids = next;
    revision = now;
    serial++;
    discard();
  }
  function sync() {
    if (revision !== editor.status().revision) {
      const visible = new Set(graph.visible(editor.current.graph).map((n) => n.id));
      select(ids.filter((id) => visible.has(id)));
    }
  }
  function scopeId() {
    return 's' + serial + '-r' + revision;
  }
  function controls(all) {
    return all.filter((c) => ids.includes(c.node));
  }
  function read() {
    sync();
    const g = editor.current.graph;
    return structuredClone({
      selectionId: scopeId(),
      revision,
      ids,
      nodes: ids.map((id) => graph.node(g, id)),
      ports: ids.map((id) => ({ id, ...editor.ports(graph.node(g, id).operation) })),
      connections: g.connections.filter(
        (c) => ids.includes(c.from.node) || ids.includes(c.to.node),
      ),
      controls: controls(editor.status().wgslControls),
    });
  }
  function requireScope(key) {
    sync();
    if (!ids.length) throw Error('请先在画布中选择要修改的节点');
    if (key !== scopeId()) throw Error('选区或节点图已更改，请重新读取选区');
    if (editing()) throw Error('请先完成或取消当前的手动编辑');
  }
  function stage(g, edits) {
    for (const edit of edits) {
      if (!ids.includes(edit?.node)) throw Error('只能修改选中的节点');
      const node = graph.node(g, edit.node),
        op = node.operation;
      switch (edit.op) {
        case 'expression':
          changeExpression(op, edit);
          break;
        case 'extract':
          node.operation = extractControl(op, edit);
          graph.updateVersion(g, node.operation);
          break;
        case 'set': {
          const { key, value } = edit;
          const values = Array.isArray(value) ? value : [value];
          if (
            typeof key !== 'string' ||
            !values.length ||
            values.length > 4 ||
            !values.every(Number.isFinite)
          )
            throw Error('请提供有效的数值或向量');
          const wire = g.connections.find((c) => c.to.node === edit.node && c.to.port === key);
          if (
            wire &&
            !g.nodes.some((n) => n.id === wire.from.node && n.operation.kind === 'parameter')
          )
            throw Error('已接线的输入由连线控制，请选择上游节点');
          if (op.kind === 'wgsl') {
            if (op.inputs?.find((p) => p.key === key)?.default == null)
              throw Error('请选择有默认值的 WGSL 输入');
          } else if (
            !(op.kind === 'gradient' && Object.hasOwn(graph.fields, key)) &&
            !(op.kind === 'uv_mapping' && Object.hasOwn(graph.mapping, key)) &&
            !(key === 'value' && ['float', 'vec2', 'vec3', 'color'].includes(op.kind))
          )
            throw Error('该属性不支持局部修改');
          graph.setValue(g, edit.node, key, structuredClone(value));
          break;
        }
        default:
          throw Error('选区只支持修改参数、修改表达式或提取控件');
      }
    }
  }
  async function preview({ selectionId, edits, seconds, output, divisor = 1 }, { signal } = {}) {
    requireScope(selectionId);
    if (!Array.isArray(edits) || edits.length < 1 || edits.length > 64)
      throw Error('请提供 1 至 64 项局部修改');
    if (output !== undefined && !ids.includes(output?.node))
      throw Error('只能预览选区输出或最终画面');
    discard();
    const ticket = request;
    const check = () => {
      requireScope(selectionId);
      if (signal?.aborted || ticket !== request) throw Error('预览已取消或被替换');
    };
    const next = editor.propose((g) => {
      stage(g, edits);
      if (JSON.stringify(g) === JSON.stringify(editor.current.graph)) throw Error('选区没有变化');
    });
    const before = await snapshot(seconds, output, divisor);
    check();
    const after = await snapshot(before.seconds, output, divisor, next);
    check();
    const result = {
      selectionId,
      previewId: selectionId + '-p' + ticket,
      revision,
      nodes: [...new Set(edits.map((e) => e.node))],
      controls: controls(next.controls),
      before,
      after,
    };
    pending = { next, result };
    review({ ...result, edits: structuredClone(edits) });
    return result;
  }
  function apply({ previewId }) {
    sync();
    if (!pending || pending.result.previewId !== previewId)
      throw Error('预览已失效，请重新预览选区');
    requireScope(pending.result.selectionId);
    const { next } = pending;
    discard();
    return next.apply();
  }
  return {
    select,
    read,
    preview,
    apply,
    discard,
    get ids() {
      sync();
      return [...ids];
    },
  };
}
