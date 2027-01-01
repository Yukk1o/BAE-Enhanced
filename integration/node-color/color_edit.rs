//! Node defaults are straight RGBA. Only painting and explicit hex input use bytes.
use super::*;
use bae_ui::color_picker::{Channel, PickerColor, color32, hsb_to_rgb, parse_hex, to_hex};
use egui::{Id, Painter};

pub(super) enum Target {
    Solid(usize),
    Ramp(Control),
    Input(usize, String),
}

pub(super) struct Session {
    id: Id,
    anchor: Rect,
    selection: Vec<usize>,
    source: String,
    target: Target,
    original: [f32; 4],
    rgba: [f32; 4],
    picker: PickerColor,
    fields: [String; 4],
    hex: String,
    graph: Option<Graph>,
    wgsl: Option<wgsl::Draft>,
    invalid: bool,
}

fn rgb([r, g, b, _]: [f32; 4]) -> [f64; 3] {
    [r, g, b].map(f64::from)
}

fn code(v: [f32; 4]) -> String {
    format!("#{}", to_hex(rgb(v)))
}

pub(super) fn hint(name: &str, rgba: [f32; 4]) -> String {
    format!("{} · {} · {:.2}%", tr(name), code(rgba), 100. * rgba[3])
}

pub(super) fn solid_rect(card: Card, z: f32) -> Rect {
    Rect::from_center_size(card.socket(0, false, z) + vec2(41. * z, 0.), vec2(56., 13.) * z)
}

pub(super) fn checker(p: &Painter, rect: Rect) {
    if !rect.is_positive() || !p.clip_rect().intersects(rect) {
        return;
    }
    let p = p.with_clip_rect(p.clip_rect().intersect(rect));
    p.rect_filled(rect, 0., Color32::from_gray(72));
    for y in 0..(rect.height() / 6.).ceil() as usize {
        for x in ((y % 2)..(rect.width() / 6.).ceil() as usize).step_by(2) {
            let pos = rect.min + vec2(x as f32, y as f32) * 6.;
            p.rect_filled(Rect::from_min_size(pos, Vec2::splat(6.)), 0., Color32::from_gray(120));
        }
    }
}

pub(super) fn paint_chip(p: &Painter, rect: Rect, value: [f32; 4]) {
    checker(p, rect);
    let [r, g, b, a] = value.map(|c| (c * 255.).round() as u8);
    theme::paint_true_color(p, rect, Color32::from_rgba_unmultiplied(r, g, b, a));
}

pub(super) fn chip(ui: &mut Ui, tip: &str, rgba: [f32; 4], size: Vec2) -> egui::Response {
    let (rect, response) = ui.allocate_exact_size(size, Sense::click());
    paint_chip(ui.painter(), rect, rgba);
    let border = if response.hovered() || response.has_focus() { color::ACCENT } else { color::DIVIDER };
    ui.painter().rect_stroke(rect, 2., Stroke::new(1., border), StrokeKind::Inside);
    response.on_hover_cursor(egui::CursorIcon::PointingHand).on_hover_text(hint(tip, rgba))
}

pub(super) fn preview<'a>(
    edit: &'a Option<Session>, graph: &'a Graph, wgsl: &'a Option<wgsl::Draft>,
) -> (&'a Graph, Option<&'a wgsl::Draft>) {
    let active = edit.as_ref().filter(|s| s.source == graph.source);
    (active.and_then(|s| s.graph.as_ref()).unwrap_or(graph),
     active.and_then(|s| s.wgsl.as_ref()).or(wgsl.as_ref()))
}

// Patch the specific components only. Avoid converting unaffected JSON numbers
// to f32 and back, including an HDR channel on an alpha-only edit.
fn candidate(graph: &Graph, target: &Target, old: [f32; 4], next: [f32; 4]) -> Option<Graph> {
    let mut doc: serde_json::Value = serde_json::from_str(&graph.source).ok()?;
    let patch = |slot: &mut serde_json::Value| -> Option<()> {
        let values = slot.as_array_mut()?;
        if values.len() != 4 { return None; }
        for i in 0..4 {
            if old[i] != next[i] { values[i] = json!(next[i]); }
        }
        Some(())
    };
    match target {
        Target::Solid(i) => {
            if graph.nodes.get(*i)?.operation.kind != "color" { return None; }
            patch(&mut doc["nodes"][*i]["operation"]["value"])?;
        }
        Target::Ramp(control) => {
            let key = control.port();
            let mut nodes = doc["nodes"].as_array_mut()?.iter_mut()
                .filter(|n| n["operation"]["kind"] == "gradient");
            let node = nodes.next()?;
            if nodes.next().is_some() { return None; }
            patch(&mut node["input_defaults"][key]["value"])?;
            for p in doc["public_parameters"].as_array_mut()? {
                if p["id"] == key { patch(&mut p["default"])?; }
            }
        }
        Target::Input(..) => return None,
    }
    let result = Graph::parse(&serde_json::to_vec(&doc).ok()?).ok()?;
    if graph.plan.is_some() && result.plan.is_none() { return None; }
    Some(result)
}

