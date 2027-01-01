
// FieldSchool lane zero. Use the logical slot, independent of path travel and list length.
fn slot_choice(slot:u32, seed:f32) -> f32 {
    var v = slot ^ (bitcast<u32>(i32(floor(clamp(seed,-65535.0,65535.0)))) * 0x9e3779b9u);
    v = (v ^ (v >> 16u)) * 0x7feb352du;
    v = (v ^ (v >> 15u)) * 0x846ca68bu;
    let r = f32((v ^ (v >> 16u)) >> 8u) / 16777216.0;
    return select(select(2.0,1.0,r<0.81),0.0,r<0.62);
}
fn shape_index(index:f32, count:u32) -> u32 {
    let r = floor(index) % f32(count);
    return min(count-1u,u32(select(r,r+f32(count),r<0.0)));
}
fn shape_ink(item:GraphObject, pos:vec2f, kind:u32) -> vec4f {
    if kind == 0u { return path_ink(item,pos); }
    let d = (pos-item.center*object_size())/u.scale;
    let axis = vec2f(cos(item.angle),sin(item.angle));
    let q = abs(vec2f(dot(d,axis),dot(d,vec2f(-axis.y,axis.x))));
    let radius = item.extent.y;
    let circle = radius-length(q);
    let diamond = (2.0*radius-q.x-2.0*q.y)*0.4472135955;
    let distance_in = select(circle,diamond,kind==2u);
    let pixel_scale = object_size().x/max(1.0,u.values[5].x);
    let alpha = select(0.0,saturate(0.5+distance_in*pixel_scale)*item.ink.a,radius>0.0);
    return vec4f(item.ink.rgb*alpha,alpha);
}
fn shape_preview(kind:u32, uv:vec2f) -> vec4f {
    let size = object_size();
    let k = min(size.x/16.0,size.y)/(72.0*(size.x/max(1.0,u.values[5].x)));
    let object = GraphObject(0u,vec2f((floor(uv.x*16.0)+0.5)/16.0,0.5),
                             vec2f(30.0,12.0)*k,vec4f(0.13,0.72,0.94,1.0),0.0);
    let ink = shape_ink(object,uv*size,kind);
    return vec4f(ink.rgb/max(ink.a,1e-8),ink.a);
}
