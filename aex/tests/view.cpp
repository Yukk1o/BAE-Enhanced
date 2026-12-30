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
    std::puts("PASS: offscreen Win32 rendering, input selection, order, search, DPI, scroll, handles");
}
