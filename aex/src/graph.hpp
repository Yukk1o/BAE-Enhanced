#pragma once

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace bae {

using Text = std::wstring;
using View = std::wstring_view;
using Id = std::uint32_t;
constexpr std::size_t max_ports = 256;
constexpr std::size_t max_effects = 1024;
constexpr std::size_t max_params = 4096;
constexpr std::size_t max_record = 30000;
inline constexpr View storage_name = L"BAE - Ports";
inline constexpr View storage_type = L"ADBE Checkbox Control";
inline constexpr View controls_name = L"BAE Controls";
inline constexpr View controls_type = L"BAE Enhanced Controls";

struct Error {
    Text message;
};
void require(bool ok, View message);

enum class Kind : unsigned {
    scalar = 1, integer, angle, point, point3, color, toggle, menu, layer
};

// The physical index is also the expression's argument. Never reorder
// existing slots. Additional controls must be appended, even for sliders.
namespace slots {
inline constexpr int record = 1;
inline constexpr int first = 2;
inline constexpr int block_size = 56;
inline constexpr int blocks = 4;
inline constexpr int limit = first + block_size * blocks;
inline constexpr Id base = 0x40000000u;
constexpr Id id(int index) { return base + static_cast<Id>(index); }
constexpr Kind kind(int index) {
    if (index < first || index >= limit) return {};
    const int offset = (index - first) % block_size;
    if (offset < 32) return Kind::scalar;
    if (offset < 40) return Kind::angle;
    if (offset < 48) return Kind::point;
    return Kind::point3;
}
constexpr bool accepts(int index, Kind type) {
    return type != Kind{} && kind(index) == (type == Kind::integer ? Kind::scalar : type);
}
// Display labels are UTF-8, bounded by PF_ParamDef::name's 32-byte buffer.
bool valid_label(View label);
} // namespace slots

struct Type {
    Kind kind{};
    Text unit;
    bool operator==(const Type&) const = default;
    View control() const;
    View label() const;
};

// The same animated source can drive one pin directly and offset another.
enum class Mode : unsigned { offset = 0, direct = 1 };

struct Pin {
    Text key;
    Type type;
    Id source{};
    Mode mode{Mode::offset};
    bool operator==(const Pin&) const = default;
};

// A card arranges existing pins. Only the owning node stores bindings.
struct Member {
    Text key;
    Text alias{};
    bool operator==(const Member&) const = default;
};

struct Module {
    Id id{};
    Text name;
    std::vector<Member> inputs;
    bool operator==(const Module&) const = default;
};
Text module_label(View label);

struct Node {
    Id id{};
    Text match;
    Text name;
    std::vector<Pin> pins;
    Id module_serial{};
    std::vector<Module> modules{};
    const Pin* pin(View key) const;
    const Module* module(Id) const;
    const Module* owner(View key) const;
    bool operator==(const Node&) const = default;
};

struct Source {
    Id id{};
    Text name;
    Type type;
    int slot() const {
        return id >= slots::id(slots::first) && id < slots::id(slots::limit)
            ? static_cast<int>(id - slots::base) : 0;
    }
    int index() const { return slot() ? slot() : 1; }
    bool operator==(const Source&) const = default;
};

struct Store {
    std::vector<Node> nodes;
    std::vector<Source> sources;
    bool dedicated{true};
    const Node* node(Id id) const;
    const Source* source(Id id) const;
    View storage_label() const { return dedicated ? controls_name : storage_name; }
    View storage_match() const { return dedicated ? controls_type : storage_type; }
    bool operator==(const Store&) const = default;
};

// Bounded ASCII in a private, non-animating data stream. Earlier layers
// used a disabled comment on a checkbox. Neither format evaluates code.
Text encode(const Store&);
Store decode(View);
Text expression(const Source&, Mode mode = Mode::offset);

struct Effect {
    Id id{};
    Text name;
    Text match;
    bool available{true};
    // Extra stale-edit check only. AE can return zero for every effect group.
    std::int32_t session{};
};

struct Property {
    Text key;
    Text label;
    Text group;
    Type type;
    int index{};
    bool connectable{};
    bool enabled{};
    bool expression_on{};
    Text expression;
    Text value;
    std::optional<std::uint32_t> rgb;
    Text choices{}; // Exact live popup definition, when available.
    bool duplicate_label{};
    bool layer_bound{};
    Text caption(View alias = {}) const;
};

struct Snapshot {
    Id layer{};
    Text layer_name;
    bool locked{};
    Id target{};
    Id storage{};
    Text raw;
    Store store;
    std::vector<Effect> effects;
    std::vector<Property> properties;
    // A sample of each referenced controller, never persisted to the project.
    std::unordered_map<Id, Text> offsets;
    std::unordered_set<Id> expression_sources;
    Text issue;

    const Effect* effect(Id) const;
    Id assign_ids();
    const Property* property(View) const;
    const Node* node() const;
    bool unique(View name) const;
    bool usable(const Source&) const;
    Id controller(const Source& src) const { return src.slot() ? storage : src.id; }
    bool owns(const Pin&) const;
    bool can_switch(const Pin&) const;
    std::optional<Source> imported(const Property&, Mode mode = Mode::offset) const;
    Text next_name(View label) const;
    Text next_label(View label) const;
    void mark_duplicates();
};

enum class Action {
    read, choose, save, connect, disconnect, forget, adopt, reveal, rename, set_mode,
    save_module, remove_module, move_module, apply_module
};

// Transient panel clipboard. No host handles, layer references, or values.
struct ModuleOrigin {
    struct Port {
        Text key;
        Type type;
        bool connectable{};
        Text choices;
    };
    Text match;
    std::vector<Port> ports;
};

struct Request {
    Action action{Action::read};
    Text key;
    Id source{};
    std::vector<Text> inputs;
    Mode mode{Mode::offset};
    Module card{};
    std::optional<ModuleOrigin> origin{};
};
Request copy_module(const Snapshot&, Id id);

struct Formula {
    Text text;
    bool enabled{};
    bool operator==(const Formula&) const = default;
};

// Called synchronously by the AE main-thread callback. The interface contains
// no AE handles, frame pointers, script arguments or per-frame callbacks.
class Host {
public:
    virtual ~Host() = default;
    virtual Snapshot read(Id layer, Id target) = 0;
    virtual void begin() = 0;
    virtual void end() = 0;
    // A throwing create must remove its own partially initialized effect.
    virtual Id create(View match, View name) = 0;
    virtual void remove(Id effect) = 0;
    virtual bool vacant(Id effect, int index) = 0;
    virtual Formula get(Id effect, int index) = 0;
    virtual void set(Id effect, int index, const Formula&) = 0;
    virtual void reveal(Id effect, int index) = 0;
};

// On failure, keep the displayed snapshot and any draft selection. A retry
// must successfully compare that snapshot against the current host again.
Snapshot execute(Host&, const Snapshot&, const Request&);

} // namespace bae
