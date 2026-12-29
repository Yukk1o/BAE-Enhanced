// Shared by the native monitor and WebGPU. Coordinates use the render grid.
// Position and Resolution always describe the full reference image.
struct MonitorUniforms {
    layer: vec4f,
    scale: vec2f,
    time: f32,
    fps: f32,
    values: array<vec4f, 226>,
}
@group(0) @binding(0) var<uniform> u: MonitorUniforms;

fn graph_factor(uv: vec2f) -> f32 {
    return graph_gradient_factor(uv, u.values[1].xy, u.values[1].zw,
                                 u.values[4].x, u32(u.values[0].x));
}

// A reproducible input for graphs edited outside the layer render stack.
fn graph_input(p: vec2f) -> vec4f {
    if any(p < vec2f(0.0)) || any(p >= u.layer.zw) { return vec4f(0.0); }
    let ring = length(p / u.scale - vec2f(420.0, 250.0));
    let rgb = mix(vec3f(0.07, 0.04, 0.26), vec3f(0.14, 0.95, 0.94),
                  0.5 + 0.5 * cos(ring * 0.055));
    return vec4f(rgb, 1.0);
}

fn graph_output(c: vec4f) -> vec4f {
    let alpha = saturate(c.a);
    return vec4f(saturate(c.rgb) * alpha, alpha);
}

@vertex fn drawn_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let corners = array<vec2f, 3>(vec2f(-1, -1), vec2f(3, -1), vec2f(-1, 3));
    return vec4f(corners[i], 0, 1);
}
@fragment fn drawn_fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {
    return evaluate(pos.xy);
}
