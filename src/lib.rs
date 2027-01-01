//! Read, check and compile image nodes without a desktop or GPU dependency.
//! `program` returns typed, topologically ordered instructions. `Compiled::new`
//! generates a function for the desktop shader interface, or a fast-path plan.
//! Adapted from Kilonova (assets/licenses/Kilonova.txt).

use serde::Deserialize;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
pub mod camera;
mod custom;
pub use custom::{PortValue, WgslControl, WgslInput, WgslOutput};
mod controls;
pub use controls::WgslParam;
mod curve;
pub mod emission;
mod expression;
pub mod glow;
mod instances;
mod mask;
pub mod plugin;
mod ports;
mod preview;
mod wgsl;
pub use ports::{ColorOp, MathOp, Operation, Ports, Type};
pub use preview::{Preview, preview};
pub use wgsl::Compiled;

/// The initial graph when adding the effect from the effects menu.
pub const EXAMPLE: &[u8] = include_bytes!("../assets/node-graphs/compact-gradient.baegraph");
/// A graph that samples the preceding effect at the current pixel.
pub const INVERT: &[u8] = include_bytes!("../assets/node-graphs/image-invert.baegraph");

pub const UV_GRADIENT: &[u8] = include_bytes!("../assets/node-graphs/uv-gradient.baegraph");
pub const SOLID: &[u8] = include_bytes!("../assets/node-graphs/solid-color.baegraph");
pub const TIME_MIX: &[u8] = include_bytes!("../assets/node-graphs/time-mix.baegraph");
pub const UV_MAPPING: &[u8] = include_bytes!("../assets/node-graphs/uv-mapping.baegraph");
pub const WAVE: &[u8] = include_bytes!("../assets/node-graphs/wave.baegraph");

pub const RIPPLES: &[u8] = include_bytes!("../assets/node-graphs/ripples.baegraph");
pub const PULSE_PORTS: &[u8] = include_bytes!("../examples/pulse-ports.baegraph");
pub const PRISM_DIAL: &[u8] = include_bytes!("../examples/prism-dial.baegraph");
pub const CAMERA_TARGET: &[u8] = include_bytes!("../examples/camera-target.baegraph");
pub const CAMERA_GRID: &[u8] = include_bytes!("../examples/camera-grid.baegraph");
pub const FORMAT_VERSION: u32 = 16;
pub const SPARK_GLOW: &[u8] = include_bytes!("../examples/spark-glow.baegraph");
pub const LAYER_OVER: &[u8] = include_bytes!("../examples/layer-over.baegraph");
pub const MASK_OVER: &[u8] = include_bytes!("../examples/mask-over.baegraph");
pub const INSTANCE_MASK: &[u8] = include_bytes!("../examples/instance-mask.baegraph");
pub const OPEN_SEGMENT: &[u8] = include_bytes!("../examples/open-segment.baegraph");
pub const SEGMENT_FLIGHT: &[u8] = include_bytes!("../examples/segment-flight.baegraph");
pub const PARTICLE_FLIGHT: &[u8] = include_bytes!("../examples/particle-flight.baegraph");
pub const FIELD_SHAPES: &[u8] = include_bytes!("../examples/field-shapes.baegraph");
pub const FIELD_CURVE: &[u8] = include_bytes!("../examples/field-curve.baegraph");
pub const FIELD_SCHOOL: &[u8] = include_bytes!("../examples/field-school.baegraph");
pub const INSTANCE_TRANSFORM: &[u8] = include_bytes!("../examples/instance-transform.baegraph");
pub const INSTANCE_FIELD: &[u8] = include_bytes!("../examples/instance-field.baegraph");

/// Gradient in normalized layer coordinates and straight sRGB.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gradient {
    pub mode: Mode,
    pub start: [f32; 2],
    pub end: [f32; 2],
    pub falloff: f32,
    pub a: [f32; 4],
    pub b: [f32; 4],
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
#[repr(u32)]
pub enum Mode {
    Linear,
    Radial,
    Conic,
}

