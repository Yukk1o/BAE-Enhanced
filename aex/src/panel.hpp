#pragma once

#include "graph.hpp"
#include <windows.h>
#include <optional>
#include <utility>
#include <vector>

namespace bae::ui {
enum class Tool {
    none, refresh, target, edit, cancel, save, filter, tick, move_up, move_down,
    input, property, source, output, mode, new_module, edit_module, remove_module,
    copy_module, apply_module, alias
};
struct Hit {
    Tool tool{};
    Text key;
    Id source{};
    bool operator==(const Hit&) const = default;
};
struct Zone {
    RECT bounds{};
    Hit hit;
};
struct Row {
    int property{-1};
    Text group;
};
struct CardBounds {
    RECT bounds;
    Id id;
};
struct Model {
    Snapshot snapshot;
    std::vector<Text> draft;
    std::vector<Text> initial_inputs;
    std::vector<Row> rows;
    Text query, status;
    bool editing{}, selected_only{}, busy{}, failed{}, dragging{};
    bool editing_module{};
    Id module_id{};
    Text module_name, alias_key;
    std::unordered_map<Text, Text> aliases;
    std::optional<Request> clipboard;
    int scroll{}, limit{}, preview_scroll{}, preview_limit{};
    int split{};
    RECT search{}, name_box{}, alias_box{};
    POINT mouse{}, anchor{};
    Hit hover{}, pressed{};
    std::vector<Zone> zones;
    std::vector<CardBounds> cards;
    void start_edit();
    void start_module(Id id);
    void edit_alias(const Text& key);
    void finish_edit();
    Request save() const;
    View alias(const Text& key) const;
    Id card_at(POINT) const;
    void filter();
    void change(const Hit&);
    Hit at(POINT) const;
};

// All coordinates used by the model are device-independent pixels.
class Canvas {
    HDC buffer{};
    HBITMAP bmp{}, old_bmp{};
    HFONT regular{};
    ULONG_PTR gdiplus{};
    int w{}, h{}, dpi{};
    void release();
public:
    Canvas() = default;
    ~Canvas();
    Canvas(const Canvas&) = delete;
    Canvas& operator=(const Canvas&) = delete;
    void paint(HDC dc, int width, int height, int density, Model&);
    HFONT font() const { return regular; }
    void reset();
};

struct Wakeup {
    virtual ~Wakeup() = default;
    virtual void wake() = 0;
};

class Panel {
    HWND window{}, search{}, title{}, alias{};
    HBRUSH field{};
    Wakeup& owner;
    Canvas canvas;
    Model model;
    int dpi{96};
    int wheel{};
    Id renaming{};
    bool tracking{}, updating_field{};
    Text old_alias;
    std::optional<Request> pending;
    void queue(Request);
    void repaint();
    void edit_field();
    void place_field(HWND, RECT, const Text* value);
    void focus_field(HWND);
    void finish_alias(bool commit);
    void start_name(Id);
    void finish_name(bool commit);
    void click(const Hit&);
    void drop(const Hit&);
    void effects();
    void connections(View key);
    void cleanup();
    LRESULT dispatch(HWND, UINT, WPARAM, LPARAM);
    static LRESULT CALLBACK proc(HWND, UINT, WPARAM, LPARAM, UINT_PTR, DWORD_PTR);
    static LRESULT CALLBACK field_proc(HWND, UINT, WPARAM, LPARAM, UINT_PTR, DWORD_PTR);
public:
    explicit Panel(Wakeup& w) : owner(w) {}
    ~Panel();
    Panel(const Panel&) = delete;
    Panel& operator=(const Panel&) = delete;
    void attach(HWND);
    HWND handle() const { return window; }
    const Snapshot& shown() const { return model.snapshot; }
    std::optional<Request> take() { return std::exchange(pending, std::nullopt); }
    void complete(Snapshot, const Request&);
    void error(Text message);
};
} // namespace bae::ui
