
// Color ports carry straight sRGB. Only the weighted sum is premultiplied.
fn graph_layer_over(fg: vec4f, bg: vec4f) -> vec4f {
    let af = saturate(fg.a);
    let ab = saturate(bg.a);
    if (af == 0.0) {
        if (ab == 0.0) { return vec4f(0.0); }
        return vec4f(bg.rgb, ab);
    }
    if (af == 1.0 || ab == 0.0) { return vec4f(fg.rgb, af); }

    let back_weight = ab * (1.0 - af);
    let alpha = af + back_weight;
    let premul = graph_linear(fg.rgb) * af + graph_linear(bg.rgb) * back_weight;
    return vec4f(graph_srgb(premul / alpha), alpha);
}