/// Lightweight summary for the editor and effect commands.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plan {
    pub gradient: Option<Gradient>,
    pub invert: bool,
    published: u8,
    pub general: bool,
    pub timed: bool,
    /// Request the evaluated composition camera only for a slice that reads it.
    pub camera: bool,
    /// A sample can read pixels outside the requested output tile.
    pub resamples: bool,
}

/// Stable disk ids. Do not derive these from the order of nodes or controls.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Control {
    ColorA = 1,
    ColorB = 2,
    Start = 3,
    End = 4,
    Falloff = 5,
}

impl Control {
    pub const ALL: [Self; 5] = [
        Self::ColorA,
        Self::ColorB,
        Self::Start,
        Self::End,
        Self::Falloff,
    ];

    pub fn port(self) -> &'static str {
        match self {
            Self::ColorA => "a",
            Self::ColorB => "b",
            Self::Start => "start",
            Self::End => "end",
            Self::Falloff => "falloff",
        }
    }

    pub fn names(self) -> (&'static str, &'static str) {
        match self {
            Self::ColorA => ("Start Color", "起始颜色"),
            Self::ColorB => ("End Color", "结束颜色"),
            Self::Start => ("Start Point", "起点位置"),
            Self::End => ("End Point", "终点位置"),
            Self::Falloff => ("Gradient Falloff", "渐变衰减"),
        }
    }

    pub fn value_type(self) -> &'static str {
        match self {
            Self::ColorA | Self::ColorB => "color",
            Self::Start | Self::End => "vec2",
            Self::Falloff => "float",
        }
    }

    /// Portable parameter defaults use four components, including for UVs and scalars.
    pub fn components(self, g: Gradient) -> [f32; 4] {
        match self {
            Self::ColorA => g.a,
            Self::ColorB => g.b,
            Self::Start => [g.start[0], g.start[1], 0., 0.],
            Self::End => [g.end[0], g.end[1], 0., 0.],
            Self::Falloff => [g.falloff, 0., 0., 0.],
        }
    }
}

