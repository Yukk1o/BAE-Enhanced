//! Export a validated graph to a standalone BAE API 1.0 effect. This module
//! does not need a filesystem, a BAE installation or a graphics device.
use crate::{Control, Operation, Type, WgslControl, build, parse, wgsl};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::fmt::Write;

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Options {
    pub id: Option<String>,
    pub effect_id: Option<String>,
    pub version: Option<String>,
    pub controls: Vec<Binding>,
}

/// Explicit disk IDs keep animated controls stable when nodes are reordered.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    pub node: String,
    pub id: u32,
    pub name: String,
    pub english_name: String,
    pub range: Option<[f32; 2]>,
    #[serde(default)]
    pub multiplier: bool,
}

#[derive(Debug)]
pub struct Source {
    pub match_name: String,
    pub manifest: String,
    pub shader: String,
    pub locale_zh: String,
    pub wgsl_controls: Vec<serde_json::Value>,
    pub control_count: usize,
}

pub(crate) fn literal([x, y, z, w]: [f32; 4], ty: Type) -> String {
    match ty {
        Type::Float => format!("{x:?}f"),
        Type::Vec2 => format!("vec2f({x:?},{y:?})"),
        Type::Vec3 => format!("vec3f({x:?},{y:?},{z:?})"),
        Type::Color => format!("vec4f({x:?},{y:?},{z:?},{w:?})"),
        Type::Image => unreachable!("image handles have no literal"),
    }
}

fn quoted(name: &str) -> Result<String, String> {
    if name.trim().is_empty() || name.chars().any(char::is_control) {
        return Err("expected a nonempty single-line name".into());
    }
    serde_json::to_string(name).map_err(|e| e.to_string())
}

fn identifiers(graph_id: &str, options: &Options) -> Result<(String, String, String), String> {
    let id = options.id.clone().unwrap_or_else(|| {
        // Keep common ids readable. Escape punctuation and uppercase without
        // conflating distinct document ids such as a_b and a-b.
        if graph_id.split('_').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        }) {
            return format!("local.baegraph.{}", graph_id.replace('_', "."));
        }
        let mut id = String::from("local.baegraph-x.g");
        for byte in graph_id.bytes() {
            if byte.is_ascii_lowercase() || byte.is_ascii_digit() {
                id.push(byte as char);
            } else {
                write!(id, "-{byte:02x}").unwrap();
            }
        }
        id
    });
    if id.len() > 128
        || !id.contains('.')
        || id.starts_with("bae.")
        || !id.split('.').all(|s| {
            !s.is_empty()
                && !s.starts_with('-')
                && !s.ends_with('-')
                && s.bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
        })
    {
        return Err("invalid plugin id, specify --id com.example.effect".into());
    }
    let effect = options.effect_id.as_deref().unwrap_or("graph");
    if effect.len() > 64
        || !effect
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_lowercase)
        || !effect
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"_-".contains(&b))
    {
        return Err("invalid effect_id".into());
    }
    let version = options.version.as_deref().unwrap_or("0.1.0");
    if version.split('.').count() != 3
        || !version
            .split('.')
            .all(|s| s.parse::<u64>().is_ok_and(|v| v.to_string() == s))
    {
        return Err("expected a version such as 0.1.0".into());
    }
    Ok((id, effect.into(), version.into()))
}

fn float_param(value: f32, range: [f32; 2]) -> Result<String, String> {
    let [lo, hi] = range;
    if !lo.is_finite() || !hi.is_finite() || lo >= hi || !(lo..=hi).contains(&value) {
        return Err(format!("invalid range {range:?} for default {value:?}"));
    }
    Ok(format!(
        "type = \"float\"\ndefault = {value:?}\nrange = {range:?}\nprecision = 3"
    ))
}
fn color_param(value: [f32; 4]) -> String {
    format!("type = \"color\"\ndefault = {value:?}\nalpha = true")
}
impl Source {
    fn param(&mut self, id: u32, en: &str, zh: &str, fields: &str) -> Result<String, String> {
        let en = quoted(en)?;
        self.control_count += 1;
        let zh = quoted(zh)?;
        writeln!(
            self.manifest,
            "\n[[effect.param]]\nid = {id}\nkey = \"p{id}\"\nname = {en}\n{fields}"
        )
        .unwrap();
        writeln!(self.locale_zh, "p{id} = {zh}").unwrap();
        Ok(format!("params.p{id}"))
    }

