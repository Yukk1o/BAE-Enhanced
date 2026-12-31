#include "graph.hpp"

#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <utility>

using namespace bae;
namespace {
int assertions{};
void check(bool ok, int line) {
    if (!ok) {
        std::fprintf(stderr, "Failed at line %d\n", line);
        std::exit(2);
    }
    ++assertions;
}
#define CHECK(...) check((__VA_ARGS__), __LINE__)

template<class F> void rejects(F fn) {
    try { fn(); } catch (const Error&) { CHECK(true); return; }
    CHECK(false);
}

Property prop(Text key, Kind kind, int index) {
    Property p{};
    p.label = p.key = std::move(key);
    p.type = {kind, kind == Kind::angle ? L"°" : L""};
    p.index = index;
    p.enabled = true;
    p.connectable = !p.type.control().empty();
    return p;
}

struct Fake final : Host {
    Snapshot state;
    Formula meta;
    Formula control;
    Id next{10};
    int groups{}, depth{}, attempts{}, fail_at{}, reads{}, reveals{};
    bool damage{}, fail_read{}, reject_delete{};
    int first_free{slots::first};
    Id selected{};
    int selected_index{};
    explicit Fake(bool dedicated = false) {
        state.store.dedicated = dedicated;
        state.layer = 1;
        state.layer_name = L"Sparks";
        state.target = 7;
        state.effects = {{7, L"火花", L"CC Particle Systems II"},
                         {8, L"火花副本", L"CC Particle Systems II"}};
        state.properties = {prop(L"速度", Kind::scalar, 1), prop(L"数量", Kind::integer, 2),
                            prop(L"颜色", Kind::color, 3), prop(L"角度", Kind::angle, 4),
                            prop(L"位置", Kind::point, 5), prop(L"目标", Kind::point3, 6),
                            prop(L"半径", Kind::scalar, 7)};
    }
    Snapshot read(Id, Id target) override {
        ++reads;
        if (fail_read && depth) throw Error{L"read"};
        Snapshot s = state;
        if (target && s.effect(target)) s.target = target;
        s.raw = meta.text;
        if (!s.raw.empty()) s.store = decode(s.raw);
        return s;
    }
    void begin() override { CHECK(!depth); ++depth; ++groups; }
    void end() override { CHECK(depth == 1); --depth; }
    Id create(View match, View name) override {
        CHECK(depth == 1);
        if (++attempts == fail_at) throw Error{L"create"};
        state.effects.push_back({++next, Text(name), Text(match)});
        if (name == storage_name || name == controls_name) state.storage = next;
        return next;
    }
    void remove(Id id) override {
        CHECK(depth == 1 && id > 10);
        if (reject_delete) throw Error{L"delete"};
        std::erase_if(state.effects, [id](const Effect& e){ return e.id == id; });
        if (state.storage == id) state.storage = 0;
    }
    bool vacant(Id id, int i) override {
        CHECK(id && id == state.storage && i >= slots::first && i < slots::limit);
        return i >= first_free;
    }
    Formula get(Id id, int i) override {
        CHECK(state.effect(id));
        if (id == state.storage && i == slots::record) return meta;
        if (id != state.target) return control;
        const auto& p = state.properties.at(i - 1);
        return {p.expression, p.expression_on};
    }
    void set(Id id, int i, const Formula& f) override {
        CHECK(depth == 1);
        if (id == state.storage) {
            CHECK(i == slots::record);
            meta = f;
        }
        else {
            CHECK(id == state.target);
            auto& p = state.properties.at(i - 1);
            p.expression = f.text;
            p.expression_on = f.enabled;
        }
        if (++attempts == fail_at) {
            if (damage) meta.text += L"?";
            else throw Error{L"set"};
        }
    }
    void reveal(Id id, int i) override {
        CHECK(state.effect(id) && i > 0 && !depth);
        selected = id;
        selected_index = i;
        ++reveals;
    }
    Snapshot save() {
        return execute(*this, read(0, 0), {Action::save, {}, 0,
                       {L"数量", L"速度", L"颜色", L"角度", L"位置", L"目标", L"半径"}});
    }
};

void codec() {
    const Source src{9, L"Δ a\"\\b · 33", {Kind::scalar, L"%" } };
    const Store s{{{77, L"★ 目标", L"目标 1", {{L"a\nx", src.type, 9}}}}, {src}};
    const auto raw = encode(s);
    CHECK(decode(raw) == s);
    CHECK(raw.find(L"目标") == Text::npos && !raw.empty());
    CHECK(expression(src) == L"value + effect(\"Δ a\\\"\\\\b · 33\")(1);");
    for (std::size_t i = 1; i < raw.size(); ++i)
        rejects([&] { decode(View(raw).substr(0, i)); });
    rejects([&]{ decode(L"// BAE-PORTS 2 0 0 \nvalue;"); });
    rejects([&]{ decode(L"// BAE-PORTS 1 99999999999 \nvalue;"); });
    rejects([&]{ decode(raw + L"effect('other')"); });
    rejects([&]{ decode(Text(max_record + 1, L' ')); });
    auto bad = s;
    bad.nodes.push_back(s.nodes[0]);
    rejects([&]{ encode(bad); });
    bad = s;
    bad.nodes[0].pins[0].type.unit = L"px";
    rejects([&]{ encode(bad); });
    bad = s;
    bad.nodes[0].pins.push_back(bad.nodes[0].pins[0]);
    rejects([&]{ encode(bad); });
    bad = s;
    bad.sources[0].name.resize(513, L'X');
    rejects([&]{ encode(bad); });
}

const Request wire{Action::connect, L"速度", 0, {}};
const Request cut{Action::disconnect, L"速度", 0, {}};

void editing() {
    Fake h;
    auto s = h.save();
    CHECK(s.node() && s.node()->pins[0].key == L"数量");
    CHECK(s.store.sources.empty() && s.storage && !h.meta.enabled);
    CHECK(execute(h, s, {Action::choose, {}, 8, {}}).target == 8);
    auto next = execute(h, s, wire);
    const auto src = next.store.sources.at(0);
    CHECK(next.owns(*next.node()->pin(L"速度")));
    CHECK(next.property(L"速度")->expression == L"value + effect(\"Δ 速度 · 1\")(1);");
    CHECK(next.property(L"速度")->expression_on);
    rejects([&]{ execute(h, s, wire); });
    rejects([&]{ execute(h, next, {Action::save, {}, 0, {L"角度"}}); });
    rejects([&]{ execute(h, next, {Action::connect, L"颜色", 0, {}}); });
    rejects([&]{ execute(h, next, {Action::connect, L"角度", src.id, {}}); });
    rejects([&]{ execute(h, next, {Action::forget, L"速度", 0, {}}); });
    next = execute(h, next, {Action::connect, L"半径", src.id, {}});
    CHECK(next.node()->pin(L"半径")->source == src.id && next.store.sources.size() == 1);
    next = execute(h, next, {Action::reveal, L"", src.id, {}});
    next = execute(h, next, {Action::reveal, L"颜色", 0, {}});
    CHECK(h.reveals == 2);
    next = execute(h, next, cut);
    CHECK(next.node()->pin(L"速度")->source == 0 && next.usable(src));
    CHECK(next.property(L"速度")->expression.empty());
    CHECK(next.property(L"半径")->expression == expression(src));
    for (const auto key : {L"角度", L"位置", L"数量", L"目标"})
        next = execute(h, next, {Action::connect, key, 0, {}});
    CHECK(next.property(L"数量")->expression.starts_with(L"value + Math.round("));
    CHECK(next.property(L"角度")->expression.starts_with(L"value + effect("));
    CHECK(next.property(L"位置")->expression.starts_with(L"add(value, "));
    CHECK(next.property(L"目标")->expression.starts_with(L"add(value, "));
    CHECK(next.store.sources.size() == 5 && h.depth == 0);
    CHECK(h.read(0, 0).store == next.store);
    h.state.layer = 2;
    rejects([&] { execute(h, next, wire); });
}

void protection() {
    Fake h;
    auto s = h.save();
    h.state.locked = true;
    rejects([&]{ execute(h, s, wire); });
    h.state.locked = false;
    std::swap(h.state.effects[0], h.state.effects[1]);
    rejects([&]{ execute(h, s, wire); });
    std::swap(h.state.effects[0], h.state.effects[1]);
    h.state.properties[0].expression = L"value + 2;";
    rejects([&]{ execute(h, s, wire); });
    rejects([&]{ execute(h, h.read(0, 0), wire); });
    h.state.properties[0].expression.clear();
    s = execute(h, s, wire);
    const auto src = s.store.sources.at(0);
    h.state.properties[0].expression = L"value * 1.5;";
    rejects([&]{ execute(h, h.read(0, 0), cut); });
    s = execute(h, h.read(0, 0), {Action::forget, L"速度", 0, {}});
    CHECK(s.property(L"速度")->expression == L"value * 1.5;");
    CHECK(!s.imported(*s.property(L"速度")));
    h.state.properties[0].expression = expression(src);
    s = h.read(0, 0);
    CHECK(s.imported(*s.property(L"速度")) == src);
    s = execute(h, s, {Action::adopt, L"速度", src.id, {}});
    CHECK(s.owns(*s.node()->pin(L"速度")));
    h.state.effects.push_back(h.state.effects.back());
    h.state.effects.back().id = 99;
    s = h.read(0, 0);
    CHECK(!s.usable(src) && !s.imported(*s.property(L"速度")));
    rejects([&]{ execute(h, s, {Action::connect, L"半径", src.id, {}}); });
    h.state.effects.pop_back();
    h.control.text = L"time";
    rejects([&]{ execute(h, h.read(0, 0), {Action::connect, L"半径", src.id, {}}); });
    CHECK(!h.depth);
}

void rollback() {
    for (int i = 1; i <= 2; ++i) {
        Fake h;
        h.fail_at = i;
        rejects([&] { h.save(); });
        CHECK(!h.state.storage && !h.depth && h.meta == Formula{} && h.state.effects.size() == 2);
    }
    for (int i = 1; i <= 5; ++i) {
        Fake h;
        const auto s = h.save();
        h.fail_at = h.attempts + (i == 4 ? 3 : i);
        h.damage = (i == 4);
        h.fail_read = (i == 5);
        rejects([&] { execute(h, s, wire); });
        CHECK(h.depth == 0 && h.groups == 2 && h.state.effects.size() == s.effects.size());
        CHECK(h.meta.text == s.raw && h.get(7, 1) == Formula{});
    }
}

void identities() {
    // AE 26.0 can report the same stream ID for every group. Reordering
    // effects and copying a layer must preserve the saved *local* IDs.
    Fake h;
    auto s = execute(h, h.save(), wire);
    auto offset = s.store.sources.front();
    const auto target = s.target;
    for (auto& e : s.effects) { e.session = 0; e.id = 0; }
    std::reverse(s.effects.begin(), s.effects.end());
    s.layer = 51;
    const auto fresh = s.assign_ids();
    CHECK(fresh && !s.effect(fresh) && s.node() && s.effect(target)->name == L"火花");
    CHECK(s.usable(offset) && s.owns(*s.node()->pin(L"速度")));
    CHECK(s.storage && s.effect(s.storage)->name == storage_name);
    const auto target_fx = *s.effect(target);
    s.effects.push_back(target_fx);
    s.assign_ids();
    CHECK(!s.node() && !s.effect(target));
    s.effects.pop_back();
    for (auto& e : s.effects) if (e.name == offset.name) e.name = L"Renamed";
    s.assign_ids();
    CHECK(s.node() && !s.effect(offset.id) && !s.usable(offset));
    for (auto& e : s.effects) if (e.name == target_fx.name) e.match = L"other";
    s.assign_ids();
    CHECK(!s.node() && !s.effect(target));
    Fake duplicate;
    duplicate.state.effects[1].name = duplicate.state.effects[0].name;
    rejects([&]{ duplicate.save(); });
    CHECK(!duplicate.state.storage && duplicate.groups == 0);
}

void shared_offset() {
    Fake h(true);
    // CC Particle Systems II in AE 26.0 exposes Longevity as an enabled
    // scalar, but it cannot vary over time or accept an expression.
    auto life = prop(L"Longevity (sec)", Kind::scalar, 8);
    life.connectable = false;
    h.state.properties.push_back(life);
    auto s = execute(h, h.read(0, 0), {Action::save, {}, 0, {L"速度", life.key, L"半径"}});
    s = execute(h, s, wire);
    const auto id = s.node()->pin(L"速度")->source;
    const auto saved = h.meta;
    const auto writes = h.attempts;
    for (Id source : {Id{}, id}) {
        rejects([&]{ execute(h, s, {Action::connect, life.key, source, {}}); });
        CHECK(h.attempts == writes && h.meta == saved && !h.depth);
        CHECK(h.get(7, 8) == Formula{});
    }
    s = execute(h, s, {Action::connect, L"半径", id, {}});
    const auto reopened = h.read(0, 0);
    CHECK(reopened.store.sources.size() == 1 && reopened.store == s.store);
    CHECK(reopened.node()->pin(L"半径")->source == id);
    CHECK(reopened.owns(*reopened.node()->pin(L"半径")));
    CHECK(reopened.owns(*reopened.node()->pin(L"速度")));
    CHECK(h.get(7, 7) == h.get(7, 1));
    s = execute(h, reopened, {Action::disconnect, L"半径", 0, {}});
    CHECK(h.meta == saved && h.get(7, 7) == Formula{});
    CHECK(s.owns(*s.node()->pin(L"速度")) && !h.depth);
}

void input_modes() {
    for (const bool dedicated : {false, true}) {
        Fake h(dedicated);
        auto s = execute(h, h.save(), wire);
        const auto src = s.store.sources.front();
        s = execute(h, s, {Action::connect, L"半径", src.id, {}});
        const auto both_offsets = s;
        const auto offset = h.get(7, 1);
        const Request direct{Action::set_mode, L"速度", src.id, {}, Mode::direct};
        const Request restore{Action::set_mode, L"速度", src.id, {}, Mode::offset};
        const auto groups = h.groups;
        s = execute(h, s, direct);
        CHECK(h.groups == groups + 1 && !h.depth);
        CHECK(s.raw.starts_with(dedicated ? L"BAE-CONTROLS 2 " : L"// BAE-PORTS 2 "));
        CHECK(s.store.sources == both_offsets.store.sources && s.store.sources.size() == 1);
        CHECK(s.node()->pin(L"速度")->mode == Mode::direct);
        CHECK(s.node()->pin(L"半径")->mode == Mode::offset);
        CHECK(s.can_switch(*s.node()->pin(L"速度")) && s.can_switch(*s.node()->pin(L"半径")));
        CHECK(h.get(7, 7) == offset && h.get(7, 1) == Formula{expression(src, Mode::direct), true});
        CHECK(h.get(7, 1).text == (dedicated ? L"effect(\"BAE Controls\")(2).value;"
                                             : L"effect(\"Δ 速度 · 1\")(1).value;"));
        CHECK(h.read(0, 0).store == s.store && encode(decode(s.raw)) == s.raw);
        const auto writes = h.attempts;
        CHECK(execute(h, s, direct).raw == s.raw);
        CHECK(h.groups == groups + 1 && h.attempts == writes);
        rejects([&] { execute(h, both_offsets, direct); });
        rejects([&] { execute(h, s, {Action::set_mode, L"速度", src.id + 1, {}}); });
        CHECK(h.attempts == writes);
        auto bad = s.store;
        bad.nodes[0].pins[0].mode = Mode::direct;
        rejects([&] { encode(bad); }); // unconnected
        bad = s.store;
        bad.nodes[0].pins[1].mode = static_cast<Mode>(2);
        rejects([&] { encode(bad); });
        auto corrupt = s.raw;
        const auto last = corrupt.rfind(L"0 ");
        CHECK(last != Text::npos);
        corrupt[last] = L'2';
        rejects([&] { decode(corrupt); });
        CHECK(execute(h, s, restore).raw == both_offsets.raw);
        CHECK(h.get(7, 1) == offset && h.get(7, 7) == offset);
        s = execute(h, h.read(0, 0), direct);
        s = execute(h, s, {Action::save, {}, 0, {L"半径", L"速度"}});
        CHECK(s.node()->pins.back().mode == Mode::direct);
        CHECK(s.owns(s.node()->pins.back()));
        if (dedicated) {
            s = execute(h, s, {Action::rename, L"Strength", src.id, {}});
            CHECK(s.owns(*s.node()->pin(L"速度")) && s.owns(*s.node()->pin(L"半径")));
        } else {
            CHECK(!s.imported(*s.property(L"速度")));
            CHECK(s.imported(*s.property(L"速度"), Mode::direct) == src);
        }
        s = execute(h, s, cut);
        CHECK(s.raw.starts_with(dedicated ? L"BAE-CONTROLS 1 " : L"// BAE-PORTS 1 "));
        CHECK(h.get(7, 1) == Formula{} && h.get(7, 7) == offset && s.usable(src));
        if (!dedicated) {
            h.state.properties[0].expression = expression(src, Mode::direct);
            h.state.properties[0].expression_on = true;
            s = h.read(0, 0);
            rejects([&] { execute(h, s, {Action::adopt, L"速度", src.id, {}}); });
            s = execute(h, s, {Action::adopt, L"速度", src.id, {}, Mode::direct});
            CHECK(s.owns(*s.node()->pin(L"速度")) && s.store.sources.size() == 1);
        }
    }
    Fake h(true);
    auto s = h.save();
    for (auto key : {L"数量", L"角度", L"位置", L"目标"}) {
        s = execute(h, s, {Action::connect, key, 0, {}});
        const auto src = s.store.sources.back();
        const auto old = s.raw;
        s = execute(h, s, {Action::set_mode, key, src.id, {}, Mode::direct});
        const auto code = L"effect(\"BAE Controls\")(" + std::to_wstring(src.slot()) + L").value";
        CHECK(s.property(key)->expression == (src.type.kind == Kind::integer ?
              L"Math.round(" + code + L");" : code + L";"));
        s = execute(h, s, {Action::set_mode, key, src.id, {}, Mode::offset});
        CHECK(s.raw == old && s.property(key)->expression == expression(src));
    }
}

void named_direct_controls() {
    // A BAE-exported AEP uses the author's native slider name, with no
    // marker in the name and no ownership metadata in the expression.
    Fake h(true);
    const Source rate{9, L"发射量", {Kind::scalar, {}}};
    h.state.effects.push_back({rate.id, rate.name, Text(rate.type.control())});
    auto& p = h.state.properties.front();
    p.expression = L"effect(\"发射量\")(1).value;";
    p.expression_on = true;
    auto s = h.save();
    const auto before = h.get(7, 1);
    const Request adopt{Action::adopt, p.key, rate.id, {}, Mode::direct};
    CHECK(!s.imported(p) && s.imported(p, Mode::direct) == rate);
    CHECK(!s.node()->pin(p.key)->source && s.store.sources.empty());
    const auto writes = h.attempts;
    auto protect = [&] {
        const auto live = h.read(0, 0);
        const auto formula = h.get(7, 1);
        rejects([&] { execute(h, live, adopt); });
        CHECK(h.attempts == writes && h.get(7, 1) == formula && h.meta.text == s.raw);
    };
    p.expression += L" // edited";
    protect();
    p.expression = L"thisComp.layer(1)." + before.text;
    protect();
    p.expression = expression(rate);
    CHECK(!s.imported(p));
    protect();
    p.expression = before.text;
    p.expression_on = false;
    protect();
    p.expression_on = true;
    h.control = {L"time", false};
    protect();
    h.control = {};
    h.state.effects.push_back({22, rate.name, Text(rate.type.control())});
    protect();
    h.state.effects.pop_back();
    h.state.effects[2].match = L"ADBE Angle Control";
    protect();
    h.state.effects[2].match = rate.type.control();
    h.state.effects[2].name = L"改名";
    rejects([&] { execute(h, s, adopt); });
    h.state.effects[2].name = rate.name;
    s = execute(h, s, adopt);
    CHECK(h.attempts == writes + 1 && h.get(7, 1) == before);
    CHECK(s.store.sources == std::vector<Source>{rate} && s.owns(*s.node()->pin(p.key)));
    s = execute(h, h.read(0, 0), {Action::set_mode, p.key, rate.id, {}, Mode::offset});
    CHECK(h.get(7, 1) == Formula{expression(rate), true});
    s = execute(h, s, {Action::set_mode, p.key, rate.id, {}, Mode::direct});
    CHECK(h.get(7, 1) == before);
    s.expression_sources.insert(rate.id);
    CHECK(!s.can_switch(*s.node()->pin(p.key)) && !s.imported(p, Mode::direct));
}

void mode_protection() {
    Fake h(true);
    const auto s = execute(h, h.save(), wire);
    const auto src = s.store.sources.front();
    const Request direct{Action::set_mode, L"速度", src.id, {}, Mode::direct};
    const auto writes = h.attempts;
    auto reject_live = [&] {
        const auto before = h.get(7, 1);
        rejects([&] { execute(h, h.read(0, 0), direct); });
        CHECK(h.attempts == writes && h.meta.text == s.raw && h.get(7, 1) == before);
    };
    h.state.locked = true;
    reject_live();
    h.state.locked = false;
    h.control = {L"time", false};
    reject_live();
    h.control = {};
    h.state.effects.back().available = false;
    reject_live();
    h.state.effects.back().available = true;
    auto& p = h.state.properties[0];
    p.enabled = false;
    reject_live();
    p.enabled = true;
    p.connectable = false;
    reject_live();
    p.connectable = true;
    p.type.unit = L"px";
    reject_live();
    p.type.unit.clear();
    p.expression = L"value + 42;";
    reject_live();
    p.expression = expression(src);
    p.expression_on = false;
    reject_live();
    rejects([&] { execute(h, h.read(0, 0), cut); });
    execute(h, h.read(0, 0), {Action::forget, L"速度", 0, {}});
    CHECK(h.get(7, 1) == Formula{expression(src), false});

    for (int failure = 1; failure <= 4; ++failure) {
        Fake other(true);
        auto previous = execute(other, other.save(), wire);
        if (failure == 4) previous = execute(other, previous, direct);
        const auto old = other.get(7, 1);
        if (failure < 4) other.fail_at = other.attempts + std::min(failure, 2);
        other.damage = failure == 3;
        other.fail_read = failure == 4;
        auto change = direct;
        if (failure == 4) change.mode = Mode::offset;
        rejects([&] { execute(other, previous, change); });
        CHECK(!other.depth && other.meta.text == previous.raw && other.get(7, 1) == old);
    }
}

void dedicated() {
    Fake h(true);
    auto s = h.save();
    CHECK(s.store.dedicated && s.raw.starts_with(L"BAE-CONTROLS 1 "));
    CHECK(s.effects.size() == 3 && s.effect(s.storage)->name == controls_name);
    CHECK(s.store.sources.empty());
    s = execute(h, s, wire);
    const auto src = s.store.sources.at(0);
    CHECK(src.slot() == 2 && s.controller(src) == s.storage && s.usable(src));
    const auto formula = h.get(7, 1);
    CHECK(formula == Formula{L"value + effect(\"BAE Controls\")(2);", true});
    CHECK(src.name == L"速度" && s.next_label(L"速度") == L"速度 2");
    CHECK(!s.imported(*s.property(L"速度")));
    s = execute(h, s, {Action::rename, L"喷射速度", src.id, {}});
    CHECK(s.store.source(src.id)->name == L"喷射速度" && h.get(7, 1) == formula);
    CHECK(s.owns(*s.node()->pin(L"速度")));
    CHECK(slots::valid_label(L"1234567890123456789012345678901"));
    CHECK(slots::valid_label(L"粒子速度 1"));
    for (auto label : {L"", L"  ", L" x", L"a ", L"a\rb", L"a\xD800",
                       L"12345678901234567890123456789012", L"一二三四五六七八九十百"})
        rejects([&]{ execute(h, s, {Action::rename, label, src.id, {}}); });
    CHECK(s.next_label(L"一二三四五六七八九十百") == L"一二三四五六七八九十");
    execute(h, s, {Action::reveal, {}, src.id, {}});
    CHECK(h.selected == s.storage && h.selected_index == 2);
    s = execute(h, s, {Action::connect, L"半径", src.id, {}});
    CHECK(h.get(7, 7) == formula);
    s = execute(h, s, cut);
    CHECK(h.get(7, 1) == Formula{} && h.get(7, 7) == formula);
    CHECK(s.usable(src) && s.store.sources.size() == 1);
    s = execute(h, s, wire);
    CHECK(s.store.sources.back().slot() == 3);
    rejects([&]{ execute(h, s, {Action::rename, L"速度", src.id, {}}); });
    for (const auto key : {L"数量", L"角度", L"位置", L"目标"})
        s = execute(h, s, {Action::connect, key, 0, {}});
    CHECK(s.store.sources.size() == 6 && s.effects.size() == 3);
    CHECK(s.store.sources[2].slot() == 4 && s.store.sources[3].slot() == 34);
    CHECK(s.store.sources[4].slot() == 42 && s.store.sources[5].slot() == 50);
    CHECK(h.get(7, 6).text == L"add(value, effect(\"BAE Controls\")(50));");
    CHECK(h.get(7, 2).text == L"value + Math.round(effect(\"BAE Controls\")(4));");
    const auto same = decode(s.raw);
    CHECK(same == s.store);
    auto bad = same;
    bad.dedicated = false;
    rejects([&]{ encode(bad); });
    bad = same;
    bad.sources[0].type.kind = Kind::angle;
    rejects([&]{ encode(bad); });
    bad = same;
    bad.sources[0].id = slots::id(slots::limit);
    rejects([&]{ encode(bad); });
    bad = same;
    bad.sources[1].name = bad.sources.front().name;
    rejects([&]{ encode(bad); });
    std::reverse(s.effects.begin(), s.effects.end());
    s.assign_ids();
    CHECK(s.effect(s.storage)->match == controls_type && s.usable(src));
    auto duplicate = s.effects.front();
    s.effects.push_back(duplicate);
    rejects([&]{ s.assign_ids(); });

    Fake full(true);
    auto original = full.save();
    full.first_free = slots::limit;
    rejects([&]{ execute(full, original, wire); });
    CHECK(full.get(7, 1) == Formula{} && full.meta.text == original.raw && !full.depth);
    full.first_free = 33 + 3 * slots::block_size;
    auto last = execute(full, original, wire);
    CHECK(last.store.sources[0].slot() == 201);
    rejects([&]{ execute(full, last, {Action::connect, L"半径", 0, {}}); });
    CHECK(full.meta.text == last.raw && full.get(7, 7) == Formula{});
    int counts[7]{};
    for (int i = slots::first; i < slots::limit; ++i)
        ++counts[static_cast<unsigned>(slots::kind(i))];
    CHECK(counts[1] == 128 && counts[3] == 32 && counts[4] == 32 && counts[5] == 32);
    Fake extended(true);
    extended.first_free = 34;
    auto later = execute(extended, extended.save(), wire);
    CHECK(later.store.sources.front().slot() == 58);
    later = execute(extended, later, {Action::connect, L"角度", 0, {}});
    CHECK(later.store.sources.back().slot() == 34);
    for (int fail = 1; fail <= 3; ++fail) {
        Fake f(true);
        auto before = f.save();
        f.fail_at = f.attempts + fail;
        f.fail_read = fail == 3;
        rejects([&]{ execute(f, before, wire); });
        CHECK(f.depth == 0 && f.meta.text == before.raw && f.get(7, 1) == Formula{});
    }
}

Request card(Action action, Id id, Text name = {}, std::vector<Member> inputs = {}) {
    Request request{action, {}, 0, {}};
    request.card = {id, std::move(name), std::move(inputs)};
    return request;
}

void modules(bool dedicated) {
    Fake h(dedicated);
    h.state.properties.push_back(prop(L"外观-0703", Kind::menu, 8));
    h.state.properties.back().choices = L"Sphere|Sprite";
    h.state.properties.push_back(prop(L"贴图层", Kind::layer, 9));
    h.state.properties.front().value = L"9";
    auto create = card(Action::save_module, 0, L" 发射器 ", {{L"速度", L" 初速度 "}, {L"数量"}});
    auto s = execute(h, h.read(0, 0), create);
    CHECK(s.node() && s.node()->pins.size() == 2 && h.groups == 1 && h.state.effects.size() == 3);
    CHECK(s.raw.starts_with(dedicated ? L"BAE-CONTROLS 3 " : L"// BAE-PORTS 3 "));
    CHECK(*s.node()->module(1) == Module{1, L"发射器", {{L"速度", L"初速度"}, {L"数量"}}});
    CHECK(s.node()->owner(L"速度")->id == 1 && !s.node()->owner(L"位置"));
    auto change = create;
    change.card.id = 1;
    CHECK(execute(h, s, change).raw == s.raw && h.groups == 1);
    rejects([&]{ execute(h, s, create); });
    rejects([&]{ execute(h, s, {Action::save, {}, 0, {L"数量"}}); });
    rejects([&]{ execute(h, s, card(Action::save_module, 0, L"\u3000", {{L"位置"}})); });
    rejects([&]{ execute(h, s, card(Action::save_module, 0, L"有效", {{L"位置", L"\n"}})); });
    rejects([&]{ execute(h, s, card(Action::save_module, 0, L"位置", {{L"位置"}, {L"位置"}})); });
    CHECK(h.groups == 1 && h.meta.text == s.raw);
    s = execute(h, s, {Action::connect, L"速度", 0, {}, Mode::direct});
    const auto link = *s.node()->pin(L"速度");
    const auto formula = h.get(7, 1);
    auto sprite = card(Action::save_module, 0, L"实例外观",
                       {{L"外观-0703", L"外观"}, {L"贴图层", L"贴图"}, {L"颜色"}});
    s = execute(h, s, sprite);
    CHECK(s.node()->module_serial == 2 && s.store.sources.size() == 1);
    auto paste = copy_module(s, 2);
    CHECK(paste.card.id == 0 && paste.origin->match == s.node()->match);
    rejects([&]{ execute(h, s, paste); });
    auto move = card(Action::move_module, 2);
    move.source = 1;
    s = execute(h, s, move);
    CHECK(s.node()->modules.front().id == 2 && s.node()->module(1)->name == L"发射器");
    s = execute(h, s, move);
    CHECK(s.node()->modules.front().id == 1);
    change.card = {1, L"方向", {{L"数量", L"总数"}, {L"位置"}, {L"速度"}}};
    s = execute(h, s, change);
    CHECK(*s.node()->module(1) == change.card && *s.node()->pin(L"速度") == link);
    CHECK(h.get(7, 1) == formula && s.owns(link));
    // Pin indices in the encoding follow the record, never a previous row.
    s = execute(h, s, {Action::save, {}, 0, {L"贴图层", L"数量", L"外观-0703", L"速度", L"位置", L"颜色"}});
    CHECK(*s.node()->module(1) == change.card && decode(s.raw) == s.store);
    change.card.inputs.pop_back();
    s = execute(h, s, change);
    CHECK(!s.node()->owner(L"速度") && s.owns(link) && h.get(7, 1) == formula);
    auto saved = s;
    auto other = execute(h, s, {Action::choose, {}, 8, {}});
    auto bad = paste;
    bad.origin->match += L" other";
    rejects([&]{ execute(h, other, bad); });
    bad = paste;
    bad.origin->ports[1].type.unit = L"%";
    rejects([&]{ execute(h, other, bad); });
    h.state.properties[7].choices = L"Sprite|Sphere";
    rejects([&]{ execute(h, other, paste); });
    rejects([&]{ execute(h, h.read(1, 8), paste); });
    h.state.properties[7].choices.clear();
    rejects([&]{ copy_module(h.read(1, 7), 2); });
    h.state.properties[7].choices = L"Sphere|Sprite";
    h.state.properties[8].enabled = false;
    rejects([&]{ execute(h, h.read(1, 8), paste); });
    h.state.properties[8].enabled = true;
    CHECK(h.meta.text == saved.raw);
    other = execute(h, other, paste);
    CHECK(other.node()->module_serial == 1 && other.node()->modules[0].inputs == paste.card.inputs);
    CHECK(!other.node()->pin(L"贴图层")->source && other.store.sources.size() == 1);
    CHECK(*other.store.node(7) == *saved.node());
    s = h.read(1, 7);
    s = execute(h, s, card(Action::remove_module, 1));
    s = execute(h, s, card(Action::remove_module, 2));
    CHECK(s.node()->modules.empty() && s.node()->module_serial == 2 && s.owns(link));
    CHECK(s.store.node(8)->module(1)->name == L"实例外观");
    s = execute(h, s, create);
    CHECK(s.node()->module_serial == 3 && !s.node()->module(1) && h.get(7, 1) == formula);
    rejects([&]{ execute(h, s, card(Action::remove_module, 1)); });
    rejects([&]{ execute(h, saved, card(Action::remove_module, 2)); });
    h.state.locked = true;
    rejects([&]{ execute(h, s, card(Action::remove_module, 3)); });
    h.state.locked = false;
    h.fail_at = h.attempts + 1;
    rejects([&]{ execute(h, s, card(Action::remove_module, 3)); });
    CHECK(h.meta.text == s.raw && h.depth == 0 && h.get(7, 1) == formula);
}

void invalid_modules() {
    Fake h(true);
    const auto store = execute(h, h.read(0, 0), card(Action::save_module, 0, L"组", {{L"速度"}})).store;
    const Text raw = encode(store);
    for (std::size_t i = 0; i < raw.size(); ++i)
        rejects([&]{ decode(View(raw).substr(0, i)); });
    CHECK(raw.ends_with(L"1 0 0  "));
    rejects([&]{ decode(raw.substr(0, raw.size() - 7) + L"1 1 0  "); });
    auto invalid = [&](auto change) {
        auto bad = store;
        change(bad.nodes.front());
        rejects([&]{ encode(bad); });
    };
    invalid([](Node& n){ n.modules[0].inputs[0].key = L"其他"; });
    invalid([](Node& n){ n.modules[0].inputs.clear(); });
    invalid([](Node& n){ n.module_serial = 0; });
    invalid([](Node& n){ n.modules[0].name = Text(86, L'中'); });
    invalid([](Node& n){ n.modules[0].inputs[0].alias = Text(1, 0xd800); });
    invalid([](Node& n){ n.modules.push_back({++n.module_serial, L"组2", {{L"速度"}}}); });
    invalid([](Node& n){ n.pins.push_back({L"数量", {Kind::integer, {}}});
                         n.modules.push_back({1, L"重号", {{L"数量"}}}); });
}

void bench() {
    Store s{{{7, L"sample", L"test", {}}}, {}};
    for (int i = 1; i <= 128; ++i)
        s.nodes[0].pins.push_back({L"CC Particle Systems II-" + std::to_wstring(i),
                                   {Kind::scalar, {}}, 0});
    const auto text = encode(s);
    constexpr int loops = 1000;
    auto start = std::chrono::steady_clock::now();
    for (int i = 0; i < loops; ++i) CHECK(decode(text) == s);
    const auto elapsed = std::chrono::steady_clock::now() - start;
    std::printf("128 ports, %zu UTF-16 units, %d decodes including validation, %.2f us/decode\n",
                text.size(), loops,
                std::chrono::duration<double, std::micro>(elapsed).count() / loops);
}
} // namespace

int main() {
    try {
        codec();
        editing();
        protection();
        rollback();
        identities();
        shared_offset();
        input_modes();
        named_direct_controls();
        mode_protection();
        dedicated();
        modules(false);
        modules(true);
        invalid_modules();
        bench();
        std::printf("PASS: %d checks (mock host)\n", assertions);
        return 0;
    } catch (const Error& e) {
        std::fwprintf(stderr, L"Unexpected test error: %ls\n", e.message.c_str());
        return 1;
    }
}
