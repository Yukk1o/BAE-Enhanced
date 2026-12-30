import { $, el } from './board.mjs';
import { dialog, button } from './panels.mjs';

// The preview only displays results from the page's local renderer.
export function showReview(review, scope, notify) {
  const open = $('review');
  if (!review) {
    open.hidden = true;
    open.onclick = null;
    if ($('info').open && $('info').querySelector('.compare')) $('info').close();
    return;
  }
  open.textContent = '查看 AI 修改 · ' + review.nodes.length + ' 个节点';
  open.hidden = false;
  open.onclick = () => {
    const body = dialog('检查选区修改');
    const frames = el('div', 'compare');
    for (const [caption, result] of [
      ['当前', review.before],
      ['修改后', review.after],
    ]) {
      const pane = el('div'),
        img = el('img');
      img.src = result.png;
      img.alt = caption;
      pane.append(img, el('small', '', caption + ' · ' + result.seconds.toFixed(2) + ' s'));
      frames.append(pane);
    }
    const list = el('div', 'changes');
    for (const edit of review.edits) {
      const label =
        edit.op === 'expression'
          ? '更新输出 ' + edit.output
          : edit.op === 'extract'
            ? '公开控件 ' + (edit.name || edit.key)
            : edit.key + ' → ' + JSON.stringify(edit.value);
      const row = el('details');
      row.append(
        el('summary', '', edit.node + ' · ' + label),
        el('pre', '', edit.expression ?? JSON.stringify(edit, null, 2)),
      );
      list.append(row);
    }
    const actions = el('div', 'edit-actions');
    const apply = button('应用修改', () => {
      try {
        scope.apply({ previewId: review.previewId });
      } catch (e) {
        notify(e.message);
      }
    });
    apply.className = 'primary';
    actions.append(button('放弃', scope.discard), apply);
    body.append(frames, list, actions);
  };
}

export function sidePanel() {
  const side = $('side'),
    grip = $('side-resizer'),
    toggle = $('toggle-side');
  toggle.onclick = () => {
    side.hidden = !side.hidden;
    toggle.setAttribute('aria-pressed', String(!side.hidden));
  };
  const width = (n) => {
    const v = Math.max(288, Math.min(Math.floor(innerWidth * 0.48), n));
    side.style.setProperty('--side-width', v + 'px');
    grip.setAttribute('aria-valuenow', String(v));
  };
  grip.ondblclick = () => side.style.removeProperty('--side-width');
  grip.onpointerdown = (e) => {
    if (e.button === 0) grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove = (e) => {
    if (grip.hasPointerCapture(e.pointerId)) width(innerWidth - e.clientX);
  };
  grip.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return;
    e.preventDefault();
    if (e.key === 'Home') grip.ondblclick();
    else width(side.clientWidth + (e.key === 'ArrowLeft' ? 16 : -16));
  };
  $('help').onclick = () => {
    const body = dialog('节点图操作');
    for (const [key, text] of [
      ['Shift + 单击 / 拖动', '多选节点或框选，拖动选区可整体移动'],
      ['拖线 / 依次单击', '连接类型相同的端口'],
      ['横拖数值', '直接调节参数，按住 Shift 可微调'],
      ['双击 WGSL 节点', '编辑输出表达式，选中常量可提取控件'],
      ['右键端口', '输入断开，输出预览'],
      ['拖动空白处 / 滚轮', '平移和缩放画布'],
      ['F', '适应画布'],
      ['Ctrl + Z / Y', '撤销和重做'],
      ['Ctrl + C / V / D', '在当前网页复制、粘贴或创建副本'],
      ['Ctrl + S / O', '保存和打开'],
      ['WebMCP', '选中节点后复制局部编辑指令'],
    ]) {
      const line = el('div', 'shortcut');
      line.append(el('kbd', '', key), el('span', '', text));
      body.append(line);
    }
  };
}