    fn gradient(&mut self, doc: &crate::Document, g: crate::Gradient) -> Result<(), String> {
        let mut inputs = Vec::new();
        for field in Control::ALL {
            let value = field.components(g);
            let ty = match field {
                Control::ColorA | Control::ColorB => Type::Color,
                Control::Start | Control::End => Type::Vec2,
                Control::Falloff => Type::Float,
            };
            let Some(p) = doc.public_parameters.iter().find(|p| p.id == field.port()) else {
                inputs.push(literal(value, ty));
                continue;
            };
            let fields = match ty {
                Type::Color => color_param(value),
                Type::Vec2 => format!(
                    "type = \"point\"\ndefault = {:?}\nrelative = true",
                    &value[..2]
                ),
                _ => float_param(value[0], [p.min, p.max])?,
            };
            let arg = self.param(field as u32, &p.english_name, &p.name, &fields)?;
            inputs.push(if ty == Type::Vec2 {
                format!("{arg}/size")
            } else {
                arg
            });
        }
        let [a, b, start, end, falloff] = inputs.as_slice() else {
            unreachable!()
        };
        writeln!(self.shader, "fn graph_gradient(uv:vec2f,size:vec2f)->vec4f {{\n    return mix({a},{b},graph_gradient_factor(uv,{start},{end},{falloff},{}u));\n}}", g.mode as u32).unwrap();
        Ok(())
    }
}

