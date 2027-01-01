
// Keep the eight gradient directions and lattice numbering of FieldSchool.
fn noise_slope(p:vec2i, seed:u32, d:vec2f) -> f32 {
    let cell = bitcast<vec2u>(p);
    let n = (cell.x ^ seed)*1000003u + (cell.y+65537u)*1000033u;
    let a = (n ^ (n >> 16u))*1000037u;
    let b = (a ^ (a >> 13u))*1000039u;
    let direction = (b ^ (b >> 16u)) & 7u;
    let axis = select(d.x,d.y,(direction & 2u) != 0u);
    let diagonal = select(d.x+d.y,d.y-d.x,(direction & 2u) != 0u);
    let slope = select(axis,diagonal*0.70710678118,(direction & 1u) != 0u);
    return select(slope,-slope,direction>=4u);
}
fn noise_position(uv:vec2f, size:vec2f, scale:f32) -> vec2f {
    // A single pixel frequency avoids different first-dispatch rounding on DX12.
    // Keep the original order for graphs without path instances.
    if CURVE_PIXEL_FREQUENCY {
        return (uv*size)*(scale/max(1.0,size.y));
    }
    return uv*size/max(1.0,size.y)*scale;
}
fn object_noise(uv:vec2f, scale:f32, seed:f32, speed:f32) -> f32 {
    let coord = noise_position(uv,u.values[5].xy,scale)+vec2f(u.time*speed,0.0);
    let p = clamp(coord,vec2f(-1e6),vec2f(1e6));
    let a = vec2i(floor(p));
    let d = fract(p);
    let w = d*d*d*(d*(d*6.0-15.0)+10.0);
    let s = bitcast<u32>(i32(clamp(seed,-65535.0,65535.0)));
    let lo = mix(noise_slope(a,s,d),noise_slope(a+vec2i(1,0),s,d-vec2f(1,0)),w.x);
    let hi = mix(noise_slope(a+vec2i(0,1),s,d-vec2f(0,1)),noise_slope(a+vec2i(1,1),s,d-vec2f(1)),w.x);
    return saturate(0.5+0.5*mix(lo,hi,w.y));
}
fn object_wave(id:u32, frequency:f32, delay:f32, phase:f32) -> f32 {
    let cycles = fract((u.time-f32(id)*delay)*frequency+phase/360.0);
    return 0.5+0.5*sin(6.28318530718*cycles);
}
