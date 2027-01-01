struct CurveLayout {
    count: u32,
    offset: f32,
    travel: f32,
    stagger: f32,
    radius_scale: f32,
    height: f32,
}
fn curve_layout(copies:f32, offset:f32, speed:f32, scale:f32, height:f32, frames:f32) -> CurveLayout {
    return CurveLayout(u32(clamp(floor(copies+0.5),1.0,28.0)),offset,fract(u.time*speed),
                       frames*speed/max(u.fps,0.0001),max(scale,0.0),height);
}
fn curve_vertex(i:u32, route:CurveLayout) -> vec2f {
    let point = curve_points[i];
    let wave = sin(6.28318530718*(4.0*curve_arc[i]+route.travel));
    return (point.xy+point.zw*(route.height*wave))*route.radius_scale;
}
fn curve_item(route:CurveLayout, id:u32) -> GraphObject {
    let t = fract(f32(id)/f32(route.count)+route.offset+route.travel-f32(id)*route.stagger);
    var lo = 0u;
    var hi = 256u;
    for (var i=0u; i<8u; i++) {
        let mid = (lo+hi)/2u;
        if (curve_arc[mid]<=t) { lo=mid; } else { hi=mid; }
    }
    let a = curve_vertex(lo,route);
    let b = curve_vertex(hi,route);
    let ratio = saturate((t-curve_arc[lo])/max(1e-8,curve_arc[hi]-curve_arc[lo]));
    let center = vec2f(0.5)+mix(a,b,ratio)/(object_size()/u.scale);
    let chord = select(vec2f(1.0,0.0),b-a,length(b-a)>1e-7);
    return GraphObject(id,center,vec2f(30.0,12.0),vec4f(0.13,0.72,0.94,1.0),atan2(chord.y,chord.x));
}
