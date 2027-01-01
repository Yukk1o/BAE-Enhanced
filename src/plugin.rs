//! Export a validated graph to a standalone BAE API 1.0 effect. This module
//! does not need a filesystem, a BAE installation or a graphics device.
use crate::{Control, Operation, Type, WgslControl, build_at, parse, wgsl};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fmt::Write;

#[derive(Clone, Debug, Default, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields)]
pub struct Options {
    pub id: Option<String>,
    pub effect_id: Option<String>,
    pub version: Option<String>,
    pub controls: Vec<Binding>,
    pub wgsl_ids: Vec<PortId>,
}

/// Explicit disk IDs keep animated controls stable when nodes are reordered.
#[derive(Clone, Debug, Deserialize, Serialize)]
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

/// The profile is the plugin's persistent identity map. Desktop graphs keep their
/// native parameter IDs. Even disconnected and retired ports reserve their numbers.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PortId {
    pub node: String,
    pub port: String,
    pub id: u32,
}

type PortIds = BTreeMap<(String, String), u32>;

fn parameter_ids(
    doc: &crate::Document,
    options: &Options,
    gradient: bool,
) -> Result<PortIds, String> {
    let mut ids = PortIds::new();
    let mut used = HashSet::new();
    let mut reserve = |id: u32| {
        if !(1..=MAX_DISK_ID).contains(&id) || (gradient && id <= 5) || !used.insert(id) {
            return Err(format!(
                "invalid, reserved or duplicate control id {id} (expected 1..={MAX_DISK_ID} for .aep)"
            ));
        }
        Ok(())
    };
    for binding in &options.controls {
        reserve(binding.id)?;
    }
    for binding in &options.wgsl_ids {
        let key = (binding.node.clone(), binding.port.clone());
        if !crate::valid_id(&binding.node)
            || !crate::custom::valid_key(&binding.port)
            || ids.insert(key, binding.id).is_some()
        {
            return Err(format!(
                "invalid or duplicate WGSL binding {}.{}",
                binding.node, binding.port
            ));
        }
        reserve(binding.id)?;
    }
    for node in &doc.nodes {
        let Operation::Wgsl { inputs, .. } = &node.operation else {
            continue;
        };
        for input in inputs.iter().filter(|p| p.public()) {
            let key = (node.id.clone(), input.key.clone());
            if ids.contains_key(&key) {
                continue;
            }
            // Honour explicit short numbers in the graph. Larger numbers are
            // native identities only and get fresh plugin numbers, never prefixes.
            let id = input.id.filter(|n| *n <= MAX_DISK_ID).unwrap_or(0);
            if id != 0 {
                reserve(id)?;
            }
            ids.insert(key, id);
        }
    }
    let mut vacant = (101..=MAX_DISK_ID).filter(|n| !used.contains(n));
    for id in ids.values_mut().filter(|n| **n == 0) {
        *id = vacant.next().ok_or("no free .aep parameter ID")?;
    }
    Ok(ids)
}

#[derive(Debug)]
pub struct Source {
    /// Retain this profile for later exports of the same effect.
    pub profile: Options,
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
        Type::Image | Type::Mat4 | Type::Field | Type::Instances | Type::Shape => {
            unreachable!("connection-only types have no literal")
        }
    }
}

fn quoted(name: &str) -> Result<String, String> {
    if name.trim().is_empty() || name.chars().any(char::is_control) {
        return Err("expected a nonempty single-line name".into());
    }
    serde_json::to_string(name).map_err(|e| e.to_string())
}

const MAX_MATCH_NAME: usize = 31;
const MAX_DISK_ID: u32 = 9_999_999;

