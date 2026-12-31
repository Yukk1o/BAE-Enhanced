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
constexpr Color green = 0x69c6ae, aqua = 0x79cde0;
constexpr int top = 33, footer = 33, row = 25, header = 27, alias_height = 32;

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
    void diamond(int x, int y, Color c = green) {
        GP::Point points[] = {{x, y - 5}, {x + 5, y}, {x, y + 5}, {x - 5, y}};
        GP::SolidBrush brush(rgb(c));
        g.FillPolygon(&brush, points, 4);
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
        switch (tool) {
        case Tool::input: case Tool::property: case Tool::source: case Tool::mode: case Tool::output:
        case Tool::copy_module: case Tool::edit_module: {
            const int end = std::min(y + ht, bottom);
            y = std::max(y, top);
            ht = end - y;
            break;
        }
        default: break;
        }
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
        const bool compact = w < 410;
        const bool offer = !m.editing || (!m.editing_module && !s.node());
        const bool enabled = !s.locked && s.issue.empty();
        int end = w - 8;
        auto action = [&](View title, View compact_title, Tool t) {
            const int size = compact ? 46 : 70;
            end -= size;
            button(end, 5, size, compact ? compact_title : title, t, false, enabled);
            end -= 6;
        };
        if (!m.editing) action(L"编辑输入", L"输入", Tool::edit);
        if (offer) {
            action(L"新建模块", L"+ 模块", Tool::new_module);
            if (m.clipboard) action(L"套用模块", L"套用", Tool::apply_module);
        }
        if (m.editing_module && m.module_id) action(L"解散模块", L"解散", Tool::remove_module);
        if (end < 109) return;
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
        if (!m.failed && !m.editing && m.hover.tool == Tool::edit_module)
            t = L"单击编辑模块，拖动标题调整顺序。";
        if (!m.failed && m.hover.tool == Tool::copy_module)
            t = L"复制模块的名称和输入，保留目标效果自己的数值和动画。";
        if (!m.failed && m.hover.tool == Tool::apply_module && m.clipboard)
            t = L"将「" + m.clipboard->card.name + L"」套用到当前效果。";
        if (!m.failed && m.hover.tool == Tool::new_module)
            t = L"把选中的参数放在一张模块卡上。";
        if (!m.failed && (m.hover.tool == Tool::property || m.hover.tool == Tool::alias ||
                          m.hover.tool == Tool::tick)) {
            if (const auto* p = s.property(m.hover.key)) {
                t = p->label + L"  ·  " + p->key;
                if (!p->group.empty()) t += L"  ·  " + p->group;
            }
        }
        if (t.empty() && m.editing) {
            t = L"已选 " + std::to_wstring(m.draft.size()) + L" 项";
            if (m.editing_module && w > 455)
                t += m.selected_only ? L"    留空恢复原名，箭头调整顺序。" : L"    在「名称与排序」中设置别名。";
        }
        if (t.empty() && s.node() && !s.node()->modules.empty())
            t = w < 460 ? L"点标题编辑，拖动标题排序。" :
                L"点标题编辑模块，拖动标题排序。点参数名定位 AE 原属性。";
        if (t.empty() && s.target) t = w < 440 ? L"点端口连线，点名称定位属性。"
                                              : L"点名称定位属性，拖出空端口新建偏移。点「读取」刷新当前帧。";
        if (t.empty()) t = L"支持 AE 原生效果和已安装的第三方效果";
        if (m.busy) t = L"正在读取 AE…";
        if (m.editing) {
            button(w - 115, bottom + 5, 49, L"取消", Tool::cancel);
            button(w - 60, bottom + 5, 52, L"应用", Tool::save, true,
                   !m.draft.empty() && (!m.editing_module || !m.module_name.empty()) &&
                   !s.locked && s.issue.empty());
        }
        text(t, 7, bottom + 1, w - (m.editing ? 129 : 15), footer - 1,
             m.failed ? danger : secondary);
    }
    void picker();
    void port(int x, int py, int width, const Text& key, const Pin* pin, View alias, bool preview);
    void controller(int x, int socket_y, int width, const Source& src);
    void modules(const Node& node);
    void graph(bool preview);
    void draw();
};

