// A reproducible input for graphs edited outside the layer render stack.
fn graph_input(p: vec2f) -> vec4f {
    if any(p < vec2f(0.0)) || any(p >= u.layer.zw) { return vec4f(0.0); }
    let ring = length(p / u.scale - vec2f(420.0, 250.0));
    let rgb = mix(vec3f(0.07, 0.04, 0.26), vec3f(0.14, 0.95, 0.94),
                  0.5 + 0.5 * cos(ring * 0.055));
    return vec4f(rgb, 1.0);
}