fn identifiers(
    graph_id: &str,
    options: &Options,
    wgsl: bool,
) -> Result<(String, String, String), String> {
    let effect = options.effect_id.as_deref().unwrap_or("graph");
    let id = options.id.clone().unwrap_or_else(|| {
        // Keep existing short non-WGSL names. Compiled WGSL ports use a
        // separate namespace so old projects never bind to the new disk IDs.
        if graph_id.split('_').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        }) {
            let prefix = if wgsl { "local.fx" } else { "local.baegraph" };
            let name = format!("{prefix}.{}", graph_id.replace('_', "."));
            if name.len() + 1 + effect.len() <= MAX_MATCH_NAME {
                return name;
            }
        }
        // A compact, case-sensitive local *plugin* identity. Never truncate
        // two long graph IDs to a common prefix. Public IDs are author-supplied.
        let key = graph_id.bytes().fold(0xcbf29ce484222325u64, |hash, b| {
            (hash ^ u64::from(b)).wrapping_mul(0x100000001b3)
        });
        let kind = if wgsl { 'w' } else { 'g' };
        format!("local.{kind}{key:016x}")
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
    if id.len() + effect.len() + 1 > MAX_MATCH_NAME {
        return Err(format!(
            "plugin_id/effect_id must fit in {MAX_MATCH_NAME} ASCII characters for .aep, choose a shorter ID"
        ));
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
    // Validate native identities independently. A pinned plugin port can use
    // a different ID from the source graph. Check plugin collisions below.
    let (program, order) = build_at(&doc, None)?;
    if program
        .steps
        .iter()
        .any(|s| matches!(s.operation, crate::Operation::NeighborhoodGlow {}))
    {
        return Err("Neighborhood Glow needs multiple desktop passes. Stock plugin export is unsupported. Save the editable .baegraph.".into());
    }
    if program
        .steps
        .iter()
        .any(|step| matches!(step.operation, crate::Operation::LayerOver {}))
    {
        return Err("Layer Over requires BAE Enhanced. Save the editable .baegraph instead of exporting a stock plugin.".into());
    }
    if program
        .steps
        .iter()
        .any(|step| matches!(step.operation, crate::Operation::ApplyMask {}))
    {
        return Err("Apply Mask requires BAE Enhanced. Save the editable .baegraph instead of exporting a stock plugin.".into());
    }
    if program
        .steps
        .iter()
        .any(|step| step.operation.minimum_version() >= 7)
    {
        return Err("Field and Instances require BAE Enhanced. Save the editable .baegraph instead of exporting a stock plugin.".into());
    }
    if program.plan.camera {
        return Err("Live composition camera data requires BAE Enhanced. Stock BAE WGSL plugins cannot read the camera. Save this graph as .baegraph.".into());
    }
    let disk_ids = parameter_ids(&doc, options, program.plan.gradient.is_some())?;
    // The legacy exporter stored native numbers directly. Never republish
    // a different control layout under that identity by accident.
    if options
        .id
        .as_deref()
        .is_some_and(|id| id.starts_with("local.baegraph.") || id.starts_with("local.baegraph-x.g"))
        && program.controls.iter().any(|p| {
            disk_ids[&(p.node.clone(), p.input.key.clone())] != p.id
                && !options
                    .wgsl_ids
                    .iter()
                    .any(|b| b.node == p.node && b.port == p.input.key)
        })
    {
        return Err("Legacy WGSL profile needs explicit wgsl_ids for renumbered ports. Keep the old profile and verify its controls or publish under a new --id".into());
    }
    let (id, effect, version) = identifiers(&doc.id, options, !disk_ids.is_empty())?;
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
        profile: Options {
            id: Some(id.clone()),
            effect_id: Some(effect.clone()),
            version: Some(version.clone()),
            controls: options.controls.clone(),
            wgsl_ids: disk_ids
                .iter()
                .map(|((node, port), &id)| PortId {
                    node: node.clone(),
                    port: port.clone(),
                    id,
                })
                .collect(),
        },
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
    for control in &options.controls {
        let id = control.id;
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
    for parameter in &program.controls {
        let port = &parameter.input;
        let id = disk_ids[&(parameter.node.clone(), port.key.clone())];
        let index = parameter.step;
        let (v, ty) = (parameter.default, port.ty);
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
            Type::Image | Type::Mat4 | Type::Field | Type::Instances | Type::Shape => {
                return Err("invalid connection-only control".into());
            }
        };
        let (en, zh) = parameter.names();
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
            "node": parameter.node, "port": port.key, "id": id, "native_id": parameter.id, "type": ty,
            "name": zh, "english_name": en, "default": port.default,
            "control": if ty==Type::Float {Some(control)} else {None},
        }));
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