void Painter::picker() {
    const int width = m.split;
    fill(0, top, width, bottom - top, toolbar);
    const int controls = top + (m.editing_module ? 35 : 0);
    const int end = width - 106;
    if (m.editing_module) {
        text(L"模块名称", 8, top + 2, 65, 32, secondary);
        rounded(73, top + 6, width - 83, 24, 4, 0x101010, 0x424242);
        m.name_box = {79, top + 9, width - 15, top + 28};
        text(m.module_name, 78, top + 6, width - 91, 24);
    }
    rounded(8, controls + 6, end - 8, 22, 4, 0x101010, 0x404040);
    GP::Pen pen(rgb(secondary), 1.5f);
    g.DrawEllipse(&pen, 15, controls + 12, 8, 8);
    stroke(22, controls + 19, 26, controls + 23, secondary);
    m.search = {31, controls + 8, end - 4, controls + 26};
    text(m.query, 30, controls + 5, end - 35, 24);
    checkmark(end + 10, controls + 11, m.selected_only);
    const bool over = zone(end + 4, controls + 3, 98, 28, Tool::filter);
    text(m.editing_module ? L"名称与排序" : L"已选输入", end + 29, controls, 75, 34, over ? blue : ink);
    const bool names = m.editing_module && m.selected_only;
    const int start = controls + 35 + (names ? 23 : 0), height = bottom - start;
    const int alias_x = std::max(93, (width - 47) * 48 / 100);
    const int spacing = names ? alias_height : row;
    if (height <= 0) return;
    if (names) {
        fill(0, start - 23, width, 23, 0x292929);
        text(L"原参数", 30, start - 23, alias_x - 30, 23, secondary);
        text(L"显示名称", alias_x + 3, start - 23, width - alias_x - 42, 23, secondary);
    }
    m.limit = std::max(0, static_cast<int>(m.rows.size()) * spacing - height);
    m.scroll = std::clamp(m.scroll, 0, m.limit);
    g.SetClip(GP::Rect(0, start, width, height));
    if (m.rows.empty()) {
        text(s.properties.empty() ? L"没有可公开的属性" :
             m.selected_only && m.draft.empty() ? L"尚未选择输入" : L"未找到匹配的属性",
             7, start + 16, width - 14, 30, secondary, GP::StringAlignmentCenter);
    }
    const auto* node = s.node();
    for (int i = m.scroll / spacing; i < static_cast<int>(m.rows.size()); ++i) {
        const int y = start + i * spacing - m.scroll;
        if (y >= bottom) break;
        const auto& r = m.rows[i];
        if (r.property < 0) {
            fill(0, y, width, spacing, 0x303030);
            text(r.group, 9, y, width - 18, spacing, ink);
            continue;
        }
        const auto& p = s.properties[r.property];
        const bool selected = std::find(m.draft.begin(), m.draft.end(), p.key) != m.draft.end();
        const auto* pin = node ? node->pin(p.key) : nullptr;
        const auto* owner = node ? node->owner(p.key) : nullptr;
        const bool reserved = owner && owner->id != m.module_id;
        const bool inactive = reserved || (!m.editing_module && pin && pin->source) ||
                              (m.editing_module && !p.enabled && !selected);
        const int arrows = m.selected_only ? 49 : 0;
        const int left = p.group.empty() || m.selected_only ? 11 : 26;
        const int a = std::max(start, y), b = std::min(bottom, y + spacing);
        const bool hot = zone(0, a, names ? 29 : width - arrows, b - a, Tool::tick, p.key);
        if (hot && !inactive) fill(0, y, width - 5, spacing, 0x363c42);
        checkmark(left, y + (spacing - 12) / 2, selected, inactive);
        if (names) {
            text(p.caption(), 30, y, alias_x - 34, spacing, p.enabled ? ink : dim);
            const int size = width - arrows - alias_x;
            const bool active = m.alias_key == p.key;
            const bool hover = zone(29, a, width - arrows - 29, b - a, Tool::alias, p.key);
            rounded(alias_x, y + 4, size, 24, 4, 0x101010, active ? focus : hover ? 0x777777 : 0x424242);
            const auto value = m.alias(p.key);
            text(value.empty() ? View(p.label) : value, alias_x + 5, y, size - 10, spacing,
                 value.empty() ? dim : ink);
            if (active && y >= start && y + spacing <= bottom)
                m.alias_box = {alias_x + 6, y + 7, width - arrows - 4, y + 26};
        } else {
            text(p.caption(), left + 20, y, width - left - 105 - arrows, spacing,
                 p.enabled && !reserved ? ink : dim);
            text(reserved ? View(owner->name) : p.type.label(), width - 85 - arrows, y, 73, spacing,
                 reserved ? green : tint(p.type.kind), GP::StringAlignmentFar);
        }
        if (arrows) {
            for (int direction : {-1, 1}) {
                const int x = width - 27 + direction * 10, mid = y + spacing / 2;
                const bool hover = zone(x - 10, a, 20, b - a,
                                  direction < 0 ? Tool::move_up : Tool::move_down, p.key);
                const Color c = hover ? blue : secondary;
                stroke(x - 4, mid - 2 * direction, x, mid + 2 * direction, c);
                stroke(x, mid + 2 * direction, x + 4, mid - 2 * direction, c);
            }
        }
    }
    g.ResetClip();
    scrollbar(width - 6, start, height, m.scroll, m.limit);
    fill(width - 1, top, 1, bottom - top, 0x101010);
}

