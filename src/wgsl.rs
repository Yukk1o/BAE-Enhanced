//! Lower the checked graph to one WGSL function. Expressions are restricted
//! to validated built-ins and compiler-owned bindings. Adapted from
//! Kilonova motion-graph/compiler.rs (assets/licenses/Kilonova.txt).
use crate::{ColorOp, MathOp, Operation as Op, Plan, Type};
use std::fmt::Write;
use std::sync::Arc;

/// A desktop shader specialization. `None` in `body` selects the fixed
/// gradient/invert shader. Constants occupy uniform slots starting at 6.
pub struct Compiled {
    pub plan: Plan,
    pub glow: Option<crate::glow::Glow>,
    pub body: Option<Arc<str>>,
    pub constants: Vec<[f32; 4]>,
    pub controls: Vec<crate::WgslParam>,
}

impl Compiled {
    pub fn new(data: &[u8]) -> Option<Self> {
        let program = crate::program(data)?;
        let mut shader = Self {
            plan: program.plan,
            glow: crate::glow::settings(&program).ok()?,
            body: None,
            constants: Vec::new(),
            controls: Vec::new(),
        };
        if !program.plan.general {
            return Some(shader);
        }
        let mut body = String::new();
        lower(
            &program,
            &mut body,
            Target::Desktop {
                constants: &mut shader.constants,
                monitor: None,
                glow: shader.glow.as_mut(),
            },
        )?;
        shader.controls = program.controls;
        shader.body = Some(body.into());
        Some(shader)
    }
}

pub(crate) fn evaluate(
    program: &crate::Program,
    body: &mut String,
    constants: &mut Vec<[f32; 4]>,
    monitor: Option<(usize, Type)>,
) -> Option<()> {
    lower(
        program,
        body,
        Target::Desktop {
            constants,
            monitor,
            glow: None,
        },
    )
}

pub(crate) const COORDS: &str = "let graph_pos = p-vec2f(u.layer.xy);\nlet graph_uv = graph_pos/max(vec2f(u.layer.zw-u.layer.xy),vec2f(1.0));\n";

pub(crate) enum Target<'a> {
    Desktop {
        constants: &'a mut Vec<[f32; 4]>,
        monitor: Option<(usize, Type)>,
        glow: Option<&'a mut crate::glow::Glow>,
    },
    Plugin(&'a std::collections::HashMap<usize, String>),
}

