import * as graph from './graph.mjs';
import { editor } from './editor.mjs';
import { board, $, el, icon } from './board.mjs';
import { monitor } from './monitor.mjs';
import { inspect, button, dialog, picker } from './panels.mjs';
import { menuItems, wireTypes } from './node-actions.mjs';
import { selection } from './selection.mjs';
import { showReview, sidePanel } from './review.mjs';
import { dragNumbers, wgslValueError } from './fields.mjs';
import { cancelColor } from './node-color.mjs';
let runtime,
  app,
  scope,
  view,
  selected,
  screen,
  graphId,
  clipboard,
  notice,
  toolCount = 0;
const local = (zh, en) => document.documentElement.lang.startsWith('en') ? en : zh;
function clearNotice() {
  clearTimeout(notice?.timer);
  notice = undefined;
  const toast = $('toast');
  toast.hidden = true;
  toast.textContent = '';
  toast.removeAttribute('title');
}
function notify(message, detail = '') {
  clearTimeout(notice?.timer);
  const toast = $('toast');
  toast.textContent = message;
  toast.title = detail;
  toast.hidden = false;
  const pending = {timer: setTimeout(() => {
    if (notice === pending) clearNotice();
  }, 3400)};
  notice = pending;
}
function replaceProject(next) {
  app.load(next);
  clearNotice();
}
function action(name, args) {
  try {
    return app.apply(name, args);
  } catch (e) {
    screen.draft();
    inspect(app, selected, action, screen.draft, screen.camera);
    const detail = e.message;
    const port = name === 'node_set' && app.current.graph.nodes
      .find(node => node.id === args.id)?.operation.inputs?.find(p => p.key === args.key);
    notify(port ? wgslValueError(port, detail) : detail, detail);
  }
}
function choose(ids) {
  cancelColor();
  screen.camera.flush();
  scope.select(Array.isArray(ids) ? ids : [ids]);
  selected = scope.ids.at(-1);
  view.highlight();
  screen.select(selected);
  properties();
}
function properties() {
  $('copy').disabled = !scope.ids.length;
  const lens = $('edit-camera');
  const camera = app.current.graph.nodes.find((n) => n.operation.kind === 'camera');
  lens.hidden = !camera;
  const active =
    !!camera &&
    app.current.graph.nodes.some((n) => n.id === selected && n.operation.kind === 'camera');
  lens.setAttribute('aria-pressed', String(active));
  lens.onclick = () => {
    if (!camera) return;
    choose(camera.id);
    if (!matchMedia('(max-width: 639px)').matches &&
        $('fold-preview').getAttribute('aria-expanded') === 'false') $('fold-preview').click();
    $('show-params').click();
    view.reveal(camera.id);
  };
  inspect(app, selected, action, screen.draft, screen.camera);
  if (active) document.querySelector('.inspector').scrollTop = 0;
}
function add(position, anchor = $('add'), wire = {}) {
  const revision = app.status().revision;
  try {
    const types = wireTypes(app, wire);
    const loose = !!wire.from !== !!wire.to;
    const endpoint = loose && (wire.from ?? wire.to);
    const {graph: g, options} = app.current;
    const target = wire.to && graph.node(g, wire.to.node);
    const inputOccupied = wire.to && g.connections.some(({to}) =>
      to.node === wire.to.node && to.port === wire.to.port);
    const occupied = loose && inputOccupied;
    const protectedInput = inputOccupied || (target?.operation.kind === 'wgsl' &&
      target.operation.inputs?.some(p => p.key === wire.to.port && p.expose !== false && p.default != null)) ||
      (target && options.controls?.some(c => c.node === target.id));
    const context = endpoint ? {
      label: `${wire.from ? local('从输出','From output') : local('接入输入','To input')} · ${endpoint.node}.${endpoint.port} · ${types.src ?? types.dst}`,
      placeholder:local('搜索兼容节点','Search compatible nodes'),
      empty:occupied ? local('该输入已有连线或绑定，请先解除。','This input is connected or bound. Disconnect it first.')
        : local('没有匹配的兼容节点','No matching compatible nodes'),
    } : undefined;
    const items = occupied ? [] : menuItems(app, wire, (choice) => {
      if (choice.recipe) {
        try {
          const pin = app.composeWire(choice, revision, message => window.confirm(message));
          if (pin) view.reveal(pin.node, pin.port);
        } catch (e) { notify(e.message); }
        return;
      }
      const result = action('insert_linked', { ...choice, revision, position: position ?? view.insertion() });
      if (result) view.reveal(result.id, choice.output);
    }, types);
    picker('节点', items, anchor, context, !protectedInput);
  } catch (e) { notify(e.message); }
}
function refresh(mode, id) {
  if (!view) return;
  cancelColor();
  $('undo').disabled = !app.undoable;
  $('redo').disabled = !app.redoable;
  if (mode === 'camera') {
    scope.select(scope.ids);
    return screen.cameraChanged();
  }
  const g = app.current.graph,
    visible = graph.visible(g),
    state = app.status();
  const fresh = mode === 'new';
  if (id && !scope.ids.includes(id)) selected = id;
  if (fresh) {
    selected = undefined;
    view.clear();
  } else if (mode === 'load' || !visible.some((n) => n.id === selected))
    selected = (
      visible.find((n) => n.operation.kind === 'camera') ||
      visible.find((n) => n.operation.kind === 'wgsl') ||
      visible.find((n) => n.operation.kind === 'gradient') ||
      visible.find((n) => 'value' in n.operation) ||
      visible[0]
    )?.id;
  const prior = scope.ids;
  scope.select(!fresh && mode !== 'load' && prior.includes(selected) ? prior : selected ? [selected] : []);
  $('name').textContent = local(g.name || g.english_name, g.english_name || g.name);
  $('status').textContent =
    (state.blank && local('空白图 · 请添加节点', 'Blank graph · Add a node')) ||
    state.issue || (state.nativeOnly ? '模拟摄影机 · 仅增强版' : '节点图有效');
  $('status').previousElementSibling.className = 'led ' + (state.valid ? 'ok' : 'wait');
  $('counts').textContent =
    `${visible.length} 个节点  ·  ${g.connections.length - g.public_parameters.length} 条连线`;
  $('export').disabled = !runtime.capabilities.effectExport || !state.valid || state.nativeOnly;
  $('export').title = state.nativeOnly ? '原版插件无法读取摄影机，请保存 .baegraph' : '导出插件';
  view.render(selected, fresh || mode === 'load' || g.id !== graphId);
  graphId = g.id;
  screen.refresh(mode, selected);
  properties();
}
function newBlankGraph() {
  const state = app.status();
  let created = false;
  const create = () => {
    try {
      app.newBlank(state.revision);
      clearNotice();
      created = true;
      if ($('info').open) $('info').close();
      $('add').focus({preventScroll:true});
    } catch (e) {
      notify(e.message);
    }
  };
  if (state.blank && !app.undoable && !app.redoable && !screen.editing() && !view.editing()) {
    create();
    return;
  }
  const body = dialog(local('新建空白节点图？', 'Create a blank graph?'));
  const cancel = button(local('取消', 'Cancel'), () => $('info').close());
  const confirm = button(local('新建空白图', 'Create blank graph'), create);
  confirm.className = 'primary';
  const actions = el('div', 'edit-actions');
  actions.append(cancel, confirm);
  const name = $('name').textContent;
  body.append(el('p', '', local(
    `将关闭「${name}」的当前草稿与撤销记录。可取消并先另存，已保存的原文件不会被覆盖。`,
    `This closes the current draft and undo history for “${name}”. Cancel to save it first. Saved files stay intact.`,
  )), actions);
  $('info').addEventListener('close', () => {
    if (!created) $('templates').focus({preventScroll:true});
  }, {once:true});
  cancel.focus({preventScroll:true});
}
function graphMenu() {
  const items = [
    [local('新建空白节点图', 'New Blank Graph'), 'new-blank-graph', newBlankGraph, undefined,
      {aliases:'新建 空白 节点图 new blank graph'}],
    ...Object.entries(runtime.examples?.titles ?? {}).map(([key, title]) => [
      title,
      key,
      async () => {
        const revision = app.status().revision;
        try {
          const next = await runtime.examples.load(key);
          if (app.status().revision === revision) replaceProject(next);
        } catch (error) {
          if (app.status().revision === revision) notify(error.message);
        }
      },
    ]),
  ];
  picker(local('图文件与示例', 'Graph & examples'), items, $('templates'));
}
function copy(duplicate = false) {
  try {
    const ids = scope.ids;
    const part = graph.fragment(app.current.graph, ids);
    const clip = { part, box: view.bounds(ids) };
    if (duplicate) paste(clip);
    else {
      clipboard = clip;
      $('paste').disabled = false;
    }
  } catch (e) {
    notify(e.message);
  }
}
function paste(clip = clipboard) {
  if (!clip) return;
  const result = action('paste', { part: clip.part, dy: view.pasteOffset(clip.box) });
  if (result) {
    choose(result.pasted);
    view.fit();
  }
}
function plugin() {
  return runtime.effectExport.write(app);
}
function exportDialog() {
  const body = dialog('导出 BAE 插件'),
    { graph: g, options } = app.current;
  const match = app.status().matchName,
    id = el('input'),
    version = el('input'),
    name = el('input');
  const effectId = match.split('/')[1];
  id.value = match.split('/')[0];
  const limit = 31 - effectId.length - 1;
  const hint = el('span');
  const count = () => {
    const n = id.value.trim().length;
    hint.textContent = `插件 ID · ${n}/${limit}`;
    hint.style.color = n > limit ? '#ffb679' : '';
  };
  id.addEventListener('input', count);
  count();
  version.value = options.version || '0.1.0';
  name.value = g.name || g.english_name;
  const error = el('p');
  error.style.color = '#ffb679';
  for (const field of [id, version, name])
    field.addEventListener('input', () => (error.textContent = ''));
  const b = button('下载 .baeplugin', () => {
    try {
      const next = structuredClone(app.current);
      next.options.id = id.value.trim();
      if (next.options.id.length > limit)
        throw Error(`为兼容 .aep，插件 ID 与 /${effectId} 合计最多 31 个字符。`);
      next.options.version = version.value.trim();
      if (name.value !== (g.name || g.english_name)) {
        next.graph.name = name.value.trim();
        next.graph.english_name = next.graph.name;
      }
      if (!name.value.trim()) throw Error('请填写效果名称');
      app.load(next);
      const result = plugin();
      if (result?.then) {
        b.disabled = true;
        Promise.resolve(result).then(() => {
          if (body.contains(b)) $('info').close();
        }).catch(e => { error.textContent = e.message; })
          .finally(() => { b.disabled = false; });
      } else $('info').close();
    } catch (e) {
      error.textContent = e.message;
    }
  });
  b.className = 'primary';
  body.append(
    '效果名称',
    name,
    hint,
    id,
    '版本号',
    version,
    el('p', '', `${app.status().controlCount} 项公开参数。发布新效果时请使用自己的插件 ID。`),
    error,
    b,
  );
}
// An old web project can pin an ID while still using the native long
// parameter numbers. Offer a new identity before exporting with short IDs.
function openProject(next) {
  const { graph: g, options } = next;
  const id = options.id;
  const effect = options.effect_id ?? 'graph';
  const legacyPorts =
    !options.wgsl_ids &&
    g.nodes?.some(
      (n) =>
        n.operation?.kind === 'wgsl' &&
        n.operation.inputs?.some((p) => p.expose !== false && p.default != null),
    );
  if (
    !id ||
    g.nodes?.some((n) => n.operation?.kind === 'camera') ||
    (!legacyPorts && id.length + 1 + effect.length <= 31)
  ) {
    replaceProject(next);
    return;
  }
  const body = dialog('更新插件 ID'),
    field = el('input'),
    error = el('p');
  field.placeholder = 'org.example.glow/graph';
  error.style.color = '#ffb679';
  field.addEventListener('input', () => (error.textContent = ''));
  const open = button('用新 ID 打开副本', () => {
    try {
      const [value, effectId = effect, ...rest] = field.value.trim().split('/');
      if (!value || value === id || rest.length) throw Error('请填写一个新的插件 ID');
      replaceProject({ graph: g, options: { ...options, id: value, effect_id: effectId } });
      $('info').close();
    } catch (e) {
      error.textContent = e.message;
    }
  });
  open.className = 'primary';
  body.append(
    el(
      'p',
      '',
      legacyPorts
        ? '这个工程尚未保存短参数编号。请为副本分配新 ID，让旧工程继续使用原来的插件。'
        : '这个工程的插件 ID 过长。请给副本分配一个较短的 ID。',
    ),
    el('span', '', `原 ID · ${id}/${effect}`),
    el('span', '', '新插件 ID/效果 ID · 合计最多 31 个 ASCII 字符'),
    field,
    error,
    open,
  );
}
function importGraph(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data))
    throw Error(local('文件不是节点图。', 'This file does not contain a graph.'));
  if ((data.format && data.format !== 'baegraph') || data.readOnly === true ||
      data.readonly === true || (data.graph && (data.workspace || data.groups || data.folds)))
    throw Error(local('请以原有工作区或只读入口打开此文件。', 'Open this file in its workspace or read-only viewer.'));
  const next = data.graph
    ? { graph: data.graph, options: data.options ?? {}, camera: data.camera }
    : { graph: data, options: {} };
  openProject(next);
}
function save() {
  screen.camera.flush();
  const body = dialog('保存节点图'),
    { graph: g, options, camera } = app.current;
  const write = (name, value) => {
    try {
      const result = runtime.files.write({ name, text: JSON.stringify(value, null, 2) });
      if (result?.then) {
        Promise.resolve(result).then(saved => {
          if (saved !== false && body.contains(saveGraph)) $('info').close();
        }).catch(e => notify(e.message));
      } else if (result !== false) $('info').close();
    } catch (e) {
      notify(e.message);
    }
  };
  const state = app.status();
  const saveGraph = button('保存 .baegraph', () => write(g.id + '.baegraph', g));
  const saveProject = button('保存网页工程 .json', () => write(g.id + '.json', { graph: g, options, camera }));
  saveGraph.disabled = !state.valid && !graph.isBlankDocument(g);
  saveProject.disabled = !state.valid && !state.blank;
  body.append(
    el(
      'p',
      '',
      (state.blank && local('保存空白图副本。重新打开后可以继续搭图。', 'Save a blank graph copy to continue building later.')) ||
        state.issue ||
        (state.nativeOnly &&
          '网页工程会保留预览镜头和运镜设置。单独保存的 .baegraph 只包含节点，载入增强版后跟随合成摄影机。') ||
        (g.format_version >= 4
          ? '桌面增强版可打开 .baegraph。需要更新插件时，请保存网页工程以保留参数编号。'
          : '节点图可在桌面增强版中打开。网页工程同时保留导出配置和参数编号。'),
    ),
    saveGraph,
    el('p'),
    saveProject,
  );
}
export async function startEditor(adapter) {
  runtime = adapter;
  document.querySelectorAll('[data-i]').forEach((b) => (b.innerHTML = icon(b.dataset.i)));
  const [core, init] = await Promise.all([
    runtime.loadCore(),
    runtime.examples?.initial() ?? { graph: graph.blankDocument(), options: {} },
  ]);
  app = editor(core, init, refresh);
  screen = monitor(app, notify, runtime.preview ?? {});
  scope = selection(
    app,
    screen.snapshot,
    (review) => showReview(review, scope, notify),
    () =>
      view?.editing() ||
      screen.editing() ||
      !!document.querySelector('dialog[open]:not(:has(.compare))'),
  );
  view = board(app, choose, notify, add, screen.draft, screen.pin, scope);
  $('board').ondblclick = (event) => {
    // Pointer capture for a group move can retarget the click to the board.
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    if (!hit || hit.closest('button,input,select')) return;
    const id = hit.closest('.node')?.dataset.id;
    if (!id || graph.node(app.current.graph, id).operation.kind !== 'wgsl') return;
    choose(id);
    if ($('side').hidden) $('toggle-side').click();
    $('show-params').click();
    const form = $('properties');
    form.querySelector('.output-line')?.click();
    form.querySelector('textarea')?.focus();
  };
  sidePanel(runtime.tools?.shortcut);
  dragNumbers($('properties'), () => {
    screen.camera.cancel();
    screen.draft();
    properties();
  });
  dragNumbers($('nodes'), field => {
    const readout = field.parentElement.querySelector('.card-number-value');
    if (readout) readout.textContent = field.value;
    screen.draft();
  });
  $('show-preview').querySelector('span').textContent = local('预览', 'Preview');
  $('show-params').querySelector('span').textContent = local('参数', 'Parameters');
  const collapse = $('collapse-sidebar');
  collapse.title = local('收合侧栏', 'Collapse side panel');
  collapse.setAttribute('aria-label', collapse.title);
  const drawer = globalThis.BaeInspectorV1.bindDrawer({
    root: $('side').parentElement, canvas: $('workspace'), drawer: $('side'),
    preview: $('preview-pane'), inspector: $('parameter-pane'),
    previewButton: $('show-preview'), paramsButton: $('show-params'),
    previewContent: $('screen'),
    onPreviewVisibility({visible, collapsed}) {
      $('toggle-side').setAttribute('aria-pressed', String(!collapsed));
      screen.setPreviewVisible(visible);
    },
    narrowControls: {
      tabs: $('sidebar-tabs'), collapseButton: collapse, wideFoldButton: $('fold-preview'),
      onNarrowPreview: screen.setNarrowPreview,
    },
  });
  $('toggle-side').onclick = () => drawer.setCollapsed(!drawer.state().collapsed);
  refresh('load');
  document.querySelectorAll('dialog').forEach((d) => {
    d.querySelector('button').onclick = () => d.close();
    d.onclick = (e) => {
      if (e.target === d) d.close();
    };
  });
  const caps = runtime.capabilities;
  $('webmcp').hidden = !caps.tools;
  $('webmcp').onclick = () => runtime.tools?.help(toolCount, scope.ids);
  $('export').hidden = !caps.effectExport;
  $('export').onclick = caps.effectExport ? exportDialog : null;
  $('save').hidden = !caps.saveFile;
  $('save').onclick = caps.saveFile ? save : null;
  $('open').hidden = !caps.openFile;
  runtime.files?.bindOpen?.({
    trigger: $('open'),
    revision: () => app.status().revision,
    receive: importGraph,
    onError: e => notify(e.message),
  });
  $('templates').onclick = graphMenu;
  $('add').onclick = () => add();
  $('copy').onclick = () => copy();
  $('paste').onclick = () => paste();
  $('undo').onclick = () => {
    screen.camera.flush();
    app.undo();
  };
  $('redo').onclick = () => {
    screen.camera.flush();
    app.redo();
  };
  $('remove').onclick = () => {
    if (scope.ids.length) action('delete_selection', { ids: scope.ids });
  };
  document.onkeydown = (e) => {
    if (document.querySelector('dialog[open]') || e.target.matches('input,select,textarea')) return;
    const k = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey;
    if (mod && ['c', 'v', 'd'].includes(k)) {
      if (k === 'c' && !window.getSelection().isCollapsed) return;
      e.preventDefault();
      if (k === 'v') paste();
      else copy(k === 'd');
    } else if (mod && (['z', 'y'].includes(k) || k === 's' && caps.saveFile || k === 'o' && caps.openFile)) {
      e.preventDefault();
      screen.camera.flush();
      if (k === 's') save();
      else if (k === 'o') $('open').click();
      else if (k === 'y' || e.shiftKey) app.redo();
      else app.undo();
    } else if (k === 'delete') $('remove').click();
    else if (k === 'escape') {
      view.clear();
      if (scope.ids.length > 1) choose(selected);
    } else if (mod && k === 'a') {
      e.preventDefault();
      choose(graph.visible(app.current.graph).map((n) => n.id));
    } else if (k === 'f' && !mod) view.fit();
  };
  if (caps.tools) {
    toolCount = await runtime.tools.connect({ editor: app, snapshot: screen.snapshot,
      exportEffect: caps.effectExport ? plugin : undefined, scope });
    $('webmcp').querySelector('.led').classList.toggle('ok', toolCount > 0);
    $('webmcp').title = runtime.tools.label(toolCount);
  }
}
