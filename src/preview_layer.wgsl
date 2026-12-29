// Coordinates and alpha modes are documented on Preview::for_layer.
struct MonitorImage {
    grid: vec4f,
    region: vec4f,
    alpha: vec4f,
}
@group(0) @binding(1) var monitor_texture: texture_2d<f32>;
@group(0) @binding(2) var<uniform> monitor_image: MonitorImage;

// Pooled textures may be larger than the valid region. Always interpolate
// premultiplied samples in the host's working space, with transparent borders.
fn monitor_load(p: vec2i) -> vec4f {
    let region = monitor_image.region;
    if any(p < vec2i(0)) || any(p >= vec2i(region.zw)) { return vec4f(0.0); }
    let c = textureLoad(monitor_texture, p + vec2i(region.xy), 0);
    switch u32(monitor_image.alpha.x) {
        case 1u: { return vec4f(c.rgb * c.a, c.a); }
        case 2u: { return vec4f(c.rgb, 1.0); }
        default: { return c; }
    }
}

fn graph_input(p: vec2f) -> vec4f {
    let grid = monitor_image.grid;
    let q = (p - grid.xy) * grid.z;
    if any(q <= vec2f(-0.5)) || any(q >= monitor_image.region.zw + 0.5) {
        return vec4f(0.0);
    }
    let i = vec2i(floor(q - 0.5));
    let f = fract(q - 0.5);
    var c = monitor_load(i);
    if any(f != vec2f(0.0)) {
        c = mix(mix(c, monitor_load(i + vec2i(1, 0)), f.x),
                mix(monitor_load(i + vec2i(0, 1)), monitor_load(i + vec2i(1, 1)), f.x),
                f.y);
    }
    if c.a == 0.0 { return vec4f(0.0); }
    let rgb = c.rgb / c.a;
    return vec4f(select(rgb, graph_srgb(rgb), grid.w != 0.0), c.a);
}
