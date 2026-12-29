// MIT License
//
// Copyright (c) 2026 Motion Studio contributors
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

fn graph_srgb(c: vec3f) -> vec3f {
    let v = abs(c);
    return sign(c) * select(1.055 * pow(v, vec3f(1.0/2.4)) - 0.055,
                            v * 12.92, v <= vec3f(0.0031308));
}

fn graph_linear(c: vec3f) -> vec3f {
    let v = abs(c);
    return sign(c) * select(pow((v + 0.055) / 1.055, vec3f(2.4)),
                            v / 12.92, v <= vec3f(0.04045));
}

fn graph_input(pixel: vec4f) -> vec4f {
    let c = bae_unpremultiply(pixel);
    return select(c, vec4f(graph_srgb(c.rgb), c.a), (frame.flags & BAE_FRAME_LINEAR) != 0u);
}

fn graph_output(c: vec4f) -> vec4f {
    let rgb = select(c.rgb, graph_linear(c.rgb), (frame.flags & BAE_FRAME_LINEAR) != 0u);
    return bae_premultiply(vec4f(rgb, c.a));
}

fn graph_mapping(uv: vec2f, shift: vec2f, degrees_in: f32, scale: vec2f, pivot: vec2f) -> vec2f {
    let v = (uv - pivot) * scale;
    let angle = radians(degrees_in);
    let axis = vec2f(cos(angle), sin(angle));
    return clamp(v.x * axis + v.y * vec2f(-axis.y, axis.x) + pivot + shift,
                 vec2f(-1e12), vec2f(1e12));
}

fn graph_factor(uv: vec2f, start: vec2f, end: vec2f, falloff: f32, mode: u32) -> f32 {
    let axis = end - start;
    let span = dot(axis, axis);
    if span <= 1.0e-12 { return 0.0; }
    let delta = uv - start;
    var t = dot(delta, axis) / span;
    if mode == 1u {
        t = length(delta) / sqrt(span);
    } else if mode == 2u {
        if dot(delta, delta) <= 1.0e-12 { return 0.0; }
        let angle = atan2(axis.x * delta.y - axis.y * delta.x, dot(axis, delta));
        t = fract(angle / 6.283185307179586 + 1.0);
    }
    return pow(saturate(t), clamp(falloff, 0.001, 1000.0));
}
