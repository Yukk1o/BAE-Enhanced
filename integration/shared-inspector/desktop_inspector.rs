// Included by chrome.rs. Native controls use the same view states as the web adapter.

pub(super) fn inspector_source(graph: &Graph, target: Socket) -> Option<String> {
    let (from, _) = graph.wires.iter().find(|(_, to)| *to == target)?;
    let node = graph.nodes.get(from.node)?;
    Some(format!("{}.{}", node.id, node.outputs.get(from.row)?))
}

fn inspector_row(ui: &mut Ui, name: &str, key: &str, source: Option<&str>, editable: bool) {
    ui.horizontal_wrapped(|ui| {
        ui.label(name).on_hover_text(key);
        if let Some(source) = source {
            ui.colored_label(color::ACCENT, source).on_hover_text(tr("Connected"));
        } else if editable {
            ui.weak(tr("Wire required"));
        } else {
            ui.weak(inspector_text("只读", "Read only"));
        }
    });
}

fn inspector_hot_number(ui: &mut Ui, field: &mut f32, speed: f64, unit: &str) {
    let mut value = f64::from(*field);
    let width = ui.available_width().max(1.);
    let enter = ui.input(|i| i.key_pressed(egui::Key::Enter));
    let display = |n: f64| (n as f32).to_string();
    let parse = |text: &str| enter.then(|| bae_ui::widgets::eval(text)).flatten();
    let response = ui.add(bae_ui::widgets::HotNumber::new(&mut value)
        .field_width(width)
        .speed(speed)
        .decimals(4)
        .suffix(unit)
        .range(-1.0e7..=1.0e7)
        .text(&display, &parse));
    if response.changed() {
        *field = value as f32;
    }
}

pub(super) fn inspector_drag_number(ui: &mut Ui, value: &mut f32, width: f32, speed: f64, unit: &str) {
    let width = width.min(ui.available_width()).max(1.);
    let enter = ui.input(|i| i.key_pressed(egui::Key::Enter));
    // Keep egui's numeric grammar while cancelling typed text on ordinary focus loss.
    let parse = move |text: &str| {
        if !enter {
            return None;
        }
        text.chars().filter(|c| !c.is_whitespace())
            .map(|c| if c == '−' { '-' } else { c })
            .collect::<String>().parse().ok()
    };
    ui.add_sized([width, 22.], egui::DragValue::new(value)
        .speed(speed)
        .suffix(unit)
        .custom_formatter(|n, _| (n as f32).to_string())
        .custom_parser(parse)
        .update_while_editing(false));
}

pub(super) fn inspector_text(zh: &'static str, en: &'static str) -> &'static str {
    if bae_ui::i18n::lang() == Lang::Zh { zh } else { en }
}