impl Plan {
    pub fn published(self, control: Control) -> bool {
        self.published & (1 << control as u32) != 0
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Parameter {
    id: String,
    name: String,
    english_name: String,
    value_type: String,
    default: [f32; 4],
    min: f32,
    max: f32,
    step: f32,
    units: String,
    animatable: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Document {
    format: String,
    format_version: u32,
    id: String,
    name: String,
    english_name: String,
    working_space: String,
    alpha_mode: String,
    nodes: Vec<Node>,
    connections: Vec<Wire>,
    public_parameters: Vec<Parameter>,
    #[serde(default)]
    images: HashMap<String, Value>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Node {
    id: String,
    version: u32,
    operation: Operation,
    position: [f32; 2],
    #[serde(default, rename = "display_name")]
    _label: String,
    #[serde(default, rename = "collapsed")]
    _collapsed: bool,
    #[serde(default)]
    input_defaults: HashMap<String, Input>,
}

#[derive(Clone, Copy, Debug, PartialEq, Deserialize, serde::Serialize)]
#[serde(
    tag = "type",
    content = "value",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum Input {
    Vec2([f32; 2]),
    Float(f32),
    Color([f32; 4]),
}

impl Input {
    pub fn mapping_default(port: &str) -> Option<Self> {
        Some(match port {
            "translation" => Self::Vec2([0., 0.]),
            "rotation" => Self::Float(0.),
            "scale" => Self::Vec2([1., 1.]),
            "pivot" => Self::Vec2([0.5, 0.5]),
            _ => return None,
        })
    }

    pub fn mapping_constant(self, port: &str) -> Option<Operation> {
        let op = match (Self::mapping_default(port)?, self) {
            (Self::Vec2(_), Self::Vec2(value)) => Operation::Vec2 { value },
            (Self::Float(_), Self::Float(value)) => Operation::Float { value },
            _ => return None,
        };
        op.constant()?
            .0
            .iter()
            .all(|v| v.is_finite() && v.abs() <= 1.0e7)
            .then_some(op)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Wire {
    from: Port,
    to: Port,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Port {
    node: String,
    port: String,
}

fn valid_id(id: &str) -> bool {
    (1..=128).contains(&id.len())
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}

fn gradient(node: &Node, mode: Mode) -> Option<Gradient> {
    let d = &node.input_defaults;
    let (
        Input::Vec2(start),
        Input::Vec2(end),
        Input::Float(falloff),
        Input::Color(a),
        Input::Color(b),
    ) = (
        d.get("start")?,
        d.get("end")?,
        d.get("falloff")?,
        d.get("a")?,
        d.get("b")?,
    )
    else {
        return None;
    };
    if d.len() != 5
        || !start
            .iter()
            .chain(end)
            .chain(a)
            .chain(b)
            .chain([falloff])
            .all(|v| v.is_finite() && v.abs() <= 1.0e7)
    {
        return None;
    }
    Some(Gradient {
        mode,
        start: *start,
        end: *end,
        falloff: *falloff,
        a: *a,
        b: *b,
    })
}

/// Inputs reference an earlier instruction and its output row. One instruction
/// per node, even when several paths consume the same value.
#[derive(Debug)]
pub struct Step {
    pub operation: Operation,
    pub args: Vec<(usize, usize)>,
}
#[derive(Debug)]
pub struct Program {
    pub plan: Plan,
    pub steps: Vec<Step>,
    /// Immutable birth records indexed by the emitting instruction.
    pub emissions: std::collections::BTreeMap<usize, emission::Emission>,
    /// Public, unwired WGSL inputs in document order.
    pub controls: Vec<WgslParam>,
}

pub fn compile(bytes: &[u8]) -> Option<Plan> {
    Some(program(bytes)?.plan)
}

/// Check every edge before sorting. Acyclic + one sink implies all nodes
/// contribute to the output. A disconnected cycle still fails the count check.
pub fn program(bytes: &[u8]) -> Option<Program> {
    checked_program(bytes).ok()
}

/// The same compiler as `program`, retaining parameter diagnostics for hosts.
pub fn checked_program(bytes: &[u8]) -> Result<Program, String> {
    let doc = parse(bytes).ok_or("invalid image graph document")?;
    Ok(build_at(&doc, None)?.0)
}

fn parse(bytes: &[u8]) -> Option<Document> {
    if bytes.len() > 256 * 1024 {
        return None;
    }
    serde_json::from_slice(bytes).ok()
}

// Node indices can differ from instruction indices due to folded controls
// and synthetic constants for unconnected mapping and WGSL inputs.
fn build_at(doc: &Document, sink: Option<usize>) -> Result<(Program, Vec<Option<usize>>), String> {
    for node in &doc.nodes {
        if matches!(
            node.operation,
            Operation::ApplyMask {} | Operation::LayerOver {} | Operation::NeighborhoodGlow {}
        ) {
            mask::check_inputs(doc, node)?;
        }
        if matches!(node.operation, Operation::ParticleEmit {}) {
            emission::check_inputs(doc, node)?;
        }
        if matches!(node.operation, Operation::InstanceSegment {}) {
            for port in ["start", "end", "copies"] {
                if !doc
                    .connections
                    .iter()
                    .any(|w| w.to.node == node.id && w.to.port == port)
                {
                    return Err(format!("MissingInput at {}.{port}", node.id));
                }
            }
        }
        if let Operation::ShapeList { count } = node.operation
            && !(2..=3).contains(&count)
        {
            return Err(format!(
                "InvalidValue at {}.count: expected 2 or 3 shapes",
                node.id
            ));
        }
        if matches!(
            node.operation,
            Operation::ShapedCurve {} | Operation::ShapeList { .. }
        ) {
            for (port, ty) in node.operation.ports().unwrap().0 {
                if (ty == Type::Shape || port == "index")
                    && !doc
                        .connections
                        .iter()
                        .any(|w| w.to.node == node.id && w.to.port == port)
                {
                    return Err(format!("MissingInput at {}.{port}", node.id));
                }
            }
        }
    }
    let (mut program, order) = sort(doc, sink)
        .ok_or("invalid graph format, missing inputs, invalid connections, types or parameters")?;
    program.controls = controls::collect(doc, &program, &order)?;
    for (node, &index) in doc.nodes.iter().zip(&order) {
        if matches!(node.operation, Operation::ApplyMask {}) {
            mask::check_sources(&program, index.ok_or("missing mask instruction")?, &node.id)?;
        }
        if matches!(node.operation, Operation::ParticleEmit {}) {
            let i = index.ok_or("missing emitter instruction")?;
            let schedule = emission::schedule(&program, i, &node.id)?;
            program.emissions.insert(i, schedule);
        }
    }
    glow::settings(&program)?;
    instances::dependencies(&program)?;
    Ok((program, order))
}

// A monitor can end at an ordinary node instead of a color output. It still
// has to pass the same type, resource, default and cycle checks as an effect.
fn sort(doc: &Document, sink: Option<usize>) -> Option<(Program, Vec<Option<usize>>)> {
    use Operation as Op;
    let n = doc.nodes.len();
    if doc.format != "baegraph"
        || !(1..=FORMAT_VERSION).contains(&doc.format_version)
        || !valid_id(&doc.id)
        || (doc.name.is_empty() && doc.english_name.is_empty())
        || doc.working_space != "srgb"
        || doc.alpha_mode != "straight"
        || doc.public_parameters.len() > Control::ALL.len()
        || !doc.images.is_empty()
        || n > 512
        || doc.connections.len() > 4096
    {
        return None;
    }
    let mut ids = HashMap::new();
    let mut plan = Plan {
        gradient: None,
        invert: false,
        published: 0,
        general: false,
        timed: false,
        camera: false,
        resamples: false,
    };
    let mut output = sink;
    let mut constants = 0;
    let mut signatures = Vec::with_capacity(n);
    for (i, node) in doc.nodes.iter().enumerate() {
        if node.version != 1
            || !valid_id(&node.id)
            || !node
                .position
                .iter()
                .all(|v| v.is_finite() && v.abs() <= 1.0e7)
            || ids.insert(&node.id, i).is_some()
            || (!node.input_defaults.is_empty()
                && (doc.format_version < 2
                    || !matches!(node.operation, Op::Gradient { .. } | Op::UvMapping {})))
        {
            return None;
        }
        let op = &node.operation;
        if doc.format_version < op.minimum_version() {
            return None;
        }
        match op {
            Op::NeighborhoodGlow {} => {
                plan.general = true;
                plan.resamples = true;
            }
            Op::Camera {} => {
                plan.camera = true;
                plan.general = true;
            }
            Op::Wgsl { .. } => {
                let (_, timed) = op.terms(None, "time").ok()?;
                plan.timed |= timed;
                plan.general = true;
            }
            Op::UvMapping {} => {
                plan.general = true;
                for (port, value) in &node.input_defaults {
                    value.mapping_constant(port)?;
                }
            }
            Op::Gradient { mode } => {
                if plan.gradient.replace(gradient(node, *mode)?).is_some() {
                    return None;
                }
            }
            Op::ColorOutput {} => {
                if output.replace(i).is_some() {
                    return None;
                }
            }
            Op::ColorMath {
                operation: ColorOp::Invert,
            } => plan.invert = !plan.invert,
            Op::Uv {} | Op::Image { .. } | Op::SampleImage { .. } | Op::Parameter { .. } => {}
            _ => {
                plan.general = true;
                plan.timed |= matches!(
                    op,
                    Op::Time {}
                        | Op::FrameIndex {}
                        | Op::InstancePath {}
                        | Op::InstanceCurve {}
                        | Op::ParticleEmit {}
                        | Op::ShapedCurve {}
                        | Op::InstanceWave {}
                        | Op::InstanceNoise {}
                );
            }
        }
        if let Some((values, _)) = op.constant() {
            constants += 1;
            if constants > 220 || values.iter().any(|v| !v.is_finite() || v.abs() > 1.0e7) {
                return None;
            }
        }
        signatures.push(if matches!(op, Op::Parameter { .. }) {
            (vec![], vec![])
        } else {
            op.ports()?
        });
    }
    let output = output?;
    let mut incoming: Vec<_> = signatures
        .iter()
        .map(|(ins, _)| vec![None; ins.len()])
        .collect();
    let mut outgoing = vec![Vec::new(); n];
    let mut bindings = HashSet::new();
    for Wire { from, to } in &doc.connections {
        let a = *ids.get(&from.node)?;
        let b = *ids.get(&to.node)?;
        let source = &doc.nodes[a].operation;
        let target = &doc.nodes[b].operation;
        if let Op::Parameter { parameter } = source {
            if !matches!(target, Op::Gradient { .. })
                || from.port != "value"
                || parameter != &to.port
                || !bindings.insert(parameter.as_str())
                || !outgoing[a].is_empty()
            {
                return None;
            }
            outgoing[a].push(b);
            continue;
        }
        let (out, (_, ty)) = signatures[a]
            .1
            .iter()
            .enumerate()
            .find(|(_, p)| p.0 == from.port)?;
        let input = signatures[b]
            .0
            .iter()
            .position(|p| p.0 == to.port && p.1 == *ty)?;
        if incoming[b][input].replace((a, out)).is_some() {
            return None;
        }
        if matches!(target, Op::SampleImage { .. })
            && input == 1
            && !target.samples_in_place(source)
        {
            plan.general = true;
            plan.resamples = true;
        }
        outgoing[a].push(b);
    }
    for p in &doc.public_parameters {
        let field = Control::ALL
            .into_iter()
            .find(|field| field.port() == p.id)?;
        if !bindings.remove(p.id.as_str())
            || p.value_type != field.value_type()
            || p.default != field.components(plan.gradient?)
            || !p.animatable
            || p.name.is_empty()
            || p.english_name.is_empty()
            || !p.units.is_empty()
            || !p.min.is_finite()
            || !p.max.is_finite()
            || p.min > p.max
            || !p.step.is_finite()
            || p.step <= 0.0
        {
            return None;
        }
        plan.published |= 1 << field as u32;
    }
    if !bindings.is_empty()
        || outgoing.iter().enumerate().any(|(i, edges)| {
            // A disconnected field remains editable, with its original animation.
            let detached_field = doc.format_version >= 9
                && matches!(
                    doc.nodes[i].operation,
                    Operation::AsField {}
                        | Operation::InstanceNoise {}
                        | Operation::InstanceWave {}
                );
            let spare_shape = doc.format_version >= 11
                && matches!(
                    doc.nodes[i].operation,
                    Operation::ShapeArrow {}
                        | Operation::ShapeDot {}
                        | Operation::ShapeDiamond {}
                        | Operation::SlotChoice {}
                        | Operation::ShapeList { .. }
                );
            i != output && edges.is_empty() && !detached_field && !spare_shape
        })
    {
        return None;
    }
    let mut counts: Vec<_> = incoming
        .iter()
        .map(|edges| edges.iter().flatten().count())
        .collect();
    let mut ready: VecDeque<_> = (0..n).filter(|&i| counts[i] == 0).collect();
    let mut order = vec![None; n];
    let mut steps = Vec::with_capacity(n);
    let mut visited = 0;
    while let Some(i) = ready.pop_front() {
        if i == output && !ready.is_empty() {
            // Detached fields may sort after the color branch. Emit the return last.
            ready.push_back(i);
            continue;
        }
        visited += 1;
        let op = &doc.nodes[i].operation;
        // Parameter edges have been folded into the gradient's uniform slots.
        if matches!(op, Op::Parameter { .. }) {
            continue;
        }
        let args = incoming[i]
            .iter()
            .enumerate()
            .map(|(row, &edge)| {
                if let Some((j, output)) = edge {
                    return Some((order[j]?, output));
                }
                // Lower unconnected defaults to ordinary uniform constants.
                // A connected port keeps its saved default for later disconnection.
                if constants >= 220 {
                    return None;
                }
                let port = signatures[i].0[row].0;
                let default = match op {
                    Op::NeighborhoodGlow {} => glow::default_input(port)?,
                    Op::ApplyMask {} if port == "strength" => Op::Float { value: 1. },
                    Op::ParticleEmit {}
                    | Op::InstanceScale {}
                    | Op::InstanceTint {}
                    | Op::InstanceRotate {}
                    | Op::InstanceOpacity {}
                        if port == "field" || port == "birth_field" =>
                    {
                        // No driver means an identity transform, not a dangling instance chain.
                        let zero = steps.len();
                        steps.push(Step {
                            operation: Op::Float { value: 0. },
                            args: vec![],
                        });
                        constants += 1;
                        steps.push(Step {
                            operation: Op::AsField {},
                            args: vec![(zero, 0)],
                        });
                        return Some((zero + 1, 0));
                    }
                    Op::InstancePath {} => Op::Float {
                        value: [16., 0., 0.25, 1.][row],
                    },
                    Op::InstanceSegment {} if port == "offset" => Op::Float { value: 0. },
                    Op::InstanceSegment {} if port == "direction" => Op::Float { value: 1. },
                    Op::ParticleEmit {} => emission::default_input(port)?,
                    Op::SlotChoice {} => Op::Float { value: 5. },
                    Op::InstanceCurve {} | Op::ShapedCurve {} if row < 6 => Op::Float {
                        value: [16., 0., 0.25, 1., 25., 0.][row],
                    },
                    Op::InstanceNoise {} => Op::Float {
                        value: [3.5, 7., 0.][row],
                    },
                    Op::InstanceWave {} => Op::Float {
                        value: [0.5, 0.125, 0.][row],
                    },
                    Op::InstanceScale {} if port == "factor" => Op::Float { value: 1.46 },
                    Op::InstanceRotate {} if port == "degrees" => Op::Float { value: 32. },
                    Op::InstanceOpacity {} if port == "opacity" => Op::Float { value: 0.3 },
                    Op::InstanceTint {} if port == "tint" => Op::Color {
                        value: [1., 0.13, 0.42, 1.],
                    },
                    Op::Wgsl { inputs, .. } => inputs.get(row)?.constant()?,
                    Op::UvMapping {} => doc.nodes[i]
                        .input_defaults
                        .get(port)
                        .copied()
                        .or_else(|| Input::mapping_default(port))?
                        .mapping_constant(port)?,
                    _ => return None,
                };
                let index = steps.len();
                steps.push(Step {
                    operation: default,
                    args: vec![],
                });
                constants += 1;
                Some((index, 0))
            })
            .collect::<Option<Vec<_>>>()?;
        order[i] = Some(steps.len());
        steps.push(Step {
            operation: op.clone(),
            args,
        });
        for &j in &outgoing[i] {
            counts[j] -= 1;
            if counts[j] == 0 {
                ready.push_back(j);
            }
        }
    }
    (visited == n).then_some((
        Program {
            plan,
            steps,
            emissions: Default::default(),
            controls: Vec::new(),
        },
        order,
    ))
}
