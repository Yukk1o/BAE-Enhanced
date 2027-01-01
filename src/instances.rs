//! A field is a deferred scalar expression. Evaluate its checked dependencies
//! at the instance centre, even when the same expression also shades pixels.
use crate::{Operation as Op, Program};
use std::fmt::Write;

/// Each instance wire has exactly one geometry source.
pub(crate) fn path_source(program: &Program, mut i: usize) -> Option<usize> {
    loop {
        let step = &program.steps[i];
        match step.operation {
            Op::InstancePath {}
            | Op::InstanceSegment {}
            | Op::InstanceCurve {}
            | Op::ShapedCurve {}
            | Op::ParticleEmit {} => return Some(i),
            Op::InstanceScale {}
            | Op::InstanceTint {}
            | Op::InstanceRotate {}
            | Op::InstanceOpacity {} => i = step.args[0].0,
            _ => return None,
        }
    }
}

// Invert the fixed ellipse's arc length once per shader, not once per pixel.
// All four quadrants and uniform path resizes share this table.
fn emit_arc(body: &mut String) {
    use std::f64::consts::FRAC_PI_2;
    const N: usize = 2048;
    let dt = FRAC_PI_2 / N as f64;
    let mut arc = [0.; N + 1];
    for i in 1..=N {
        let (s, c) = ((i as f64 - 0.5) * dt).sin_cos();
        arc[i] = arc[i - 1] + (485. * c).hypot(210. * s);
    }
    body.push_str("\nconst path_arc = array<f32,65>(");
    for i in 0..=64 {
        let t = arc[N] * i as f64 / 64.;
        let j = arc.partition_point(|x| *x < t).max(1);
        let angle = dt * ((j - 1) as f64 + (t - arc[j - 1]) / (arc[j] - arc[j - 1]));
        write!(body, "{angle:.10},").unwrap();
    }
    body.push_str(");\n");
    body.push_str(include_str!("path.wgsl"));
}

/// A path can cross the old grid lines and overlap itself. Accumulate in
/// stable ordinal order, returning straight color to the graph only once.
pub(crate) fn path_renderer(program: &Program, body: &mut String, end: usize) {
    let mut chain = Vec::new();
    let mut i = end;
    while !matches!(
        program.steps[i].operation,
        Op::InstancePath {}
            | Op::InstanceCurve {}
            | Op::InstanceSegment {}
            | Op::ShapedCurve {}
            | Op::ParticleEmit {}
    ) {
        chain.push(i);
        i = program.steps[i].args[0].0;
    }
    let shaped = matches!(program.steps[i].operation, Op::ShapedCurve {});
    let emission = program.emissions.get(&i);
    if let Some(schedule) = emission {
        crate::emission::open_loop(body, end, i, schedule);
    } else {
        let (layout, item) = match program.steps[i].operation {
            Op::InstanceSegment {} => ("SegmentLayout", "segment_item"),
            Op::InstanceCurve {} | Op::ShapedCurve {} => ("CurveLayout", "curve_item"),
            _ => ("PathLayout", "path_item"),
        };
        writeln!(
            body,
            "fn path_render_{end}(route:{layout},pos:vec2f)->vec4f {{
    var acc = vec4f(0.0);
    for(var id=0u; id<route.count; id++) {{
        var item = {item}(route,id);"
        )
        .unwrap();
    }
    if shaped || !chain.is_empty() {
        body.push_str("let samples = object_sample(item.center,id);\n");
    }
    for i in chain.into_iter().rev() {
        let op = match program.steps[i].operation {
            Op::InstanceScale {} => {
                writeln!(
                    body,
                    "item.extent *= mix(1.0,max(0.0,samples.k{i}),samples.s{i});"
                )
                .unwrap();
                continue;
            }
            Op::InstanceTint {} => "tint",
            Op::InstanceRotate {} => "rotate",
            Op::InstanceOpacity {} => "opacity",
            _ => unreachable!(),
        };
        writeln!(body, "item = object_{op}(item,samples.s{i},samples.k{i});").unwrap();
    }
    if emission.is_some() {
        write!(
            body,
            "let src = shape_ink(item,pos,origin_sample.shape{i});"
        )
        .unwrap();
    } else if shaped {
        write!(body, "let src = shape_ink(item,pos,samples.shape{i});").unwrap();
    } else {
        body.push_str("let src = path_ink(item,pos);");
    }
    body.push_str(
        "
        acc = src + acc*(1.0-src.a);
    }
    return vec4f(acc.rgb/max(acc.a,1e-8),acc.a);
}\n",
    );
}

