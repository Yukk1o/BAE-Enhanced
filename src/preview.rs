//! A transient monitor of one output. It never changes the document or relaxes
//! validation of the graph used by the host, plugin exporter or save command.
use crate::{Document, Operation, Plan, build_at, parse, wgsl};
use std::collections::{HashMap, HashSet};

#[derive(Debug, serde::Serialize)]
pub struct Preview {
    pub shader: String,
    /// Populated prefix of the uniform slots following the two frame vectors.
    pub values: Vec<[f32; 4]>,
    pub timed: bool,
    pub sampled: bool,
    /// The isolated branch's controls. Hosts can evaluate published parameters
    /// without mutating the document or rebuilding the shader each frame.
    #[serde(skip)]
    pub plan: Plan,
    /// Slot indices refer to the constants following the six header vectors.
    #[serde(skip)]
    pub controls: Vec<crate::WgslParam>,
}

impl Preview {
    pub const SIZE: [u32; 2] = [960, 540];
    pub const FPS: f32 = 30.;
    pub const UNIFORM_BYTES: usize = (2 + crate::camera::SLOT + crate::camera::ROWS) * 16;

    /// Compile the same monitor against a host image. Only sampled branches
    /// require extra bindings in group 0. Binding 1 is a float texture (no
    /// sampler required). Binding 2 is three uniform vec4f rows:
    /// - image origin in render pixels, texels per render pixel, linear RGB flag
    /// - texture subregion offset and valid extent in texels
    /// - alpha mode (0 premultiplied, 1 straight, 2 opaque), then three zeros
    ///
    /// The host also fills the first two frame vectors with its render bounds,
    /// scale, layer time and frame rate, and values[5].xy with full resolution.
    pub fn for_layer(bytes: &[u8], target: Option<(&str, &str)>) -> Result<Self, String> {
        build_preview(bytes, target, true)
    }

    /// Only this prefix changes during playback. No shader or graph rebuild.
    pub fn frame([width, height]: [u32; 2], seconds: f32) -> [f32; 8] {
        let [w, h] = [width as f32, height as f32];
        [
            0.,
            0.,
            w,
            h,
            w / Self::SIZE[0] as f32,
            h / Self::SIZE[1] as f32,
            seconds,
            Self::FPS,
        ]
    }
}

/// `None` selects the graph output. An explicit node id and output key also
/// work on disconnected branches and drafts with no ColorOutput node.
pub fn preview(bytes: &[u8], target: Option<(&str, &str)>) -> Result<Preview, String> {
    build_preview(bytes, target, false)
}

fn build_preview(
    bytes: &[u8],
    target: Option<(&str, &str)>,
    layer: bool,
) -> Result<Preview, String> {
    let mut doc = parse(bytes).ok_or("invalid .baegraph document (maximum 256 KiB)")?;
    let root = upstream(&mut doc, target.map(|t| t.0))?;
    for node in &doc.nodes {
        node.operation
            .validate_expression()
            .map_err(|e| format!("{}: {e}", node.id))?;
    }
    let monitor = if let Some((_, port)) = target {
        let (_, outputs) = doc.nodes[root].operation.ports().ok_or("unknown node")?;
        let (row, (_, ty)) = outputs
            .into_iter()
            .enumerate()
            .find(|(_, p)| p.0 == port)
            .ok_or("unknown output port")?;
        Some((row, ty))
    } else {
        None
    };
    let (program, _) = build_at(&doc, monitor.map(|_| root))?;
    if program
        .steps
        .iter()
        .any(|s| matches!(s.operation, Operation::NeighborhoodGlow {}))
    {
        return Err("Neighborhood Glow needs full-resolution desktop rendering. Apply the graph to a layer or monitor the source before glow.".into());
    }
    let mut shader = String::from(concat!(
        include_str!("math.wgsl"),
        include_str!("preview.wgsl")
    ));
    let sampled = doc
        .nodes
        .iter()
        .any(|n| matches!(n.operation, Operation::Image { .. }));
    shader.push_str(if layer && sampled {
        include_str!("preview_layer.wgsl")
    } else {
        include_str!("preview_sample.wgsl")
    });
    let mut constants = Vec::new();
    wgsl::evaluate(&program, &mut shader, &mut constants, monitor)
        .ok_or("could not emit preview shader")?;
    let mut values = vec![[0.; 4]; 6];
    if let Some(g) = program.plan.gradient {
        values[0][0] = g.mode as u32 as f32;
        values[1] = [g.start[0], g.start[1], g.end[0], g.end[1]];
        values[2] = g.a;
        values[3] = g.b;
        values[4][0] = g.falloff;
    }
    values[5] = [Preview::SIZE[0] as f32, Preview::SIZE[1] as f32, 0., 0.];
    values.extend(constants);
    if program.plan.camera {
        values.resize(crate::camera::SLOT, [0.; 4]);
        values.extend(crate::camera::default_values(Preview::SIZE));
    }
    Ok(Preview {
        shader,
        values,
        timed: program.plan.timed,
        sampled,
        plan: program.plan,
        controls: program.controls,
    })
}

fn upstream(doc: &mut Document, requested: Option<&str>) -> Result<usize, String> {
    if doc.nodes.len() > 512 || doc.connections.len() > 4096 {
        return Err("preview graph exceeds document limits".into());
    }
    let mut ids = HashSet::new();
    if doc.nodes.iter().any(|n| !ids.insert(&n.id)) {
        return Err("duplicate node id".into());
    }
    let root = if let Some(id) = requested {
        id.to_owned()
    } else {
        let mut sinks = doc
            .nodes
            .iter()
            .filter(|n| matches!(n.operation, Operation::ColorOutput {}));
        let output = sinks.next().ok_or("missing color output")?;
        if sinks.next().is_some() {
            return Err("ambiguous color output".into());
        }
        output.id.clone()
    };
    let mut parents: HashMap<&str, Vec<&str>> = HashMap::new();
    for edge in &doc.connections {
        parents
            .entry(&edge.to.node)
            .or_default()
            .push(&edge.from.node);
    }
    let mut keep = HashSet::new();
    let mut pending = vec![root.as_str()];
    while let Some(id) = pending.pop() {
        if keep.insert(id.to_owned())
            && let Some(inputs) = parents.get(id)
        {
            pending.extend(inputs);
        }
    }
    doc.connections.retain(|e| keep.contains(&e.to.node));
    doc.nodes.retain(|n| keep.contains(&n.id));
    doc.public_parameters.retain(|p| {
        doc.nodes.iter().any(
            |n| matches!(&n.operation, Operation::Parameter { parameter } if parameter == &p.id),
        )
    });
    doc.nodes
        .iter()
        .position(|n| n.id == root)
        .ok_or_else(|| "unknown preview node".into())
}