pub fn export(bytes: &[u8], options: &Options) -> Result<Source, String> {
    let doc = parse(bytes).ok_or("invalid .baegraph document (maximum 256 KiB)")?;
    for node in &doc.nodes {
        node.operation
            .validate_expression()
            .map_err(|e| format!("{}: {e}", node.id))?;
    }
    let (program, order) =
        build(&doc).ok_or("invalid graph format, connections, types or parameters")?;
    let (id, effect, version) = identifiers(&doc.id, options)?;
    let en = quoted(if doc.english_name.is_empty() {
        &doc.name
    } else {
        &doc.english_name
    })?;
    let zh = quoted(if doc.name.is_empty() {
        &doc.english_name
    } else {
        &doc.name
    })?;
    let (class, category) = if program
        .steps
        .iter()
        .any(|s| matches!(s.operation, Operation::Image { .. }))
    {
        ("filter", "Stylize")
    } else {
        ("generator", "Generate")
    };
    let mut source = Source {
        wgsl_controls: vec![],
        control_count: 0,
        match_name: format!("{id}/{effect}"),
        manifest: format!(
            r#"schema_version = 1
[plugin]
id = "{id}"
version = "{version}"
api = "1.0"
name = {en}

[[effect]]
id = "{effect}"
name = {en}
category = "{category}"
class = "{class}"
implementation = "wgsl"
shader = "graph.wgsl"
"#
        ),
        shader: concat!(include_str!("math.wgsl"), include_str!("plugin.wgsl")).into(),
        locale_zh: format!("[plugin]\nname = {zh}\n[effect.{effect}]\nname = {zh}\n"),
    };
    if program.plan.timed {
        source.manifest.push_str("flags = [\"non-param-vary\"]\n");
    }
    if program.plan.resamples {
        source.manifest.push_str(
            r#"style = "compute"
[effect.roi]
whole_input = true
[[effect.pass]]
entry = "graph_main"
reads = ["input"]
writes = "output"
"#,
        );
        source.shader.push_str(
            r#"
fn graph_sample(p:vec2f)->vec4f {
    let r = bae_rect_input();
    if any(p <= vec2f(r.min)-0.5) || any(p >= vec2f(r.max)+0.5) { return vec4f(0.0); }
    return graph_input(bae_sample_input(p));
}
"#,
        );
    } else {
        source
            .manifest
            .push_str("style = \"pixel\"\nentry = \"graph_pixel\"\n");
    }
    let locale_start = source.locale_zh.len();
    if let Some(g) = program.plan.gradient {
        source.gradient(&doc, g)?;
    }
    let mut bindings = HashMap::new();
    let mut ids = HashSet::new();
    for control in &options.controls {
        let id = control.id;
        if !(1..=i32::MAX as u32).contains(&id)
            || !ids.insert(id)
            || (program.plan.gradient.is_some() && id <= 5)
        {
            return Err(format!("invalid, reserved or duplicate control id {id}"));
        }
        let index = doc
            .nodes
            .iter()
            .position(|n| n.id == control.node)
            .and_then(|i| order[i])
            .ok_or_else(|| format!("unknown constant node {}", control.node))?;
        let fields = match program.steps[index].operation {
            Operation::Color { value } if control.range.is_none() && !control.multiplier => {
                color_param(value)
            }
            Operation::Float { value } => float_param(
                if control.multiplier { 1. } else { value },
                control.range.ok_or("float control requires range")?,
            )?,
            _ => {
                return Err(format!(
                    "expected a float or color constant with matching options for {}",
                    control.node
                ));
            }
        };
        let mut expr = source.param(id, &control.english_name, &control.name, &fields)?;
        if control.multiplier
            && let Operation::Float { value } = program.steps[index].operation
        {
            expr = format!("{value:?}f*{expr}");
        }
        if bindings.insert(index, expr).is_some() {
            return Err(format!("duplicate binding for {}", control.node));
        }
    }
    let wired: HashSet<_> = doc
        .connections
        .iter()
        .map(|c| (c.to.node.as_str(), c.to.port.as_str()))
        .collect();
    for (i, node) in doc.nodes.iter().enumerate() {
        let Operation::Wgsl { inputs, .. } = &node.operation else {
            continue;
        };
        let step = &program.steps[order[i].ok_or("missing WGSL step")?];
        for (row, port) in inputs.iter().enumerate() {
            if !port.public() {
                continue;
            }
            let id = port.disk_id(&node.id);
            // Keep the ID reserved while connected so disconnecting stays safe.
            if !ids.insert(id) || (program.plan.gradient.is_some() && id <= 5) {
                return Err(format!(
                    "{}.{}: reserved or duplicate control id {id}, set a unique id",
                    node.id, port.key
                ));
            }
            if wired.contains(&(node.id.as_str(), port.key.as_str())) {
                continue;
            }
            // The compiler gives each unwired default its own constant step.
            let index = step.args[row].0;
            let (v, ty) = program.steps[index]
                .operation
                .constant()
                .ok_or("missing WGSL default")?;
            let control = port.control.unwrap_or_default();
            let fields = match ty {
                Type::Float => match control {
                    WgslControl::Slider => float_param(v[0], port.limits(v[0]))?,
                    WgslControl::Angle => format!("type = \"angle\"\ndefault = {:?}", v[0]),
                    WgslControl::Checkbox => {
                        format!("type = \"checkbox\"\ndefault = {}", v[0] != 0.)
                    }
                    WgslControl::Popup => {
                        let choices = port
                            .choices
                            .as_ref()
                            .ok_or("missing choices")?
                            .iter()
                            .map(|s| quoted(s))
                            .collect::<Result<Vec<_>, _>>()?
                            .join(", ");
                        format!(
                            "type = \"popup\"\ndefault = {}\nchoices = [{choices}]",
                            v[0] as usize
                        )
                    }
                },
                Type::Color => color_param(v),
                Type::Vec2 => format!(
                    "type = \"point\"\ndefault = {:?}\nrelative = false",
                    &v[..2]
                ),
                Type::Vec3 => format!(
                    "type = \"point3d\"\ndefault = {:?}\nrelative = false",
                    &v[..3]
                ),
                Type::Image => return Err("invalid image control".into()),
            };
            let en = port.english_name.as_deref().unwrap_or(&port.key);
            let zh = port.name.as_deref().unwrap_or(en);
            let arg = source.param(id, en, zh, &fields)?;
            // BAE scales point controls by the current render scale.
            let expr = match ty {
                Type::Float if matches!(control, WgslControl::Checkbox | WgslControl::Popup) => {
                    format!("f32({arg})")
                }
                Type::Vec2 => format!("bae_to_layer({arg})"),
                Type::Vec3 => format!("vec3f(bae_to_layer({arg}.xy),bae_to_layer({arg}.zz).x)"),
                _ => arg,
            };
            bindings.insert(index, expr);
            source.wgsl_controls.push(serde_json::json!({
                "node": node.id, "port": port.key, "id": id, "type": ty,
                "name": zh, "english_name": en, "default": port.default,
                "control": if ty==Type::Float {Some(control)} else {None},
            }));
        }
    }
    if source.control_count > 0 {
        source
            .locale_zh
            .insert_str(locale_start, &format!("[effect.{effect}.params]\n"));
    }
    source.shader.push_str(
        r#"
fn graph_eval(input_color:vec4f,p:vec2i)->vec4f {
let graph_origin = vec2f(frame.layer_bounds.min);
let graph_size = max(vec2f(frame.layer_bounds.max-frame.layer_bounds.min),vec2f(1.0));
let graph_pos = vec2f(p)+vec2f(0.5)-graph_origin;
let graph_uv = graph_pos/graph_size;
"#,
    );
    wgsl::lower(
        &program,
        &mut source.shader,
        wgsl::Target::Plugin(&bindings),
    )
    .ok_or("could not emit WGSL")?;
    source.shader.push_str(if program.plan.resamples {
        r#"
@compute @workgroup_size(8,8)
fn graph_main(@builtin(global_invocation_id) gid:vec3u) {
    let p = bae_target_pixel(gid);
    if !bae_in_target(p) { return; }
    bae_store(p,bae_depth_clamp(graph_eval(bae_load_input(p),p)));
}
"#
    } else {
        r#"
fn graph_pixel(c:vec4f,px:BaePixel)->vec4f {
    return graph_eval(c,px.pos);
}
"#
    });
    Ok(source)
}
