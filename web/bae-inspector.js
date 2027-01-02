/* BAE shared inspector 1.1.0 · SPDX-License-Identifier: Apache-2.0 */
(() => {
  'use strict';
  const element = (tag, css, text) => {
    const node = document.createElement(tag);
    node.className = css;
    if (text != null) node.textContent = text;
    return node;
  };

  function field({key, label, state = 'editable', lang = 'zh', mark, detail, source,
    controls = [], text, onDisconnect}) {
    const en = lang.startsWith('en');
    const row = element('div', 'bai-row');
    row.dataset.key = key;
    row.dataset.state = state;
    const name = element(detail ? 'button' : 'span', 'bai-label');
    if (mark) name.append(mark);
    name.append(element('span', '', label));
    const values = element('div', 'bai-values');
    row.append(name, values);
    if (detail) {
      name.type = 'button';
      name.title = detail;
      const info = element('small', 'bai-detail', detail);
      info.hidden = true;
      name.setAttribute('aria-expanded', 'false');
      name.onclick = () => {
        info.hidden = !info.hidden;
        name.setAttribute('aria-expanded', String(!info.hidden));
      };
      row.append(info);
    }
    if (state === 'linked' && source) {
      const exact = `${source.node}.${source.port}`;
      const chip = element('span', 'bai-source', exact);
      chip.title = source.label ? `${source.label} · ${exact}` : exact;
      chip.setAttribute('aria-label', en ? `Connected from ${exact}` : `已连自 ${exact}`);
      values.append(chip);
      if (onDisconnect) {
        const detach = element('button', 'bai-disconnect', '×');
        detach.type = 'button';
        detach.title = en ? `Disconnect ${label} from ${exact}` : `断开 ${label} 与 ${exact} 的连线`;
        detach.setAttribute('aria-label', detach.title);
        detach.onclick = () => onDisconnect({key, source});
        values.append(detach);
      }
    } else if (state === 'editable') {
      values.append(...controls);
    } else {
      const fallback = state === 'waiting' ? (en ? 'Awaiting connection' : '等待接线')
        : (en ? 'Read only' : '只读');
      values.append(element('span', 'bai-status', text ?? fallback));
    }
    return row;
  }

  function number({value, label, unit, onPreview, onCommit, onCancel}) {
    const control = element('span', 'bai-number');
    const input = element('input', 'bai-number-input');
    input.type = 'number';
    input.step = 'any';
    input.setAttribute('aria-label', unit ? `${label} (${unit})` : label);
    control.append(input);
    if (unit) {
      const suffix = element('span', 'bai-unit', unit);
      suffix.setAttribute('aria-hidden', 'true');
      control.append(suffix);
    }
    let committed = value;
    let dirty = false;
    let displayRevision = 0;
    function size() {
      input.style.setProperty('--bai-ch', `${Math.max(10, input.value.length + 2)}ch`);
    }
    function show(next) {
      displayRevision++;
      input.value = next;
      size();
    }
    function cancel(reason) {
      const changed = dirty;
      dirty = false;
      show(committed);
      if (changed) onCancel?.({reason, value:committed});
    }
    function commit(reason) {
      const next = input.valueAsNumber;
      if (!Number.isFinite(next)) return cancel('invalid');
      if (next === committed) return cancel('unchanged');
      const before = displayRevision;
      if (onCommit?.(next, {reason, text:input.value}) === false) return cancel('rejected');
      if (displayRevision === before) committed = next;
      else if (Number.isFinite(input.valueAsNumber)) committed = input.valueAsNumber;
      dirty = false;
    }
    input.oninput = () => {
      dirty = true;
      size();
      if (Number.isFinite(input.valueAsNumber)) onPreview?.(input.valueAsNumber);
    };
    input.onkeydown = event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Enter') commit('enter');
        else cancel('escape');
      }
    };
    input.onblur = () => { if (dirty) cancel('blur'); };
    // The host's numeric drag adapter explicitly ends a scrub with a synthetic change.
    input.onchange = event => { if (!event.isTrusted) commit('scrub'); };
    show(committed);
    return {element: control, input, show};
  }

  function bindDrawer({root, canvas, drawer, preview, inspector, previewButton, paramsButton,
    defaultPane = 'params', previewContent = preview, onPreviewVisibility, narrowControls}) {
    const {tabs, collapseButton, wideFoldButton, onNarrowPreview} = narrowControls ?? {};
    const markers = [[root,'bai-layout'], [canvas,'bai-canvas'], [drawer,'bai-drawer'],
      [preview,'bai-preview'], [inspector,'bai-inspector']];
    if (narrowControls) {
      markers.push([drawer,'bai-compact-controls'], [tabs,'bai-tabs'],
        [collapseButton,'bai-collapse'], [wideFoldButton,'bai-wide-fold']);
    }
    for (const [node, css] of markers) node?.classList.add(css);
    const abort = new AbortController();
    const options = {signal:abort.signal};
    const narrow = matchMedia('(max-width: 639px)');
    let compact = false;
    let narrowPreview = false;
    let lastFocus;
    let last;

    function collapsed() { return drawer.hidden || compact; }
    function paneButton() {
      return drawer.dataset.baiPane === 'preview' ? previewButton : paramsButton;
    }
    function state() {
      const box = previewContent.getBoundingClientRect();
      const visible = !document.hidden && previewContent.isConnected && !collapsed() &&
        box.width > 0 && box.height > 0 && getComputedStyle(previewContent).visibility === 'visible';
      return {visible, pane:drawer.dataset.baiPane, collapsed:collapsed(), narrow:narrow.matches};
    }
    function refresh(reason = 'host') {
      const isPreview = drawer.dataset.baiPane === 'preview';
      const active = narrow.matches && isPreview && !collapsed();
      if (narrowPreview !== active) {
        narrowPreview = active;
        onNarrowPreview?.(active);
      }
      previewButton.setAttribute('aria-pressed', String(isPreview && !compact));
      paramsButton.setAttribute('aria-pressed', String(!isPreview && !compact));
      const current = state();
      if (!last || Object.keys(current).some(key => current[key] !== last[key])) {
        last = current;
        onPreviewVisibility?.({...current, reason});
      }
      return current;
    }
    function setCompact(next) {
      compact = next;
      drawer.toggleAttribute('data-bai-compact', compact);
    }
    function show(pane) {
      const isPreview = pane === 'preview';
      const outgoing = isPreview ? inspector : preview;
      const focused = outgoing.contains(document.activeElement) || document.activeElement === collapseButton;
      const wasCompact = compact;
      drawer.dataset.baiPane = isPreview ? 'preview' : 'params';
      setCompact(false);
      if (focused && narrow.matches) paneButton().focus({preventScroll:true});
      return refresh(wasCompact ? 'reopen' : 'pane');
    }
    previewButton.addEventListener('click', () => show('preview'), options);
    paramsButton.addEventListener('click', () => show('params'), options);
    collapseButton?.addEventListener('click', () => {
      if (!narrow.matches || collapsed()) return;
      paneButton().focus({preventScroll:true});
      setCompact(true);
      refresh('collapse');
    }, options);
    if (narrowControls) {
      document.addEventListener('focusin', event => { lastFocus = event.target; }, options);
      document.addEventListener('pointerdown', event => { lastFocus = event.target; }, options);
    }
    narrow.addEventListener('change', () => {
      const focus = document.activeElement === document.body ? lastFocus : document.activeElement;
      if (!narrow.matches) {
        setCompact(false);
        if (!drawer.hidden && tabs?.contains(focus)) wideFoldButton?.focus({preventScroll:true});
      } else if (!drawer.hidden && focus && (focus === wideFoldButton ||
        (drawer.dataset.baiPane === 'preview' ? inspector : preview).contains(focus))) {
        paneButton().focus({preventScroll:true});
      }
      refresh('width');
    }, options);
    document.addEventListener('visibilitychange', () => refresh('document'), options);
    const regions = new Set([drawer, preview, previewContent]);
    const resize = new ResizeObserver(() => refresh('size'));
    const visibility = new MutationObserver(() => refresh('host'));
    for (const region of regions) {
      resize.observe(region);
      visibility.observe(region, {attributes:true, attributeFilter:['hidden','class','style','aria-expanded']});
    }
    show(defaultPane);
    return {show, state, refresh, setCollapsed(value) {
      setCompact(false);
      drawer.hidden = !!value;
      return refresh(value ? 'collapse' : 'reopen');
    }, dispose() {
      abort.abort();
      resize.disconnect();
      visibility.disconnect();
      for (const [node, css] of markers) node?.classList.remove(css);
      delete drawer.dataset.baiPane;
      delete drawer.dataset.baiCompact;
    }};
  }

  globalThis.BaeInspectorV1 = Object.freeze({version:'1.1.0', field, number, bindDrawer});
})();
