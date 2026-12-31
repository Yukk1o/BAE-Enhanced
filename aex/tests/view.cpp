#include "panel.hpp"

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>

using namespace bae;
using namespace bae::ui;

namespace {
void expect(bool ok, int line) {
    if (!ok) {
        std::fprintf(stderr, "Panel check failed at %d\n", line);
        std::exit(2);
    }
}
#define CHECK(expr) expect((expr), __LINE__)

void screenshot(Canvas& canvas, Model& m, int w, int h, int dpi, const char* file,
                int loops = 1) {
    HDC dc = CreateCompatibleDC(nullptr);
    BITMAPINFO bi{};
    auto& header = bi.bmiHeader;
    header.biSize = sizeof(header);
    header.biWidth = w;
    header.biHeight = -h;
    header.biPlanes = 1;
    header.biBitCount = 32;
    header.biCompression = BI_RGB;
    void* data{};
    HBITMAP bmp = CreateDIBSection(dc, &bi, DIB_RGB_COLORS, &data, nullptr, 0);
    CHECK(dc && bmp && data);
    const auto old = SelectObject(dc, bmp);
    canvas.paint(dc, w, h, dpi, m);
    const auto start = std::chrono::steady_clock::now();
    for (int i = 0; i < loops; ++i) canvas.paint(dc, w, h, dpi, m);
    const auto elapsed = std::chrono::steady_clock::now() - start;
    GdiFlush();
    BITMAPFILEHEADER file_header{};
    file_header.bfType = 0x4d42;
    file_header.bfOffBits = sizeof(file_header) + sizeof(header);
    file_header.bfSize = file_header.bfOffBits + w * h * 4;
    std::ofstream output(file, std::ios::binary);
    output.write(reinterpret_cast<const char*>(&file_header), sizeof(file_header));
    output.write(reinterpret_cast<const char*>(&header), sizeof(header));
    output.write(static_cast<const char*>(data), w * h * 4);
    CHECK(output.good());
    SelectObject(dc, old);
    DeleteObject(bmp);
    DeleteDC(dc);
    std::printf("%s %dx%d @%d dpi, %d paints, %.3f ms/paint (offscreen)\n",
                file, w, h, dpi, loops, std::chrono::duration<double, std::milli>(elapsed).count()/loops);
}

void example(Snapshot& s) {
    s.layer = 1;
    s.layer_name = L"Sparks";
    s.target = 7;
    s.effects = {{7, L"CC Particle Systems II", L"CC Particle Systems II"}};
    s.store.nodes = {{7, L"CC Particle Systems II", L"CC Particle Systems II", {}}};
    auto add = [&](Text name, Text group, Kind kind, Text value, bool selected, Text offset = {}) {
        Property p{};
        p.key = p.label = name;
        p.type.kind = kind;
        p.connectable = !p.type.control().empty();
        p.group = group;
        p.enabled = true;
        p.value = value;
        p.index = static_cast<int>(s.properties.size()) + 1;
        Pin pin{name, p.type, 0};
        if (!offset.empty()) {
            Id i = static_cast<Id>(s.store.sources.size()) + 1;
            Source src{7 + i, L"Δ " + name + L" · " + std::to_wstring(i), p.type};
            p.expression = expression(src);
            p.expression_on = true;
            s.store.sources.push_back(src);
            s.effects.push_back({src.id, src.name, Text(src.type.control())});
            s.offsets.emplace(src.id, offset);
            pin.source = src.id;
        }
        if (kind == Kind::color) p.rgb = RGB(245, 163, 70);
        if (selected) s.store.nodes[0].pins.push_back(pin);
        s.properties.push_back(std::move(p));
    };
    add(L"Birth Rate", {}, Kind::scalar, L"2", true, L"1.4");
    add(L"Longevity (sec)", {}, Kind::scalar, L"1.45", true);
    s.properties.back().connectable = false;
    add(L"Position", L"Producer", Kind::point, L"480, 270", false);
    add(L"Radius X", L"Producer", Kind::scalar, L"0", false);
    add(L"Radius Y", L"Producer", Kind::scalar, L"0", false);
    add(L"Animation", L"Physics", Kind::menu, {}, false);
    add(L"Velocity", L"Physics", Kind::scalar, L"0.49", true, L"0.22");
    add(L"Inherit Velocity %", L"Physics", Kind::scalar, L"0", false);
    add(L"Gravity", L"Physics", Kind::scalar, L"1", false);
    add(L"Resistance", L"Physics", Kind::scalar, L"0", false);
    add(L"Direction", L"Physics", Kind::angle, L"0", false);
    add(L"Extra", L"Physics", Kind::scalar, L"0", false);
    add(L"Birth Color", L"Particle", Kind::color, {}, true);
    add(L"Death Color", L"Particle", Kind::color, {}, false);
    std::swap(s.store.nodes[0].pins[1], s.store.nodes[0].pins[2]);
}

void mode_buttons() {
    Model m;
    auto& s = m.snapshot;
    example(s);
    s.effects.resize(1);
    s.storage = 9;
    s.effects.push_back({s.storage, L"BAE Controls", L"BAE Enhanced Controls"});
    Source strength{slots::id(2), L"Strength", {Kind::scalar, {}}};
    s.store.sources = {strength};
    s.offsets = {{strength.id, L"0.8"}};
    for (auto& pin : s.store.nodes.front().pins) {
        if (!pin.source) continue;
        pin.source = strength.id;
        pin.mode = pin.key == L"Velocity" ? Mode::direct : Mode::offset;
        for (auto& p : s.properties) {
            if (p.key != pin.key) continue;
            p.value = pin.mode == Mode::direct ? L"0.8" : L"1.4";
            p.expression = expression(strength, pin.mode);
        }
    }
    Canvas canvas;
    auto button = [&](View key) {
        auto it = std::find_if(m.zones.begin(), m.zones.end(), [&](const Zone& z) {
            return z.hit.tool == Tool::mode && z.hit.key == key;
        });
        CHECK(it != m.zones.end());
        const auto& b = it->bounds;
        POINT pos{(b.left + b.right) / 2, (b.top + b.bottom) / 2};
        CHECK(m.at(pos) == it->hit && it->hit.source == strength.id);
        CHECK(m.at({b.left - 5, pos.y}).tool == Tool::property);
        return pos;
    };
    screenshot(canvas, m, 344, 236, 96, "modes-narrow.bmp");
    button(L"Velocity");
    screenshot(canvas, m, 1050, 465, 144, "modes-150.bmp");
    button(L"Birth Rate");
    screenshot(canvas, m, 700, 310, 96, "modes.bmp");
    CHECK(std::count_if(m.zones.begin(), m.zones.end(),
                        [](const Zone& z){return z.hit.tool == Tool::source;}) == 1);
    struct Listener final : Wakeup {
        int calls{};
        void wake() override { ++calls; }
    } listener;
    HWND hwnd = CreateWindowExW(0, L"STATIC", L"", WS_POPUP, 0, 0, 700, 310,
                                nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
    CHECK(hwnd);
    const auto dpi = GetDpiForWindow(hwnd);
    CHECK(dpi);
    const int w = MulDiv(700, dpi, 96), h = MulDiv(310, dpi, 96);
    CHECK(SetWindowPos(hwnd, nullptr, 0, 0, w, h, SWP_NOACTIVATE | SWP_NOZORDER));
    Panel panel(listener);
    panel.attach(hwnd);
    auto click = [&](View key) {
        panel.complete(s, {});
        SendMessageW(hwnd, WM_PAINT, 0, 0);
        auto pos = button(key);
        const auto l = MAKELPARAM(MulDiv(pos.x, dpi, 96), MulDiv(pos.y, dpi, 96));
        SendMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, l);
        SendMessageW(hwnd, WM_LBUTTONUP, 0, l);
        const auto r = panel.take();
        CHECK(r && r->action == Action::set_mode && r->source == strength.id && r->key == key);
        return r->mode;
    };
    CHECK(click(L"Birth Rate") == Mode::direct);
    CHECK(click(L"Velocity") == Mode::offset);
    CHECK(listener.calls == 2);
    CHECK(DestroyWindow(hwnd));
    s.expression_sources.insert(strength.id);
    screenshot(canvas, m, 700, 310, 96, "modes-controlled.bmp");
    CHECK(std::none_of(m.zones.begin(), m.zones.end(),
                       [](const Zone& z){return z.hit.tool == Tool::mode;}));
    s.expression_sources.clear();
    s.locked = true;
    screenshot(canvas, m, 700, 310, 96, "modes-locked.bmp");
    CHECK(std::none_of(m.zones.begin(), m.zones.end(),
                       [](const Zone& z){return z.hit.tool == Tool::mode;}));
}

void module_cards() {
    Model m;
    auto& s = m.snapshot;
    example(s);
    auto& n = s.store.nodes.front();
    n.module_serial = 3;
    n.modules = {{1, L"发射器", {{L"Birth Rate", L"发射量"}, {L"Velocity", L"初速度"}}},
                 {3, L"外观", {{L"Birth Color", L"颜色"}}}};
    auto duplicate = s.properties.front();
    duplicate.label = L"类型";
    duplicate.key = L"Plugin-0026";
    s.properties.push_back(duplicate);
    duplicate.key = L"Plugin-0703";
    s.properties.push_back(duplicate);
    s.mark_duplicates();
    CHECK(s.properties.back().caption() == L"类型  #0703");
    Canvas canvas;
    auto point = [&](Tool t, Id id = 0, View key = {}) {
        for (const auto& z : m.zones) {
            if (z.hit.tool != t || (id && id != z.hit.source) ||
                (!key.empty() && key != z.hit.key)) continue;
            const auto& b = z.bounds;
            POINT p{(b.left + b.right) / 2, (b.top + b.bottom) / 2};
            CHECK(m.at(p) == z.hit);
            return p;
        }
        CHECK(false);
        return POINT{};
    };
    screenshot(canvas, m, 960, 520, 96, "module-cards.bmp", 20);
    CHECK(m.cards.size() == 2);
    const auto a = point(Tool::edit_module, 1), b = point(Tool::edit_module, 3);
    CHECK(m.card_at(a) == 1 && m.card_at(b) == 3);
    const auto copy = point(Tool::copy_module, 1);
    const auto mode = point(Tool::mode, 0, L"Velocity");
    const auto create = point(Tool::new_module);
    point(Tool::input, 0, L"Birth Rate");
    point(Tool::property, 0, L"Longevity (sec)");
    m.scroll = 900;
    screenshot(canvas, m, 344, 220, 96, "module-narrow.bmp");
    CHECK(m.scroll == m.limit && m.limit > 0 && m.card_at({90, 20}) == 0);
    for (const auto& z : m.zones)
        if (z.hit.tool == Tool::edit_module) CHECK(z.bounds.top >= 33 && z.bounds.bottom <= 187);
    m.scroll = 0;
    screenshot(canvas, m, 1440, 780, 144, "module-150.bmp");
    CHECK(m.at(mode).tool == Tool::mode && m.at(a).source == 1);
    m.start_module(1);
    CHECK(m.selected_only && m.draft.size() == 2 && m.alias(L"Velocity") == L"初速度");
    screenshot(canvas, m, 960, 520, 96, "module-editor.bmp");
    const auto rename = point(Tool::alias, 0, L"Velocity");
    const auto up = point(Tool::move_up, 0, L"Velocity");
    const auto apply = point(Tool::save);
    screenshot(canvas, m, 340, 203, 96, "module-partial.bmp");
    CHECK(m.limit > 0 && m.scroll == 0);
    m.edit_alias(L"Velocity");
    screenshot(canvas, m, 340, 203, 96, "module-partial-edit.bmp");
    CHECK(m.scroll == m.limit && m.alias_box.bottom > m.alias_box.top && m.alias_box.bottom <= 170);
    m.edit_alias(L"Birth Rate");
    CHECK(m.scroll == 0);
    m.alias_key.clear();
    m.query = L"初速度";
    m.filter();
    CHECK(m.rows.size() == 1);
    m.change({Tool::filter, {}, 0});
    CHECK(m.query.empty());
    m.change({Tool::tick, L"Birth Rate", 0});
    CHECK(m.draft.size() == 1 && m.alias(L"Birth Rate").empty());
    try { m.change({Tool::tick, L"Birth Color", 0}); CHECK(false); } catch (const Error&) {}
    m.start_edit();
    try { m.change({Tool::tick, L"Birth Color", 0}); CHECK(false); } catch (const Error&) {}
    m.query = L"初速度";
    m.filter();
    CHECK(m.rows.size() == 2 && s.properties[m.rows.back().property].key == L"Velocity");
    m.start_module(0);
    m.query = L"0703";
    m.filter();
    CHECK(m.rows.size() == 1 && s.properties[m.rows.front().property].key == L"Plugin-0703");
    m.change({Tool::tick, L"Plugin-0703", 0});
    m.change({Tool::filter, {}, 0});
    m.module_name = L"星星";
    CHECK(m.save().card.name == L"星星" && m.save().card.inputs.front().key == L"Plugin-0703");
    m.finish_edit();
    m.clipboard = copy_module(s, 1);
    screenshot(canvas, m, 960, 520, 96, "module-clipboard.bmp");
    const auto paste = point(Tool::apply_module);

    struct Listener final : Wakeup {
        int calls{};
        void wake() override { ++calls; }
    } listener;
    HWND hwnd = CreateWindowExW(0, L"STATIC", L"", WS_POPUP, 0, 0, 960, 520,
                                nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
    CHECK(hwnd);
    const auto dpi = GetDpiForWindow(hwnd);
    CHECK(dpi && SetWindowPos(hwnd, nullptr, 0, 0, MulDiv(960, dpi, 96), MulDiv(520, dpi, 96),
                              SWP_NOACTIVATE | SWP_NOZORDER));
    Panel panel(listener);
    panel.attach(hwnd);
    auto paint = [&]{ SendMessageW(hwnd, WM_PAINT, 0, 0); };
    auto reset = [&]{ panel.complete(s, {}); paint(); };
    auto pos = [&](POINT p) { return MAKELPARAM(MulDiv(p.x, dpi, 96), MulDiv(p.y, dpi, 96)); };
    auto click = [&](POINT p) {
        SendMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, pos(p));
        SendMessageW(hwnd, WM_LBUTTONUP, 0, pos(p));
        paint();
    };
    reset();
    click(mode);
    auto request = panel.take();
    CHECK(request && request->action == Action::set_mode && request->key == L"Velocity");
    reset();
    SendMessageW(hwnd, WM_LBUTTONDOWN, MK_LBUTTON, pos(a));
    SendMessageW(hwnd, WM_MOUSEMOVE, MK_LBUTTON, pos(b));
    SendMessageW(hwnd, WM_LBUTTONUP, 0, pos(b));
    request = panel.take();
    CHECK(request && request->action == Action::move_module && request->card.id == 1 &&
          request->source == 3);
    reset();
    click(a);
    auto title = GetDlgItem(hwnd, 1302), alias = GetDlgItem(hwnd, 1303);
    CHECK(title && alias && SetWindowTextW(title, L"发射器副本"));
    click(rename);
    CHECK(GetWindowLongPtrW(alias, GWL_STYLE) & WS_VISIBLE);
    SetWindowTextW(alias, L"取消改名");
    SendMessageW(alias, WM_KEYDOWN, VK_ESCAPE, 0);
    paint();
    click(rename);
    wchar_t text[100]{};
    GetWindowTextW(alias, text, 100);
    CHECK(View(text) == L"初速度");
    SetWindowTextW(alias, L"发射速度");
    SendMessageW(alias, WM_KEYDOWN, VK_RETURN, 0);
    paint();
    click(up);
    click(apply);
    request = panel.take();
    CHECK(request && request->action == Action::save_module && request->card.id == 1 &&
          request->card.name == L"发射器副本" && request->card.inputs[0].key == L"Velocity" &&
          request->card.inputs[0].alias == L"发射速度");
    reset();
    click(create);
    CHECK(GetWindowLongPtrW(title, GWL_STYLE) & WS_VISIBLE);
    SendMessageW(title, WM_KEYDOWN, VK_ESCAPE, 0);
    paint();
    CHECK(!panel.take());
    click(copy);
    reset();
    click(paste);
    request = panel.take();
    CHECK(request && request->action == Action::apply_module && !request->card.id &&
          request->card.name == L"发射器" && listener.calls == 4);
    CHECK(DestroyWindow(hwnd));
    std::puts("PASS: module card picker, aliases, search, drag, copy, cancel and Win32 events");
}
} // namespace

