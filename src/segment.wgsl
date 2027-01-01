// Layer pixels, before render scale. Offset is a fraction of the oriented span.
struct SegmentLayout {
    first: vec2f,
    last: vec2f,
    count: u32,
    offset: f32,
    direction: f32,
}
fn segment_sample(route:SegmentLayout, id:u32, fraction:f32) -> GraphObject {
    let reverse_order = route.direction < 0.0;
    let a = select(route.first,route.last,reverse_order);
    let b = select(route.last,route.first,reverse_order);
    let axis = select(b-a,vec2f(1.0,0.0),all(a==b));
    let t = saturate(fraction+route.offset);
    let center = mix(a,b,t)/(object_size()/u.scale);
    return GraphObject(id,center,vec2f(30.0,12.0),vec4f(0.13,0.72,0.94,1.0),atan2(axis.y,axis.x));
}
fn segment_item(route:SegmentLayout, id:u32) -> GraphObject {
    var fraction = 0.5;
    if route.count > 1u { fraction = f32(id)/f32(route.count-1u); }
    return segment_sample(route,id,fraction);
}

// Freeze the two endpoints at the pulse, never at the requested draw time.
struct SegmentBirth {
    frame: u32,
    ordinal: u32,
    pid: u32,
    slot: u32,
    generation: u32,
    route: SegmentLayout,
}
fn segment_birth_item(b:SegmentBirth) -> GraphObject {
    let fraction = (f32(b.ordinal)+0.5)/f32(b.route.count);
    return segment_sample(b.route,b.ordinal,fraction);
}
