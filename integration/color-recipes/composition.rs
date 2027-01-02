// Included by palette.rs. The two recipes are generated from vector356.
use serde_json::Value as Json;

struct Part {
    id: &'static str,
    key: &'static str,
    value: Option<&'static str>,
    column: f32,
    extra_y: f32,
}

struct Composition {
    parts: &'static [Part],
    edges: &'static [(&'static str, &'static str, &'static str, &'static str)],
    output: (&'static str, &'static str),
}

include!("composition_recipes.rs");

pub(super) fn can_compose(graph: &Graph, a: Socket, b: Socket) -> bool {
    composition_for(graph, a, b).is_some()
}

fn composition_for(graph: &Graph, a: Socket, b: Socket) -> Option<&'static Composition> {
    if a.node == b.node {
        return None;
    }
    match (graph.port_type(a, true)?, graph.port_type(b, false)?) {
        (PortType::Color, PortType::Float)
            if graph.nodes[a.node].operation.kind == "color"
                && graph.nodes[a.node].outputs[a.row] == "value" => Some(&LUMINANCE),
        (PortType::Float, PortType::Color) => Some(&GRAY),
        _ => None,
    }
}

fn socket_id(graph: &Graph, pin: Socket, output: bool) -> (&str, &str) {
    let node = &graph.nodes[pin.node];
    let ports = if output { &node.outputs } else { &node.inputs };
    (&node.id, &ports[pin.row])
}

fn endpoint_label(graph: &Graph, pin: Socket, output: bool) -> String {
    let (id, port) = socket_id(graph, pin, output);
    format!("{id} [{port}]")
}

fn plain_endpoint(value: &Json) -> bool {
    value.as_object().is_some_and(|object| {
        object.len() == 2 && value["node"].is_string() && value["port"].is_string()
    })
}

fn build_composition(
    graph: &Graph,
    a: Socket,
    b: Socket,
    replace: Option<Socket>,
    recipe: &Composition,
) -> Result<Graph, GraphError> {
    let mut doc: Json = serde_json::from_str(&graph.source).map_err(|_| GraphError::Format)?;
    if doc["alpha_mode"] != "straight"
        || !doc["public_parameters"].as_array().is_some_and(Vec::is_empty)
        || doc.as_object().is_none_or(|keys| {
            keys.keys().any(|key| !matches!(key.as_str(), "format" | "format_version" | "id"
                | "name" | "english_name" | "working_space" | "alpha_mode"
                | "nodes" | "connections" | "public_parameters" | "images"))
        })
    {
        return Err(GraphError::Connection);
    }
    let source = socket_id(graph, a, true);
    let target = socket_id(graph, b, false);
    let nodes = doc["nodes"].as_array_mut().ok_or(GraphError::Format)?;
    for node in nodes.iter().filter(|n| {
        n["id"] == source.0 || n["id"] == target.0
            || replace.is_some_and(|pin| n["id"] == graph.nodes[pin.node].id.as_str())
    }) {
        if matches!(node["operation"]["kind"].as_str(), Some("parameter" | "wgsl"))
            || node.get("input_defaults").is_some_and(|defaults| {
                !defaults.as_object().is_some_and(|values| values.is_empty())
            })
            || node.as_object().is_none_or(|keys| {
                keys.keys().any(|key| !matches!(key.as_str(), "id" | "operation" | "version"
                    | "position" | "display_name" | "collapsed" | "input_defaults"))
            })
        {
            return Err(GraphError::Connection);
        }
    }
    let mut used: HashSet<String> = nodes.iter().filter_map(|n| n["id"].as_str().map(str::to_owned)).collect();
    let mut actual = std::collections::HashMap::new();
    let x = graph.nodes[a.node].position[0];
    let y = graph.nodes.iter()
        .map(|node| bounds(node, has_gradient(graph), false).bottom())
        .fold(f32::NEG_INFINITY, f32::max) + 34.;
    for part in recipe.parts {
        let base = format!("cv_{}", part.id);
        let id = if used.insert(base.clone()) {
            base
        } else {
            (1..=used.len() + 1).map(|i| format!("{base}_{i}"))
                .find(|candidate| used.insert(candidate.clone()))
                .ok_or(GraphError::Node)?
        };
        let op = bae_motion::node_graph::template(part.key).ok_or(GraphError::Node)?;
        let mut operation = serde_json::to_value(op).map_err(|_| GraphError::Node)?;
        if let Some(value) = part.value {
            operation["value"] = serde_json::from_str(value).map_err(|_| GraphError::Node)?;
        }
        nodes.push(json!({"id": id, "operation": operation, "version": 1,
            "position": [x + part.column * 260., y + part.extra_y]}));
        actual.insert(part.id, id);
    }

    let connections = doc["connections"].as_array_mut().ok_or(GraphError::Format)?;
    let mut occupied = connections.iter().enumerate()
        .filter(|(_, edge)| edge["to"]["node"] == target.0 && edge["to"]["port"] == target.1);
    let old_index = match (occupied.next(), replace) {
        (None, None) => None,
        (Some((index, edge)), Some(pin)) => {
            let original = socket_id(graph, pin, true);
            if occupied.next().is_some()
                || !edge.as_object().is_some_and(|fields| fields.len() == 2)
                || !plain_endpoint(&edge["from"]) || !plain_endpoint(&edge["to"])
                || edge["from"]["node"] != original.0 || edge["from"]["port"] != original.1
            {
                return Err(GraphError::Connection);
            }
            Some(index)
        }
        _ => return Err(GraphError::Connection),
    };
    let edge = |from: (&str, &str), to: (&str, &str)| json!({
        "from": {"node": from.0, "port": from.1},
        "to": {"node": to.0, "port": to.1},
    });
    for &(from, output, to, input) in recipe.edges {
        let start = if from.is_empty() { source } else { (actual[from].as_str(), output) };
        connections.push(edge(start, (actual[to].as_str(), input)));
    }
    let end = edge((actual[recipe.output.0].as_str(), recipe.output.1), target);
    if let Some(i) = old_index {
        connections[i] = end;
    } else {
        connections.push(end);
    }
    if let Some(pin) = replace
        && !connections.iter().any(|edge| edge["from"]["node"] == graph.nodes[pin.node].id.as_str())
    {
        return Err(GraphError::Connection);
    }
    let bytes = serde_json::to_vec(&doc).map_err(|_| GraphError::Format)?;
    let draft = Graph::parse(&bytes)?;
    if draft.plan.is_none() || !draft.editable() {
        return Err(GraphError::Connection);
    }
    Ok(draft)
}