int main() {
    Model m;
    Canvas canvas;
    screenshot(canvas, m, 440, 242, 96, "empty.bmp");
    CHECK(m.at({27, 12}).tool == Tool::refresh);
    example(m.snapshot);
    const auto handles = GetGuiResources(GetCurrentProcess(), GR_GDIOBJECTS);
    screenshot(canvas, m, 924, 464, 96, "graph.bmp", 120);
    CHECK(m.at({882, 16}).tool == Tool::edit);
    CHECK(m.at({184, 15}).tool == Tool::target);
    CHECK(std::count_if(m.zones.begin(), m.zones.end(),
                        [](const Zone& z){return z.hit.tool == Tool::input;}) == 2);
    screenshot(canvas, m, 345, 246, 96, "narrow.bmp");
    screenshot(canvas, m, 1386, 696, 144, "graph-150.bmp");
    m.start_edit();
    screenshot(canvas, m, 924, 464, 96, "picker.bmp", 35);
    CHECK(m.at({12, 80}).tool == Tool::tick && m.at({885, 444}).tool == Tool::save);
    CHECK(m.draft.size() == 4 && m.draft[1] == L"Velocity");
    m.change({Tool::filter, {}, 0});
    CHECK(m.rows.size() == 4);
    m.change({Tool::move_up, L"Velocity", 0});
    CHECK(m.draft[0] == L"Velocity");
    m.change({Tool::tick, L"Birth Color", 0});
    CHECK(m.draft.size() == 3);
    m.query = L"velo";
    m.filter();
    CHECK(m.rows.size() == 1);
    m.query.clear();
    m.change({Tool::filter, {}, 0});
    for (int i = 0; i < 2000; ++i) {
        auto p = m.snapshot.properties.front();
        p.key = p.label = L"长列表测试 " + std::to_wstring(i);
        p.index = 20 + i;
        m.snapshot.properties.push_back(p);
    }
    m.filter();
    m.scroll = 500000;
    screenshot(canvas, m, 440, 306, 96, "list.bmp", 35);
    CHECK(m.scroll == m.limit && m.scroll > 40000 && m.zones.size() < 30);
    CHECK(GetGuiResources(GetCurrentProcess(), GR_GDIOBJECTS) <= handles + 4);
    mode_buttons();
    module_cards();
    std::puts("PASS: offscreen Win32 rendering, input selection, order, search, DPI, scroll, handles");
}
