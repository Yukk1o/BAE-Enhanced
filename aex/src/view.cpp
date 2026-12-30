#include "panel.hpp"

#include <objidl.h>
#include <gdiplus.h>
#include <algorithm>
#include <array>
#include <cmath>

namespace bae::ui {
namespace {
namespace GP = Gdiplus;
using Color = unsigned;
constexpr Color bg = 0x161616, toolbar = 0x1e1e1e, line = 0x383838;
constexpr Color ink = 0xd5d5d5, secondary = 0xababad, dim = 0x858589;
constexpr Color blue = 0x78b6fa, focus = 0x2396ed, danger = 0xf5ad75;
constexpr int top = 33, footer = 33, row = 25, header = 27;

Color tint(Kind k) {
    switch (k) {
    case Kind::point:
    case Kind::point3: return 0xc8a3fd;
    case Kind::color: return 0x65e2bc;
    case Kind::angle:
    case Kind::menu: return 0xf6bf78;
    case Kind::toggle: return 0xe996ac;
    case Kind::layer: return 0x9cdb86;
    default: return blue;
    }
}
GP::Color rgb(Color c) { return GP::Color(0xff000000u | c); }
float f(int x) { return static_cast<float>(x); }
bool contains(View text, View q) {
    return q.empty() || (!text.empty() && FindStringOrdinal(
        FIND_FROMSTART, text.data(), static_cast<int>(text.size()),
        q.data(), static_cast<int>(q.size()), TRUE) >= 0);
}

struct Painter {
    GP::Graphics g;
    GP::Font regular{L"Microsoft YaHei UI", 12, GP::FontStyleRegular, GP::UnitPixel};
    GP::Font heavy{L"Microsoft YaHei UI", 12, GP::FontStyleBold, GP::UnitPixel};
    GP::StringFormat format;
    Model& m;
    const Snapshot& s;
    int w, h, bottom;
    Painter(HDC dc, int width, int height, int dpi, Model& model)
        : g(dc), m(model), s(m.snapshot), w(width), h(height), bottom(h - footer) {
        g.SetPageUnit(GP::UnitPixel);
        g.ScaleTransform(f(dpi) / 96.f, f(dpi) / 96.f);
        g.SetSmoothingMode(GP::SmoothingModeAntiAlias);
        g.SetTextRenderingHint(GP::TextRenderingHintClearTypeGridFit);
        format.SetFormatFlags(GP::StringFormatFlagsNoWrap);
        format.SetTrimming(GP::StringTrimmingEllipsisCharacter);
        format.SetLineAlignment(GP::StringAlignmentCenter);
    }
    void fill(int x, int y, int width, int height, Color c) {
        if (width <= 0 || height <= 0) return;
        GP::SolidBrush b(rgb(c));
        g.FillRectangle(&b, x, y, width, height);
    }
    void rounded(int x, int y, int width, int height, int r, Color c, Color border) {
        if (width < r * 2 || height < r * 2) return;
        GP::GraphicsPath path;
        const int d = 2 * r;
        path.AddArc(x, y, d, d, 180, 90);
        path.AddArc(x + width - d, y, d, d, 270, 90);
        path.AddArc(x + width - d, y + height - d, d, d, 0, 90);
        path.AddArc(x, y + height - d, d, d, 90, 90);
        path.CloseFigure();
        GP::SolidBrush brush(rgb(c));
        GP::Pen pen(rgb(border));
        g.FillPath(&brush, &path);
        g.DrawPath(&pen, &path);
    }
    void text(View t, int x, int y, int width, int ht, Color c = ink,
              GP::StringAlignment align = GP::StringAlignmentNear, bool bold = false) {
        if (t.empty() || width < 5 || ht < 1) return;
        GP::SolidBrush b(rgb(c));
        format.SetAlignment(align);
        g.DrawString(t.data(), static_cast<int>(t.size()), bold ? &heavy : &regular,
                     GP::RectF(f(x), f(y), f(width), f(ht)), &format, &b);
    }
    void stroke(int x, int y, int x2, int y2, Color c, float thickness = 1.4f) {
        GP::Pen p(rgb(c), thickness);
        g.DrawLine(&p, x, y, x2, y2);
    }
    void cable(int x, int y, int end_x, int end_y, Color c) {
        GP::Pen p(rgb(c), 1.35f);
        const int mid = std::max(32, std::abs(end_x - x) / 2);
        g.DrawBezier(&p, x, y, x + mid, y, end_x - mid, end_y, end_x, end_y);
    }
    void socket(int x, int y, Color color, bool connected, bool hovered = false) {
        int r = hovered ? 6 : 5;
        GP::SolidBrush b(rgb(connected ? color : 0x121212));
        GP::Pen p(rgb(hovered ? 0xffffff : color), 1.5f);
        g.FillEllipse(&b, x - r, y - r, 2 * r, 2 * r);
        g.DrawEllipse(&p, x - r, y - r, 2 * r, 2 * r);
    }
    void checkmark(int x, int y, bool checked, bool inactive = false) {
        rounded(x, y, 12, 12, 2, checked ? (inactive ? 0x53575c : 0x3b94eb) : 0x131313,
                checked ? (inactive ? 0x63696e : 0x53a4f6) : 0x515151);
        if (checked) {
            stroke(x + 2, y + 6, x + 5, y + 9, 0xffffff);
            stroke(x + 5, y + 9, x + 10, y + 3, 0xffffff);
        }
    }
    bool zone(int x, int y, int width, int ht, Tool tool, View key = {}, Id src = 0) {
        if (width <= 0 || ht <= 0) return false;
        const Hit hit{tool, Text(key), src};
        m.zones.push_back({{x, y, x + width, y + ht}, hit});
        return m.hover == hit;
    }
    void button(int x, int y, int width, View t, Tool tool, bool primary = false,
                bool enabled = true) {
        const bool hover = enabled && zone(x, y, width, 23, tool);
        rounded(x, y + 1, width, 21, 10,
                !enabled ? 0x303030 : hover ? (primary ? 0x5ba7ef : 0x606060)
                                         : (primary ? 0x297cca : 0x414141),
                !enabled ? 0x424242 : (primary ? 0x4b9ae9 : 0x555555));
        text(t, x, y, width, 23, enabled ? 0xf1f1f1 : dim, GP::StringAlignmentCenter);
    }
    void dots(int x) {
        constexpr int spacing = 26;
        GP::SolidBrush brush(rgb(0x343434));
        std::vector<GP::Rect> boxes;
        for (int y = top + 13; y < bottom; y += spacing)
            for (int i = x + 12; i < w; i += spacing) boxes.emplace_back(i, y, 2, 2);
        g.SetSmoothingMode(GP::SmoothingModeNone);
        if (!boxes.empty()) g.FillRectangles(&brush, boxes.data(), static_cast<int>(boxes.size()));
        g.SetSmoothingMode(GP::SmoothingModeAntiAlias);
    }
    void icon(int x, int y, Color c) {
        stroke(x + 3, y + 6, x + 8, y + 6, c, 1);
        stroke(x + 6, y + 2, x + 6, y + 10, c, 1);
        for (int offset : {2, 6, 10}) {
            stroke(x + 6, y + offset, x + 10, y + offset, c, 1);
            fill(x + 10, y + offset - 1, 3, 3, c);
        }
        fill(x, y + 4, 4, 4, c);
    }
    void scrollbar(int x, int y, int height, int offset, int maximum) {
        if (maximum <= 0 || height < 20) return;
        const int size = std::max(14, height * height / (height + maximum));
        const int pos = y + (height - size) * offset / maximum;
        rounded(x, pos, 4, size, 2, 0x626262, 0x626262);
    }
    void bar() {
        fill(0, 0, w, top, toolbar);
        fill(0, top - 1, w, 1, 0x101010);
        button(7, 5, 48, L"读取", Tool::refresh);
        const auto* e = s.effect(s.target);
        if (!e) {
            text(L"效果节点", 65, 0, w - 72, top - 1, secondary);
            return;
        }
        const int end = w - (m.editing ? 8 : 85);
        const int target_width = std::min(280, end - 62);
        if (zone(62, 4, target_width, 25, Tool::target))
            rounded(62, 4, target_width, 25, 4, 0x333333, 0x383838);
        icon(68, 10, secondary);
        text(e->name, 85, 0, target_width - 40, top - 1);
        const int arrow = 62 + target_width - 12;
        stroke(arrow - 3, 15, arrow, 18, secondary);
        stroke(arrow, 18, arrow + 3, 15, secondary);
        if (end > 415) {
            fill(345, 8, 1, 16, line);
            text(s.layer_name, 355, 0, end - 361, top - 1, secondary);
        }
        if (!m.editing) button(w - 78, 5, 70, L"编辑输入", Tool::edit);
    }
    void status() {
        fill(0, bottom, w, footer, toolbar);
        fill(0, bottom, w, 1, 0x101010);
        Text t = m.status;
        if (!m.failed && !m.editing && m.hover.tool == Tool::mode && s.node()) {
            if (const auto* pin = s.node()->pin(m.hover.key))
                t = pin->mode == Mode::direct ? L"改为偏移，叠加在原曲线上。"
                                              : L"改为直读，仅使用控制器的值。";
        }
        if (t.empty() && m.editing) t = L"已选输入 " + std::to_wstring(m.draft.size());
        if (t.empty() && s.target) t = w < 440 ? L"点端口连线，点名称定位属性。"
                                              : L"点名称定位属性，拖出空端口新建偏移。点「读取」刷新当前帧。";
        if (t.empty()) t = L"支持 AE 原生效果和已安装的第三方效果";
        if (m.busy) t = L"正在读取 AE…";
        if (m.editing) {
            button(w - 115, bottom + 5, 49, L"取消", Tool::cancel);
            button(w - 60, bottom + 5, 52, L"应用", Tool::save, true,
                   !m.draft.empty() && !s.locked && s.issue.empty());
        }
        text(t, 7, bottom + 1, w - (m.editing ? 129 : 15), footer - 1,
             m.failed ? danger : secondary);
    }
    void picker();
    void graph(bool preview);
    void draw();
};

void Painter::picker() {
    const int width = m.split;
    fill(0, top, width, bottom - top, toolbar);
    const int end = width - 106;
    rounded(8, top + 6, end - 8, 22, 4, 0x101010, 0x404040);
    GP::Pen pen(rgb(secondary), 1.5f);
    g.DrawEllipse(&pen, 15, top + 12, 8, 8);
    stroke(22, top + 19, 26, top + 23, secondary);
    m.search = {31, top + 8, end - 4, top + 26};
    checkmark(end + 10, top + 11, m.selected_only);
    const bool over = zone(end + 4, top + 3, 98, 28, Tool::filter);
    text(L"已选输入", end + 29, top, 75, 34, over ? blue : ink);
    const int start = top + 35, height = bottom - start;
    if (height <= 0) return;
    m.limit = std::max(0, static_cast<int>(m.rows.size()) * row - height);
    m.scroll = std::clamp(m.scroll, 0, m.limit);
    g.SetClip(GP::Rect(0, start, width, height));
    if (m.rows.empty()) {
        text(s.properties.empty() ? L"没有可公开的属性" :
             m.selected_only && m.draft.empty() ? L"尚未选择输入" : L"未找到匹配的属性",
             7, start + 16, width - 14, 30, secondary, GP::StringAlignmentCenter);
    }
    const auto* node = s.node();
    for (int i = m.scroll / row; i < static_cast<int>(m.rows.size()); ++i) {
        const int y = start + i * row - m.scroll;
        if (y >= bottom) break;
        const auto& r = m.rows[i];
        if (r.property < 0) {
            fill(0, y, width, row, 0x303030);
            text(r.group, 9, y, width - 18, row, ink);
            continue;
        }
        const auto& p = s.properties[r.property];
        const bool selected = std::find(m.draft.begin(), m.draft.end(), p.key) != m.draft.end();
        const auto* pin = node ? node->pin(p.key) : nullptr;
        const bool wired = pin && pin->source;
        const int arrows = m.selected_only ? 49 : 0;
        const int left = p.group.empty() || m.selected_only ? 11 : 26;
        const int a = std::max(start, y), b = std::min(bottom, y + row);
        const bool hot = zone(0, a, width - arrows, b - a, Tool::tick, p.key);
        if (hot) fill(0, y, width - 5, row, 0x363c42);
        checkmark(left, y + 6, selected, wired);
        text(p.label, left + 20, y, width - left - 105 - arrows, row, p.enabled ? ink : dim);
        text(p.type.label(), width - 85 - arrows, y, 73, row, tint(p.type.kind),
             GP::StringAlignmentFar);
        if (arrows) {
            for (int direction : {-1, 1}) {
                int x = width - 27 + direction * 10;
                bool hover = zone(x - 10, a, 20, b - a,
                                  direction < 0 ? Tool::move_up : Tool::move_down, p.key);
                const Color c = hover ? blue : secondary;
                stroke(x - 4, y + 12 - 2 * direction, x, y + 12 + 2 * direction, c);
                stroke(x, y + 12 + 2 * direction, x + 4, y + 12 - 2 * direction, c);
            }
        }
    }
    g.ResetClip();
    scrollbar(width - 6, start, height, m.scroll, m.limit);
    fill(width - 1, top, 1, bottom - top, 0x101010);
}

void Painter::graph(bool preview) {
    const int left = preview ? m.split : 0;
    const int width = w - left;
    const int height = bottom - top;
    if (width < 120 || height < 18) return;
    const auto* node = s.node();
    const int count = preview ? static_cast<int>(m.draft.size())
                              : node ? static_cast<int>(node->pins.size()) : 0;
    const bool paired = !preview && width >= 424 && node &&
        std::any_of(node->pins.begin(), node->pins.end(), [](const Pin& pin){ return pin.source; });
    const int node_w = std::min(paired ? std::min(288, width / 2) : 275, width - 36);
    const int gap = paired ? std::clamp(width / 7, 48, 114) : 0;
    const int source_w = paired ? std::min(202, width - node_w - gap - 36) : 0;
    const int base = left + (width - node_w - gap - source_w) / 2;
    const int x = base + source_w + gap;
    const int node_h = header + std::max(count, 1) * row + 4;
    const int area_h = height - 24;
    const int step = 65;
    struct Link { const Source* src; int y{}; };
    std::vector<Link> sources;
    if (paired) {
        for (const auto& pin : node->pins) {
            const auto* src = s.store.source(pin.source);
            if (src && std::none_of(sources.begin(), sources.end(),
                    [src](const Link& link){return link.src->id == src->id;}))
                sources.push_back({src});
        }
    }
    const int links_h = static_cast<int>(sources.size()) * step;
    const int full_h = std::max(links_h, node_h);
    auto& offset = preview ? m.preview_scroll : m.scroll;
    auto& limit = preview ? m.preview_limit : m.limit;
    limit = std::max(0, full_h - area_h);
    offset = std::clamp(offset, 0, limit);
    const int y = top + 12 + std::max(0, (area_h - full_h) / 2) - offset;
    const int target_y = y + (full_h - node_h) / 2;
    const auto* effect = s.effect(s.target);
    if (!effect) return;
    g.SetClip(GP::Rect(left, top, width, height));
    for (std::size_t i = 0; i < sources.size(); ++i)
        sources[i].y = y + (full_h - links_h) / 2 + static_cast<int>(i) * step + 39;
    if (paired) for (int i = 0; i < count; ++i) {
        const auto& pin = node->pins[i];
        if (!pin.source) continue;
        const auto it = std::find_if(sources.begin(), sources.end(),
                                     [&](const Link& link){ return link.src->id == pin.source; });
        if (it == sources.end()) continue;
        const int port_y = target_y + header + i * row + row / 2;
        const auto* p = s.property(pin.key);
        const auto c = !s.owns(pin) || !s.usable(*it->src) ? danger :
            p && !p->expression_on ? dim : tint(pin.type.kind);
        if (std::max(port_y, it->y) >= top && std::min(port_y, it->y) < bottom)
            cable(base + source_w, it->y, x, port_y, c);
    }
    for (const auto& link : sources) {
        const auto& src = *link.src;
        if (link.y + 15 < top || link.y - 39 > bottom) continue;
        const int sy = link.y - 39;
        const bool hot = zone(base, sy, source_w, 54, Tool::source, {}, src.id);
        rounded(base, sy, source_w, 54, 5, toolbar, hot ? focus : 0x525252);
        fill(base + 1, sy + 1, source_w - 2, 24, 0x303030);
        text(src.name, base + 9, sy, source_w - 16, 25);
        const auto value = s.offsets.find(src.id);
        const bool valid = s.usable(src);
        text(valid ? src.type.label() : View(L"未解析"), base + 9, sy + 25, 48, 28,
             valid ? secondary : danger);
        if (valid && value != s.offsets.end())
            text(value->second, base + 54, sy + 25, source_w - 66, 28, tint(src.type.kind),
                 GP::StringAlignmentFar);
        socket(base + source_w, link.y, tint(src.type.kind), valid,
               zone(base + source_w - 9, link.y - 9, 18, 18, Tool::output, {}, src.id));
    }
    rounded(x, target_y, node_w, node_h, 5, toolbar, focus);
    fill(x + 1, target_y + 1, node_w - 2, header - 2, 0x222629);
    icon(x + 10, target_y + 7, blue);
    text(effect->name, x + 28, target_y, node_w - 35, header);
    if (!count) text(L"从左侧勾选属性", x + 12, target_y + header, node_w - 18, row, dim);
    for (int i = 0; i < count; ++i) {
        const int py = target_y + header + i * row;
        if (py + row <= top || py >= bottom) continue;
        const auto* pin = preview ? nullptr : &node->pins[i];
        const auto& key = pin ? pin->key : m.draft[i];
        const auto* p = s.property(key);
        const auto* src = pin ? s.store.source(pin->source) : nullptr;
        if (!preview && zone(x + 12, py, node_w - 16, row, Tool::property, key))
            fill(x + 2, py, node_w - 4, row, 0x303840);
        const auto kind = p ? p->type.kind : Kind::scalar;
        const bool broken = !p || (src && (!s.owns(*pin) || !s.usable(*src)));
        const Color color = broken ? danger : tint(kind);
        const bool linkable = p && p->connectable && p->enabled;
        if (!preview && !linkable && !broken && !src) {
            rounded(x - 3, py + row / 2 - 3, 6, 6, 1, dim, dim);
            zone(x - 11, py, 23, row, Tool::property, key);
        } else {
            socket(x, py + row / 2, color, src != nullptr,
                   !preview && zone(x - 11, py, 23, row, Tool::input, key));
        }
        const int right = x + node_w - 10;
        const bool has_mode = src && !broken && p->expression_on;
        const int text_w = has_mode ? node_w / 4 : std::min(102, (node_w * 4) / 10);
        const int mode_w = has_mode ? 44 : 0;
        text(p ? View(p->label) : View(key), x + 14, py, node_w - text_w - mode_w - 25, row,
             broken ? danger : ink);
        if (has_mode) {
            const int left = right - text_w - mode_w;
            const bool enabled = s.can_switch(*pin);
            const bool hot = enabled && zone(left, py + 1, 40, row - 2, Tool::mode, key, pin->source);
            const bool direct = pin->mode == Mode::direct;
            const auto accent = direct ? blue : secondary;
            rounded(left, py + 3, 39, row - 6, 4, hot ? 0x344656 : 0x24282b,
                    hot ? blue : direct && enabled ? 0x416283 : 0x494949);
            text(direct ? L"直读" : L"偏移", left, py, 40, row, enabled ? accent : dim,
                 GP::StringAlignmentCenter);
        }
        if (broken) text(L"未解析", right - text_w, py, text_w, row, danger, GP::StringAlignmentFar);
        else if (p->rgb && !preview) {
            const auto c = *p->rgb;
            const Color swatch = (GetRValue(c) << 16) | (GetGValue(c) << 8) | GetBValue(c);
            rounded(right - 29, py + 6, 28, 13, 2, swatch, 0x575757);
        } else {
            const View label = preview ? p->type.label() :
                src && !p->expression_on ? View(L"已停用") :
                p->value.empty() ? p->type.label() : View(p->value);
            text(label, right - text_w, py, text_w, row, src && !p->expression_on ? dim : color,
                 GP::StringAlignmentFar);
        }
    }
    if (!preview && m.dragging) {
        if (m.pressed.tool == Tool::output)
            cable(m.anchor.x, m.anchor.y, m.mouse.x, m.mouse.y, blue);
        else cable(m.mouse.x, m.mouse.y, m.anchor.x, m.anchor.y, blue);
        socket(m.mouse.x, m.mouse.y, blue, true);
    }
    g.ResetClip();
    scrollbar(w - 7, top + 1, height - 2, offset, limit);
}

void Painter::draw() {
    m.zones.clear();
    m.search = {};
    m.split = m.editing ? (w >= 585 ? std::clamp(w * 54 / 100, 316, 540) : w) : 0;
    g.Clear(rgb(bg));
    if (w < 234 || h < 130) {
        text(L"请拉宽或拉高面板", 0, 0, w, h, secondary, GP::StringAlignmentCenter);
        return;
    }
    dots(m.split);
    if (!s.target) {
        const int center = (top + bottom) / 2;
        icon(w / 2 - 7, center - 44, blue);
        text(L"选中一个带效果的图层", 0, center - 26, w, 26, ink,
             GP::StringAlignmentCenter, true);
        button((w - 96) / 2, center + 9, 96, L"读取图层", Tool::refresh, true);
    } else {
        if (m.editing) picker();
        graph(m.editing);
    }
    bar();
    status();
}
} // namespace

void Canvas::release() {
    if (buffer && old_bmp) SelectObject(buffer, old_bmp);
    if (bmp) DeleteObject(bmp);
    if (buffer) DeleteDC(buffer);
    if (regular) DeleteObject(regular);
    buffer = nullptr;
    bmp = old_bmp = nullptr;
    regular = nullptr;
    w = h = dpi = 0;
}
void Canvas::reset() {
    release();
    if (gdiplus) GP::GdiplusShutdown(std::exchange(gdiplus, 0));
}
Canvas::~Canvas() { reset(); }

void Canvas::paint(HDC dest, int width, int height, int density, Model& m) {
    if (!dest || width <= 0 || height <= 0) return;
    if (!gdiplus) {
        GP::GdiplusStartupInput input;
        require(GP::GdiplusStartup(&gdiplus, &input, nullptr) == GP::Ok, L"无法启动面板绘图。");
    }
    if (w != width || h != height || dpi != density) {
        release();
        w = width;
        h = height;
        dpi = density;
        if (std::uint64_t(w) * h <= 16 * 1024 * 1024) {
            buffer = CreateCompatibleDC(dest);
            if (buffer) bmp = CreateCompatibleBitmap(dest, w, h);
            if (bmp) old_bmp = static_cast<HBITMAP>(SelectObject(buffer, bmp));
        }
        regular = CreateFontW(-MulDiv(12, dpi, 96), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE,
                              DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS,
                              CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Microsoft YaHei UI");
    }
    const auto dc = old_bmp ? buffer : dest;
    Painter(dc, MulDiv(w, 96, dpi), MulDiv(h, 96, dpi), dpi, m).draw();
    if (dc == buffer) BitBlt(dest, 0, 0, w, h, buffer, 0, 0, SRCCOPY);
}

void Model::start_edit() {
    editing = true;
    selected_only = false;
    scroll = preview_scroll = 0;
    query.clear();
    status.clear();
    failed = false;
    draft.clear();
    if (const auto* n = snapshot.node())
        for (const auto& pin : n->pins) draft.push_back(pin.key);
    filter();
}

void Model::filter() {
    rows.clear();
    Text last;
    auto append = [&](int i) {
        const auto& p = snapshot.properties[i];
        if (!contains(p.label, query) && !contains(p.group, query) &&
            !contains(p.key, query) && !contains(p.type.label(), query)) return;
        if (!selected_only && p.group != last) {
            if (!p.group.empty()) rows.push_back({-1, p.group});
            last = p.group;
        }
        rows.push_back({i, {}});
    };
    if (selected_only) {
        for (const auto& key : draft)
            if (const auto* p = snapshot.property(key))
                append(static_cast<int>(p - snapshot.properties.data()));
    } else {
        for (int i = 0; i < static_cast<int>(snapshot.properties.size()); ++i) append(i);
    }
}

void Model::change(const Hit& hit) {
    failed = false;
    status.clear();
    auto it = std::find(draft.begin(), draft.end(), hit.key);
    if (hit.tool == Tool::tick) {
        if (it != draft.end()) {
            const auto* n = snapshot.node();
            const auto* p = n ? n->pin(hit.key) : nullptr;
            require(!p || !p->source, L"请先断开该端口。");
            draft.erase(it);
        } else {
            require(draft.size() < max_ports, L"当前最多支持 256 个端口。");
            draft.push_back(hit.key);
        }
    } else if (hit.tool == Tool::filter) {
        selected_only = !selected_only;
        scroll = 0;
    } else if (it != draft.end()) {
        if (hit.tool == Tool::move_up && it != draft.begin()) std::iter_swap(it, it - 1);
        if (hit.tool == Tool::move_down && it + 1 != draft.end()) std::iter_swap(it, it + 1);
    }
    filter();
}

Hit Model::at(POINT p) const {
    for (auto i = zones.rbegin(); i != zones.rend(); ++i)
        if (PtInRect(&i->bounds, p)) return i->hit;
    return {};
}
} // namespace bae::ui
