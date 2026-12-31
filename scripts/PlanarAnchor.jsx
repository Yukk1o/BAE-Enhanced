// Anchor point presets, dragging and numbers that can stay in a layer's own plane.
// Position makes up for every change, so the picture stays where it is.
(function (root) {
  var SECTION = 'BAE Enhanced',
    KEY = 'planarAnchor';
  var PAD = [168, 120],
    EDGE = 26,
    REACH = 9;
  var chinese = /^zh/i.test(app.isoLanguage);

  function say(zh, en) {
    return chinese ? zh : en;
  }

  function property(layer, name) {
    return layer.property('ADBE Transform Group').property(name);
  }

  // ---- anchor point -----------------------------------------------------------

  // Rx · Ry · Rz of angles in degrees, applied to `v`.
  function turn(angles, v) {
    var c = [],
      s = [];
    for (var i = 0; i < 3; i++) {
      c[i] = Math.cos((angles[i] * Math.PI) / 180);
      s[i] = Math.sin((angles[i] * Math.PI) / 180);
    }
    var x = c[2] * v[0] - s[2] * v[1],
      y = s[2] * v[0] + c[2] * v[1];
    var z = c[1] * v[2] - s[1] * x;
    x = c[1] * x + s[1] * v[2];
    return [x, c[0] * y - s[0] * z, s[0] * y + c[0] * z];
  }

  // Layers turn in square pixels, whatever the shape of their own or the comp's.
  function pixelAspect(layer) {
    return (layer.source && layer.source.pixelAspect) || layer.containingComp.pixelAspect;
  }

  // A change of the anchor point as Position sees it, which is in the parent's space already.
  function inParent(layer, delta) {
    var three = layer.threeDLayer,
      scale = property(layer, 'ADBE Scale').value;
    var v = [
      ((delta[0] * scale[0]) / 100) * pixelAspect(layer),
      (delta[1] * scale[1]) / 100,
      three ? (delta[2] * scale[2]) / 100 : 0
    ];
    v = turn(
      [
        three ? property(layer, 'ADBE Rotate X').value : 0,
        three ? property(layer, 'ADBE Rotate Y').value : 0,
        property(layer, 'ADBE Rotate Z').value
      ],
      v
    );
    if (three) v = turn(property(layer, 'ADBE Orientation').value, v);
    v[0] /= layer.parent ? pixelAspect(layer.parent) : layer.containingComp.pixelAspect;
    return v;
  }

  // Position, or the axes it is separated into.
  function positions(layer) {
    var whole = property(layer, 'ADBE Position'),
      axes = [];
    if (!whole.dimensionsSeparated) return [whole];
    for (var i = 0; i < (layer.threeDLayer ? 3 : 2); i++)
      axes.push(property(layer, 'ADBE Position_' + i));
    return axes;
  }

  function add(value, delta) {
    if (typeof value === 'number') return value + delta;
    var sum = [];
    for (var i = 0; i < value.length; i++) sum[i] = value[i] + delta[i];
    return sum;
  }

  // Why the anchor point of `layer` has to stay as it is; '' when it can move.
  function refusal(layer) {
    if (!layer.hasVideo) return say('没有锚点', 'no anchor point');
    if (layer.locked) return say('图层已锁定', 'the layer is locked');
    if (layer.autoOrient !== AutoOrientType.NO_AUTO_ORIENT)
      return say('开启了自动定向', 'auto-orient is on');
    var written = positions(layer).concat(property(layer, 'ADBE Anchor Point'));
    for (var i = 0; i < written.length; i++)
      if (written[i].expressionEnabled)
        return say('锚点或位置带表达式', 'its anchor point or position has an expression');
    return '';
  }

  // Every way to edit goes through here. `to` is in layer space, with null for an axis that stays.
  function moveAnchor(layer, to, keepZ) {
    var time = layer.containingComp.time,
      anchor = property(layer, 'ADBE Anchor Point');
    var from = anchor.value,
      next = [],
      delta = [],
      moved = false;
    for (var i = 0; i < 3; i++) {
      var stays = to[i] === null || (i === 2 && (keepZ || !layer.threeDLayer));
      next[i] = stays ? from[i] : to[i];
      delta[i] = stays ? 0 : to[i] - from[i];
      moved = moved || delta[i] !== 0;
    }
    if (!moved) return;
    var shift = inParent(layer, delta),
      animated = anchor.numKeys > 0,
      place = positions(layer);
    if (animated) anchor.setValueAtTime(time, next);
    else anchor.setValue(next);
    for (var p = 0; p < place.length; p++) {
      var by = place.length > 1 ? shift[p] : shift;
      if (!place[p].numKeys) place[p].setValue(add(place[p].value, by));
      else if (animated) place[p].setValueAtTime(time, add(place[p].value, by));
      // The new anchor point holds at all times, so the whole path goes along with it.
      else
        for (var k = 1; k <= place[p].numKeys; k++)
          place[p].setValueAtKey(k, add(place[p].keyValue(k), by));
    }
  }

  // ---- selection --------------------------------------------------------------

  function selection() {
    var comp = app.project.activeItem;
    return comp instanceof CompItem ? comp.selectedLayers : [];
  }

  function box(layer) {
    return layer.sourceRectAtTime(layer.containingComp.time, false);
  }

  // `target(layer)` is where its anchor point goes, or null when it has no such place.
  function edit(target) {
    var layers = selection(),
      skipped = [];
    app.beginUndoGroup(say('移动锚点', 'Move Anchor Point'));
    try {
      for (var i = 0; i < layers.length; i++) {
        var why = refusal(layers[i]),
          to = why ? null : target(layers[i]);
        if (to) moveAnchor(layers[i], to, planar.value);
        else skipped.push(layers[i].name + say('：', ': ') + (why || say('没有内容', 'empty')));
      }
    } finally {
      app.endUndoGroup();
    }
    note.text = skipped.length ? say('已跳过 ', 'Skipped ') + skipped.join(say('；', '; ')) : '';
    refresh();
  }

  // The place `u`, `v` of a layer's own rectangle, 0 to 1 each. It lies in the plane z = 0.
  function placeAt(u, v, whole) {
    edit(function (layer) {
      var b = box(layer);
      if (!b.width && !b.height) return null;
      var x = b.left + u * b.width,
        y = b.top + v * b.height;
      return whole ? [Math.round(x), Math.round(y), 0] : [x, y, 0];
    });
  }

  // ---- panel ------------------------------------------------------------------

  var panel =
    root instanceof Panel
      ? root
      : new Window('palette', say('平面锚点', 'Planar Anchor'), undefined, { resizeable: true });
  panel.orientation = 'column';
  panel.alignChildren = ['left', 'top'];
  panel.spacing = 8;
  panel.margins = 10;

  // The layer's rectangle seen flat, however it is turned in the comp.
  var pad = panel.add('image', undefined, undefined, { name: 'pad' });
  pad.preferredSize = PAD;
  pad.helpTip = say(
    '点九个点对齐锚点，或拖到图层平面上的任意位置',
    'Click one of the nine points, or drag the anchor point anywhere in the layer’s plane'
  );

  var numbers = panel.add('group');
  numbers.spacing = 4;
  var fields = [];
  for (var axis = 0; axis < 3; axis++) fields.push(field(axis));

  function field(axis) {
    var group = numbers.add('group');
    group.spacing = 2;
    group.add('statictext', undefined, 'XYZ'.charAt(axis));
    var input = group.add('edittext', undefined, '', { name: 'xyz'.charAt(axis) });
    input.preferredSize = [54, 22];
    input.onChanging = function () {
      input.typing = true;
    };
    input.onChange = function () {
      input.typing = false;
      var value = parseFloat(input.text),
        to = [null, null, null];
      if (isNaN(value)) return refresh();
      to[axis] = value;
      edit(function () {
        return to;
      });
    };
    return input;
  }

  // Beside the field: a control that is off shows no tip in BAE.
  var lock = fields[2].parent.add('image', undefined, undefined, { name: 'lock' });
  lock.preferredSize = [14, 22];
  lock.helpTip = say('平面锚点已开启，关闭后可调 Z', 'Planar Anchor is on; turn it off to change Z');
  lock.onDraw = function () {
    var g = this.graphics,
      pen = g.newPen(g.PenType.SOLID_COLOR, [0.72, 0.72, 0.72, 1], 1.5);
    g.newPath();
    g.moveTo(4, 11);
    g.lineTo(4, 7);
    g.lineTo(6, 5);
    g.lineTo(8, 5);
    g.lineTo(10, 7);
    g.lineTo(10, 11);
    g.strokePath(pen);
    g.newPath();
    g.rectPath(2, 10, 10, 7);
    g.fillPath(g.newBrush(g.BrushType.SOLID_COLOR, [0.72, 0.72, 0.72, 1]));
  };

  var planar = panel.add('checkbox', undefined, say('平面锚点', 'Planar Anchor'), {
    name: 'planar',
  });
  planar.value =
    app.settings.haveSetting(SECTION, KEY) && app.settings.getSetting(SECTION, KEY) === '1';
  planar.onClick = function () {
    app.settings.saveSetting(SECTION, KEY, planar.value ? '1' : '0');
    refresh();
  };
  var hint = panel.add(
    'statictext',
    undefined,
    say('不约束查看器里的锚点工具 (Y)', 'The viewer’s Anchor Point tool (Y) is not held'),
    { name: 'hint' }
  );
  var note = panel.add('statictext', undefined, '', { name: 'note', multiline: true });
  note.preferredSize = [220, 48];

  // What the pad shows: the layer's rectangle in it, and the anchor point there.
  var view = null,
    press = null,
    grabbed = false,
    hold = null;

  function refresh() {
    var layers = selection(),
      lead = null;
    for (var i = 0; i < layers.length; i++)
      if (layers[i].hasVideo && (!lead || (layers[i].threeDLayer && !lead.threeDLayer)))
        lead = layers[i];
    var three = !!lead && lead.threeDLayer,
      at = lead && property(lead, 'ADBE Anchor Point').value;
    for (var a = 0; a < 3; a++) {
      if (!fields[a].typing) fields[a].text = lead ? String(Math.round(at[a] * 1000) / 1000) : '';
      fields[a].enabled = !!lead && !(a === 2 && planar.value);
    }
    fields[2].parent.visible = planar.visible = three;
    lock.visible = planar.value;
    hint.visible = three && planar.value;
    view = lead && flat(box(lead), at);
  }

  function flat(b, at) {
    var w = b.width || 1,
      h = b.height || 1;
    var size = Math.min((PAD[0] - 2 * EDGE) / w, (PAD[1] - 2 * EDGE) / h);
    var left = (PAD[0] - w * size) / 2,
      top = (PAD[1] - h * size) / 2;
    return {
      left: left,
      top: top,
      width: w * size,
      height: h * size,
      anchor: [left + (at[0] - b.left) * size, top + (at[1] - b.top) * size],
    };
  }

  function near(a, b) {
    return Math.abs(a[0] - b[0]) <= REACH && Math.abs(a[1] - b[1]) <= REACH;
  }

  function within(p) {
    return [Math.max(0, Math.min(PAD[0], p[0])), Math.max(0, Math.min(PAD[1], p[1]))];
  }

  // The preset the pointer is on, else the place under it; null when it has not moved the anchor.
  function aim(e) {
    var p = within([e.clientX, e.clientY]);
    var still = grabbed && p[0] === press[0] && p[1] === press[1];
    if (grabbed) p = [view.anchor[0] + p[0] - press[0], view.anchor[1] + p[1] - press[1]];
    for (var i = 0; i < 9; i++) {
      var u = (i % 3) / 2,
        v = Math.floor(i / 3) / 2;
      var dot = [view.left + u * view.width, view.top + v * view.height];
      if (near(p, dot)) return { at: dot, u: u, v: v, preset: true };
    }
    if (still) return null;
    return { at: p, u: (p[0] - view.left) / view.width, v: (p[1] - view.top) / view.height };
  }

  pad.addEventListener('mousedown', function (e) {
    refresh();
    press = view && within([e.clientX, e.clientY]);
    grabbed = !!view && near(press, view.anchor);
    hold = view && aim(e);
  });
  pad.addEventListener('mousemove', function (e) {
    if (press) hold = aim(e);
  });
  pad.addEventListener('mouseup', function (e) {
    var to = press && aim(e);
    press = hold = null;
    if (to) placeAt(to.u, to.v, !to.preset);
  });

  pad.onDraw = function () {
    var g = this.graphics;
    function brush(c) {
      return g.newBrush(g.BrushType.SOLID_COLOR, c);
    }
    function area(x, y, w, h) {
      g.newPath();
      g.rectPath(x, y, w, h);
    }
    area(0, 0, PAD[0], PAD[1]);
    g.fillPath(brush([0.11, 0.11, 0.11, 1]));
    if (!view) return;
    area(view.left, view.top, view.width, view.height);
    g.fillPath(brush([0.2, 0.2, 0.2, 1]));
    g.strokePath(g.newPen(g.PenType.SOLID_COLOR, [0.45, 0.45, 0.45, 1], 1));
    for (var i = 0; i < 9; i++) {
      area(
        view.left + ((i % 3) / 2) * view.width - 2.5,
        view.top + (Math.floor(i / 3) / 2) * view.height - 2.5,
        5,
        5
      );
      g.fillPath(brush([0.62, 0.62, 0.62, 1]));
    }
    var p = within(hold ? hold.at : view.anchor),
      pen = g.newPen(g.PenType.SOLID_COLOR, [0.3, 0.68, 1, 1], 2);
    g.newPath();
    g.ellipsePath(p[0] - 5, p[1] - 5, 10, 10);
    g.strokePath(pen);
    g.newPath();
    g.moveTo(p[0] - 9, p[1]);
    g.lineTo(p[0] + 9, p[1]);
    g.strokePath(pen);
    g.newPath();
    g.moveTo(p[0], p[1] - 9);
    g.lineTo(p[0], p[1] + 9);
    g.strokePath(pen);
  };

  // Scripts hear nothing of another selection, so the panel looks when the pointer comes to it.
  panel.addEventListener('mouseover', refresh);
  panel.onResizing = panel.onResize = function () {
    this.layout.resize();
  };
  refresh();
  panel.layout.layout(true);
  if (panel instanceof Window) {
    panel.center();
    panel.show();
  }
})(this);
