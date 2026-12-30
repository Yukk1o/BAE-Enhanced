// Keep layout in graph space so zoom does not change the saved positions.
export function columns(boxes, connections, alignSources = false) {
  const incoming = new Map([...boxes.keys()].map((id) => [id, []]));
  for (const { from, to } of connections) {
    if (incoming.has(from.node)) incoming.get(to.node)?.push(from.node);
  }
  const depths = new Map(),
    groups = [];
  function level(id) {
    if (!depths.has(id)) depths.set(id, 1 + Math.max(-1, ...incoming.get(id).map(level)));
    return depths.get(id);
  }
  // Put independent instance providers beside their first consumer.
  // Numbered depths remain unchanged for the original image graph.
  if (alignSources) {
    for (const id of boxes.keys()) level(id);
    for (const [id, inputs] of incoming) {
      if (inputs.length) continue;
      const destinations = connections.filter((e) => e.from.node === id && boxes.has(e.to.node));
      if (destinations.length)
        depths.set(id, Math.min(...destinations.map((e) => depths.get(e.to.node))) - 1);
    }
  }
  for (const [id, box] of boxes) (groups[level(id)] ??= []).push([id, box]);
  const positions = [];
  let x = 0;
  for (const col of groups) {
    col.sort((a, b) => a[1].offsetTop - b[1].offsetTop);
    let y = -Math.round((col.reduce((h, [, n]) => h + n.offsetHeight + 40, 0) - 40) / 2);
    for (const [id, n] of col) {
      positions.push([id, [x, y]]);
      y += n.offsetHeight + 40;
    }
    x += Math.max(...col.map(([, box]) => box.offsetWidth)) + 90;
  }
  return positions;
}

export function gestures({
  root,
  boxes,
  scope,
  select,
  highlight,
  clear,
  move,
  pan,
  zoom,
  magnify,
  wires,
  multi,
  marquee,
}) {
  let drag, pinch;
  function fingers([a, b]) {
    const r = root.getBoundingClientRect();
    return {
      x: (a.clientX + b.clientX) / 2 - r.left,
      y: (a.clientY + b.clientY) / 2 - r.top,
      distance: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
    };
  }
  // Cancel a one-finger drag when a second finger turns it into a pinch.
  root.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 2 || !Array.from(e.touches).every((t) => root.contains(t.target)))
        return;
      e.preventDefault();
      cancel();
      clear();
      pinch = fingers(e.touches);
    },
    { passive: false },
  );
  root.addEventListener(
    'touchmove',
    (e) => {
      if (
        !pinch ||
        e.touches.length !== 2 ||
        !Array.from(e.touches).every((t) => root.contains(t.target))
      )
        return;
      e.preventDefault();
      const next = fingers(e.touches);
      magnify((zoom() * next.distance) / pinch.distance, pinch.x, pinch.y);
      const [x, y] = pan();
      pan(x + next.x - pinch.x, y + next.y - pinch.y);
      pinch = next;
    },
    { passive: false },
  );
  root.ontouchend = root.ontouchcancel = () => {
    pinch = undefined;
  };
  multi.onclick = () =>
    multi.setAttribute('aria-pressed', String(multi.getAttribute('aria-pressed') !== 'true'));
  root.onpointerdown = (e) => {
    if (!e.isPrimary || drag || e.target.closest('button, input, select') || e.button === 2) return;
    const box = e.button === 0 ? e.target.closest('.node') : null;
    clear();
    const extend = e.shiftKey || e.ctrlKey || e.metaKey;
    const selecting = multi.getAttribute('aria-pressed') === 'true';
    const start = scope.ids;
    if (box) {
      const id = box.dataset.id;
      if (extend || selecting) {
        const included = start.includes(id);
        select(included ? start.filter((k) => k !== id) : [...start, id]);
        if (included) return;
      } else if (!start.includes(id)) select([id]);
    }
    root.setPointerCapture(e.pointerId);
    const ids = scope.ids;
    drag = {
      pointer: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      rect: root.getBoundingClientRect(),
      id: box?.dataset.id,
      origin: pan(),
      initial: extend ? start : [],
      lasso: !box && e.button === 0 && (extend || selecting),
      clear: !box && e.button === 0 && !extend,
      group: box
        ? ids.map((id) => {
            const node = boxes.get(id);
            return { id, node, x: node.offsetLeft, y: node.offsetTop };
          })
        : [],
    };
  };
  root.onpointermove = (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    if (drag.lasso) {
      const l = Math.min(drag.x, e.clientX),
        t = Math.min(drag.y, e.clientY);
      const r = l + Math.abs(dx),
        b = t + Math.abs(dy);
      marquee.hidden = false;
      Object.assign(marquee.style, {
        left: l - drag.rect.left + 'px',
        top: t - drag.rect.top + 'px',
        width: r - l + 'px',
        height: b - t + 'px',
      });
      const chosen = new Set(drag.initial);
      for (const [id, node] of boxes) {
        const n = node.getBoundingClientRect();
        if (n.right >= l && n.left <= r && n.bottom >= t && n.top <= b) chosen.add(id);
      }
      drag.chosen = [...chosen];
      highlight(drag.chosen);
    } else if (drag.group.length) {
      drag.positions = drag.group.map((item) => {
        const pos = [Math.round(item.x + dx / zoom()), Math.round(item.y + dy / zoom())];
        item.node.style.left = pos[0] + 'px';
        item.node.style.top = pos[1] + 'px';
        return [item.id, pos];
      });
      wires();
    } else pan(drag.origin[0] + dx, drag.origin[1] + dy);
  };
  function cancel() {
    if (!drag) return;
    for (const item of drag.group) {
      item.node.style.left = item.x + 'px';
      item.node.style.top = item.y + 'px';
    }
    drag = undefined;
    marquee.hidden = true;
    highlight();
    wires();
  }
  root.onpointerup = (e) => {
    if (drag?.pointer !== e.pointerId) return;
    const last = drag;
    drag = undefined;
    marquee.hidden = true;
    if (last.chosen) select(last.chosen);
    else if (last.positions) move(last.positions);
    else if (!last.moved && last.clear) select([]);
    else if (
      !last.moved &&
      last.id &&
      last.group.length > 1 &&
      !e.shiftKey &&
      !e.metaKey &&
      !e.ctrlKey &&
      multi.getAttribute('aria-pressed') !== 'true'
    )
      select([last.id]);
  };
  root.onpointercancel = root.onlostpointercapture = (e) => {
    if (drag?.pointer === e.pointerId) cancel();
  };
  cancel.active = () => !!(drag || pinch);
  return cancel;
}