impl GraphPanel {
    fn composition_allowed(&self) -> bool {
        !self.effects.is_layout_copy()
            && !self.effects.linked_document()
            && !self.effects.busy()
            && self.wgsl.is_none()
            && self.color_edit.is_none()
            && !self.editing_gradient
            && self.effects.workspace_source().is_ok_and(|(scene, _)| scene.groups.is_empty())
    }

    // True suppresses the original list while confirming or when the target
    // is occupied. Individual channel actions keep their existing behavior.
    fn composition_menu(&mut self, ui: &mut Ui, a: Socket, b: Socket) -> bool {
        let old = self.graph.wires.iter().find_map(|&(from, to)| (to == b).then_some(from));
        let Some(recipe) = composition_for(&self.graph, a, b) else {
            return false;
        };
        if !self.composition_allowed() {
            ui.colored_label(paint::WARNING, local(
                "请在独立普通图中结束其他编辑，并检查分组",
                "Finish active edits and check groups in a detached graph",
            ));
            return old.is_some() || self.graph.port_type(b, false) == Some(PortType::Color);
        }
        let gray = self.graph.port_type(b, false) == Some(PortType::Color);
        if self.palette.composition_stage == 0 {
            let caption = if gray {
                local("不透明灰度 · 2 个节点", "Opaque gray · 2 nodes")
            } else {
                local("确认直色 sRGB → 相对亮度 · 5 个节点", "Confirm straight sRGB → luminance · 5 nodes")
            };
            if ui.button(caption).clicked() {
                self.palette.composition_stage = 1;
                ui.ctx().request_repaint();
                return true;
            }
            return old.is_some() || gray;
        }

        ui.label(format!("{} → {}", endpoint_label(&self.graph, a, true),
            endpoint_label(&self.graph, b, false)));
        let stage = self.palette.composition_stage;
        let confirmed = if stage == 1 {
            ui.label(if gray {
                local("RGB 共用数值，A = 1。", "RGB share the scalar and A = 1.")
            } else {
                local("仅确认颜色为直色 sRGB 时使用。解码一次，忽略 A。",
                    "Use only for confirmed straight sRGB. Decode once and ignore alpha.")
            });
            ui.button(if gray { local("继续", "Continue") }
                else { local("确认直色 sRGB", "Confirm straight sRGB") }).clicked()
        } else if let Some(pin) = old {
            ui.label(local("替换以下原线？", "Replace the existing wire?"));
            ui.label(format!("{} → {}", endpoint_label(&self.graph, pin, true),
                endpoint_label(&self.graph, b, false)));
            ui.button(local("替换并插入", "Replace and insert")).clicked()
        } else {
            ui.close();
            return true;
        };
        if ui.button(local("取消", "Cancel")).clicked()
            || ui.input_mut(|input| input.consume_key(Modifiers::NONE, Key::Escape))
        {
            ui.close();
            return true;
        }
        if confirmed {
            if stage == 1 && old.is_some() {
                self.palette.composition_stage = 2;
            } else {
                match build_composition(&self.graph, a, b, old, recipe) {
                    Ok(draft) => {
                        self.selected = vec![self.graph.nodes.len() + recipe.parts.iter()
                            .position(|p| p.id == recipe.output.0).unwrap_or(0)];
                        self.edit(Ok(draft));
                        self.view = None;
                    }
                    Err(error) => self.error = Some(error),
                }
                ui.close();
            }
            ui.ctx().request_repaint();
        }
        true
    }
}
