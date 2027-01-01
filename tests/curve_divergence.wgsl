
// Diagnostic overlay. Two rows encode the binary32 values as black/white bits.
// The two actual pixel positions are outside the overlay and are checked too.
fn evaluate(p:vec2f)->vec4f {
    if p.y>=2.0 || p.x>=1024.0 { return curve_actual(p); }
    let q = select(vec2f(1071.5,215.5),vec2f(1093.5,256.5),p.y>=1.0);
    let c = curve_actual(q);
    let route = curve_layout(u.values[6].x,u.values[7].x,u.values[8].x,u.values[9].x,u.values[10].x,u.values[11].x);
    let id = 5u;
    var item = curve_item(route,id);
    let samples = object_sample(item.center,id);
    let chord = item.angle;
    item.extent *= mix(1.0,max(0.0,samples.k29),samples.s29);
    item = object_tint(item,samples.s30,samples.k30);
    item = object_rotate(item,samples.s31,samples.k31);
    item = object_opacity(item,samples.s32,samples.k32);
    let s = fract(f32(id)/f32(route.count)+route.offset+route.travel-f32(id)*route.stagger);
    let phase = fract((u.time-f32(id)*u.values[20].x)*u.values[19].x+u.values[21].x/360.0);
    let group = u32(p.x)/128u;
    var data = c;
    switch group {
        case 1u: { data=fx_stored(c,max(u.store,1u)); }
        case 2u: { data=vec4f(item.center*object_size(),chord,item.angle); }
        case 3u: { data=vec4f(route.travel,route.stagger,s,phase); }
        case 4u: { data=vec4f(samples.s29,samples.s30,samples.s31,samples.s32); }
        case 5u: { data=vec4f(item.extent,item.ink.a,path_ink(item,q).a); }
        case 6u: { data=path_ink(item,q); }
        case 7u: { data=vec4f(u.time,u.fps,u.scale,17.0); }
        default: {}
    }
    let word=bitcast<u32>(data[(u32(p.x)/32u)%4u]);
    return vec4f(vec3f(f32((word>>(u32(p.x)%32u))&1u)),1.0);
}