void Painter::controller(int base, int socket_y, int source_w, const Source& src) {
    const int sy = socket_y - 39;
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
    socket(base + source_w, socket_y, tint(src.type.kind), valid,
           zone(base + source_w - 9, socket_y - 9, 18, 18, Tool::output, {}, src.id));
}

void Painter::port(int x, int py, int node_w, const Text& key, const Pin* pin, View alias, bool preview) {
    const auto* p = s.property(key);
    const auto* src = pin ? s.store.source(pin->source) : nullptr;
    if (!preview && zone(x + 12, py, node_w - 16, row, Tool::property, key))
        fill(x + 2, py, node_w - 4, row, 0x303840);
    const auto kind = p ? p->type.kind : Kind::scalar;
    const bool broken = !p || (pin && p->type != pin->type) || (src && (!s.owns(*pin) || !s.usable(*src)));
    const Color color = broken ? danger : p->layer_bound ? aqua : tint(kind);
    const bool linkable = p && p->connectable && p->enabled;
    if (!linkable && !src) {
        if (!broken && p->layer_bound && !preview) socket(x, py + row / 2, aqua, true);
        else rounded(x - 3, py + row / 2 - 3, 6, 6, 1, dim, dim);
        if (!preview) zone(x - 11, py, 23, row, Tool::property, key);
    } else {
        socket(x, py + row / 2, color, src != nullptr,
               !preview && zone(x - 11, py, 23, row, Tool::input, key));
    }
    const int right = x + node_w - 10;
    const bool has_mode = src && !broken && p->expression_on;
    const int text_w = has_mode ? node_w / 4 : std::min(102, (node_w * 4) / 10);
    const int mode_w = has_mode ? 44 : 0;
    text(p ? p->caption(alias) : key, x + 14, py, node_w - text_w - mode_w - 25, row,
         broken ? danger : p->enabled ? ink : dim);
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

void Painter::modules(const Node& node) {
    const int height = bottom - top;
    const bool beside = w >= 492;
    const bool links = w >= 748 && std::any_of(node.pins.begin(), node.pins.end(), [&](const Pin& pin) {
        if (pin.source) return true;
        const auto* p = pin.type.kind == Kind::layer ? s.property(pin.key) : nullptr;
        return p && p->layer_bound;
    });
    const int gap = beside ? std::clamp((w - (links ? 660 : 445)) / (links ? 3 : 2), 44, 106) : 0;
    const int available = w - 38 - gap * (links ? 2 : 1);
    const int sw = links ? std::min(200, available * 28 / 100) : 0;
    const int ew = beside ? std::min(230, (available - sw) * 43 / 100) : 0;
    const int mw = std::min(295, available - sw - ew);
    const int fxw = beside ? ew : mw;
    const int sx = (w - sw - mw - ew - gap * (links ? 2 : 1)) / 2;
    const int mx = sx + sw + (links ? gap : 0), ex = beside ? mx + mw + gap : mx;
    const int pad = 18;
    struct Section { const Module* card; int y, h; };
    std::vector<Section> stack;
    std::vector<const Pin*> plain;
    struct Input { const Pin* pin; int x, y; };
    std::vector<Input> sockets;
    int block_h = 0;
    for (const auto& card : node.modules) {
        const int h = header + static_cast<int>(card.inputs.size()) * row + 4;
        stack.push_back({&card, block_h, h});
        int y = block_h + header + row / 2;
        for (const auto& member : card.inputs) {
            sockets.push_back({node.pin(member.key), mx, y});
            y += row;
        }
        block_h += h + pad;
    }
    for (const auto& pin : node.pins) if (!node.owner(pin.key)) plain.push_back(&pin);
    const int rows = static_cast<int>(stack.size());
    const int effect_h = header + (rows + static_cast<int>(plain.size()) + 1) * row + 4;
    const bool bypass = std::any_of(plain.begin(), plain.end(), [](const Pin* pin){return pin->source != 0;});
    const int ey = !beside ? block_h : links && bypass ? std::max(0, block_h - header - (rows + 1) * row) : 0;
    const int plain_y = ey + header + (rows + 1) * row;
    for (int i = 0; i < static_cast<int>(plain.size()); ++i)
        sockets.push_back({plain[i], ex, plain_y + i * row + row / 2});
    struct Link { const Source* src; const Property* layer; int y; };
    struct Cable { int x, y; std::size_t link; Color color; };
    std::vector<Link> sources;
    std::vector<Cable> cables;
    if (links) for (const auto& input : sockets) {
        if (!input.pin) continue;
        const auto& pin = *input.pin;
        const auto* src = s.store.source(pin.source);
        const auto* p = s.property(pin.key);
        if (!src && (!p || !p->layer_bound || p->type != pin.type)) continue;
        auto it = std::find_if(sources.begin(), sources.end(), [src](const Link& r){return src && src == r.src;});
        auto index = static_cast<std::size_t>(it - sources.begin());
        if (it == sources.end()) sources.push_back({src, src ? nullptr : p,
            std::max(input.y, sources.empty() ? 39 : sources.back().y + 65)});
        const auto color = !src ? aqua : !s.owns(pin) || !s.usable(*src) ? danger :
                           p && !p->expression_on ? dim : tint(pin.type.kind);
        cables.push_back({input.x, input.y, index, color});
    }
    const int full = std::max({block_h - pad, ey + effect_h, static_cast<int>(sources.size()) * 65});
    int last = full - 16;
    for (auto it = sources.rbegin(); it != sources.rend(); ++it) {
        it->y = std::min(last, it->y);
        last = it->y - 65;
    }
    m.limit = std::max(0, full + 32 - height);
    m.scroll = std::clamp(m.scroll, 0, m.limit);
    const int base = top + std::max(16, (height - full) / 2) - m.scroll;
    const int fy = base + ey;
    const bool sorting = m.dragging && m.pressed.tool == Tool::edit_module;
    g.SetClip(GP::Rect(0, top, w, height));
    for (const auto& wire : cables) {
        const int y1 = sources[wire.link].y + base, y2 = wire.y + base;
        if (std::max(y1, y2) >= top && std::min(y1, y2) < bottom)
            cable(sx + sw, y1, wire.x, y2, wire.color);
    }
    if (beside) for (int i = 0; i < rows; ++i) {
        const int y1 = base + stack[i].y + header / 2;
        const int y2 = fy + header + (i + 1) * row + row / 2;
        if (std::max(y1, y2) >= top && std::min(y1, y2) < bottom)
            cable(mx + mw, y1, ex, y2, m.hover.tool == Tool::edit_module &&
                  m.hover.source == stack[i].card->id ? 0xbaffea : 0x559d8c);
    }
    for (const auto& src : sources) {
        const int y = base + src.y;
        if (y + 15 <= top || y - 39 >= bottom) continue;
        if (src.src) controller(sx, y, sw, *src.src);
        else {
            const bool hot = zone(sx, y - 39, sw + 7, 54, Tool::property, src.layer->key);
            rounded(sx, y - 39, sw, 54, 5, toolbar, hot ? aqua : 0x526369);
            fill(sx + 1, y - 38, sw - 2, 24, 0x283337);
            text(src.layer->value, sx + 9, y - 39, sw - 16, 25);
            text(L"图层引用", sx + 9, y - 14, sw - 16, 28, secondary);
            socket(sx + sw, y, aqua, true, hot);
        }
    }
    for (const auto& part : stack) {
        const auto& card = *part.card;
        const int y = base + part.y;
        if (y + part.h <= top || y >= bottom) continue;
        const RECT bounds{mx - 9, std::max(top, y), mx + mw + 9, std::min(y + part.h, bottom)};
        m.cards.push_back({bounds, card.id});
        const bool hot = m.hover.tool == Tool::edit_module && m.hover.source == card.id;
        const bool drop = sorting && PtInRect(&bounds, m.mouse) && card.id != m.pressed.source;
        rounded(mx, y, mw, part.h, 5, toolbar, drop ? focus : hot ? green : 0x4a5452);
        fill(mx + 1, y + 1, mw - 2, header - 2, hot || drop ? 0x2d413c : 0x283431);
        for (int j = 0; j < 3; ++j) for (int k = 0; k < 2; ++k)
            fill(mx + 10 + 4 * k, y + 8 + j * 4, 2, 2, 0x8ba59c);
        text(card.name, mx + 23, y, mw - 59, header, 0xe1ede8, GP::StringAlignmentNear, true);
        zone(mx, y, mw - 32, header, Tool::edit_module, {}, card.id);
        const bool copy = zone(mx + mw - 32, y, 28, header, Tool::copy_module, {}, card.id);
        const Color color = copy ? 0xffffff : 0xa6bbb4;
        rounded(mx + mw - 24, y + 7, 9, 10, 1, 0x283431, color);
        rounded(mx + mw - 21, y + 10, 9, 10, 1, 0x283431, color);
        diamond(mx + mw, y + header / 2);
        int py = y + header;
        for (const auto& member : card.inputs) {
            if (py + row > top && py < bottom)
                port(mx, py, mw, member.key, node.pin(member.key), member.alias, false);
            py += row;
        }
    }
    if (fy + effect_h > top && fy < bottom) {
        rounded(ex, fy, fxw, effect_h, 5, toolbar, focus);
        fill(ex + 1, fy + 1, fxw - 2, header - 2, 0x252f38);
        icon(ex + 10, fy + 7, blue);
        text(node.name, ex + 28, fy, fxw - 36, header, 0xe7ecf2, GP::StringAlignmentNear, true);
        text(L"图像", ex + 9, fy + header, fxw - 21, row, aqua, GP::StringAlignmentFar);
        socket(ex + fxw, fy + header + row / 2, aqua, true);
        for (int i = 0; i < rows; ++i) {
            const int y = fy + header + (i + 1) * row;
            if (y + row <= top || y >= bottom) continue;
            const auto& card = *stack[i].card;
            const bool hot = zone(ex - 7, y, fxw + 5, row, Tool::edit_module, {}, card.id);
            if (hot) fill(ex + 2, y, fxw - 4, row, 0x2d413c);
            diamond(ex, y + row / 2);
            text(card.name, ex + 13, y, fxw - 54, row);
            text(std::to_wstring(card.inputs.size()), ex + fxw - 39, y, 27, row, secondary,
                 GP::StringAlignmentFar);
        }
        for (int i = 0; i < static_cast<int>(plain.size()); ++i) {
            const int y = base + plain_y + i * row;
            if (y + row > top && y < bottom) port(ex, y, fxw, plain[i]->key, plain[i], {}, false);
        }
    }
    if (sorting) {
        if (const auto* card = node.module(m.pressed.source)) {
            const int x = std::clamp(static_cast<int>(m.mouse.x) + 10, 1, w - 144);
            rounded(x, m.mouse.y, 142, 25, 4, 0x2e413f, green);
            text(card->name, x + 8, m.mouse.y, 126, 25);
        }
    } else if (m.dragging) {
        if (m.pressed.tool == Tool::output) cable(m.anchor.x, m.anchor.y, m.mouse.x, m.mouse.y, blue);
        else cable(m.mouse.x, m.mouse.y, m.anchor.x, m.anchor.y, blue);
        socket(m.mouse.x, m.mouse.y, blue, true);
    }
    g.ResetClip();
    scrollbar(w - 7, top + 1, height - 2, m.scroll, m.limit);
}

void Painter::graph(bool preview) {
    const int left = preview ? m.split : 0;
    const int width = w - left;
    const int height = bottom - top;
    if (width < 120 || height < 18) return;
    const auto* node = s.node();
    if (!preview && node && !node->modules.empty()) {
        modules(*node);
        return;
    }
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
        if (link.y + 15 < top || link.y - 39 > bottom) continue;
        controller(base, link.y, source_w, *link.src);
    }
    rounded(x, target_y, node_w, node_h, 5, toolbar, focus);
    fill(x + 1, target_y + 1, node_w - 2, header - 2, 0x222629);
    icon(x + 10, target_y + 7, blue);
    text(m.editing_module ? m.module_name : effect->name, x + 28, target_y, node_w - 35, header);
    if (!count) text(L"从左侧勾选属性", x + 12, target_y + header, node_w - 18, row, dim);
    for (int i = 0; i < count; ++i) {
        const int py = target_y + header + i * row;
        if (py + row <= top || py >= bottom) continue;
        const auto* pin = preview ? nullptr : &node->pins[i];
        const auto& key = pin ? pin->key : m.draft[i];
        port(x, py, node_w, key, pin, m.alias(key), preview);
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
    m.cards.clear();
    m.search = m.name_box = m.alias_box = {};
    m.split = m.editing ? (w >= 585 ? std::clamp(w * 54 / 100, 316, 540) : w) : 0;
    g.Clear(rgb(bg));
    if (w < 234 || h < (m.editing_module ? 194 : 130)) {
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

void Model::finish_edit() {
    editing = editing_module = selected_only = false;
    module_id = 0;
    module_name.clear();
    alias_key.clear();
    aliases.clear();
    rows.clear();
    draft.clear();
    initial_inputs.clear();
    query.clear();
    preview_scroll = 0;
}
void Model::start_edit() {
    finish_edit();
    editing = true;
    scroll = 0;
    status.clear();
    failed = false;
    if (const auto* n = snapshot.node())
        for (const auto& pin : n->pins) draft.push_back(pin.key);
    filter();
}
void Model::start_module(Id id) {
    const auto* n = snapshot.node();
    const auto* card = n ? n->module(id) : nullptr;
    require(!id || card, L"找不到模块，请重新读取。");
    require(!snapshot.locked && snapshot.issue.empty(), L"请先解锁图层并检查效果。");
    // On a fresh effect, the initial picker can become the first card directly.
    auto initial = !n && editing && !editing_module ? std::move(draft) : std::vector<Text>{};
    finish_edit();
    initial_inputs = std::move(initial);
    editing = editing_module = true;
    module_id = id;
    failed = false;
    scroll = 0;
    status.clear();
    if (card) {
        module_name = card->name;
        for (const auto& member : card->inputs) {
            draft.push_back(member.key);
            if (!member.alias.empty()) aliases[member.key] = member.alias;
        }
    } else {
        module_name = L"模块 " + std::to_wstring(n ? n->modules.size() + 1 : 1);
        draft = initial_inputs;
    }
    selected_only = !draft.empty();
    filter();
}
void Model::edit_alias(const Text& key) {
    require(editing_module && selected_only, L"请先进入名称与排序。");
    const auto it = std::find_if(rows.begin(), rows.end(), [&](const Row& r) {
        return r.property >= 0 && snapshot.properties[r.property].key == key;
    });
    require(it != rows.end(), L"请重新选择输入。");
    // Scroll a partially visible row into the viewport before positioning its EDIT.
    const int y = static_cast<int>(it - rows.begin()) * alias_height;
    const int visible = std::max(alias_height, static_cast<int>(rows.size()) * alias_height - limit);
    scroll = std::clamp(scroll, std::max(0, y + alias_height - visible), y);
    alias_key = key;
}
View Model::alias(const Text& key) const {
    const auto it = aliases.find(key);
    return it == aliases.end() ? View{} : View(it->second);
}
Request Model::save() const {
    if (!editing_module) return {Action::save, {}, 0, draft};
    Request request{Action::save_module, {}, 0, {}};
    request.card = {module_id, module_label(module_name), {}};
    for (const auto& key : draft) {
        const auto name = alias(key);
        request.card.inputs.push_back({key, name.empty() ? Text{} : module_label(name)});
    }
    return request;
}
Id Model::card_at(POINT p) const {
    for (const auto& card : cards)
        if (PtInRect(&card.bounds, p)) return card.id;
    return 0;
}

void Model::filter() {
    rows.clear();
    Text last;
    std::unordered_set<View> matches;
    if (const auto* n = snapshot.node(); n && !query.empty()) {
        for (const auto& card : n->modules) {
            if (card.id == module_id) continue;
            for (const auto& input : card.inputs)
                if (contains(input.alias, query) || contains(card.name, query)) matches.insert(input.key);
        }
    }
    auto append = [&](int i) {
        const auto& p = snapshot.properties[i];
        if (!contains(p.label, query) && !contains(p.group, query) &&
            !contains(p.key, query) && !contains(p.type.label(), query) &&
            !contains(alias(p.key), query) && !matches.contains(p.key)) return;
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
        const auto* n = snapshot.node();
        const auto* owner = n ? n->owner(hit.key) : nullptr;
        if (owner && owner->id != module_id)
            throw Error{L"该输入属于「" + owner->name + L"」，请先移出。"};
        if (it != draft.end()) {
            const auto* p = n ? n->pin(hit.key) : nullptr;
            require(editing_module || !p || !p->source, L"请先断开该端口。");
            draft.erase(it);
            aliases.erase(hit.key);
        } else {
            const auto* p = snapshot.property(hit.key);
            require(p && (!editing_module || p->enabled || owner), L"当前属性不可用。");
            require(draft.size() < max_ports, L"当前最多支持 256 个端口。");
            draft.push_back(hit.key);
        }
    } else if (hit.tool == Tool::filter) {
        selected_only = !selected_only;
        if (editing_module) query.clear();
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
