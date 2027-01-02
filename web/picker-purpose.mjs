// Match the desktop purpose order and allow a single entry in several views.
// Only menu rows supplied by the current editor are counted or displayed.
export const purposes = {
  all: ['全部节点', 'All nodes'],
  general: ['通用节点', 'General nodes'],
  math: ['数学运算', 'Math operations'],
  time: ['行为与时间', 'Behavior & time'],
  layers: ['图层与合成', 'Layers & comp'],
  image: ['图像与材质', 'Image & material'],
  procedural: ['程序化', 'Procedural'],
  fields: ['场', 'Fields'],
  instances: ['实例', 'Instances'],
  camera: ['摄影机与空间', 'Camera & space'],
};

export function nodePurposes(kind, presetGroup, conversion) {
  if (conversion) return ['general'];
  if (kind === 'math') return ['math'];
  if (presetGroup === 'procedural') return ['procedural', 'image'];
  if (presetGroup === 'field') return ['fields', 'image'];
  switch (kind) {
    case 'time': case 'frame_index': return ['time'];
    case 'particle_emit': return ['instances', 'time'];
    case 'resolution': case 'camera': return ['layers', 'camera'];
    case 'image': return ['layers', 'image'];
    case 'uv': case 'position': case 'uv_mapping': return ['image', 'camera'];
    case 'project_point': return ['camera', 'general'];
    case 'split_color': case 'combine_color': case 'color':
    case 'apply_mask': case 'layer_over': case 'neighborhood_glow': return ['general', 'image'];
    case 'sample_image': case 'color_math': case 'gradient': case 'wgsl': return ['image'];
    default:
      return /^(instance_|shape_)|^(slot_choice|shaped_curve|as_field)$/.test(kind)
        ? ['instances', 'image'] : ['general'];
  }
}

export function purposeLabel(id, en) {
  return purposes[id][Number(en)];
}

export function paletteBounds(anchor, board, toolbar, footer, viewport) {
  const margin = 4;
  const left = Math.max(margin, board.left + margin);
  const right = Math.min(viewport.width - margin, board.right - margin);
  const top = Math.max(margin, toolbar.bottom + margin);
  const bottom = Math.min(viewport.height - margin, footer.top - margin);
  const available = bottom - top;
  if (available < 30 || right - left < 96) return;
  const wide = !viewport.coarse && right - left >= 460 && available >= 302;
  const width = Math.min(right - left, wide ? 438 : 340);
  const height = Math.min(available, 358);
  const below = Math.max(top, anchor.bottom + 3);
  const above = Math.min(bottom, (anchor.top ?? anchor.bottom) - 3);
  const near = below + height <= bottom ? below : above - height;
  return {
    left: Math.max(left, Math.min(anchor.left, right - width)),
    top: Math.max(top, Math.min(near, bottom - height)),
    width, height, wide,
    compact: available < 118,
  };
}