impl GraphPanel {
    pub(super) fn preview_gradient(&self) -> Option<Gradient> {
        self.color_edit.as_ref()?.graph.as_ref()?.plan?.gradient
    }

    pub(super) fn open_color(&mut self, ui: &Ui, target: Target, rgba: [f32; 4], anchor: Rect) {
        if !self.graph.editable() || self.color_edit.is_some() { return; }
        self.drag = None;
        self.color_edit = Some(Session {
            id: ui.id().with(("node-color", ui.ctx().cumulative_pass_nr())),
            anchor, target, selection: self.selected.clone(), source: self.graph.source.clone(),
            original: rgba, rgba, picker: PickerColor::from_rgb(rgb(rgba)),
            fields: rgba.map(|v| v.to_string()), hex: code(rgba),
            graph: None, wgsl: None, invalid: false,
        });
        ui.ctx().request_repaint();
    }

    pub(super) fn color_dialog(&mut self, ui: &Ui) {
        let Some(mut edit) = self.color_edit.take() else { return };
        if self.selected != edit.selection || self.graph.source != edit.source || self.effects.busy() {
            return;
        }
        let ctx = ui.ctx();
        let bounds = ctx.content_rect().shrink(10.);
        let width = (bounds.width() - 24.).clamp(1., 296.);
        let a = edit.anchor;
        let x = if a.right() + width + 30. <= bounds.right() { a.right() + 6. }
            else { a.left() - width - 30. };
        let area = egui::Area::new(edit.id).order(egui::Order::Foreground)
            .kind(egui::UiKind::Modal).sense(Sense::hover()).fixed_pos(pos2(x, a.top()))
            .constrain_to(bounds);
        let escape = ctx.input(|i| i.key_pressed(egui::Key::Escape));
        let mut accept = false;
        let mut cancel = false;
        let modal = egui::Modal::new(edit.id).area(area).backdrop_color(Color32::TRANSPARENT)
            .show(ctx, |ui| {
                ui.set_width(width);
                egui::ScrollArea::vertical().max_height((bounds.height() - 24.).max(1.))
                    .auto_shrink([false, true]).show(ui, |ui| {
                        let before = edit.rgba;
                        let valid = edit.controls(ui);
                        if before != edit.rgba {
                            edit.graph = None;
                            edit.wgsl = None;
                            edit.invalid = false;
                            if edit.rgba != edit.original {
                                match &edit.target {
                                    Target::Input(i, key) => {
                                        edit.wgsl = self.graph.nodes.get(*i).and_then(|n|
                                            wgsl::Draft::with_color(self.wgsl.as_ref(), n, key, edit.rgba));
                                        edit.invalid = edit.wgsl.is_none();
                                    }
                                    _ => {
                                        edit.graph = candidate(&self.graph, &edit.target, edit.original, edit.rgba);
                                        edit.invalid = edit.graph.is_none();
                                    }
                                }
                            }
                            ctx.request_repaint();
                        }
                        if !valid || edit.invalid {
                            ui.colored_label(paint::WARNING, tr("Invalid color or binding"));
                        }
                        ui.horizontal(|ui| {
                            cancel = ui.button(tr("Cancel")).clicked();
                            accept = ui.add_enabled(valid && !edit.invalid, egui::Button::new(tr("OK"))).clicked();
                        });
                    });
            });
        if cancel || escape || modal.should_close() {
            ctx.request_repaint();
        } else if accept {
            if let Some(graph) = edit.graph {
                self.editing_gradient = false;
                self.edit(Ok(graph));
            } else if let Some(draft) = edit.wgsl {
                // WGSL keeps its existing explicit Apply changes boundary.
                self.wgsl = Some(draft);
                self.inspector = true;
            }
            ctx.request_repaint();
        } else {
            self.color_edit = Some(edit);
        }
    }
}

fn track(ui: &mut Ui, height: f32) -> (Rect, Option<Vec2>) {
    let (rect, response) = ui.allocate_exact_size(vec2(ui.available_width().max(1.), height), Sense::click_and_drag());
    let value = response.interact_pointer_pos()
        .filter(|_| response.clicked() || response.dragged() || response.is_pointer_button_down_on())
        .map(|p| ((p - rect.min) / rect.size()).clamp(Vec2::ZERO, Vec2::splat(1.)));
    (rect, value)
}

fn marker(ui: &Ui, rect: Rect, t: f32) {
    let x = rect.left() + rect.width() * t.clamp(0., 1.);
    ui.painter().vline(x, rect.y_range(), Stroke::new(4., Color32::BLACK));
    ui.painter().vline(x, rect.y_range(), Stroke::new(2., Color32::WHITE));
}

