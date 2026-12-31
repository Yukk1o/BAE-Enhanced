#include "graph.hpp"

#include <algorithm>
#include <limits>
#include <unordered_set>

namespace bae {

void require(bool ok, View message) {
    if (!ok) throw Error{Text(message)};
}

View Type::control() const {
    switch (kind) {
    case Kind::scalar:
    case Kind::integer: return L"ADBE Slider Control";
    case Kind::angle: return L"ADBE Angle Control";
    case Kind::point: return L"ADBE Point Control";
    case Kind::point3: return L"ADBE Point3D Control";
    default: return {};
    }
}

View Type::label() const {
    switch (kind) {
    case Kind::scalar: return L"数值";
    case Kind::integer: return L"整数";
    case Kind::angle: return L"角度";
    case Kind::point: return L"二维点";
    case Kind::point3: return L"三维点";
    case Kind::color: return L"颜色";
    case Kind::toggle: return L"开关";
    case Kind::menu: return L"选项";
    case Kind::layer: return L"图层";
    default: return L"未知";
    }
}

namespace {

template<class T, class F>
const T* find(const std::vector<T>& rows, F predicate) {
    const auto it = std::find_if(rows.begin(), rows.end(), predicate);
    return it == rows.end() ? nullptr : &*it;
}

constexpr View magic = L"// BAE-PORTS ";
constexpr View controls_magic = L"BAE-CONTROLS ";
constexpr View tail = L"\nvalue;";
constexpr View invalid = L"接口记录不完整或版本不兼容，已保留原数据。";
constexpr View too_large = L"接口记录太大，请减少公开的端口。";
constexpr View digits = L"0123456789abcdef";

// Return the longest prefix fitting a PF parameter name. Never split a
// surrogate pair, and never let a malformed host name become a UI override.
std::size_t label_prefix(View text, std::size_t bytes) {
    std::size_t i = 0;
    while (i < text.size()) {
        const auto c = static_cast<unsigned>(text[i]);
        if (c < 32 || (c >= 0x7f && c < 0xa0) || c > 0xffff ||
            c == 0x2028 || c == 0x2029 || (c >= 0xdc00 && c <= 0xdfff)) break;
        const bool pair = c >= 0xd800 && c < 0xdc00;
        if (pair && (i + 1 == text.size() || text[i + 1] < 0xdc00 || text[i + 1] > 0xdfff))
            break;
        const unsigned size = pair ? 4 : c < 0x80 ? 1 : c < 0x800 ? 2 : 3;
        if (bytes < size) break;
        bytes -= size;
        i += pair ? 2 : 1;
    }
    return i;
}

void validate(const Store& s) {
    require(s.nodes.size() <= max_effects && s.sources.size() <= max_effects, too_large);
    std::unordered_set<Id> ids;
    std::unordered_set<View> names;
    std::unordered_set<View> labels;
    names.insert(s.storage_label());
    for (const auto& src : s.sources) {
        require(src.id && !src.name.empty() && !src.type.control().empty() &&
                ids.insert(src.id).second, invalid);
        if (src.slot()) {
            require(s.dedicated && slots::accepts(src.slot(), src.type.kind) &&
                    slots::valid_label(src.name) && labels.insert(src.name).second, invalid);
        } else require(src.id < slots::base && names.insert(src.name).second, invalid);
    }
    for (const auto& node : s.nodes) {
        require(node.id && node.id < slots::base && !node.match.empty() && !node.name.empty() &&
                ids.insert(node.id).second && names.insert(node.name).second, invalid);
        require(!node.pins.empty() && node.pins.size() <= max_ports, invalid);
        std::unordered_set<View> keys;
        for (const auto& pin : node.pins) {
            require(!pin.key.empty() && keys.insert(pin.key).second &&
                    pin.type.kind >= Kind::scalar && pin.type.kind <= Kind::layer, invalid);
            require(pin.mode == Mode::offset || (pin.source && pin.mode == Mode::direct), invalid);
            if (pin.source) {
                const auto* src = s.source(pin.source);
                require(src && src->type == pin.type, invalid);
            }
        }
        std::unordered_set<Id> module_ids;
        std::unordered_set<View> members;
        for (const auto& card : node.modules) {
            require(card.id && card.id <= node.module_serial && module_ids.insert(card.id).second &&
                    !card.inputs.empty() && module_label(card.name) == card.name, invalid);
            for (const auto& member : card.inputs) {
                require(keys.contains(member.key) && members.insert(member.key).second, invalid);
                require(member.alias.empty() || module_label(member.alias) == member.alias, invalid);
            }
        }
    }
}

struct Writer {
    Text text;
    void number(std::uint64_t v) {
        text += std::to_wstring(v);
        text += L' ';
        require(text.size() <= max_record, too_large);
    }
    void string(View s) {
        require(s.size() <= 512, too_large);
        number(s.size());
        for (wchar_t c : s) {
            require(c != 0 && static_cast<std::uint32_t>(c) <= 0xffffu, invalid);
            for (int shift = 12; shift >= 0; shift -= 4)
                text += digits[(static_cast<unsigned>(c) >> shift) & 15];
        }
        text += L' ';
    }
    void type(const Type& t) {
        number(static_cast<unsigned>(t.kind));
        string(t.unit);
    }
};

struct Reader {
    View rest;
    Id number(std::size_t limit = std::numeric_limits<Id>::max()) {
        const auto pos = rest.find(L' ');
        require(pos > 0 && pos <= 10, invalid);
        std::uint64_t v = 0;
        for (wchar_t c : rest.substr(0, pos)) {
            require(c >= L'0' && c <= L'9', invalid);
            v = v * 10 + static_cast<unsigned>(c - L'0');
        }
        require(v <= limit, invalid);
        rest.remove_prefix(pos + 1);
        return static_cast<Id>(v);
    }
    Text string() {
        const auto count = number(512);
        const auto len = 4 * count;
        require(rest.size() > len && rest[len] == L' ', invalid);
        Text out;
        out.reserve(count);
        for (unsigned i = 0; i < len; i += 4) {
            unsigned value = 0;
            for (unsigned j = 0; j < 4; ++j) {
                const auto digit = digits.find(rest[i + j]);
                require(digit != View::npos, invalid);
                value = value * 16 + static_cast<unsigned>(digit);
            }
            require(value != 0, invalid);
            out += static_cast<wchar_t>(value);
        }
        rest.remove_prefix(len + 1);
        return out;
    }
    Type type() {
        const auto kind = number(static_cast<unsigned>(Kind::layer));
        require(kind != 0, invalid);
        return {static_cast<Kind>(kind), string()};
    }
};

bool offset_name(View s) {
    if (!s.starts_with(L"Δ ")) return false;
    const auto dot = s.rfind(L" · ");
    if (dot == View::npos || dot <= 2 || dot + 3 >= s.size()) return false;
    const auto serial = s.substr(dot + 3);
    return serial.front() != L'0' && serial.size() <= 8 &&
           serial.find_first_not_of(L"0123456789") == View::npos;
}

} // namespace

bool slots::valid_label(View label) {
    return !label.empty() && label.front() != L' ' && label.back() != L' ' &&
           label_prefix(label, 31) == label.size();
}

Text module_label(View label) {
    constexpr View spaces = L" \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006"
                            L"\u2007\u2008\u2009\u200a\u202f\u205f\u3000";
    require(label_prefix(label, 256) == label.size(), L"名称不能含控制字符，最多 256 个 UTF-8 字节。");
    const auto begin = label.find_first_not_of(spaces);
    require(begin != View::npos, L"请输入有效的名称。");
    return Text(label.substr(begin, label.find_last_not_of(spaces) - begin + 1));
}

const Pin* Node::pin(View key) const {
    return find(pins, [&](const Pin& p) { return p.key == key; });
}
const Module* Node::module(Id id) const {
    return find(modules, [id](const Module& m) { return m.id == id; });
}
const Module* Node::owner(View key) const {
    return find(modules, [key](const Module& m) {
        return find(m.inputs, [key](const Member& v) { return v.key == key; }) != nullptr;
    });
}
Text Property::caption(View alias) const {
    if (!alias.empty()) return Text(alias);
    if (!duplicate_label) return label;
    const auto pos = key.rfind(L'-');
    const auto suffix = pos == Text::npos ? View(key) : View(key).substr(pos + 1);
    return label + L"  #" + Text(!suffix.empty() && suffix.find_first_not_of(L"0123456789") == View::npos
                                 ? suffix : View(key));
}
void Snapshot::mark_duplicates() {
    std::unordered_map<View, unsigned> counts;
    for (const auto& p : properties) ++counts[p.label];
    for (auto& p : properties) p.duplicate_label = counts[p.label] > 1;
}
const Source* Store::source(Id id) const {
    return find(sources, [id](const Source& s) { return s.id == id; });
}
const Node* Store::node(Id id) const {
    return find(nodes, [id](const Node& n) { return n.id == id; });
}
const Effect* Snapshot::effect(Id id) const {
    return find(effects, [id](const Effect& e) { return e.id == id; });
}
Id Snapshot::assign_ids() {
    // The effect's match name is shared by all instances. Allocate ephemeral
    // IDs around *all* saved IDs, including records with a missing dependency.
    std::unordered_set<Id> reserved;
    std::unordered_map<View, std::pair<View, Id>> saved;
    std::unordered_map<View, unsigned> counts;
    for (const auto& n : store.nodes) {
        reserved.insert(n.id);
        saved.emplace(n.name, std::pair<View, Id>{n.match, n.id});
    }
    for (const auto& src : store.sources) {
        if (src.slot()) continue;
        reserved.insert(src.id);
        saved.emplace(src.name, std::pair<View, Id>{src.type.control(), src.id});
    }
    for (const auto& e : effects) ++counts[e.name];
    Id next = 1;
    storage = 0;
    for (auto& e : effects) {
        auto it = saved.find(e.name);
        if (it != saved.end() && counts[e.name] == 1 && e.match == it->second.first)
            e.id = it->second.second;
        else {
            while (reserved.contains(next)) ++next;
            e.id = next++;
        }
        if (e.name == store.storage_label()) {
            require(!storage && e.match == store.storage_match() && e.available, invalid);
            storage = e.id;
        }
    }
    while (reserved.contains(next)) ++next;
    return next;
}
const Property* Snapshot::property(View key) const {
    return find(properties, [&](const Property& p) { return p.key == key; });
}
const Node* Snapshot::node() const {
    const auto* e = effect(target);
    const auto* n = store.node(target);
    return e && n && e->match == n->match && e->name == n->name ? n : nullptr;
}
bool Snapshot::unique(View name) const {
    return std::count_if(effects.begin(), effects.end(),
                         [name](const Effect& e) { return e.name == name; }) == 1;
}
bool Snapshot::usable(const Source& src) const {
    if (src.slot()) {
        const auto* e = effect(storage);
        return store.dedicated && slots::accepts(src.slot(), src.type.kind) && e &&
               e->available && e->match == controls_type && e->name == controls_name &&
               unique(controls_name) && e->id != target;
    }
    const auto* e = effect(src.id);
    return e && e->available && e->id != target && e->id != storage &&
           e->match == src.type.control() && e->name == src.name && unique(e->name);
}
bool Snapshot::owns(const Pin& pin) const {
    const auto* p = property(pin.key);
    const auto* s = store.source(pin.source);
    return s && p && p->type == pin.type && pin.type == s->type &&
           p->expression == expression(*s, pin.mode);
}
bool Snapshot::can_switch(const Pin& pin) const {
    const auto* p = property(pin.key);
    const auto* src = store.source(pin.source);
    return !locked && issue.empty() && !expression_sources.contains(pin.source) &&
           p && p->enabled && p->connectable &&
           p->expression_on && src && usable(*src) && owns(pin);
}
std::optional<Source> Snapshot::imported(const Property& p, Mode mode) const {
    if (!p.enabled || !p.connectable || !p.expression_on || p.expression.empty() ||
        p.type.control().empty()) return {};
    for (const auto& e : effects) {
        // BAE exports a renamed direct controller as an ordinary AE effect.
        // Only propose an exact, unambiguous link for explicit confirmation.
        if (e.match != p.type.control() || e.name.empty() || e.name.size() > 512 ||
            label_prefix(e.name, 4 * e.name.size()) != e.name.size() ||
            (mode == Mode::offset && !offset_name(e.name)) ||
            store.node(e.id) || expression_sources.contains(e.id)) continue;
        Source src{e.id, e.name, p.type};
        if (const auto* known = store.source(e.id); known && *known != src) continue;
        if (expression(src, mode) == p.expression && usable(src)) return src;
    }
    return {};
}
Text Snapshot::next_name(View label) const {
    Text base;
    for (const wchar_t c : label) {
        if (base.size() == 18) break;
        if (c >= 32 && c != 0x2028 && c != 0x2029) base += c;
    }
    if (!base.empty() && base.back() >= 0xd800 && base.back() <= 0xdbff) base.pop_back();
    if (base.empty()) base = L"Offset";
    for (std::size_t i = 1; i <= effects.size() + store.sources.size() + 1; ++i) {
        Text name = L"Δ " + base + L" · " + std::to_wstring(i);
        if (!find(effects, [&](const Effect& e) { return e.name == name; }) &&
            !find(store.nodes, [&](const Node& n) { return n.name == name; }) &&
            !find(store.sources, [&](const Source& s) { return s.name == name; })) return name;
    }
    throw Error{L"无法分配唯一控制器名称。"};
}

Text Snapshot::next_label(View label) const {
    while (label.starts_with(L' ')) label.remove_prefix(1);
    if (!label_prefix(label, 31)) label = L"Offset";
    for (std::size_t i = 1; i <= store.sources.size() + 1; ++i) {
        const Text suffix = i == 1 ? Text{} : L" " + std::to_wstring(i);
        Text name(label.substr(0, label_prefix(label, 31 - suffix.size())));
        while (name.ends_with(L' ')) name.pop_back();
        name += suffix;
        if (slots::valid_label(name) && !find(store.sources, [&](const Source& s) {
                return s.slot() && s.name == name;
            })) return name;
    }
    throw Error{L"无法分配控制名称，请先检查已占用的名称。"};
}

Text encode(const Store& s) {
    validate(s);
    // An empty card list can still have retired IDs. Never reuse them.
    const bool cards = std::any_of(s.nodes.begin(), s.nodes.end(),
                                   [](const Node& n) { return n.module_serial != 0; });
    const bool modes = cards || std::any_of(s.nodes.begin(), s.nodes.end(), [](const Node& n) {
        return std::any_of(n.pins.begin(), n.pins.end(),
                           [](const Pin& p) { return p.mode == Mode::direct; });
    });
    Writer w{Text(s.dedicated ? controls_magic : magic)};
    w.number(cards ? 3 : modes ? 2 : 1);
    w.number(s.sources.size());
    for (const auto& src : s.sources) {
        w.number(src.id);
        w.string(src.name);
        w.type(src.type);
    }
    w.number(s.nodes.size());
    for (const auto& node : s.nodes) {
        w.number(node.id);
        w.string(node.match);
        w.string(node.name);
        w.number(node.pins.size());
        for (const auto& pin : node.pins) {
            w.string(pin.key);
            w.type(pin.type);
            w.number(pin.source);
            if (modes) w.number(static_cast<unsigned>(pin.mode));
        }
        if (cards) {
            w.number(node.module_serial);
            w.number(node.modules.size());
            for (const auto& card : node.modules) {
                w.number(card.id);
                w.string(card.name);
                w.number(card.inputs.size());
                for (const auto& member : card.inputs) {
                    // Index in this record only, never a stream or UI row number.
                    w.number(node.pin(member.key) - node.pins.data());
                    w.string(member.alias);
                }
            }
        }
    }
    if (!s.dedicated) w.text += tail;
    require(w.text.size() <= max_record, too_large);
    return std::move(w.text);
}

Store decode(View raw) {
    Store s;
    s.dedicated = raw.starts_with(controls_magic);
    require(raw.size() <= max_record &&
            (s.dedicated || (raw.starts_with(magic) && raw.ends_with(tail))), invalid);
    Reader r{s.dedicated ? raw.substr(controls_magic.size())
                         : raw.substr(magic.size(), raw.size() - magic.size() - tail.size())};
    const auto version = r.number(3);
    require(version >= 1, invalid);
    for (auto count = r.number(max_effects); count; --count)
        s.sources.push_back({r.number(), r.string(), r.type()});
    for (auto count = r.number(max_effects); count; --count) {
        Node node{r.number(), r.string(), r.string(), {}};
        for (auto n = r.number(max_ports); n; --n) {
            Pin pin{r.string(), r.type(), r.number()};
            if (version >= 2) pin.mode = static_cast<Mode>(r.number(1));
            node.pins.push_back(std::move(pin));
        }
        if (version >= 3) {
            node.module_serial = r.number();
            auto remaining = node.pins.size();
            for (auto cards = r.number(remaining); cards; --cards) {
                Module card{r.number(), r.string(), {}};
                const auto size = r.number(remaining);
                require(size > 0, invalid);
                remaining -= size;
                for (Id i = 0; i < size; ++i) {
                    const auto index = r.number(node.pins.size() - 1);
                    card.inputs.push_back({node.pins[index].key, r.string()});
                }
                node.modules.push_back(std::move(card));
            }
        }
        s.nodes.push_back(std::move(node));
    }
    require(r.rest.empty(), invalid);
    require(encode(s) == raw, invalid);
    return s;
}

Text expression(const Source& src, Mode mode) {
    require(!src.type.control().empty() && !src.name.empty() && src.name.size() <= 512, invalid);
    require(src.id < slots::base || slots::accepts(src.slot(), src.type.kind), invalid);
    Text code = L"effect(\"";
    for (const wchar_t c : src.slot() ? controls_name : View(src.name)) {
        if (c == L'\\' || c == L'"') code += L'\\';
        if (c < 32 || c == 0x2028 || c == 0x2029) {
            code += L"\\u";
            for (int shift = 12; shift >= 0; shift -= 4)
                code += digits[(static_cast<unsigned>(c) >> shift) & 15];
        } else {
            code += c;
        }
    }
    code += L"\")(" + std::to_wstring(src.index()) + L")";
    if (mode == Mode::direct) {
        code += L".value";
        return src.type.kind == Kind::integer ? L"Math.round(" + code + L");" : code + L";";
    }
    require(mode == Mode::offset, invalid);
    switch (src.type.kind) {
    case Kind::point:
    case Kind::point3: return L"add(value, " + code + L");";
    case Kind::integer: return L"value + Math.round(" + code + L");";
    default: return L"value + " + code + L";";
    }
}

} // namespace bae
