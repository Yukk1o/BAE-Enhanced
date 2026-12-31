#include "panel.hpp"

#include <commctrl.h>
#include <algorithm>
#include <array>
#include <cstdlib>

namespace bae::ui {
namespace {
constexpr UINT_PTR subclass_id = 0xbade0120;
constexpr UINT search_id = 1301;
constexpr UINT title_id = 1302;
constexpr UINT alias_id = 1303;
Request command(Action a, View key = {}, Id source = 0) { return {a, Text(key), source, {}}; }
Request switch_mode(const Pin& pin) {
    return {Action::set_mode, pin.key, pin.source, {},
            pin.mode == Mode::direct ? Mode::offset : Mode::direct};
}

class Popup {
    HMENU menu{CreatePopupMenu()};
    std::vector<Request> choices;
public:
    Popup() { require(menu, L"无法创建菜单。"); }
    ~Popup() { DestroyMenu(menu); }
    Popup(const Popup&) = delete;
    Popup& operator=(const Popup&) = delete;
    void add(View label, Request r, bool selected = false, bool enabled = true) {
        choices.push_back(std::move(r));
        Text escaped;
        for (auto c : label) {
            if (c == L'&') escaped += c;
            escaped += (c == L'\t' || c == L'\n' || c == L'\r') ? L' ' : c;
        }
        const auto flags = MF_STRING | (selected ? MF_CHECKED : 0) | (enabled ? 0 : MF_GRAYED);
        AppendMenuW(menu, flags, choices.size(), escaped.c_str());
    }
    void line() { AppendMenuW(menu, MF_SEPARATOR, 0, nullptr); }
    std::optional<Request> pick(HWND window, POINT point) {
        ClientToScreen(window, &point);
        const auto choice = TrackPopupMenuEx(
            menu, TPM_RETURNCMD | TPM_NONOTIFY | TPM_LEFTALIGN | TPM_RIGHTBUTTON,
            point.x, point.y, window, nullptr);
        if (choice <= 0 || static_cast<std::size_t>(choice) > choices.size()) return {};
        return choices[choice - 1];
    }
};
POINT pixels(POINT p, int dpi) {
    return {MulDiv(p.x, dpi, 96), MulDiv(p.y, dpi, 96)};
}
bool connection_pin(Tool t) { return t == Tool::input || t == Tool::output; }
POINT coordinates(LPARAM value) {
    return {static_cast<short>(LOWORD(value)), static_cast<short>(HIWORD(value))};
}
Text field_text(HWND hwnd) {
    std::array<wchar_t, 258> text{};
    GetWindowTextW(hwnd, text.data(), static_cast<int>(text.size()));
    return text.data();
}
} // namespace

Panel::~Panel() { cleanup(); }
void Panel::cleanup() {
    renaming = 0;
    if (window) RemoveWindowSubclass(window, proc, subclass_id);
    window = nullptr;
    for (auto child : {search, title, alias}) if (child && IsWindow(child)) {
        RemoveWindowSubclass(child, field_proc, subclass_id);
        DestroyWindow(child);
    }
    search = title = alias = nullptr;
    old_alias.clear();
    if (field) DeleteObject(std::exchange(field, nullptr));
    canvas.reset();
    pending.reset();
    model = {};
    wheel = 0;
    tracking = updating_field = false;
}
void Panel::attach(HWND host) {
    require(host && IsWindow(host), L"窗口不可用。");
    if (host == window) return;
    cleanup();
    window = host;
    dpi = static_cast<int>(GetDpiForWindow(window));
    if (!dpi) dpi = 96;
    require(SetWindowSubclass(window, proc, subclass_id, reinterpret_cast<DWORD_PTR>(this)),
            L"无法连接 AE 工作区面板。");
    field = CreateSolidBrush(RGB(16, 16, 16));
    auto make_field = [&](HWND& child, UINT_PTR id) {
        child = CreateWindowExW(0, L"EDIT", L"", WS_CHILD | WS_TABSTOP | ES_AUTOHSCROLL,
                                0, 0, 0, 0, window, reinterpret_cast<HMENU>(id),
                                GetModuleHandleW(nullptr), nullptr);
        require(field && child && SetWindowSubclass(child, field_proc, subclass_id,
                reinterpret_cast<DWORD_PTR>(this)), L"输入框初始化失败。");
        SendMessageW(child, EM_SETLIMITTEXT, id == search_id ? 128 : 256, 0);
    };
    make_field(search, search_id);
    make_field(title, title_id);
    make_field(alias, alias_id);
    repaint();
}
void Panel::queue(Request request) {
    if (model.busy || !window) return;
    pending.emplace(std::move(request));
    model.busy = true;
    try { owner.wake(); }
    catch (...) {
        model.busy = false;
        pending.reset();
        throw;
    }
    repaint();
}
void Panel::repaint() {
    if (window) InvalidateRect(window, nullptr, FALSE);
}
void Panel::edit_field() {
    if (!search) return;
    auto r = model.search;
    if (renaming) {
        const auto it = std::find_if(model.zones.begin(), model.zones.end(), [&](const Zone& z) {
            return z.hit.tool == Tool::source && z.hit.source == renaming;
        });
        RECT client{};
        GetClientRect(window, &client);
        const int w = MulDiv(client.right, 96, dpi);
        const int h = MulDiv(client.bottom, 96, dpi);
        if (it != model.zones.end() && it->bounds.top >= 40 && it->bounds.top + 26 < h - 25) {
            r = it->bounds;
            r.left += 3;
            r.right -= 3;
            r.top += 2;
            r.bottom = r.top + 23;
        } else r = {8, 42, std::max(80, w - 8), 67};
    }
    place_field(search, model.editing || renaming ? r : RECT{}, renaming ? nullptr : &model.query);
    place_field(title, model.editing_module ? model.name_box : RECT{}, &model.module_name);
    const Text value(model.alias(model.alias_key));
    place_field(alias, model.alias_key.empty() ? RECT{} : model.alias_box, &value);
}
void Panel::place_field(HWND child, RECT r, const Text* value) {
    if (!child) return;
    const bool visible = (GetWindowLongPtrW(child, GWL_STYLE) & WS_VISIBLE) != 0;
    if (r.right <= r.left || r.bottom <= r.top) {
        if (visible) ShowWindow(child, SW_HIDE);
        return;
    }
    RECT rect{MulDiv(r.left, dpi, 96), MulDiv(r.top, dpi, 96),
              MulDiv(r.right, dpi, 96), MulDiv(r.bottom, dpi, 96)};
    if (SendMessageW(child, WM_GETFONT, 0, 0) != reinterpret_cast<LRESULT>(canvas.font()))
        SendMessageW(child, WM_SETFONT, reinterpret_cast<WPARAM>(canvas.font()), TRUE);
    RECT current{};
    GetWindowRect(child, &current);
    MapWindowPoints(nullptr, window, reinterpret_cast<POINT*>(&current), 2);
    if (!EqualRect(&rect, &current) || !visible)
        SetWindowPos(child, HWND_TOP, rect.left, rect.top, rect.right - rect.left,
                     rect.bottom - rect.top, SWP_SHOWWINDOW | SWP_NOACTIVATE);
    if (value && *value != field_text(child)) {
        updating_field = true;
        SetWindowTextW(child, value->c_str());
        updating_field = false;
    }
}
void Panel::focus_field(HWND child) {
    repaint();
    UpdateWindow(window);
    SetFocus(child);
    SendMessageW(child, EM_SETSEL, 0, -1);
}
void Panel::finish_alias(bool commit) {
    if (model.alias_key.empty()) return;
    if (!commit) model.aliases[model.alias_key] = old_alias;
    if (model.alias(model.alias_key).empty()) model.aliases.erase(model.alias_key);
    model.alias_key.clear();
    old_alias.clear();
    ShowWindow(alias, SW_HIDE);
    model.filter();
    repaint();
}
void Panel::start_name(Id id) {
    const auto& s = model.snapshot;
    const auto* source = s.store.source(id);
    require(source && source->slot() && s.usable(*source), L"只能重命名专用控制效果里的控制器。");
    require(!s.locked, L"请先解锁图层。");
    renaming = id;
    model.failed = false;
    model.status = L"修改控制器名称，按 Enter 保存，Esc 取消。";
    SetWindowTextW(search, source->name.c_str());
    edit_field();
    focus_field(search);
}
void Panel::finish_name(bool commit) {
    const Id id = std::exchange(renaming, 0);
    if (!id) return;
    std::array<wchar_t, 130> text{};
    GetWindowTextW(search, text.data(), static_cast<int>(text.size()));
    ShowWindow(search, SW_HIDE);
    model.status.clear();
    if (commit) queue(command(Action::rename, text.data(), id));
    repaint();
}
LRESULT CALLBACK Panel::field_proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp,
                                   UINT_PTR, DWORD_PTR data) {
    auto* panel = reinterpret_cast<Panel*>(data);
    if (msg == WM_GETDLGCODE)
        return DefSubclassProc(hwnd, msg, wp, lp) | DLGC_WANTALLKEYS;
    if (msg == WM_KEYDOWN && (wp == VK_RETURN || wp == VK_ESCAPE)) {
        try {
            if (panel->renaming)
                panel->finish_name(wp == VK_RETURN);
            else if (hwnd == panel->alias) panel->finish_alias(wp == VK_RETURN);
            else if (wp == VK_ESCAPE) panel->click({Tool::cancel, {}, 0});
            SetFocus(panel->window);
        } catch (...) { panel->error(L"无法提交名称，请重新读取。"); }
        return 0;
    }
    return DefSubclassProc(hwnd, msg, wp, lp);
}
void Panel::complete(Snapshot value, const Request& request) {
    if (!window) return;
    model.busy = false;
    model.failed = false;
    model.status.clear();
    model.snapshot = std::move(value);
    model.finish_edit();
    model.hover = {};
    if (request.action == Action::read || request.action == Action::choose ||
        request.action == Action::save || request.action == Action::save_module ||
        request.action == Action::remove_module || request.action == Action::apply_module)
        model.scroll = 0;
    if (!model.snapshot.node()) model.start_edit();
    switch (request.action) {
    case Action::connect: model.status = L"点控制器定位关键帧，右击专用控制器可改名。"; break;
    case Action::set_mode:
        model.status = request.mode == Mode::direct ? L"已直读控制器，原曲线保留。"
                                                    : L"已在原曲线上叠加控制器的值。";
        break;
    case Action::rename: model.status = L"控制器已改名。关键帧和连线保持不变。"; break;
    case Action::reveal: model.status = L"属性已选中。可在 AE 中编辑，完成后点「读取」刷新。"; break;
    case Action::forget: model.status = L"已移除记录，保留当前表达式。"; break;
    case Action::disconnect: model.status = L"已断开。原有关键帧及控制器均保留。"; break;
    case Action::adopt: model.status = L"已识别并记录连线。"; break;
    case Action::save_module: model.status = L"已保存模块。点标题编辑，拖动标题排序。"; break;
    case Action::apply_module: model.status = L"已套用模块。当前效果的参数和动画保持不变。"; break;
    case Action::remove_module: model.status = L"已解散模块，输入和连线已移回效果。"; break;
    case Action::move_module: model.status = L"已调整模块顺序。"; break;
    default: break;
    }
    if (model.snapshot.locked) model.status = L"图层已锁定。";
    if (!model.snapshot.issue.empty()) error(model.snapshot.issue);
    repaint();
}
void Panel::error(Text text) {
    model.status = std::move(text);
    model.failed = true;
    model.busy = false;
    repaint();
}
void Panel::effects() {
    Popup popup;
    const auto& s = model.snapshot;
    std::size_t index{};
    for (const auto& e : s.effects) {
        ++index;
        if (e.id == s.storage || s.store.source(e.id)) continue;
        popup.add(std::to_wstring(index) + L"    " + e.name, command(Action::choose, {}, e.id),
                  e.id == s.target, e.available && !e.match.empty());
    }
    if (auto r = popup.pick(window, pixels(model.mouse, dpi))) queue(std::move(*r));
}
void Panel::connections(View key) {
    const auto& s = model.snapshot;
    const auto* p = s.property(key);
    const auto* pin = s.node() ? s.node()->pin(key) : nullptr;
    require(p && pin, L"属性缺失，请检查插件或图层效果。");
    Popup popup;
    popup.add(L"定位到原始属性", command(Action::reveal, key));
    if (pin->source) {
        const auto* src = s.store.source(pin->source);
        if (src && s.usable(*src)) {
            popup.add(L"定位到 " + src->name, command(Action::reveal, {}, src->id));
            if (src->slot())
                popup.add(L"重命名控制器…", command(Action::rename, {}, src->id), false, !s.locked);
        }
        popup.line();
        if (s.owns(*pin) && p->expression_on) {
            popup.add(pin->mode == Mode::direct ? L"改为偏移" : L"改为直读",
                      switch_mode(*pin), false, s.can_switch(*pin));
            popup.add(L"断开连线，保留控制器", command(Action::disconnect, key), false, !s.locked);
        } else popup.add(L"移除失效记录，保留表达式", command(Action::forget, key), false, !s.locked);
    } else if (p->connectable && p->enabled && !s.locked) {
        popup.line();
        if (const auto imported = s.imported(*p)) {
            popup.add(L"识别偏移连线   " + imported->name, command(Action::adopt, key, imported->id));
        } else if (const auto direct = s.imported(*p, Mode::direct)) {
            popup.add(L"接入已有直读   " + direct->name,
                      {Action::adopt, Text(key), direct->id, {}, Mode::direct});
        } else if (p->expression_on || !p->expression.empty()) {
            popup.add(L"已有表达式，不能覆盖", {}, false, false);
        } else {
            popup.add(L"新建" + Text(p->type.label()) + L"偏移", command(Action::connect, key));
            for (const auto& src : s.store.sources)
                if (p->type == src.type && s.usable(src))
                    popup.add(L"作为偏移连接   " + src.name, command(Action::connect, key, src.id));
        }
    }
    const auto choice = popup.pick(window, pixels(model.mouse, dpi));
    if (!choice || !window) return;
    if (choice->action == Action::rename) { start_name(choice->source); return; }
    if (choice->action == Action::adopt) {
        const auto* src = s.effect(choice->source);
        if (!src) return;
        const auto message = L"接入现有控制器「" + src->name +
            L"」？\n接入时保留原表达式和关键帧。之后在面板里断开会清除这条表达式。";
        if (MessageBoxW(window, message.c_str(), L"BAE Enhanced",
                        MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) != IDYES || !window) return;
    }
    queue(*choice);
}
void Panel::click(const Hit& hit) {
    if (model.busy) return;
    switch (hit.tool) {
    case Tool::refresh: queue(command(Action::read)); break;
    case Tool::target: effects(); break;
    case Tool::edit: model.start_edit(); break;
    case Tool::new_module:
        model.start_module(0);
        focus_field(title);
        break;
    case Tool::edit_module: model.start_module(hit.source); break;
    case Tool::alias:
        model.edit_alias(hit.key);
        old_alias = model.alias(hit.key);
        focus_field(alias);
        break;
    case Tool::copy_module:
        model.clipboard = copy_module(model.snapshot, hit.source);
        model.failed = false;
        model.status = L"已复制「" + model.clipboard->card.name + L"」。选择另一个同类效果，点「套用模块」。";
        break;
    case Tool::apply_module:
        if (model.clipboard) queue(*model.clipboard);
        break;
    case Tool::remove_module: {
        Request remove{Action::remove_module, {}, 0, {}};
        remove.card.id = model.module_id;
        if (MessageBoxW(window, L"解散此模块？输入和接线会移回原效果。", L"BAE Enhanced",
                        MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2) == IDYES && window)
            queue(std::move(remove));
        break;
    }
    case Tool::cancel:
        if (!model.snapshot.node() && model.editing_module) {
            auto initial = std::move(model.initial_inputs);
            model.start_edit();
            model.draft = std::move(initial);
        } else if (!model.snapshot.node()) {
            auto clipboard = std::move(model.clipboard);
            model = {};
            model.clipboard = std::move(clipboard);
        } else {
            model.finish_edit();
            model.failed = false;
            model.status.clear();
            model.scroll = 0;
        }
        break;
    case Tool::save: queue(model.save()); break;
    case Tool::filter:
    case Tool::tick:
    case Tool::move_up:
    case Tool::move_down: model.change(hit); break;
    case Tool::input: connections(hit.key); break;
    case Tool::mode: {
        const auto& s = model.snapshot;
        const auto* pin = s.node() ? s.node()->pin(hit.key) : nullptr;
        if (pin && pin->source == hit.source && s.can_switch(*pin))
            queue(switch_mode(*pin));
        break;
    }
    case Tool::property: queue(command(Action::reveal, hit.key)); break;
    case Tool::source:
    case Tool::output: queue(command(Action::reveal, {}, hit.source)); break;
    default: break;
    }
    repaint();
}
void Panel::drop(const Hit& dest) {
    const auto& start = model.pressed;
    if (start.tool == Tool::edit_module) {
        const auto target = model.card_at(model.mouse);
        if (target && start.source != target) {
            Request r{Action::move_module, {}, target, {}};
            r.card.id = start.source;
            queue(std::move(r));
        }
    } else if (start.tool == Tool::input) {
        if (dest.tool == Tool::none)
            queue(command(Action::connect, start.key));
        else if (dest.tool == Tool::source || dest.tool == Tool::output)
            queue(command(Action::connect, start.key, dest.source));
    } else if (start.tool == Tool::output && (dest.tool == Tool::input || dest.tool == Tool::property))
        queue(command(Action::connect, dest.key, start.source));
}