impl Session {
    fn update_rgb(&mut self, picker: PickerColor) {
        self.picker = picker;
        for i in 0..3 {
            self.rgba[i] = picker.rgb[i] as f32;
            self.fields[i] = self.rgba[i].to_string();
        }
        self.hex = code(self.rgba);
    }

    fn controls(&mut self, ui: &mut Ui) -> bool {
        ui.spacing_mut().item_spacing = vec2(6., 6.);
        ui.columns(2, |cols| {
            for (col, (title, rgba)) in cols.iter_mut().zip([("Original color", self.original), ("Current color", self.rgba)]) {
                col.label(tr(title));
                let (r, _) = col.allocate_exact_size(vec2(col.available_width(), 21.), Sense::hover());
                paint_chip(col.painter(), r, rgba);
            }
        });
        let (field, input) = track(ui, 148.);
        if let Some(p) = input {
            self.update_rgb(self.picker.at_field(Channel::Hue, [p.x as f64, 1. - p.y as f64]));
        }
        let [h, s, v] = self.picker.hsb;
        let mut mesh = theme::true_color_mesh(ui.ctx());
        for j in 0..=12 {
            for i in 0..=12 {
                let x = i as f32 / 12.;
                let y = j as f32 / 12.;
                let color = color32(hsb_to_rgb([h, x as f64, 1. - y as f64]));
                mesh.vertices.push(theme::true_color_vertex(field.min + field.size() * vec2(x, y), color));
                if i > 0 && j > 0 {
                    let k = j * 13 + i;
                    mesh.add_triangle(k-14, k-13, k);
                    mesh.add_triangle(k-14, k, k-1);
                }
            }
        }
        ui.painter().add(mesh);
        let handle = field.min + field.size() * vec2(s as f32, 1. - v as f32);
        ui.painter().circle_stroke(handle, 5., Stroke::new(3., Color32::BLACK));
        ui.painter().circle_stroke(handle, 5., Stroke::new(1.5, Color32::WHITE));
        for hue in [true, false] {
            ui.label(tr(if hue { "Hue" } else { "Opacity" }));
            let (r, input) = track(ui, 16.);
            if let Some(p) = input {
                if hue {
                    self.update_rgb(self.picker.at_slider(Channel::Hue, p.x as f64));
                } else {
                    self.rgba[3] = p.x;
                    self.fields[3] = p.x.to_string();
                }
            }
            if !hue { checker(ui.painter(), r); }
            let mut bar = theme::true_color_mesh(ui.ctx());
            for i in 0..=36 {
                let t = i as f32 / 36.;
                let color = if hue { color32(hsb_to_rgb([360. * t as f64, 1., 1.])) }
                    else { color32(rgb(self.rgba)).linear_multiply(t) };
                for y in [r.top(), r.bottom()] {
                    bar.vertices.push(theme::true_color_vertex(pos2(r.left() + t * r.width(), y), color));
                }
                let k = i * 2;
                if i > 0 {
                    bar.add_triangle(k-2, k-1, k);
                    bar.add_triangle(k-1, k, k+1);
                }
            }
            ui.painter().add(bar);
            marker(ui, r, if hue { self.picker.hsb[0] as f32 / 360. } else { self.rgba[3] });
        }
        for pair in 0..2 {
            ui.columns(2, |cols| {
                for (col, ui) in cols.iter_mut().enumerate() {
                    let i = 2 * pair + col;
                    ui.horizontal(|ui| {
                        ui.label(["R", "G", "B", "A"][i]);
                        if ui.text_edit_singleline(&mut self.fields[i]).changed()
                            && let Some(v) = number(&self.fields[i])
                        {
                            self.rgba[i] = v;
                            if i < 3 {
                                self.picker = PickerColor::from_rgb(rgb(self.rgba));
                                self.hex = code(self.rgba);
                            }
                        }
                    });
                }
            });
        }
        ui.horizontal(|ui| {
            ui.label("HEX");
            if ui.text_edit_singleline(&mut self.hex).changed()
                && self.valid_hex() && !self.hex.eq_ignore_ascii_case(&code(self.rgba))
                && let Some(v) = parse_hex(&self.hex)
            {
                self.update_rgb(PickerColor::from_rgb(v));
            }
        });
        self.valid_hex() && self.fields.iter().all(|s| number(s).is_some())
    }

    fn valid_hex(&self) -> bool {
        self.hex.len() == 7 && self.hex.starts_with('#') && self.hex.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
    }
}

fn number(value: &str) -> Option<f32> {
    value.trim().parse::<f32>().ok().filter(|v| v.is_finite() && v.abs() <= 1.0e7)
}
