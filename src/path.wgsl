
struct PathLayout {
    count: u32,
    phase: f32,
    radius_scale: f32,
}
fn path_layout(copies:f32, offset:f32, speed:f32, radius_scale:f32) -> PathLayout {
    return PathLayout(u32(clamp(floor(copies+0.5),1.0,28.0)),
                      fract(offset+fract(u.time*speed)),max(0.0,radius_scale));
}
fn path_item(route:PathLayout, id:u32) -> GraphObject {
    let q = 4.0*fract(f32(id)/f32(route.count)+route.phase);
    let quadrant = min(3u,u32(q));
    let odd = (quadrant & 1u) != 0u;
    let f = select(fract(q),1.0-fract(q),odd)*64.0;
    let i = min(u32(f),63u);
    let theta = mix(path_arc[i],path_arc[i+1u],f-f32(i));
    let unit = vec2f(sin(theta),cos(theta));
    let side = select(1.0,-1.0,quadrant>=2u);
    let vertical = select(-1.0,1.0,odd)*side;
    let radii = vec2f(485.0,210.0);
    let delta = radii*unit*vec2f(side,vertical);
    let tangent = radii*unit.yx*vec2f(-vertical,side);
    let full_size = object_size()/u.scale;
    // Normalize once, after adding the offset in logical pixels. Adding a
    // normalized offset to 0.5 can round differently on the first DX12 pass.
    let center = (0.5*full_size+delta*route.radius_scale)/full_size;
    return GraphObject(id,center,
                       vec2f(30.0,12.0),vec4f(0.13,0.72,0.94,1.0),atan2(tangent.y,tangent.x));
}
// Local half extents are in logical pixels. The prototype points along positive X.
fn path_ink(item:GraphObject, pos:vec2f) -> vec4f {
    let d = (pos-item.center*object_size())/u.scale;
    let axis = vec2f(cos(item.angle),sin(item.angle));
    let x = dot(d,axis);
    let y = abs(dot(d,vec2f(-axis.y,axis.x)));
    let edges = item.extent+vec2f(x,-y);
    let nose = (item.extent.x-x-2.0*y)*0.4472135955;
    // The monitor exposes a vector scale, the desktop effect a scalar.
    let pixel_scale = object_size().x/max(1.0,u.values[5].x);
    let coverage = saturate(0.5+min(min(edges.x,edges.y),nose)*pixel_scale);
    let alpha = select(0.0,coverage*item.ink.a,item.extent.x>0.0);
    return vec4f(item.ink.rgb*alpha,alpha);
}