pub(crate) fn lower(
    program: &crate::Program,
    body: &mut String,
    mut target: Target<'_>,
) -> Option<()> {
    let plugin = matches!(target, Target::Plugin(_));
    if program.plan.camera && plugin {
        return None;
    }
    let mut names: Vec<Vec<String>> = Vec::new();
    let mut statements = Vec::with_capacity(program.steps.len());
    let mut paths = std::collections::BTreeSet::new();
    let mut cut = None;
    for (i, step) in program.steps.iter().enumerate() {
        statements.push(String::new());
        let body = statements.last_mut()?;
        let mut args = step
            .args
            .iter()
            .map(|&(index, row)| names[index][row].as_str());
        let [a, b, c] = std::array::from_fn(|_| args.next().unwrap_or(""));
        let op = &step.operation;
        let expression = match op {
            Op::AsField {} => format!("saturate({a})"),
            Op::InstanceNoise {} => format!("object_noise(graph_uv,{a},{b},{c})"),
            Op::InstanceWave {} => format!("object_wave(graph_index,{a},{b},{c})"),
            Op::InstancePath {} => format!("path_layout({a},{b},{c},{})", args.next()?),
            Op::InstanceSegment {} => format!(
                "SegmentLayout({a},{b},u32(clamp(floor({c}+0.5),0.0,28.0)),{},{})",
                args.next()?,
                args.next()?
            ),
            // The immutable per-source table owns the historical curve parameters.
            Op::ParticleEmit {} => "floor(u.time*24.0)".into(),
            Op::ShapeArrow {} => "0u".into(),
            Op::ShapeDot {} => "1u".into(),
            Op::ShapeDiamond {} => "2u".into(),
            Op::SlotChoice {} => format!("slot_choice(graph_index,{a})"),
            Op::ShapeList { count: 2 } => format!("select({a},{b},shape_index({c},2u)==1u)"),
            Op::ShapeList { count: 3 } => format!(
                "array<u32,3>({a},{b},{c})[shape_index({},3u)]",
                args.next()?
            ),
            Op::ShapeList { .. } => return None,
            Op::InstanceCurve {} | Op::ShapedCurve {} => format!(
                "curve_layout({a},{b},{c},{},{},{})",
                args.next()?,
                args.next()?,
                args.next()?
            ),
            Op::InstanceRender {}
                if crate::instances::path_source(program, step.args[0].0).is_some() =>
            {
                let end = step.args[0].0;
                paths.insert(end);
                format!("path_render_{end}({a},graph_pos)")
            }
            // Preserve the layout here. Path transforms run once per ordinal inside the renderer.
            Op::InstanceScale {}
            | Op::InstanceTint {}
            | Op::InstanceRotate {}
            | Op::InstanceOpacity {}
                if crate::instances::path_source(program, i).is_some() =>
            {
                a.into()
            }
            Op::InstanceGrid {} => "object_grid(graph_pos)".into(),
            Op::InstanceScale {} => format!("object_scale({a},samples.s{i},samples.k{i})"),
            Op::InstanceTint {} => format!("object_tint({a},samples.s{i},samples.k{i})"),
            Op::InstanceRotate {} => format!("object_rotate({a},samples.s{i},samples.k{i})"),
            Op::InstanceOpacity {} => format!("object_opacity({a},samples.s{i},samples.k{i})"),
            Op::InstanceRender {} => format!("object_draw({a},graph_pos)"),
            // Color wires are straight. Only graph_output premultiplies the final pixel.
            Op::ApplyMask {} => format!("vec4f({a}.rgb,{a}.a*saturate({b}*{c}))"),
            Op::LayerOver {} => format!("graph_layer_over({a},{b})"),
            Op::NeighborhoodGlow {} => {
                let Target::Desktop {
                    glow: Some(settings),
                    ..
                } = &target
                else {
                    return None;
                };
                if settings.gain == 0. {
                    // Leave the original sharp path intact, with no texture round trip.
                    "vec4f(0.0)".into()
                } else {
                    cut = Some((i, step.args[0]));
                    let tint = args.next()?;
                    // T2 starts at this strip. Keep graph_pos in full-layer space.
                    format!(
                        "vec4f({tint}.rgb,saturate({c}*textureLoad(map_a,vec2i(floor(p))-u.roi.xy,0).r))"
                    )
                }
            }
            Op::Camera {} => {
                names.push(
                    crate::camera::OUTPUTS
                        .iter()
                        .map(|(port, _)| format!("camera_{port}"))
                        .collect(),
                );
                continue;
            }
            Op::ProjectPoint {} => {
                writeln!(body, "let clip{i} = {b} * vec4f({a},1.0);
let front{i} = clip{i}.w > 0.0 && clip{i}.z >= 0.0;
let uv{i} = select(vec2f(0.5), vec2f(0.5) + vec2f(0.5,-0.5) * clip{i}.xy / max(clip{i}.w,1e-7), front{i});
let visible{i} = select(0.0,1.0,front{i} && all(uv{i} >= vec2f(0.0)) && all(uv{i} <= vec2f(1.0)));").ok()?;
                names.push(vec![format!("uv{i}"), format!("visible{i}")]);
                continue;
            }
            Op::Wgsl { .. } => {
                let values: Vec<_> = step
                    .args
                    .iter()
                    .map(|&(j, row)| names[j][row].as_str())
                    .collect();
                let (codes, _) = op
                    .terms(Some(&values), if plugin { "frame.time" } else { "u.time" })
                    .ok()?;
                let mut outputs = Vec::new();
                for (row, code) in codes.into_iter().enumerate() {
                    let name = format!("v{i}_{row}");
                    writeln!(body, "let {name} = {code};").ok()?;
                    outputs.push(name);
                }
                names.push(outputs);
                continue;
            }
            Op::Time {} if plugin => "frame.time".into(),
            Op::FrameIndex {} if plugin => "frame.time*frame.frame_rate".into(),
            Op::Resolution {} if plugin => "bae_to_layer(graph_size)".into(),
            Op::Position {} if plugin => "bae_to_layer(graph_pos)".into(),
            Op::Time {} => "u.time".into(),
            Op::FrameIndex {} => "u.time*u.fps".into(),
            Op::Resolution {} => "u.values[5].xy".into(),
            Op::Position {} => "graph_pos/u.scale".into(),
            Op::Uv {} => "graph_uv".into(),
            Op::UvMapping {} => format!(
                "graph_mapping({a},{b},{c},{},{})",
                args.next()?,
                args.next()?
            ),
            Op::Float { .. } | Op::Vec2 { .. } | Op::Vec3 { .. } | Op::Color { .. } => {
                let (v, ty) = op.constant()?;
                match &mut target {
                    Target::Plugin(bindings) => bindings
                        .get(&i)
                        .cloned()
                        .unwrap_or_else(|| crate::plugin::literal(v, ty)),
                    Target::Desktop { constants, .. } => {
                        let slot = constants.len() + 6;
                        constants.push(v);
                        let swizzle = match ty {
                            Type::Float => ".x",
                            Type::Vec2 => ".xy",
                            Type::Vec3 => ".xyz",
                            _ => "",
                        };
                        format!("u.values[{slot}]{swizzle}")
                    }
                }
            }
            Op::CombineVec2 {} => format!("vec2f({a},{b})"),
            Op::CombineVec3 {} => format!("vec3f({a},{b},{c})"),
            Op::CombineColor {} => format!("vec4f({a},{b},{c},{})", args.next()?),
            Op::SplitColor {} | Op::SplitVec2 {} | Op::SplitVec3 {} => {
                let len = match op {
                    Op::SplitColor {} => 4,
                    Op::SplitVec3 {} => 3,
                    _ => 2,
                };
                names.push((0..len).map(|j| format!("{a}[{j}]")).collect());
                continue;
            }
            Op::Math {
                operation,
                value_type,
            } => math(*operation, *value_type, a, b, c),
            Op::Splat { value_type } => format!("{}({a})", numeric(*value_type)),
            // An image is a handle. Read it only when the sample coordinate is known.
            Op::Image { .. } => {
                names.push(vec!["graph_input".into()]);
                continue;
            }
            Op::SampleImage { coordinates } => {
                let coord = &program.steps[step.args[1].0].operation;
                if plugin {
                    if op.samples_in_place(coord) {
                        "graph_input(input_color)".into()
                    } else if coordinates == "pixels" {
                        format!("graph_sample(graph_origin+bae_from_layer({b}))")
                    } else {
                        format!("graph_sample(graph_origin+{b}*graph_size)")
                    }
                } else if op.samples_in_place(coord) {
                    format!("{a}(p)")
                } else if coordinates == "pixels" {
                    format!("{a}(vec2f(u.layer.xy)+{b}*u.scale)")
                } else {
                    format!("{a}(vec2f(u.layer.xy)+{b}*vec2f(u.layer.zw-u.layer.xy))")
                }
            }
            Op::Gradient { .. } if plugin => format!("graph_gradient({a},graph_size)"),
            Op::Gradient { .. } => format!("mix(u.values[2],u.values[3],graph_factor({a}))"),
            Op::ColorMath { operation } => match operation {
                ColorOp::Mix => format!("mix({a},{b},saturate({c}))"),
                ColorOp::Invert => format!("vec4f(vec3f(1.0)-{a}.rgb,{a}.a)"),
                ColorOp::Multiply => format!("{a}*{b}"),
                ColorOp::Screen => {
                    format!("vec4f({a}.rgb+{b}.rgb-{a}.rgb*{b}.rgb,{a}.a*{b}.a)")
                }
                ColorOp::SrgbEncode => format!("vec4f(graph_srgb({a}.rgb),{a}.a)"),
                ColorOp::SrgbDecode => format!("vec4f(graph_linear({a}.rgb),{a}.a)"),
            },
            Op::ColorOutput {} => {
                writeln!(body, "return graph_output({a});\n}}").ok()?;
                continue;
            }
            Op::Parameter { .. } => return None,
        };
        writeln!(body, "let v{i} = {expression};").ok()?;
        names.push(vec![format!("v{i}")]);
    }
    if !plugin {
        if program
            .steps
            .iter()
            .any(|s| matches!(s.operation, Op::LayerOver {}))
        {
            body.push_str(include_str!("layer_over.wgsl"));
        }
        let sample = crate::instances::emit(program, body, &statements, &names)?;
        let last = program.steps.len().checked_sub(1)?;
        if matches!(
            target,
            Target::Desktop {
                monitor: Some((_, Type::Instances)),
                ..
            }
        ) && crate::instances::path_source(program, last).is_some()
        {
            paths.insert(last);
        }
        for &end in &paths {
            crate::instances::path_renderer(program, body, end);
        }
        let start = body.len();
        let header = "\nfn evaluate(p:vec2f)->vec4f {\n";
        write!(body, "{header}{COORDS}{sample}").ok()?;
        if program
            .steps
            .iter()
            .any(|s| matches!(s.operation, Op::InstanceWave {} | Op::SlotChoice {}))
        {
            // A standalone field monitor shows the first sixteen ordinal samples.
            body.push_str("let graph_index = min(15u,u32(graph_uv.x*16.0));\n");
        }
        if program.plan.camera {
            body.push_str(include_str!("camera.wgsl"));
        }
        if let Some((at, (source, row))) = cut {
            let Target::Desktop {
                glow: Some(settings),
                ..
            } = &mut target
            else {
                return None;
            };
            // Same slot layout, time, camera and path functions as the final pass.
            let mut first = body[..start].to_owned();
            first.push_str(include_str!("glow_input.wgsl"));
            first.push_str(&body[start + header.len()..]);
            for line in &statements[..at] {
                first.push_str(line);
            }
            let color = &names[source][row];
            writeln!(first, "let linear_a = saturate({color}.a);\nreturn vec4f(graph_linear({color}.rgb)*linear_a,linear_a);\n}}").ok()?;
            settings.materialize = first.into();

            // Only replace a shared mask consumed by over/glow. Other consumers
            // may need the original straight RGB even at zero coverage.
            if matches!(program.steps[source].operation, Op::ApplyMask {})
                && program.steps.iter().all(|s| {
                    !s.args.contains(&(source, row))
                        || matches!(s.operation, Op::LayerOver {} | Op::NeighborhoodGlow {})
                })
            {
                statements[source] = format!(
                    "let sharp = textureLoad(map_b,vec2i(floor(p))-u.roi.xy+vec2i(0,1),0);\nlet {color} = vec4f(graph_srgb(sharp.rgb/select(1.0,sharp.a,sharp.a>0.0)),sharp.a);\n"
                );
                let mut live = vec![false; statements.len()];
                *live.last_mut()? = true;
                for i in (0..statements.len()).rev() {
                    if !live[i] {
                        statements[i].clear();
                    } else if i != source {
                        for &(parent, _) in &program.steps[i].args {
                            live[parent] = true;
                        }
                    }
                }
            }
        }
    }
    for statement in &statements {
        body.push_str(statement);
    }
    if matches!(program.steps.last()?.operation, Op::ColorOutput {}) {
        return Some(());
    }
    // The last instruction of the checked upstream slice is its sole sink.
    let Target::Desktop {
        monitor: Some((row, ty)),
        ..
    } = target
    else {
        return None;
    };
    let value = names.last()?.get(row)?;
    let color = match ty {
        Type::Float | Type::Field => format!("vec4f(vec3f({value}),1.0)"),
        Type::Instances if paths.contains(&(names.len() - 1)) => {
            format!("path_render_{}({value},graph_pos)", names.len() - 1)
        }
        Type::Instances => format!("object_draw({value},graph_pos)"),
        Type::Shape => format!("shape_preview({value},graph_uv)"),
        Type::Vec2 => format!("vec4f({value},0.0,1.0)"),
        Type::Vec3 => format!("vec4f({value},1.0)"),
        Type::Mat4 => {
            // One signed heatmap cell per entry, columns left to right.
            writeln!(
                body,
                "let cell = vec2u(clamp(graph_uv * 4.0,vec2f(0.0),vec2f(3.0)));
let entry = {value}[cell.x][cell.y];
let strength = abs(entry)/(1.0+abs(entry));"
            )
            .ok()?;
            "vec4f(mix(vec3f(0.06,0.07,0.09), select(vec3f(1.0,0.38,0.21),vec3f(0.19,0.82,1.0),entry>=0.0),strength),1.0)".into()
        }
        Type::Color => value.clone(),
        Type::Image => format!("{value}(p)"),
    };
    writeln!(body, "return graph_output({color});\n}}").ok()
}
fn numeric(ty: Type) -> &'static str {
    match ty {
        Type::Vec2 => "vec2f",
        Type::Vec3 => "vec3f",
        _ => "f32",
    }
}
fn math(op: MathOp, ty: Type, a: &str, b: &str, c: &str) -> String {
    use MathOp::*;
    let t = numeric(ty);
    let expr = match op {
        Add => format!("{a}+{b}"),
        Subtract => format!("{a}-{b}"),
        Multiply => format!("{a}*{b}"),
        Divide | Modulo => {
            let divisor = if op == Modulo {
                format!("abs({b})")
            } else {
                b.to_owned()
            };
            let nz = format!("abs({b})>{t}(1e-6)");
            let quotient = format!("{a}/select({t}(1.0),{divisor},{nz})");
            let result = if op == Modulo {
                format!("{a}-floor({quotient})*{divisor}")
            } else {
                quotient
            };
            format!("select({t}(0.0),{result},{nz})")
        }
        Min => format!("min({a},{b})"),
        Max => format!("max({a},{b})"),
        Dot => format!("dot({a},{b})"),
        Length => format!("length({a})"),
        Normalize => format!("{a}/max(length({a}),1e-6)"),
        Abs => format!("abs({a})"),
        Sin => format!("sin({a})"),
        Cos => format!("cos({a})"),
        Sqrt => format!("sqrt(max({a},{t}(0.0)))"),
        Floor => format!("floor({a})"),
        Fract => format!("fract({a})"),
        Clamp => format!("clamp({a},min({b},{c}),max({b},{c}))"),
        Lerp => format!("mix({a},{b},{c})"),
        Smoothstep => {
            let lo = format!("min({a},{b})");
            let span = format!("abs({b}-{a})");
            format!(
                "select(step({lo},{c}),smoothstep({t}(0.0),max({span},{t}(1e-6)),{c}-{lo}),{span}>{t}(1e-6))"
            )
        }
    };
    let out = if matches!(op, Dot | Length) { "f32" } else { t };
    format!("clamp({expr},{out}(-1e12),{out}(1e12))")
}
