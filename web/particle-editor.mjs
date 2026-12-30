import { board, $, el, icon } from './board.mjs';
import { picker, dialog, button } from './panels.mjs';
import { sidePanel } from './review.mjs';
import { dragNumbers, fill } from './fields.mjs';
import { resize } from './monitor.mjs';
import {
  alias,
  assert,
  blank,
  clone,
  connect,
  create,
  describe,
  fieldType,
  find,
  internal,
  library,
  ports,
  setValue,
  value,
  wireKey,
} from './particle-graph.mjs';
import {
  bundleFile,
  checkBundle,
  editInterface,
  insertCopies,
  limits,
  pack,
  planBundle,
  readFile,
  unpack,
  withLibrary,
} from './particle-bundle.mjs';
import { operationIcon, symbol } from './particle-icons.mjs';
import {
  editDialog,
  inspectParticle,
  nodeShelf,
  close,
  confirmBundle,
} from './particle-panels.mjs';
import { stardust, constellations } from './particle-examples.mjs';
import { renderer, importBitmap } from './particle-render.mjs';
import { fps, compileGraph } from './particle-simulation.mjs';

const cacheKey = 'bae-enhanced:particles:library:1';
function download(name, payload) {
  const a = el('a'),
    url = URL.createObjectURL(payload);
  a.download = name.replace(/[\\/:*?"<>|]/g, '_');
  a.href = url;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
function saveData(name, data) {
  const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
  assert(file.size <= limits.bytes, '超过工程大小限制，请缩小内嵌的纹理');
  download(name, file);
}
function inside(doc, path) {
  let graph = doc,
    parent = null;
  for (const id of path) {
    parent = find(graph, id).operation;
    graph = parent.body;
  }
  return { graph, parent };
}
function transport(notify) {
  const canvas = $('preview'),
    seek = $('seek'),
    play = $('play'),
    scale = $('preview-scale'),
    panel = canvas.closest('.monitor');
  let step = 111,
    running = false,
    stamp,
    start,
    queued,
    ticking,
    ready = false;
  const engine = renderer(canvas, schedule);
  seek.min = 0;
  seek.max = 10;
  seek.step = 1 / fps;
  $('fold-preview').onclick = () => {
    const folded = panel.classList.toggle('folded');
    $('fold-preview').setAttribute('aria-expanded', String(!folded));
  };
  resize(panel);
  function stop() {
    running = false;
    cancelAnimationFrame(ticking);
    play.innerHTML = icon('play');
    play.setAttribute('aria-pressed', 'false');
  }
  function fail(message) {
    stop();
    ready = false;
    $('empty').textContent = message;
    $('empty').hidden = false;
    $('status').textContent = '预览暂停';
    $('export').disabled = true;
  }
  function paint() {
    queued = 0;
    seek.value = step / fps;
    fill(seek);
    $('time').textContent = (step / fps).toFixed(2) + ' s';
    try {
      const result = engine.frame(step, Number(scale.value), $('p-mini'));
      $('resolution').textContent = canvas.width + ' × ' + canvas.height;
      $('status').textContent =
        result.detail || (result.total ? result.total + ' 颗粒子' : '粒子节点实验室');
      $('empty').textContent = result.message;
      $('empty').hidden = !result.message;
      ready = !result.message;
      $('export').disabled = !ready;
    } catch (e) {
      fail(e.message);
    }
  }
  function schedule() {
    if (!queued) queued = requestAnimationFrame(paint);
  }
  function tick(time) {
    if (!running) return;
    const next = (start + Math.floor(((time - stamp) * fps) / 1000)) % (fps * 10);
    if (next !== step) {
      step = next;
      paint();
    }
    if (running) ticking = requestAnimationFrame(tick);
  }
  play.onclick = () => {
    if (running) {
      stop();
      return;
    }
    start = step;
    stamp = performance.now();
    running = true;
    play.innerHTML = icon('pause');
    play.setAttribute('aria-pressed', 'true');
    ticking = requestAnimationFrame(tick);
  };
  seek.oninput = () => {
    stop();
    step = Math.round(seek.valueAsNumber * fps);
    schedule();
  };
  scale.onchange = schedule;
  return {
    stop,
    set(doc, pin) {
      engine.set(doc, pin);
      schedule();
    },
    png(name) {
      stop();
      if (!ready) return;
      canvas.toBlob((blob) =>
        blob ? download(name + '-' + step + '.png', blob) : notify('导出画面失败'),
      );
    },
  };
}
export function startParticles() {
  document.title = 'BAE 增强版 · 粒子节点实验室';
  document.body.classList.add('particles');
  for (const node of document.querySelectorAll('[data-i]')) node.innerHTML = icon(node.dataset.i);
  for (const d of document.querySelectorAll('dialog')) {
    d.querySelector('button').onclick = () => d.close();
    d.onclick = (e) => {
      if (e.target === d) d.close();
    };
  }
  let toast;
  function notify(message) {
    const t = $('toast');
    t.textContent = message;
    t.hidden = false;
    clearTimeout(toast);
    toast = setTimeout(() => (t.hidden = true), 3400);
  }
  const monitor = transport(notify),
    scope = { ids: [] };
  let doc,
    graph,
    parent,
    path = [],
    pinned = null,
    libraryList = [],
    undo = [],
    redo = [],
    clipboard = null,
    saved,
    revision = 0;
  try {
    const list = JSON.parse(localStorage.getItem(cacheKey) || '[]');
    if (Array.isArray(list)) libraryList = list.map(checkBundle);
  } catch {
    notify('本地节点库不可用，仍可使用节点包文件');
  }
  function saveLibrary(list) {
    try {
      localStorage.setItem(cacheKey, JSON.stringify(list));
    } catch {
      notify('浏览器未保存节点库，请及时导出节点包');
    }
    libraryList = list;
  }
  function safe(fn) {
    try {
      return fn();
    } catch (e) {
      notify(e.message);
      monitor.set(doc, pinned);
      return undefined;
    }
  }
  function store(op) {
    saveLibrary(withLibrary(libraryList, op));
  }
  const packageNode = (op) => saveData(op.name + '.baenode.json', bundleFile(op));
  const current = () => find(graph, scope.ids.at(-1));
  const picked = () => graph.nodes.filter((n) => !internal(n) && scope.ids.includes(n.id));
  const controller = {
    get current() {
      return { graph };
    },
    ports,
    alignSources: true,
    caption: (n) => describe(n.operation).name,
    focusNode: () => scope.ids.at(-1) ?? graph.nodes.find((n) => !internal(n))?.id,
    nodeIcon: (n) => operationIcon(n.operation),
    parameters: (n) =>
      describe(n.operation)
        .inputs.filter((p) => fieldType(p) && p.default !== undefined)
        .map((p) => ({
          key: p.key,
          name: p.name,
          step: p.step,
          min: p.min,
          max: p.max,
          type: p.type === 'color' ? 'color' : 'float',
          default: value(n, p),
        })),
    decorate(n, box, head) {
      box.dataset.kind = n.operation.kind;
      const def = describe(n.operation);
      for (const field of box.querySelectorAll('.inline-control[type=number]')) {
        const p = def.inputs.find(
          (pin) => pin.key === field.closest('.row').querySelector('.port').dataset.port,
        );
        if (p.min !== undefined) field.min = p.min;
        if (p.max !== undefined) field.max = p.max;
        if (p.step) field.dataset.step = p.step;
        if (p.type === 'integer') field.step = '1';
      }
      if (n.operation.kind === 'bundle') {
        const b = button('', () => enter(n.id));
        b.innerHTML = symbol('group');
        b.title = '进入 ' + alias(n);
        b.setAttribute('aria-label', b.title);
        b.className = 'p-enter';
        head.insertBefore(b, head.lastElementChild);
        head.title = alias(n) + ' · 双击进入';
        head.ondblclick = (e) => {
          if (!e.target.closest('button')) enter(n.id);
        };
      }
      if (n.operation.kind === 'bitmap' && n.operation.image) {
        const img = el('img', 'p-thumb');
        img.src = n.operation.image;
        img.alt = '纹理';
        box.append(img);
      }
      if (n.operation.kind === 'display') {
        const thumb = el('canvas');
        thumb.width = 320;
        thumb.height = 180;
        thumb.id = 'p-mini';
        box.append(thumb);
      }
    },
    apply,
  };
  const view = board(controller, select, notify, add, draft, pin, scope);
  const trail = el('div', 'p-trail');
  $('selection-strip').prepend(trail);
  const empty = el('div', 'p-start');
  empty.append(
    button('＋ 添加第一个节点', () => add()),
    el('span', 'subtle', '或在画布空白处右键'),
  );
  $('board').append(empty);

  function updatePin() {
    const list = $('preview-port');
    list.replaceChildren(new Option('最终输出', ''));
    for (const n of graph.nodes)
      for (const p of describe(n.operation).outputs)
        list.add(new Option(alias(n) + ' · ' + p.name, n.id + ':' + p.key));
    const key = pinned ? wireKey(pinned) : '';
    list.value = key;
    if (list.selectedIndex < 0) {
      pinned = null;
      list.value = '';
    }
    for (const port of $('nodes').querySelectorAll('.out')) {
      port.classList.toggle(
        'pinned',
        pinned?.node === port.closest('.node').dataset.id && pinned.port === port.dataset.port,
      );
    }
  }
  function pin(id, port) {
    pinned =
      !id || (pinned?.node === id && pinned?.port === port)
        ? null
        : { path: [...path], node: id, port };
    updatePin();
    monitor.set(doc, pinned);
  }
  $('preview-port').onchange = () => {
    const [id, key] = $('preview-port').value.split(':');
    pin(id, key);
  };
  function select(ids) {
    scope.ids = (Array.isArray(ids) ? ids : [ids]).filter((id) => find(graph, id));
    view.highlight();
    properties();
  }
  function sync(ids, fit = false) {
    ({ graph, parent } = inside(doc, path));
    scope.ids = ids.filter((id) => find(graph, id));
    empty.hidden = !!graph.nodes.length;
    $('name').textContent = doc.name;
    $('counts').textContent =
      graph.nodes.length + ' 节点  ·  ' + graph.connections.length + ' 连线';
    $('undo').disabled = !undo.length;
    $('redo').disabled = !redo.length;
    $('paste').disabled = !clipboard;
    view.clear();
    view.render(scope.ids.at(-1), fit);
    updatePin();
    monitor.set(doc, pinned);
    trail.replaceChildren();
    trail.hidden = !path.length;
    if (path.length) {
      const back = button('‹ 主图', () => leave(0));
      back.title = '返回主图';
      back.setAttribute('aria-label', back.title);
      trail.append(back);
      for (let j = 0; j < path.length; j++) {
        const label = inside(doc, path.slice(0, j + 1)).parent.name;
        if (j === path.length - 1) trail.append(el('span', '', label));
        else trail.append(button(label, () => leave(j + 1)));
      }
    }
    properties();
  }
  function enter(id) {
    if (find(graph, id)?.operation.kind !== 'bundle') return;
    path = [...path, id];
    pinned = null;
    sync([], true);
  }
  function leave(level = path.length - 1) {
    if (level < 0) return;
    const id = path[level];
    path = path.slice(0, level);
    pinned = null;
    sync([id], true);
  }
  function load(g) {
    compileGraph(g);
    monitor.stop();
    doc = g;
    path = [];
    pinned = null;
    undo = [];
    redo = [];
    saved = JSON.stringify(doc);
    revision++;
    const selected =
      g.nodes.find((n) => n.operation.icon === 'star') ?? g.nodes.find((n) => !internal(n));
    sync(selected ? [selected.id] : [], true);
  }
  function snapshot() {
    return { doc, path, ids: scope.ids, pinned };
  }
  function restore(from, into) {
    if (!from.length) return;
    const last = from.pop();
    into.push(snapshot());
    revision++;
    doc = last.doc;
    path = last.path;
    pinned = last.pinned;
    sync(last.ids, true);
  }
  // Every edit, including a nested edit, is validated against the complete parent graph.
  function change(fn, options = {}) {
    cancelAnimationFrame(draftId);
    const next = clone(doc),
      at = inside(next, path);
    const ids = fn(at.graph, at.parent, next) ?? scope.ids;
    compileGraph(next);
    const toStore = options.store ? find(at.graph, ids[0]).operation : null;
    const nextLibrary = toStore ? withLibrary(libraryList, toStore) : null;
    if (nextLibrary) saveLibrary(nextLibrary);
    if (JSON.stringify(next) === JSON.stringify(doc)) {
      monitor.set(doc, pinned);
      return ids;
    }
    undo.push(snapshot());
    if (undo.length > 48) undo.shift();
    revision++;
    redo = [];
    doc = next;
    if (options.clearPin) pinned = null;
    sync(ids, options.fit);
    if (options.reveal && ids[0]) view.reveal(ids[0]);
    return ids;
  }
  function apply(action, a) {
    const fn = () =>
      change((g) => {
        if (action === 'node_connect') connect(g, a.from, a.to);
        if (action === 'node_disconnect')
          g.connections = g.connections.filter((e) => wireKey(e.to) !== wireKey(a.to));
        if (action === 'node_set') {
          setValue(find(g, a.id), a.key, a.value);
          return [a.id];
        }
        if (action === 'fold_node') {
          const n = find(g, a.id);
          n.collapsed = !n.collapsed;
        }
        if (action === 'move_selection')
          for (const [id, pos] of a.positions) find(g, id).position = pos;
      });
    if (action === 'node_set' || action === 'node_connect') return fn();
    return safe(fn);
  }
  let draftId, patch;
  function draft(a) {
    patch = a;
    cancelAnimationFrame(draftId);
    draftId = requestAnimationFrame(() => {
      if (!patch) return monitor.set(doc, pinned);
      const next = clone(doc),
        { id, key, value } = patch;
      try {
        setValue(find(inside(next, path).graph, id), key, value);
        monitor.set(next, pinned);
      } catch {
        monitor.set(doc, pinned);
      }
    });
  }
  function insert(kind, pos) {
    safe(() => change((g) => [create(g, kind, pos ?? view.insertion()).id], { reveal: true }));
  }
  function add(pos, anchor = $('add')) {
    const items = [];
    for (const op of libraryList)
      items.push([
        op.name,
        op.typeId ?? op.name,
        () => insert(op, pos),
        'group',
        '我的节点',
        operationIcon(op),
      ]);
    for (const [kind, def] of Object.entries(library)) {
      if (
        kind === 'display' &&
        (path.length || graph.nodes.some((n) => n.operation.kind === 'display'))
      )
        continue;
      items.push([
        def.name,
        kind,
        () => insert(kind, pos),
        kind,
        def.category,
        operationIcon({ kind }),
      ]);
    }
    picker('节点', items, anchor);
  }
  function newGroup() {
    safe(() => {
      const plan = planBundle(graph, scope.ids);
      editDialog(plan, null, (settings, save) => {
        change((g, parent) => [pack(g, plan, settings, parent).id], {
          fit: true,
          clearPin: true,
          store: save,
        });
      });
    });
  }
  function editGroup() {
    const n = current(),
      op = n?.operation;
    if (op?.kind !== 'bundle') return;
    const plan = {};
    for (const side of ['inputs', 'outputs']) {
      const dir = side === 'inputs' ? 'to' : 'from';
      plan[side] = op[side].map((pin) => ({
        pin: clone(pin),
        label: pin.name,
        enabled: true,
        required: graph.connections.some((e) => e[dir].node === n.id && e[dir].port === pin.key),
      }));
    }
    editDialog(plan, op, (settings, save) =>
      change((g, p) => [editInterface(g, n.id, settings, p).id], { store: save }),
    );
  }
  function shelf() {
    nodeShelf(libraryList, {
      insert: (op) => insert(op),
      remove: (i) => {
        const op = libraryList[i];
        if (confirm('从本地库移除「' + op.name + '」？已插入的节点会保留。')) {
          saveLibrary(libraryList.filter((_, j) => i !== j));
          close();
          shelf();
        }
      },
      download: (op) => safe(() => packageNode(op)),
      open: () => {
        close();
        $('file').click();
      },
    });
  }
  function properties() {
    const list = picked(),
      n = current(),
      id = n?.id;
    $('review').hidden = !list.length;
    $('review').textContent = '封装' + (list.length > 1 ? ' ' + list.length + ' 个节点' : '');
    $('review').title = '将选区封装为可复用节点  Ctrl+G';
    $('remove').disabled = !scope.ids.some(
      (k) => !['inlet', 'outlet'].includes(find(graph, k)?.operation.kind),
    );
    $('copy').disabled = !list.length;
    inspectParticle(graph, scope.ids, {
      add: () => add(),
      library: shelf,
      pack: newGroup,
      enter: () => enter(id),
      edit: editGroup,
      editParent: () => {
        leave();
        editGroup();
      },
      unpack: () => safe(() => change((g, p) => unpack(g, id, p), { fit: true, clearPin: true })),
      unit: (v) => {
        safe(() =>
          change((g) => {
            find(g, id).operation.unit = v;
          }),
        );
        properties();
      },
      image: () => chooseImage(id),
      select: (key) => {
        select(key);
        view.reveal(key);
      },
      disconnect: (to) => apply('node_disconnect', { to }),
      draft,
      set: (a) => {
        try {
          apply('node_set', a);
        } catch (e) {
          notify(e.message);
          monitor.set(doc, pinned);
          properties();
        }
      },
      store: () =>
        safe(() => {
          store(n.operation);
          notify('已存入我的节点');
        }),
      export: () => safe(() => packageNode(n.operation)),
      pin,
    });
  }

  function chooseImage(id) {
    const picker = el('input'),
      rev = revision;
    picker.type = 'file';
    picker.accept = 'image/png,image/jpeg,image/webp';
    picker.onchange = async () => {
      try {
        const src = await importBitmap(picker.files[0]);
        assert(rev === revision, '工程已修改，请重新选择图片');
        change(
          (g) => {
            find(g, id).operation.image = src;
          },
          { fit: true },
        );
      } catch (e) {
        notify(e.message);
      }
    };
    picker.click();
  }
  function copy(duplicate = false) {
    const nodes = picked();
    if (!nodes.length) return;
    const ids = nodes.map((n) => n.id);
    const block = view.bounds(ids);
    clipboard = clone({
      nodes,
      edges: graph.connections.filter((e) => ids.includes(e.from.node) && ids.includes(e.to.node)),
      block,
    });
    $('paste').disabled = false;
    if (duplicate) paste();
    else notify('已复制 ' + ids.length + ' 个节点');
  }
  function paste() {
    if (!clipboard) return;
    const { nodes, edges, block } = clipboard;
    safe(() =>
      change((g) => [...insertCopies(g, nodes, edges, [0, view.pasteOffset(block)]).values()], {
        fit: true,
      }),
    );
  }
  function remove() {
    if ($('remove').disabled) return;
    safe(() =>
      change((g) => {
        const ids = new Set(
          scope.ids.filter((id) => !['inlet', 'outlet'].includes(find(g, id).operation.kind)),
        );
        g.nodes = g.nodes.filter((n) => !ids.has(n.id));
        g.connections = g.connections.filter((e) => !ids.has(e.from.node) && !ids.has(e.to.node));
        return [];
      }),
    );
  }
  function replace(doc) {
    if (!dirty() || confirm('还没有保存当前修改。继续打开其他节点图？')) load(doc);
  }
  function dirty() {
    return saved !== JSON.stringify(doc);
  }
  function save() {
    safe(() => {
      saveData(doc.name + '.particles.json', doc);
      saved = JSON.stringify(doc);
      notify('已导出独立工程文件');
    });
  }
  $('open').onclick = () => $('file').click();
  $('save').onclick = save;
  $('file').accept = '.json';
  $('file').onchange = async () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (!file) return;
    try {
      assert(file.size <= limits.bytes, '请选择 6 MB 以内的 JSON 文件');
      const next = readFile(await file.text());
      if (next.format === 'bae-node-bundle')
        confirmBundle(next.node, () => {
          store(next.node);
          notify('已存入我的节点');
        });
      else replace(next);
    } catch (e) {
      notify(e.message);
    }
  };
  $('templates').onclick = () =>
    picker(
      '工程',
      [
        ['新建空白图', 'new', () => replace(blank()), 'plus', '工程'],
        [
          '重命名',
          'rename',
          () => {
            const body = dialog('重命名工程'),
              input = el('input'),
              message = el('span', 'p-error');
            input.value = doc.name;
            input.maxLength = 80;
            input.setAttribute('aria-label', '工程名称');
            const submit = () => {
              try {
                change((g, p, doc) => {
                  doc.name = input.value.trim();
                });
                close();
              } catch (e) {
                message.textContent = e.message;
              }
            };
            body.append(input, message, button('确定', submit));
            input.onkeydown = (e) => {
              if (e.key === 'Enter' && !e.isComposing) submit();
            };
            input.select();
          },
          'edit',
          '工程',
        ],
        ['流光星尘', 'stardust', () => replace(stardust()), 'glow', '示例', symbol('star')],
        ['自选实例', 'choice', () => replace(constellations()), 'choice', '示例', symbol('choice')],
        ...(location.protocol.startsWith('http')
          ? [
              [
                '图像节点编辑器',
                'image-editor',
                () => window.open(location.pathname, '_blank', 'noopener'),
                'graph',
                '其他编辑器',
              ],
            ]
          : []),
      ],
      $('templates'),
    );
  $('templates').title = '新建、切换示例或重命名';
  $('open').title = '打开粒子图或节点包  Ctrl+O';
  $('save').title = '保存粒子图  Ctrl+S';
  $('add').onclick = () => add();
  $('copy').onclick = () => copy();
  $('paste').onclick = paste;
  $('undo').onclick = () => restore(undo, redo);
  $('redo').onclick = () => restore(redo, undo);
  $('remove').onclick = remove;
  $('review').onclick = newGroup;
  $('webmcp').innerHTML = symbol('group') + '我的节点';
  $('webmcp').onclick = shelf;
  $('export').innerHTML = icon('download') + '导出帧';
  $('export').title = '将当前预览另存为 PNG';
  $('export').onclick = () => monitor.png(doc.name);
  sidePanel();
  $('help').onclick = () => {
    const body = dialog('粒子节点实验室');
    for (const [key, text] of [
      ['工程', '左上角新建空图或选择示例。右键画布添加节点。'],
      ['连线', '拖动端口或依次点选两个端口。右键输入断开，右键输出单独预览。'],
      ['Ctrl + G', 'Shift 框选节点后封装。勾选公开控件，可以改名称、顺序或新增接口。'],
      ['双击封装', '进入后继续编辑。按 Esc 返回上一级，父图仍驱动预览。'],
      ['复用', '在「我的节点」插入独立副本。导出节点包后可用打开按钮导入。'],
      ['数值', '数值和尺寸之间使用「范围映射」指定单位。横拖数值可调整。'],
      ['Ctrl + Z / Y', '撤销或重做。Ctrl + D 创建副本，F 适应画布。'],
      [
        '实验范围',
        '本地二维预览，30 步/秒，最多 6,000 颗粒子、250 个节点和 8 层封装。图片最长边 512 像素。',
      ],
      ['导出', '粒子图和节点包使用独立 JSON。未接入桌面工程、AEX、Particular 或插件市场。'],
    ]) {
      const row = el('div', 'shortcut');
      row.append(el('kbd', '', key), el('span', '', text));
      body.append(row);
    }
  };
  for (const tab of document.querySelectorAll('.mobile-tabs button'))
    tab.onclick = () => {
      for (const item of document.querySelectorAll('.mobile-tabs button'))
        item.setAttribute('aria-pressed', String(item === tab));
    };
  dragNumbers($('properties'), () => {
    draft();
    properties();
  });
  dragNumbers($('nodes'), () => draft());
  document.onkeydown = (e) => {
    if (
      document.querySelector('dialog[open]') ||
      e.target.closest('input,select,textarea') ||
      e.isComposing
    )
      return;
    const k = e.key.toLowerCase(),
      mod = e.ctrlKey || e.metaKey;
    const commands = {
      z: () => (e.shiftKey ? restore(redo, undo) : restore(undo, redo)),
      y: () => restore(redo, undo),
      s: save,
      o: () => $('file').click(),
      a: () => select(graph.nodes.map((n) => n.id)),
      g: newGroup,
      c: () => copy(),
      d: () => copy(true),
      v: paste,
    };
    const simple = {
      f: view.fit,
      delete: remove,
      backspace: remove,
      escape: () => {
        view.clear();
        if (path.length) leave();
        else select([]);
      },
      ' ': () => playToggle(),
      tab: () => add(),
    };
    const map = mod ? commands : simple;
    if (Object.hasOwn(map, k) && !(k === 'tab' && e.target !== $('board'))) {
      e.preventDefault();
      map[k]();
    }
  };
  function playToggle() {
    $('play').click();
  }
  window.addEventListener('beforeunload', (e) => {
    if (dirty()) {
      e.preventDefault();
      e.returnValue = true;
    }
  });
  load(stardust());
}
