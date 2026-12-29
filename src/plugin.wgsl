fn graph_input(pixel: vec4f) -> vec4f {
    let c = bae_unpremultiply(pixel);
    return select(c, vec4f(graph_srgb(c.rgb), c.a), (frame.flags & BAE_FRAME_LINEAR) != 0u);
}

fn graph_output(c: vec4f) -> vec4f {
    let rgb = select(c.rgb, graph_linear(c.rgb), (frame.flags & BAE_FRAME_LINEAR) != 0u);
    return bae_premultiply(vec4f(rgb, c.a));
}
