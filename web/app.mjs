import { compiler } from './compiler.mjs';
import * as graph from './graph.mjs';
import { editor } from './editor.mjs';
import { board, $, el, icon } from './board.mjs';
import { renderer } from './preview.mjs';
import { tools, register } from './tools.mjs';
import { inspect, button, dialog, connection, picker } from './panels.mjs';
let app,
  view,
  selected,
  gpu,
  playing = false,
  stamp = 0,
  frameTask,
  error = '',
  notice,
  toolCount = 0;
const canvas = $('preview');
function notify(message) {
  const t = $('toast');
  t.textContent = message;
  t.hidden = false;
  clearTimeout(notice);
  notice = setTimeout(() => (t.hidden = true), 3400);
}
function action(name, args) {
  try {
    return app.apply(name, args);
  } catch (e) {
    inspect(app, selected, action);
    notify(e.message);
  }
}
function choose(id) {
  selected = id;
  view.highlight(id);
  inspect(app, selected, action);
}
function add(position) {
  picker(
    '节点',
    graph.catalog.map((op) => [
      graph.title(op),
      op.operation || op.kind,
      () => action('node_create', { operation: op, position: position || view.center() }),
    ]),
  );
}
function draw() {
  const t = Number($('seek').value);
  $('time').textContent = t.toFixed(2) + ' s';
  if (!gpu || !$('empty').hidden) return;
  gpu.draw(t);
  const mini = $('mini');
  if (mini) mini.getContext('2d').drawImage(canvas, 0, 0, mini.width, mini.height);
}
function stop() {
  playing = false;
  $('play').innerHTML = icon('play');
}
function tick(now) {
  if (!playing) return;
  const dt = now - stamp;
  if (dt >= 32) {
    stamp = now;
    $('seek').value = (Number($('seek').value) + dt / 1000) % 10;
    draw();
  }
  requestAnimationFrame(tick);
}
async function updatePreview() {
  const { revision, issue } = app.status();
  stop();
  $('empty').hidden = false;
  $('play').disabled = true;
  if (issue || !gpu) {
    $('empty').textContent = issue || error || '正在初始化 WebGPU…';
    return;
  }
  $('empty').textContent = '正在编译预览…';
  try {
    await gpu.compile(app.preview());
    if (app.status().revision !== revision) return;
    $('empty').hidden = true;
    $('play').disabled = false;
    draw();
  } catch (e) {
    if (app.status().revision === revision) $('empty').textContent = '预览不可用 · ' + e.message;
    console.error(e);
  }
}
async function snapshot(seconds) {
  const rev = app.status().revision;
  await frameTask;
  if (app.status().revision !== rev) throw Error('当前图已变更');
  if (!$('empty').hidden) throw Error($('empty').textContent);
  if (seconds !== undefined) {
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 10)
      throw Error('时间须在 0 到 10 秒之间');
    $('seek').value = seconds;
  }
  stop();
  draw();
  const c = el('canvas');
  c.width = 160;
  c.height = 90;
  c.getContext('2d').drawImage(canvas, 0, 0, 160, 90);
  return { revision: rev, seconds: Number($('seek').value), png: c.toDataURL() };
}
function refresh(mode, id) {
  if (!view) return;
  const g = app.current.graph,
    visible = graph.visible(g),
    state = app.status();
  if (id) selected = id;
  if (mode === 'load' || !visible.some((n) => n.id === selected))
    selected = (
      visible.find((n) => n.operation.kind === 'wgsl') ||
      visible.find((n) => n.operation.kind === 'gradient') ||
      visible.find((n) => 'value' in n.operation) ||
      visible[0]
    )?.id;
  $('name').textContent = g.name || g.english_name;
  $('status').textContent = state.issue || '节点图有效';
  $('status').previousElementSibling.className = 'led ' + (state.valid ? 'ok' : 'wait');
  $('counts').textContent =
    `${visible.length} 个节点  ·  ${g.connections.length - g.public_parameters.length} 条连线`;
  $('resolution').textContent =
    (visible.some((n) => n.operation.kind === 'image') ? '测试图 · ' : '') + '960 × 540';
  $('export').disabled = !state.valid;
  $('undo').disabled = !app.undoable;
  $('redo').disabled = !app.redoable;
  view.render(selected, ['load', 'undo', 'redo'].includes(mode));
  inspect(app, selected, action);
  frameTask = updatePreview();
}
function download(name, blob) {
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function plugin() {
  const blob = app.plugin(),
    file = app.current.graph.id + '.baeplugin';
  download(file, blob);
  return { file, bytes: blob.size, matchName: app.status().matchName, downloadRequested: true };
}
function exportDialog() {
  const body = dialog('导出 BAE 插件'),
    { graph: g, options } = app.current;
  const match = app.status().matchName,
    id = el('input'),
    version = el('input'),
    name = el('input');
  id.value = match.split('/')[0];
  version.value = options.version || '0.1.0';
  name.value = g.name || g.english_name;
  const error = el('p');
  error.style.color = '#ffb679';
  const b = button('下载 .baeplugin', () => {
    try {
      const next = structuredClone(app.current);
      next.options.id = id.value.trim();
      next.options.version = version.value.trim();
      if (name.value !== (g.name || g.english_name)) {
        next.graph.name = name.value.trim();
        next.graph.english_name = next.graph.name;
      }
      if (!name.value.trim()) throw Error('请填写效果名称');
      app.load(next);
      plugin();
      $('info').close();
    } catch (e) {
      error.textContent = e.message;
    }
  });
  b.className = 'primary';
  body.append(
    '效果名称',
    name,
    '插件 ID',
    id,
    '版本号',
    version,
    el(
      'p',
      '',
      `${app.status().controlCount} 项公开参数。${app
        .status()
        .wgslControls.map((c) => c.name)
        .join(
          '、',
        )}${app.status().wgslControls.length ? '。' : ''}下载后使用 BAE 安装。新效果请分配独立的插件 ID。`,
    ),
    error,
    b,
  );
}
function save() {
  const body = dialog('保存节点图'),
    { graph: g, options } = app.current;
  const write = (file, v) => {
    download(file, new Blob([JSON.stringify(v, null, 2)], { type: 'application/json' }));
    $('info').close();
  };
  body.append(
    el(
      'p',
      '',
      app.status().issue ||
        (g.format_version >= 4
          ? `含 WGSL 节点的 v${g.format_version} 源图可用新版增强版桌面面板打开。原版 BAE 请安装导出的插件。`
          : '节点图可在桌面增强版中打开。网页工程同时保留导出配置。'),
    ),
    button('保存 .baegraph', () => write(g.id + '.baegraph', g)),
    el('p'),
    button('保存网页工程 .json', () => write(g.id + '.json', { graph: g, options })),
  );
  for (const b of body.querySelectorAll('button')) b.disabled = !app.status().valid;
}
async function start() {
  document.querySelectorAll('[data-i]').forEach((b) => (b.innerHTML = icon(b.dataset.i)));
  const template = new URLSearchParams(location.search).get('template');
  const [core, init] = await Promise.all([
    fetch('./graph.wasm')
      .then((r) => r.arrayBuffer())
      .then(compiler),
    graph.loadTemplate(Object.hasOwn(graph.templates, template) ? template : 'dusk'),
  ]);
  app = editor(core, init, refresh);
  view = board(app, choose, notify, add);
  const mobileTabs = document.querySelectorAll('.mobile-tabs button');
  for (const tab of mobileTabs) {
    tab.onclick = () => {
      for (const item of mobileTabs) item.setAttribute('aria-pressed', String(item === tab));
    };
  }
  refresh('load');
  document.querySelectorAll('dialog').forEach((d) => {
    d.querySelector('button').onclick = () => d.close();
    d.onclick = (e) => {
      if (e.target === d) d.close();
    };
  });
  $('webmcp').onclick = () => connection(toolCount);
  $('export').onclick = exportDialog;
  $('save').onclick = save;
  $('open').onclick = () => $('file').click();
  $('file').onchange = async (e) => {
    try {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > 524288) throw Error('文件过大');
      const data = JSON.parse(await file.text());
      const next = data.graph
        ? { graph: data.graph, options: data.options ?? {} }
        : { graph: data, options: {} };
      core.compile(next.graph, next.options);
      app.load(next);
    } catch (e) {
      notify(e.message);
    } finally {
      e.target.value = '';
    }
  };
  $('templates').onclick = () =>
    picker(
      '示例',
      Object.entries(graph.templates).map(([k, title]) => [
        title,
        k,
        async () => {
          try {
            const rev = app.status().revision,
              next = await graph.loadTemplate(k);
            if (app.status().revision === rev) app.load(next);
          } catch (e) {
            notify(e.message);
          }
        },
      ]),
    );
  $('add').onclick = () => add();
  $('undo').onclick = app.undo;
  $('redo').onclick = app.redo;
  $('remove').onclick = () => selected && action('node_remove', { id: selected });
  $('play').onclick = () => {
    if (playing) return stop();
    playing = true;
    stamp = performance.now();
    $('play').innerHTML = icon('pause');
    requestAnimationFrame(tick);
  };
  $('seek').oninput = draw;
  document.onkeydown = (e) => {
    if (document.querySelector('dialog[open]') || e.target.matches('input,select,textarea')) return;
    const k = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey;
    if (mod && ['z', 'y', 's', 'o'].includes(k)) {
      e.preventDefault();
      if (k === 's') save();
      else if (k === 'o') $('open').click();
      else if (k === 'y' || e.shiftKey) app.redo();
      else app.undo();
    } else if (k === 'delete') $('remove').click();
    else if (k === 'escape') view.clear();
    else if (k === 'f' && !mod) view.fit();
  };
  renderer(canvas)
    .then((r) => {
      gpu = r;
      frameTask = updatePreview();
    })
    .catch((e) => {
      error = e.message;
      frameTask = updatePreview();
    });
  toolCount = await register(tools(app, snapshot, plugin));
  $('webmcp')
    .querySelector('.led')
    .classList.toggle('ok', toolCount > 0);
  $('webmcp').title = toolCount ? `${toolCount} 个工具已注册` : '查看 WebMCP 启用方法';
}
const ready = start().catch((e) => {
  $('status').textContent = '初始化失败 · ' + e.message;
  console.error(e);
});
document.modelContext?.waitForToolsUntil?.(ready);
