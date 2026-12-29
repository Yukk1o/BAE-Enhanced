//! Uniform contract shared by the desktop effect, node monitor and WebGPU.
//! Columns 0..2 of the world transform are normalized for direction outputs.
//! Rows of its actual inverse remain unnormalized to preserve parent scale.
use crate::Type::{self, *};

/// The seven free vec4s after the six header and 220 constant slots.
pub const SLOT: usize = 6 + 220;
pub const ROWS: usize = 7;
pub type Values = [[f32; 4]; ROWS];

pub(crate) const OUTPUTS: &[(&str, Type)] = &[
    ("position", Vec3),
    ("forward", Vec3),
    ("right", Vec3),
    ("up", Vec3),
    ("zoom", Float),
    ("focal_mm", Float),
    ("resolution", Vec2),
    ("active", Float),
    ("view", Mat4),
    ("projection", Mat4),
    ("view_projection", Mat4),
];

/// BAE's square-pixel, horizontal 36 mm film, 50 mm default lens. Used when
/// editing without a host composition. A bound monitor supplies the real view.
pub fn default_values([width, height]: [u32; 2]) -> Values {
    let w = width.max(1) as f32;
    let h = height.max(1) as f32;
    let zoom = w * 50. / 36.;
    [
        [1., 0., 0., w / 2.],
        [0., 1., 0., h / 2.],
        [0., 0., 1., -zoom],
        [1., 0., 0., -w / 2.],
        [0., 1., 0., -h / 2.],
        [0., 0., 1., zoom],
        [w, h, zoom, 0.],
    ]
}
