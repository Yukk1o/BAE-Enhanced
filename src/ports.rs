//! Port signatures and numeric operations adapted from Kilonova motion-graph/compiler.rs.
//! The editor and the executable graph use these same signatures, including port order.
use super::Mode;
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Type {
    Float,
    Vec2,
    Vec3,
    Mat4,
    Color,
    Image,
    Field,
    Instances,
    Shape,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum MathOp {
    Add,
    Subtract,
    Multiply,
    Divide,
    Min,
    Max,
    Abs,
    Sin,
    Cos,
    Sqrt,
    Floor,
    Fract,
    Clamp,
    Lerp,
    Smoothstep,
    Dot,
    Length,
    Normalize,
    Modulo,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ColorOp {
    Invert,
    Mix,
    Multiply,
    Screen,
    SrgbEncode,
    SrgbDecode,
}

#[derive(Clone, Debug, PartialEq, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    Wgsl {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        expression: Option<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        inputs: Vec<crate::WgslInput>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        outputs: Vec<crate::WgslOutput>,
        #[serde(default)]
        input: bool,
    },
    Uv {},
    UvMapping {},
    Time {},
    FrameIndex {},
    Position {},
    Resolution {},
    Camera {},
    ProjectPoint {},
    AsField {},
    InstanceGrid {},
    InstancePath {},
    InstanceCurve {},
    InstanceSegment {},
    ParticleEmit {},
    ShapedCurve {},
    ShapeArrow {},
    ShapeDot {},
    ShapeDiamond {},
    ShapeList {
        count: u8,
    },
    SlotChoice {},
    InstanceNoise {},
    InstanceWave {},
    InstanceScale {},
    InstanceTint {},
    InstanceRotate {},
    InstanceOpacity {},
    InstanceRender {},
    ApplyMask {},
    LayerOver {},
    NeighborhoodGlow {},
    Float {
        value: f32,
    },
    Vec2 {
        value: [f32; 2],
    },
    Vec3 {
        value: [f32; 3],
    },
    Color {
        value: [f32; 4],
    },
    Math {
        operation: MathOp,
        value_type: Type,
    },
    Splat {
        value_type: Type,
    },
    CombineVec2 {},
    CombineVec3 {},
    SplitVec2 {},
    SplitVec3 {},
    CombineColor {},
    SplitColor {},
    Gradient {
        mode: Mode,
    },
    Parameter {
        parameter: String,
    },
    ColorOutput {},
    Image {
        source: String,
    },
    SampleImage {
        coordinates: String,
    },
    ColorMath {
        operation: ColorOp,
    },
}

pub type Ports<'a> = Vec<(&'a str, Type)>;
impl Operation {
    /// Lowest file version that understands this operation and its ports.
    pub fn minimum_version(&self) -> u32 {
        match self {
            Self::NeighborhoodGlow {} => 16,
            Self::LayerOver {} => 15,
            Self::ApplyMask {} => 14,
            Self::InstanceSegment {} => 13,
            Self::ParticleEmit {} => 12,
            Self::ShapedCurve {}
            | Self::ShapeArrow {}
            | Self::ShapeDot {}
            | Self::ShapeDiamond {}
            | Self::ShapeList { .. }
            | Self::SlotChoice {} => 11,
            Self::InstanceCurve {} => 10,
            Self::InstancePath {} | Self::InstanceNoise {} | Self::InstanceWave {} => 9,
            Self::InstanceRotate {} | Self::InstanceOpacity {} => 8,
            Self::AsField {}
            | Self::InstanceGrid {}
            | Self::InstanceScale {}
            | Self::InstanceTint {}
            | Self::InstanceRender {} => 7,
            Self::Camera {} | Self::ProjectPoint {} => 6,
            Self::Wgsl {
                inputs, outputs, ..
            } if inputs.iter().any(|p| p.ty == Type::Mat4)
                || outputs.iter().any(|p| p.ty == Type::Mat4) =>
            {
                6
            }
            Self::Wgsl {
                expression: None, ..
            } => 5,
            Self::Wgsl { .. } => 4,
            _ => 1,
        }
    }

