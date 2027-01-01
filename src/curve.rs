//! Fixed closed cubic, sampled in the undeformed metric. Only the static
//! polygon is built here. All animated inputs remain live uniforms.
use std::fmt::Write;

const N: usize = 256;

fn vertex(i: usize) -> [f64; 2] {
    let t = (i % 64) as f64 / 64.;
    let s = 1. - t;
    // The serialized handles round independently to f32 before subdivision.
    // Mirroring a single rounded quadrant can select the wrong chord at 0.5.
    let lo = f64::from(0.22385763_f32);
    let hi = f64::from(0.77614237_f32);
    let [a, b, c, d] = match (i / 64) % 4 {
        0 => [[0.5, 0.], [hi, 0.], [1., lo], [1., 0.5]],
        1 => [[1., 0.5], [1., hi], [hi, 1.], [0.5, 1.]],
        2 => [[0.5, 1.], [lo, 1.], [0., hi], [0., 0.5]],
        _ => [[0., 0.5], [0., lo], [lo, 0.], [0.5, 0.]],
    };
    std::array::from_fn(|j| {
        s * s * s * a[j] + 3. * s * s * t * b[j] + 3. * s * t * t * c[j] + t * t * t * d[j]
    })
}

// Match the original path atlas's 24-bit encoding and shader decoding.
fn axis(value: f64) -> f32 {
    ((value + 16.) * 524287.).round() as f32 / 524287. - 16.
}

pub(crate) fn emit(body: &mut String) {
    let mut arc = [0.; N + 1];
    let mut points = String::new();
    for i in 0..=N {
        let [x, y] = vertex(i);
        let [px, py] = vertex(i + N - 1);
        let [nx, ny] = vertex(i + 1);
        if i > 0 {
            arc[i] = arc[i - 1] + ((x - px) * 970.).hypot((y - py) * 420.);
        }
        let length = (nx - px).hypot(ny - py);
        let x = (axis(x) * 2. - 1.) * 485.;
        let y = (axis(y) * 2. - 1.) * 210.;
        let dx = axis((nx - px) / length) * 485.;
        let dy = axis((ny - py) / length) * 210.;
        let len = dx.hypot(dy);
        writeln!(points, "vec4f({x:?},{y:?},{:?},{:?}),", -dy / len, dx / len).unwrap();
    }
    body.push_str("\nconst curve_arc = array<f32,257>(");
    for d in arc {
        write!(body, "{:?},", axis(d / arc[N])).unwrap();
    }
    body.push_str(");\nconst curve_points = array<vec4f,257>(\n");
    body.push_str(&points);
    body.push_str(");\n");
    body.push_str(include_str!("curve.wgsl"));
}
