fn pulse(c: vec4f, px: BaePixel) -> vec4f {
    let phase = frame.time * (1.57079633 * params.speed);
    let col = mix(params.cold, params.warm, abs(sin(phase)));
    if ((frame.flags & BAE_FRAME_LINEAR) != 0u) {
        return bae_premultiply(vec4f(bae_srgb_to_linear(col.r), bae_srgb_to_linear(col.g), bae_srgb_to_linear(col.b), col.a));
    }
    return bae_premultiply(col);
}