    pub fn validate_expression(&self) -> Result<(), String> {
        if matches!(self, Self::Wgsl { .. }) {
            self.terms(None, "time")?;
        }
        Ok(())
    }
    pub fn constant(&self) -> Option<([f32; 4], Type)> {
        Some(match *self {
            Self::Float { value: v } => ([v, 0., 0., 0.], Type::Float),
            Self::Vec2 { value: [x, y] } => ([x, y, 0., 0.], Type::Vec2),
            Self::Vec3 { value: [x, y, z] } => ([x, y, z, 0.], Type::Vec3),
            Self::Color { value: v } => (v, Type::Color),
            _ => return None,
        })
    }
    pub fn ports(&self) -> Option<(Ports<'_>, Ports<'_>)> {
        use Type::*;
        let value = |ty| vec![("value", ty)];
        let rgba = || vec![("r", Float), ("g", Float), ("b", Float), ("a", Float)];
        let xy = || vec![("x", Float), ("y", Float)];
        let xyz = || vec![("x", Float), ("y", Float), ("z", Float)];
        let color = || vec![("color", Color)];
        let objects = || vec![("instances", Instances)];
        Some(match self {
            Self::AsField {} => (vec![("weight", Float)], vec![("field", Field)]),
            Self::InstanceGrid {} => (vec![], objects()),
            Self::InstanceSegment {} => (
                vec![
                    ("start", Vec2),
                    ("end", Vec2),
                    ("copies", Float),
                    ("offset", Float),
                    ("direction", Float),
                ],
                objects(),
            ),
            Self::ParticleEmit {} => (
                vec![
                    ("layout", Instances),
                    ("shape", Shape),
                    ("birth_field", Field),
                    ("first_frame", Float),
                    ("interval_frames", Float),
                    ("stop_frame", Float),
                    ("life_frames", Float),
                    ("capacity", Float),
                    ("speed", Float),
                    ("speed_gain", Float),
                    ("acceleration", Vec2),
                    ("step_rate", Float),
                ],
                objects(),
            ),
            Self::InstancePath {} => (
                vec![
                    ("copies", Float),
                    ("offset", Float),
                    ("speed", Float),
                    ("radius_scale", Float),
                ],
                objects(),
            ),
            Self::ShapeArrow {} | Self::ShapeDot {} | Self::ShapeDiamond {} => {
                (vec![], vec![("shape", Shape)])
            }
            Self::ShapeList {
                count: count @ 2..=3,
            } => {
                let mut inputs = vec![("a", Shape), ("b", Shape)];
                if *count == 3 {
                    inputs.push(("c", Shape));
                }
                inputs.push(("index", Float));
                (inputs, vec![("shape", Shape)])
            }
            Self::SlotChoice {} => (vec![("seed", Float)], vec![("index", Float)]),
            Self::InstanceCurve {} | Self::ShapedCurve {} => {
                let mut inputs = vec![
                    ("copies", Float),
                    ("offset", Float),
                    ("speed", Float),
                    ("radius_scale", Float),
                    ("height", Float),
                    ("delay_frames", Float),
                ];
                if matches!(self, Self::ShapedCurve {}) {
                    inputs.push(("shape", Shape));
                }
                (inputs, objects())
            }
            Self::InstanceNoise {} => (
                vec![("scale", Float), ("seed", Float), ("speed", Float)],
                vec![("field", Field)],
            ),
            Self::InstanceWave {} => (
                vec![("frequency", Float), ("delay", Float), ("phase", Float)],
                vec![("field", Field)],
            ),
            Self::InstanceScale {} => (
                vec![
                    ("instances", Instances),
                    ("field", Field),
                    ("factor", Float),
                ],
                objects(),
            ),
            Self::InstanceTint {} => (
                vec![("instances", Instances), ("field", Field), ("tint", Color)],
                objects(),
            ),
            Self::InstanceRotate {} | Self::InstanceOpacity {} => {
                let key = if matches!(self, Self::InstanceRotate {}) {
                    "degrees"
                } else {
                    "opacity"
                };
                (
                    vec![("instances", Instances), ("field", Field), (key, Float)],
                    objects(),
                )
            }
            Self::InstanceRender {} => (objects(), color()),
            Self::LayerOver {} => (vec![("foreground", Color), ("background", Color)], color()),
            Self::NeighborhoodGlow {} => (
                vec![
                    ("color", Color),
                    ("threshold", Float),
                    ("gain", Float),
                    ("tint", Color),
                    ("edge", Float),
                ],
                color(),
            ),
            Self::ApplyMask {} => (
                vec![("color", Color), ("mask", Float), ("strength", Float)],
                color(),
            ),
            Self::Wgsl {
                inputs,
                outputs,
                expression: None,
                ..
            } => (
                inputs.iter().map(|p| (p.key.as_str(), p.ty)).collect(),
                outputs.iter().map(|p| (p.key.as_str(), p.ty)).collect(),
            ),
            Self::Wgsl { input, .. } => (if *input { color() } else { vec![] }, color()),
            Self::Uv {} | Self::Position {} | Self::Resolution {} => (vec![], value(Vec2)),
            Self::Time {} | Self::FrameIndex {} => (vec![], value(Float)),
            Self::Camera {} => (vec![], crate::camera::OUTPUTS.to_vec()),
            Self::ProjectPoint {} => (
                vec![("point", Vec3), ("matrix", Mat4)],
                vec![("uv", Vec2), ("visible", Float)],
            ),
            Self::Float { .. } | Self::Vec2 { .. } | Self::Vec3 { .. } | Self::Color { .. } => {
                (vec![], value(self.constant()?.1))
            }
            Self::CombineColor {} => (rgba(), color()),
            Self::SplitColor {} => (color(), rgba()),
            Self::CombineVec2 {} => (xy(), value(Vec2)),
            Self::SplitVec2 {} => (value(Vec2), xy()),
            Self::CombineVec3 {} => (xyz(), value(Vec3)),
            Self::SplitVec3 {} => (value(Vec3), xyz()),
            Self::Gradient { .. } => (vec![("coordinate", Vec2)], color()),
            Self::ColorOutput {} => (color(), vec![]),
            Self::Image { source } if source == "input" => (vec![], vec![("image", Image)]),
            Self::SampleImage { coordinates }
                if matches!(coordinates.as_str(), "uv" | "pixels") =>
            {
                (vec![("image", Image), ("coordinate", Vec2)], color())
            }
            Self::UvMapping {} => (
                vec![
                    ("coordinate", Vec2),
                    ("translation", Vec2),
                    ("rotation", Float),
                    ("scale", Vec2),
                    ("pivot", Vec2),
                ],
                value(Vec2),
            ),
            Self::Splat {
                value_type: t @ (Vec2 | Vec3),
            } => (value(Float), value(*t)),
            Self::Math {
                operation: op,
                value_type: t @ (Float | Vec2 | Vec3),
            } => {
                use MathOp::*;
                let ty = *t;
                if ty == Float && matches!(op, Dot | Length | Normalize) {
                    return None;
                }
                let args = match op {
                    Abs | Sin | Cos | Sqrt | Floor | Fract | Length | Normalize => value(ty),
                    Clamp => vec![("value", ty), ("min", ty), ("max", ty)],
                    Smoothstep => vec![("edge0", ty), ("edge1", ty), ("value", ty)],
                    Lerp => vec![("a", ty), ("b", ty), ("factor", Float)],
                    _ => vec![("a", ty), ("b", ty)],
                };
                (
                    args,
                    value(if matches!(op, Dot | Length) {
                        Float
                    } else {
                        ty
                    }),
                )
            }
            Self::ColorMath { operation } => (
                match operation {
                    ColorOp::Mix => vec![("a", Color), ("b", Color), ("factor", Float)],
                    ColorOp::Multiply | ColorOp::Screen => vec![("a", Color), ("b", Color)],
                    _ => color(),
                },
                color(),
            ),
            _ => return None,
        })
    }

    /// Only a direct coordinate in the matching space reads the current pixel.
    pub fn samples_in_place(&self, coordinate: &Self) -> bool {
        matches!(self, Self::SampleImage { coordinates }
            if matches!((coordinates.as_str(), coordinate),
                ("uv", Self::Uv {}) | ("pixels", Self::Position {})))
    }
}