pub(crate) fn dependencies(program: &Program) -> Result<Vec<bool>, String> {
    let mut needed = vec![false; program.steps.len()];
    for (i, step) in program.steps.iter().enumerate().rev() {
        match step.operation {
            Op::ParticleEmit {} => {
                needed[step.args[1].0] = true;
                needed[step.args[2].0] = true;
            }
            Op::ShapedCurve {} => needed[step.args[6].0] = true,
            Op::InstanceScale {}
            | Op::InstanceTint {}
            | Op::InstanceRotate {}
            | Op::InstanceOpacity {} => {
                needed[step.args[1].0] = true;
                needed[step.args[2].0] = true;
            }
            Op::Image { .. }
            | Op::SampleImage { .. }
            | Op::InstanceRender {}
            | Op::NeighborhoodGlow {}
                if needed[i] =>
            {
                return Err("Instance inputs cannot sample images or rendered instances".into());
            }
            _ => {}
        }
        if needed[i] {
            for &(source, _) in &step.args {
                needed[source] = true;
            }
        }
    }
    Ok(needed)
}

pub(crate) fn emit(
    program: &Program,
    body: &mut String,
    statements: &[String],
    names: &[Vec<String>],
) -> Option<&'static str> {
    let grid = program
        .steps
        .iter()
        .any(|s| matches!(s.operation, Op::InstanceGrid {}));
    let path = program
        .steps
        .iter()
        .any(|s| matches!(s.operation, Op::InstancePath {}));
    let curve = program
        .steps
        .iter()
        .any(|s| matches!(s.operation, Op::InstanceCurve {} | Op::ShapedCurve {}));
    let segment = program
        .steps
        .iter()
        .any(|s| matches!(s.operation, Op::InstanceSegment {}));
    let shapes = program
        .steps
        .iter()
        .any(|s| s.operation.minimum_version() == 11);
    if program
        .steps
        .iter()
        .any(|s| matches!(s.operation, Op::InstanceNoise {} | Op::InstanceWave {}))
    {
        writeln!(
            body,
            "const CURVE_PIXEL_FREQUENCY = {};",
            curve || path || segment
        )
        .ok()?;
        body.push_str(include_str!("instance_fields.wgsl"));
    }
    if !grid && !path && !curve && !segment && !shapes {
        return Some("");
    }
    body.push_str(include_str!("instances.wgsl"));
    if path || curve || segment || shapes {
        emit_arc(body);
    }
    if shapes {
        body.push_str(include_str!("shapes.wgsl"));
    }
    if curve {
        crate::curve::emit(body);
    }
    if segment {
        body.push_str(include_str!("segment.wgsl"));
    }
    if curve && !program.emissions.is_empty() {
        body.push_str(include_str!("emission.wgsl"));
    }
    let needed = dependencies(program).ok()?;
    if !needed.contains(&true) {
        return Some("");
    }
    let mut members = String::new();
    let mut values = Vec::new();
    for (i, step) in program.steps.iter().enumerate() {
        let ty = match step.operation {
            Op::ParticleEmit {} => {
                writeln!(members, "shape{i}:u32, birth{i}:f32,").ok()?;
                for &(source, row) in &step.args[1..=2] {
                    values.push(names[source][row].as_str());
                }
                continue;
            }
            Op::ShapedCurve {} => {
                writeln!(members, "shape{i}:u32,").ok()?;
                let (source, row) = step.args[6];
                values.push(names[source][row].as_str());
                continue;
            }
            Op::InstanceScale {} | Op::InstanceRotate {} | Op::InstanceOpacity {} => "f32",
            Op::InstanceTint {} => "vec4f",
            _ => continue,
        };
        writeln!(members, "s{i}:f32, k{i}:{ty},").ok()?;
        for &(source, row) in &step.args[1..] {
            values.push(names[source][row].as_str());
        }
    }
    writeln!(
        body,
        "struct ObjectSamples {{\n{members}}}\nfn object_sample(graph_uv:vec2f,graph_index:u32)->ObjectSamples {{\nlet graph_pos = graph_uv*object_size();\nlet p = graph_pos+vec2f(u.layer.xy);"
    )
    .ok()?;
    if program.plan.camera {
        body.push_str(include_str!("camera.wgsl"));
    }
    for (required, statement) in needed.into_iter().zip(statements) {
        if required {
            body.push_str(statement);
        }
    }
    writeln!(body, "return ObjectSamples({});\n}}", values.join(",")).ok()?;
    Some(if grid {
        "let cell = object_grid(graph_pos);\nlet samples = object_sample(cell.center,cell.index);\n"
    } else {
        ""
    })
}
