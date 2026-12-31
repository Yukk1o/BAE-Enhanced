#include "graph.hpp"

#include <algorithm>
#include <array>
#include <limits>
#include <unordered_set>
#include <utility>

namespace bae {
namespace {

constexpr View stale = L"图层、效果或端口已变化，请重新读取后再操作。";
constexpr View source_changed = L"控制器缺失、重名或已改变，已保留原来的连线。";
constexpr View occupied = L"此属性已有表达式，包括停用的表达式。请先在 AE 中处理。";

// The AE undo group joins a successful edit into a single user action. It
// does not roll back a failed host call. Record the old values before each
// write, including writes that can fail between setting the text and state.
class Edit {
    struct Change {
        Id effect{};
        int index{};
        Formula before;
    };
    Host& host;
    std::array<Change, 2> writes{};
    std::array<Id, 2> created{};
    std::size_t count{}, added{};
    bool open{true};

public:
    explicit Edit(Host& h) : host(h) { host.begin(); }
    Edit(const Edit&) = delete;
    Edit& operator=(const Edit&) = delete;
    ~Edit() { if (open) rollback(); }

    Id create(View match, View name) {
        require(added < created.size(), stale);
        const auto id = host.create(match, name);
        require(id != 0, stale);
        created[added++] = id;
        return id;
    }
    void write(Id id, int index, const Formula& before, const Formula& after) {
        require(count < writes.size() && host.get(id, index) == before, stale);
        writes[count] = {id, index, before};
        ++count;
        host.set(id, index, after);
        require(host.get(id, index) == after, L"AE 未能完整保存表达式。");
    }
    bool rollback() noexcept {
        bool ok = true;
        while (count) {
            const auto& c = writes[--count];
            try {
                host.set(c.effect, c.index, c.before);
                if (host.get(c.effect, c.index) != c.before) ok = false;
            } catch (...) { ok = false; }
        }
        while (added) {
            try { host.remove(created[--added]); }
            catch (...) { ok = false; }
        }
        try { host.end(); } catch (...) { ok = false; }
        open = false;
        return ok;
    }
    void commit() {
        open = false;
        host.end();
    }
    bool active() const { return open; }
};

const Property& checked(const Snapshot& shown, const Snapshot& live, View key) {
    const auto* old = shown.property(key);
    const auto* prop = live.property(key);
    require(old && prop && old->index == prop->index && old->type == prop->type &&
            old->choices == prop->choices &&
            old->connectable == prop->connectable && old->enabled == prop->enabled &&
            old->expression == prop->expression && old->expression_on == prop->expression_on,
            stale);
    return *prop;
}

void check_target(const Snapshot& shown, const Snapshot& live) {
    const auto* old = shown.effect(shown.target);
    const auto* now = live.effect(live.target);
    require(live.layer && shown.layer == live.layer && shown.target == live.target &&
            old && now && now->available && old->match == now->match &&
            old->name == now->name && shown.effects.size() == live.effects.size(), stale);
    for (std::size_t i = 0; i < live.effects.size(); ++i) {
        const auto& a = shown.effects[i];
        const auto& b = live.effects[i];
        require(a.id == b.id && a.match == b.match && a.name == b.name &&
                a.session == b.session && a.available == b.available, stale);
    }
    require(shown.storage == live.storage && shown.raw == live.raw &&
            shown.store.dedicated == live.store.dedicated, stale);
    require(live.issue.empty(), live.issue);
    require(!now->name.empty() && live.unique(now->name), L"请先给同层重名的效果改名。");
    require(!live.store.node(live.target) || live.node(), stale);
    require(live.target != live.storage && !live.store.source(live.target), stale);
}

void select_pins(const Snapshot& shown, const Snapshot& live, Node& node,
                 const std::vector<Text>& keys) {
    require(!keys.empty() && keys.size() <= max_ports, L"请选择 1 到 256 个端口。");
    std::unordered_set<View> seen;
    std::vector<Pin> pins;
    pins.reserve(keys.size());
    for (const auto& key : keys) {
        const auto& p = checked(shown, live, key);
        require(seen.insert(key).second, L"同一属性只能公开一次。");
        const auto* prior = node.pin(key);
        require(!prior || prior->type == p.type, stale);
        pins.push_back(prior ? *prior : Pin{key, p.type});
    }
    for (const auto& pin : node.pins)
        require(!pin.source || seen.contains(pin.key), L"请先断开连线，再隐藏对应端口。");
    for (const auto& card : node.modules)
        for (const auto& member : card.inputs)
            require(seen.contains(member.key), L"请先将该输入移出模块。");
    node.pins = std::move(pins);
}

void edit_module(const Snapshot& shown, const Snapshot& live, Node& node, const Request& request) {
    auto& all = node.modules;
    auto locate = [&](Id id) {
        auto it = std::find_if(all.begin(), all.end(), [id](const Module& m){ return m.id == id; });
        require(it != all.end(), stale);
        return it;
    };
    auto card = request.card;
    if (request.action == Action::remove_module) {
        all.erase(locate(card.id));
        return;
    }
    if (request.action == Action::move_module) {
        auto from = locate(card.id), to = locate(request.source);
        if (from < to) std::rotate(from, from + 1, to + 1);
        else if (to < from) std::rotate(to, from, from + 1);
        return;
    }
    const bool paste = request.action == Action::apply_module;
    require(paste == request.origin.has_value(), stale);
    if (paste) {
        require(!card.id && node.match == request.origin->match &&
                request.origin->ports.size() == card.inputs.size(), L"请选择相同类型的目标效果。");
    }
    card.name = module_label(card.name);
    require(!card.inputs.empty() && card.inputs.size() <= max_ports, L"请选择 1 到 256 个输入。");
    auto current = card.id ? locate(card.id) : all.end();
    std::unordered_set<View> seen;
    for (std::size_t i = 0; i < card.inputs.size(); ++i) {
        auto& member = card.inputs[i];
        require(seen.insert(member.key).second, L"同一输入只能选择一次。");
        if (!member.alias.empty()) member.alias = module_label(member.alias);
        const auto* owner = node.owner(member.key);
        require(!owner || owner->id == card.id, L"输入已属于其他模块，请先移出该输入。");
        const auto& p = checked(shown, live, member.key);
        require(p.enabled || owner, L"无法添加当前未启用的属性。");
        if (paste) {
            const auto& source = request.origin->ports[i];
            require(source.key == p.key && source.type == p.type &&
                    source.connectable == p.connectable && source.choices == p.choices &&
                    (p.type.kind != Kind::menu || !p.choices.empty()),
                    L"目标参数的类型、单位或菜单选项不一致，未套用模块。");
        }
        if (const auto* pin = node.pin(member.key)) require(pin->type == p.type, stale);
        else {
            require(node.pins.size() < max_ports, L"当前效果最多支持 256 个输入。");
            node.pins.push_back({member.key, p.type});
        }
    }
    if (current != all.end()) *current = std::move(card);
    else {
        require(node.module_serial != std::numeric_limits<Id>::max(), L"模块编号已用尽。");
        card.id = ++node.module_serial;
        all.push_back(std::move(card));
    }
}

void check_source(Host& host, const Snapshot& live, const Source& s, const Type& type) {
    require(s.type == type && live.usable(s), source_changed);
    require(host.get(live.controller(s), s.index()) == Formula{},
            L"源控制器已有表达式，无法保证没有循环。");
}

Source allocate(Host& host, const Snapshot& live, const Property& p) {
    require(live.storage != 0, stale);
    for (int i = slots::first; i < slots::limit; ++i) {
        if (!slots::accepts(i, p.type.kind) || live.store.source(slots::id(i))) continue;
        if (host.vacant(live.storage, i)) return {slots::id(i), live.next_label(p.label), p.type};
    }
    throw Error{L"没有空闲的" + Text(p.type.label()) + L"控制，请复用同类型的偏移。"};
}

void rename(Snapshot& live, const Request& request) {
    auto& all = live.store.sources;
    auto it = std::find_if(all.begin(), all.end(),
                           [&](const Source& src) { return src.id == request.source; });
    require(it != all.end() && it->slot() && live.usable(*it), source_changed);
    require(slots::valid_label(request.key), L"请输入不含首尾空格的短名称，最多 31 个 UTF-8 字节。");
    require(std::none_of(all.begin(), all.end(), [&](const Source& src) {
        return src.slot() && src.id != it->id && src.name == request.key;
    }), L"控制名称已被使用，请换一个。");
    it->name = request.key;
}

struct Write {
    int index{};
    Formula before, after;
};

Pin& target_pin(Node& node, View key) {
    auto it = std::find_if(node.pins.begin(), node.pins.end(),
                           [&](const Pin& p) { return p.key == key; });
    require(it != node.pins.end(), stale);
    return *it;
}

std::optional<Write> set_mode(Host& host, const Snapshot& shown, Snapshot& live,
                              Node& node, const Request& request) {
    auto& pin = target_pin(node, request.key);
    const auto& p = checked(shown, live, pin.key);
    require(pin.source == request.source && live.can_switch(pin),
            L"连线已失效或停用，无法切换。请重新读取。");
    const auto& src = *live.store.source(pin.source);
    check_source(host, live, src, p.type);
    if (pin.mode == request.mode) return {};
    pin.mode = request.mode;
    return Write{p.index, {p.expression, true}, {expression(src, pin.mode), true}};
}

std::optional<Write> change_pin(Host& host, Edit& edit, const Snapshot& shown,
                                Snapshot& live, Node& node, const Request& request) {
    auto& pin = target_pin(node, request.key);
    const auto& p = checked(shown, live, pin.key);
    require(p.type == pin.type, stale);
    const Formula before{p.expression, p.expression_on};
    if (request.action == Action::forget) {
        require(pin.source && (!p.expression_on || !live.owns(pin)),
                L"此属性仍在使用生成的表达式，请选择断开。");
        pin.source = 0;
        pin.mode = Mode::offset;
        return {};
    }
    if (request.action == Action::disconnect) {
        require(pin.source && p.expression_on && live.owns(pin),
                L"表达式已被修改或停用，无法自动断开。");
        pin.source = 0;
        pin.mode = Mode::offset;
        return Write{p.index, before, {}};
    }
    require(!pin.source && p.enabled && p.connectable && !p.type.control().empty(),
            L"该端口暂时只能在 AE 效果控件中编辑。");
    if (request.action == Action::adopt) {
        const auto imported = live.imported(p, request.mode);
        require(imported && imported->id == request.source, stale);
        check_source(host, live, *imported, p.type);
        const auto* known = live.store.source(imported->id);
        require(!live.store.node(imported->id) && (!known || *known == *imported), source_changed);
        if (!known) live.store.sources.push_back(*imported);
        pin.source = imported->id;
        pin.mode = request.mode;
        return {};
    }
    require(request.action == Action::connect, stale);
    require(before == Formula{}, occupied);
    Source src;
    if (request.source) {
        const auto* known = live.store.source(request.source);
        require(known != nullptr, source_changed);
        check_source(host, live, *known, p.type);
        src = *known;
    } else if (live.store.dedicated) {
        src = allocate(host, live, p);
        live.store.sources.push_back(src);
    } else {
        require(live.effects.size() < max_effects, L"图层效果数量达到上限。");
        src = {0, live.next_name(p.label), p.type};
        src.id = edit.create(p.type.control(), src.name);
        live.store.sources.push_back(src);
    }
    pin.source = src.id;
    pin.mode = request.mode;
    return Write{p.index, before, {expression(src, pin.mode), true}};
}
} // namespace

Request copy_module(const Snapshot& s, Id id) {
    const auto* n = s.node();
    const auto* card = n ? n->module(id) : nullptr;
    require(card && s.issue.empty() && s.effect(s.target)->available, stale);
    Request request{Action::apply_module, {}, 0, {}};
    request.card = *card;
    request.card.id = 0;
    auto& origin = request.origin.emplace();
    origin.match = n->match;
    for (const auto& member : card->inputs) {
        const auto* p = s.property(member.key);
        const auto* pin = n->pin(member.key);
        require(p && pin && p->enabled && pin->type == p->type, L"模块中有不可用的参数。");
        require(p->type.kind != Kind::menu || !p->choices.empty(), L"无法核对菜单选项，未复制此模块。");
        origin.ports.push_back({p->key, p->type, p->connectable, p->choices});
    }
    return request;
}

Snapshot execute(Host& host, const Snapshot& shown, const Request& request) {
    if (request.action == Action::read) return host.read(0, 0);
    require(shown.layer != 0, stale);
    if (request.action == Action::choose) {
        const auto* old = shown.effect(request.source);
        auto selected = host.read(shown.layer, request.source);
        const auto* e = selected.effect(selected.target);
        require(old && e && selected.layer == shown.layer && selected.target == old->id &&
                e->match == old->match && e->name == old->name, stale);
        return selected;
    }
    auto live = host.read(shown.layer, shown.target);
    check_target(shown, live);
    if (request.action == Action::reveal) {
        if (request.source) {
            const auto* s = live.store.source(request.source);
            require(s && live.usable(*s), source_changed);
            host.reveal(live.controller(*s), s->index());
        } else {
            host.reveal(live.target, checked(shown, live, request.key).index);
        }
        return live;
    }
    require(!live.locked, L"请先解锁图层。");
    auto& nodes = live.store.nodes;
    const bool save_card = request.action == Action::save_module || request.action == Action::apply_module;
    const bool module_edit = save_card || request.action == Action::remove_module ||
                             request.action == Action::move_module;
    auto it = std::find_if(nodes.begin(), nodes.end(),
                           [&](const Node& n) { return n.id == live.target; });
    if (it == nodes.end()) {
        require(request.action == Action::save || (save_card && !request.card.id), stale);
        const auto* e = live.effect(live.target);
        nodes.push_back({live.target, e->match, e->name, {}});
        it = nodes.end() - 1;
    }
    std::optional<Write> target;
    const bool metadata = module_edit || request.action == Action::save || request.action == Action::rename;
    Text raw;
    if (metadata) {
        if (module_edit) edit_module(shown, live, *it, request);
        else if (request.action == Action::save) select_pins(shown, live, *it, request.inputs);
        else rename(live, request);
        raw = encode(live.store);
        if (raw == live.raw) return live;
    } else if (request.action == Action::set_mode) {
        target = set_mode(host, shown, live, *it, request);
        if (!target) return live;
    }
    Edit edit(host);
    try {
        if (!target && !metadata)
            target = change_pin(host, edit, shown, live, *it, request);
        if (!metadata) raw = encode(live.store);
        if (!live.storage) {
            require(live.effects.size() < max_effects &&
                    std::none_of(live.effects.begin(), live.effects.end(),
                                 [&](const Effect& e) { return e.name == live.store.storage_label(); }),
                    L"端口控制器重名或图层效果数量达到上限。");
            live.storage = edit.create(live.store.storage_match(), live.store.storage_label());
        }
        edit.write(live.storage, slots::record, {live.raw, false}, {raw, false});
        if (target) edit.write(live.target, target->index, target->before, target->after);
        auto saved = host.read(live.layer, live.target);
        require(saved.issue.empty() && saved.storage == live.storage && saved.raw == raw &&
                saved.layer == live.layer && saved.target == live.target &&
                saved.store == live.store && saved.node(), L"AE 回读端口失败。");
        if (request.action == Action::connect || request.action == Action::adopt ||
            request.action == Action::set_mode) {
            const auto* pin = saved.node()->pin(request.key);
            const auto* src = pin ? saved.store.source(pin->source) : nullptr;
            require(src && pin->mode == request.mode && saved.usable(*src) && saved.owns(*pin) &&
                    saved.property(pin->key)->expression_on, source_changed);
        }
        edit.commit();
        return saved;
    } catch (...) {
        if (edit.active() && !edit.rollback())
            throw Error{L"回滚未完成，请使用 AE 撤销并重新读取。"};
        throw;
    }
}
} // namespace bae