LRESULT CALLBACK Panel::proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp, UINT_PTR, DWORD_PTR data) {
    auto* panel = reinterpret_cast<Panel*>(data);
    try {
        return panel->dispatch(hwnd, msg, wp, lp);
    } catch (const Error& e) {
        panel->error(e.message);
    } catch (...) {
        panel->error(L"面板操作失败，请重新读取图层。");
    }
    return 0;
}

LRESULT Panel::dispatch(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp) {
    auto pos = [&] {
        const auto point = coordinates(lp);
        return POINT{MulDiv(point.x, 96, dpi), MulDiv(point.y, 96, dpi)};
    };
    switch (msg) {
    case WM_NCDESTROY:
        cleanup();
        return DefSubclassProc(hwnd, msg, wp, lp);
    case WM_ERASEBKGND: return 1;
    case WM_PAINT: {
        PAINTSTRUCT ps{};
        HDC dc = BeginPaint(hwnd, &ps);
        RECT area{};
        GetClientRect(hwnd, &area);
        for (auto child : {search, title, alias}) if (child && IsWindowVisible(child)) {
            RECT rect{};
            GetWindowRect(child, &rect);
            MapWindowPoints(nullptr, hwnd, reinterpret_cast<POINT*>(&rect), 2);
            if (model.editing && model.search.right > model.search.left &&
                (child != alias || !model.alias_key.empty()))
                ExcludeClipRect(dc, rect.left, rect.top, rect.right, rect.bottom);
        }
        try {
            canvas.paint(dc, area.right, area.bottom, dpi, model);
            edit_field();
        } catch (...) {
            // A renderer failure must not trigger a WM_PAINT retry loop.
            FillRect(dc, &area, static_cast<HBRUSH>(GetStockObject(DKGRAY_BRUSH)));
            SetBkMode(dc, TRANSPARENT);
            SetTextColor(dc, RGB(242, 242, 242));
            DrawTextW(dc, L"BAE Enhanced · 绘图失败", -1, &area, DT_CENTER | DT_SINGLELINE | DT_VCENTER);
        }
        EndPaint(hwnd, &ps);
        return 0;
    }
    case WM_COMMAND:
        if (reinterpret_cast<HWND>(lp) == alias && alias && HIWORD(wp) == EN_KILLFOCUS) {
            finish_alias(true);
            return 0;
        }
        if (renaming && reinterpret_cast<HWND>(lp) == search) {
            if (HIWORD(wp) == EN_KILLFOCUS) finish_name(false);
            return 0;
        }
        if (HIWORD(wp) == EN_CHANGE && !updating_field && model.editing) {
            const auto child = reinterpret_cast<HWND>(lp);
            if (child == search) {
                model.query = field_text(search);
                model.scroll = 0;
                model.filter();
            } else if (child == title && model.editing_module) model.module_name = field_text(title);
            else if (child == alias && !model.alias_key.empty())
                model.aliases[model.alias_key] = field_text(alias);
            else break;
            model.failed = false;
            model.status.clear();
            repaint();
            return 0;
        }
        break;
    case WM_CTLCOLOREDIT:
        if (reinterpret_cast<HWND>(lp) == search || reinterpret_cast<HWND>(lp) == title ||
            reinterpret_cast<HWND>(lp) == alias) {
            auto dc = reinterpret_cast<HDC>(wp);
            SetBkColor(dc, RGB(16, 16, 16));
            SetTextColor(dc, RGB(232, 232, 232));
            return reinterpret_cast<LRESULT>(field);
        }
        break;
    case WM_DPICHANGED_AFTERPARENT:
    case WM_DPICHANGED:
    case WM_SIZE:
        if (const auto density = GetDpiForWindow(hwnd)) dpi = static_cast<int>(density);
        repaint();
        break;
    case WM_MOUSEWHEEL: {
        if (!model.alias_key.empty()) finish_alias(true);
        auto p = coordinates(lp);
        ScreenToClient(hwnd, &p);
        const bool preview = model.editing && MulDiv(p.x, 96, dpi) >= model.split;
        auto& y = preview ? model.preview_scroll : model.scroll;
        wheel += GET_WHEEL_DELTA_WPARAM(wp);
        y = std::clamp(y - (wheel / WHEEL_DELTA) * 50, 0,
                       preview ? model.preview_limit : model.limit);
        wheel %= WHEEL_DELTA;
        model.hover = {};
        repaint();
        return 0;
    }
    case WM_MOUSELEAVE:
        tracking = false;
        model.hover = {};
        repaint();
        return 0;
    case WM_MOUSEMOVE: {
        if (!tracking) {
            TRACKMOUSEEVENT event{sizeof(event), TME_LEAVE, hwnd, 0};
            tracking = TrackMouseEvent(&event) != 0;
        }
        model.mouse = pos();
        if ((wp & MK_LBUTTON) && (connection_pin(model.pressed.tool) ||
            (model.pressed.tool == Tool::edit_module && !model.snapshot.locked)) &&
            (std::abs(model.mouse.x - model.anchor.x) >= 5 ||
             std::abs(model.mouse.y - model.anchor.y) >= 5)) model.dragging = true;
        const auto now = model.at(model.mouse);
        const bool changed = model.hover != now;
        model.hover = now;
        if (changed || model.dragging) repaint();
        if (model.dragging && model.pressed.tool == Tool::edit_module)
            SetCursor(LoadCursorW(nullptr, IDC_SIZENS));
        else if (now.tool != Tool::none || model.dragging)
            SetCursor(LoadCursorW(nullptr, model.dragging ? IDC_CROSS : IDC_HAND));
        else SetCursor(LoadCursorW(nullptr, IDC_ARROW));
        return 0;
    }
    case WM_LBUTTONDOWN:
        if (model.busy) return 0;
        SetFocus(hwnd);
        model.anchor = model.mouse = pos();
        model.pressed = model.at(model.mouse);
        if (model.pressed.tool != Tool::none) SetCapture(hwnd);
        return 0;
    case WM_CAPTURECHANGED:
    case WM_CANCELMODE:
        model.dragging = false;
        model.pressed = {};
        repaint();
        break;
    case WM_LBUTTONUP: {
        if (GetCapture() != hwnd) break;
        model.mouse = pos();
        const Hit dest = model.at(model.mouse);
        const Hit start = model.pressed;
        const bool dragging = model.dragging;
        RECT r{};
        GetClientRect(hwnd, &r);
        if (dragging && PtInRect(&r, pixels(model.mouse, dpi))) {
            try { drop(dest); }
            catch (...) { ReleaseCapture(); throw; }
        }
        ReleaseCapture();
        model.dragging = false;
        model.pressed = {};
        if (!dragging && start == dest) click(dest);
        repaint();
        return 0;
    }
    case WM_RBUTTONUP: {
        if (model.busy) return 0;
        model.mouse = pos();
        const auto hit = model.at(model.mouse);
        if (hit.tool == Tool::property || hit.tool == Tool::input || hit.tool == Tool::mode) {
            connections(hit.key);
            return 0;
        }
        if (hit.tool == Tool::source || hit.tool == Tool::output) {
            start_name(hit.source);
            return 0;
        }
        break;
    }
    case WM_KEYDOWN:
        if (wp == VK_ESCAPE && GetCapture() == hwnd) { ReleaseCapture(); return 0; }
        if (wp == VK_ESCAPE && model.editing) { click({Tool::cancel, {}, 0}); return 0; }
        if (wp == VK_F5) { click({Tool::refresh, {}, 0}); return 0; }
        break;
    default: break;
    }
    return DefSubclassProc(hwnd, msg, wp, lp);
}
} // namespace bae::ui
