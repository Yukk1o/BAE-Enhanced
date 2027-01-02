// The caller supplies the panel's content area between the actual toolbars.
#[derive(Clone, Copy)]
struct PickerLayout {
    position: Pos2,
    size: Vec2,
    sidebar: f32,
}

impl PickerLayout {
    fn new(area: Rect, anchor: Rect, rail: bool) -> Option<Self> {
        let safe = area.shrink(4.);
        let frame = 16.;
        if safe.width() < 112. || safe.height() < 46. {
            return None;
        }
        let sidebar = if bae_ui::i18n::lang() == Lang::Zh { 116. } else { 154. };
        let sidebar = if rail && safe.width() >= sidebar + 240. + frame && safe.height() >= 324. {
            sidebar
        } else {
            0.
        };
        let width = if sidebar > 0. { sidebar + 240. } else { safe.width().min(286.) - frame };
        let size = vec2(width, safe.height().min(358.) - frame);
        let outer = size + Vec2::splat(frame);
        let below = (anchor.bottom() + 3.).max(safe.top());
        let above = (anchor.top() - 3.).min(safe.bottom()) - outer.y;
        let y = if below + outer.y <= safe.bottom() { below } else { above };
        let position = pos2(
            anchor.left().min(safe.right() - outer.x).max(safe.left()),
            y.min(safe.bottom() - outer.y).max(safe.top()),
        );
        Some(Self { position, size, sidebar })
    }

    fn attach<'a>(self, popup: Popup<'a>) -> Popup<'a> {
        popup.at_position(self.position)
            .align(egui::RectAlign::BOTTOM_START)
            .align_alternatives(&[])
            .gap(0.)
    }
}

fn picker_search(
    ui: &mut Ui,
    query: &mut String,
    width: f32,
    purpose: Option<purpose::Filter>,
    compact: bool,
) -> (Response, bool) {
    let search = |ui: &mut Ui, query: &mut String, width| {
        bae_ui::widgets::search_field(ui, query, width).on_hover_text(tr("Search nodes"))
    };
    let Some(purpose) = purpose else {
        return (search(ui, query, width), false);
    };
    let category = |ui: &mut Ui, width| {
        let label = format!("{} ▾", purpose.name());
        ui.add_sized([width, 22.], egui::Button::new(&label).truncate())
            .on_hover_text(label).clicked()
    };
    if compact {
        ui.horizontal(|ui| {
            let left = width * 0.47;
            let right = width - left - ui.spacing().item_spacing.x;
            (search(ui, query, left), category(ui, right))
        }).inner
    } else {
        (search(ui, query, width), category(ui, width))
    }
}

fn picker_scroll(height: f32, id: impl std::hash::Hash) -> egui::ScrollArea {
    egui::ScrollArea::vertical()
        .id_salt(id)
        .min_scrolled_height(0.)
        .max_height(height)
        .auto_shrink([false, false])
}
