
// L1 owns the two real halo rows. Outside a full frame, use the selected
// canvas boundary before evaluating any animated source or mask.
fn evaluate(pixel: vec2f) -> vec4f {
    let p = clamp(pixel, vec2f(u.layer.xy) + 0.5, vec2f(u.layer.zw) - 0.5);
    if (u.index == 0u && any(p != pixel)) { return vec4f(0.0); }

