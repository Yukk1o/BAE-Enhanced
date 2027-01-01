
// An indexed regular grid permits direct lookup. Each instance is confined
// to its cell, so no neighbouring object can cover the current pixel.
struct GraphObject {
    index: u32,
    center: vec2f,
    extent: vec2f,
    ink: vec4f,
    angle: f32,
}
// Texture allocation rounds up. The last partial texel must not stretch the grid.
fn object_size() -> vec2f {
    let full = u.values[5].xy;
    let fallback = max(vec2f(u.layer.zw-u.layer.xy),vec2f(1.0));
    return select(fallback,full*u.scale,all(full > vec2f(0.0)));
}
fn object_grid(pos:vec2f) -> GraphObject {
    let count = vec2f(10.0,5.0);
    let cell = clamp(floor(pos*count/object_size()), vec2f(0.0), count-1.0);
    let index = u32(cell.y)*10u + u32(cell.x);
    let origin = vec2f(f32(index%10u), f32(index/10u));
    return GraphObject(index, (origin+0.5)/count, vec2f(0.28125,1.0/12.0)/count,
                       vec4f(0.15,0.78,0.94,1.0),0.0);
}
fn object_scale(item:GraphObject, weight:f32, factor:f32) -> GraphObject {
    var result = item;
    result.extent = min(vec2f(0.05,0.1), item.extent*mix(1.0,max(factor,0.0),weight));
    return result;
}
fn object_tint(item:GraphObject, weight:f32, tint:vec4f) -> GraphObject {
    var result = item;
    result.ink = vec4f(mix(item.ink.rgb,tint.rgb,weight*saturate(tint.a)),item.ink.a);
    return result;
}
fn object_rotate(item:GraphObject, weight:f32, angle_deg:f32) -> GraphObject {
    var result = item;
    result.angle += radians(angle_deg * weight);
    return result;
}
fn object_opacity(item:GraphObject, weight:f32, opacity:f32) -> GraphObject {
    var result = item;
    result.ink.a *= mix(1.0, saturate(opacity), weight);
    return result;
}
fn object_draw(item:GraphObject, pos:vec2f) -> vec4f {
    if any(item.extent <= vec2f(0.0)) { return vec4f(0.0); }
    let size = object_size();
    let uv = pos/size;
    var distance_px = (item.extent-abs(uv-item.center))*size;
    if item.angle != 0.0 {
        // Screen Y points down. Invert the clockwise rotation in pixel space.
        let axis = vec2f(cos(item.angle),sin(item.angle));
        let delta = (uv-item.center)*size;
        let local = vec2f(dot(delta,axis),dot(delta,vec2f(-axis.y,axis.x)));
        let half_size = item.extent*size;
        // Fit once in logical pixels. Only the coverage filter follows the preview grid.
        let limits = size*vec2f(0.05,0.1) - 0.5*(abs(axis.x)+abs(axis.y))*u.scale;
        let bounds = abs(axis.x)*half_size + abs(axis.y)*half_size.yx;
        let ratios = limits/max(bounds,vec2f(0.00001));
        let fit = min(1.0,min(ratios.x,ratios.y));
        if fit <= 0.0 { return vec4f(0.0); }
        distance_px = half_size*fit-abs(local);
    }
    let cover = saturate(distance_px+0.5);
    return vec4f(item.ink.rgb,item.ink.a*cover.x*cover.y);
}
