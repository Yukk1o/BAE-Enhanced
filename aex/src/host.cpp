#include "record.hpp"
#include <AE_EffectCBSuites.h>

#include <algorithm>
#include <cmath>
#include <cstring>
#include <cwchar>
#include <unordered_set>
#include <utility>

namespace bae::ae {
namespace {

static_assert(sizeof(wchar_t) == sizeof(A_UTF16Char));
const A_UTF16Char* utf16(const Text& s) {
    return reinterpret_cast<const A_UTF16Char*>(s.c_str());
}

Text utf8(const char* s) {
    if (!s || !*s) return {};
    const auto n = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s, -1, nullptr, 0);
    if (n <= 0) return {};
    Text out(n, L'\0');
    MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, s, -1, out.data(), n);
    out.pop_back();
    return out;
}

// Handle disposal must remain paired even when a later suite call fails.
template<class T> struct Handle {
    using Disposer = A_Err (SPAPI *)(T);
    Disposer dispose;
    T h{};
    explicit Handle(Disposer d) : dispose(d) {}
    Handle(const Handle&) = delete;
    Handle& operator=(const Handle&) = delete;
    Handle(Handle&& rhs) noexcept : dispose(rhs.dispose), h(std::exchange(rhs.h, nullptr)) {}
    ~Handle() { if (h) dispose(h); }
    operator T() const noexcept { return h; }
};
using Stream = Handle<AEGP_StreamRefH>;
using EffectRef = Handle<AEGP_EffectRefH>;
using Collection = Handle<AEGP_Collection2H>;

struct StringHandle : Handle<AEGP_MemHandle> {
    Services& ae;
    explicit StringHandle(Services& s) : Handle(s.memory->AEGP_FreeMemHandle), ae(s) {}
    Text read() {
        if (!h) return {};
        AEGP_MemSize bytes{};
        check(ae.memory->AEGP_GetMemHandleSize(h, &bytes), L"读取文字长度失败");
        if (!bytes) return {};
        require(bytes <= 2 * 1024 * 1024, L"宿主文字超出读取范围，操作已取消。");
        void* data{};
        check(ae.memory->AEGP_LockMemHandle(h, &data), L"读取文字失败");
        struct Unlock {
            Services& ae;
            AEGP_MemHandle h;
            ~Unlock() { ae.memory->AEGP_UnlockMemHandle(h); }
        } guard{ae, h};
        require(data, L"宿主返回了空文字地址。");
        const auto* w = static_cast<const wchar_t*>(data);
        const auto count = bytes / sizeof(wchar_t);
        return {w, std::find(w, w + count, L'\0')};
    }
};

Kind classify(PF_ParamType p, AEGP_StreamType t) {
    switch (t) {
    case AEGP_StreamType_OneD:
        switch (p) {
        case PF_Param_FLOAT_SLIDER:
        case PF_Param_FIX_SLIDER: return Kind::scalar;
        case PF_Param_SLIDER: return Kind::integer;
        case PF_Param_ANGLE: return Kind::angle;
        case PF_Param_CHECKBOX: return Kind::toggle;
        case PF_Param_POPUP: return Kind::menu;
        default: break;
        }
        break;
    case AEGP_StreamType_TwoD:
    case AEGP_StreamType_TwoD_SPATIAL:
        if (p == PF_Param_POINT) return Kind::point;
        break;
    case AEGP_StreamType_ThreeD:
    case AEGP_StreamType_ThreeD_SPATIAL:
        if (p == PF_Param_POINT_3D) return Kind::point3;
        break;
    case AEGP_StreamType_COLOR:
        if (p == PF_Param_COLOR) return Kind::color;
        break;
    case AEGP_StreamType_LAYER_ID:
        if (p == PF_Param_LAYER) return Kind::layer;
        break;
    default: break;
    }
    return {};
}

Text number(double x) {
    wchar_t text[40]{};
    if (!std::isfinite(x)) return L"—";
    std::swprintf(text, std::size(text), L"%.5g", x);
    return text;
}
unsigned byte(double x) {
    return std::isfinite(x) ? static_cast<unsigned>(std::clamp(x, 0., 1.) * 255. + .5) : 0;
}

// Copy the description while the effect reference is live. Dynamic and
// custom menus may not expose a complete list through the old suite.
Text menu_choices(const PF_PopupDef& menu) {
    const auto* names = menu.u.PF_DEF_NAMESPTR;
    if (!names || menu.num_choices <= 0 || strnlen_s(names, 16384) == 16384) return {};
    auto choices = utf8(names);
    if (choices.empty() || std::count(choices.begin(), choices.end(), L'|') + 1 != menu.num_choices)
        return {};
    return choices;
}

Text menu_value(View choices, double value) {
    if (value >= 1 && value <= 32767 && std::floor(value) == value && !choices.empty()) {
        for (int i = 1; i < value; ++i) {
            auto next = choices.find(L'|');
            if (next == View::npos) return number(value);
            choices.remove_prefix(next + 1);
        }
        const auto name = choices.substr(0, choices.find(L'|'));
        if (!name.empty()) return Text(name);
    }
    return number(value);
}

void show(Property& p, const AEGP_StreamVal2& v) {
    switch (p.type.kind) {
    case Kind::color:
        p.rgb = RGB(byte(v.color.redF), byte(v.color.greenF), byte(v.color.blueF));
        break;
    case Kind::point:
        p.value = number(v.two_d.x) + L", " + number(v.two_d.y);
        break;
    case Kind::point3:
        p.value = number(v.three_d.x) + L", " + number(v.three_d.y) + L", " + number(v.three_d.z);
        break;
    case Kind::toggle: p.value = v.one_d == 0 ? L"关" : L"开"; break;
    case Kind::menu: p.value = menu_value(p.choices, v.one_d); break;
    case Kind::layer: p.value = v.layer_id ? L"#" + std::to_wstring(v.layer_id) : L"无"; break;
    default:
        p.value = number(v.one_d);
        if (p.type.unit == L"degrees") p.value += L"°";
        else if (p.type.unit == L"percent") p.value += L"%";
        else if (p.type.unit == L"pixels") p.value += L" px";
        else if (!p.type.unit.empty()) p.value += L" " + p.type.unit;
        break;
    }
}

class Session final : public Host {
    Services& ae;
    AEGP_LayerH layer{};
    AEGP_CompH comp{};
    std::vector<Effect> order;
    Id unused{};

    Stream parade() const {
        Stream root(ae.streams->AEGP_DisposeStream), result(ae.streams->AEGP_DisposeStream);
        check(ae.groups->AEGP_GetNewStreamRefForLayer(ae.id, layer, &root.h), L"读取图层失败");
        check(ae.groups->AEGP_GetNewStreamRefByMatchname(
                  ae.id, root, "ADBE Effect Parade", &result.h), L"读取效果组失败");
        return result;
    }
    Stream group(AEGP_StreamRefH parent, A_long index) const {
        Stream stream(ae.streams->AEGP_DisposeStream);
        check(ae.groups->AEGP_GetNewStreamRefByIndex(ae.id, parent, index, &stream.h),
              L"读取效果实例失败");
        return stream;
    }
    EffectRef effect(A_long index) const {
        EffectRef ref(ae.effects->AEGP_DisposeEffect);
        check(ae.effects->AEGP_GetLayerEffectByIndex(ae.id, layer, index, &ref.h),
              L"获取效果失败");
        return ref;
    }
    Stream parameter(AEGP_EffectRefH ref, int index) const {
        Stream s(ae.streams->AEGP_DisposeStream);
        check(ae.streams->AEGP_GetNewEffectStreamByIndex(ae.id, ref, index, &s.h),
              L"获取属性失败");
        return s;
    }
    std::int32_t session_id(AEGP_StreamRefH ref) const {
        std::int32_t id{};
        if (!ae.stream_ids || !ae.stream_ids->AEGP_GetUniqueStreamID) return 0;
        check(ae.stream_ids->AEGP_GetUniqueStreamID(ref, &id), L"读取实例标识失败");
        return id;
    }
    Text name(AEGP_StreamRefH stream) const {
        StringHandle value(ae);
        check(ae.streams->AEGP_GetStreamName(ae.id, stream, false, &value.h), L"读取名称失败");
        return value.read();
    }
    Text match(AEGP_StreamRefH stream) const {
        char text[AEGP_MAX_STREAM_MATCH_NAME_SIZE + 1]{};
        check(ae.groups->AEGP_GetMatchName(stream, text), L"读取属性标识失败");
        return utf8(text);
    }
    A_long locate(Id id) const {
        const auto it = std::find_if(order.begin(), order.end(),
                                     [id](const Effect& e){ return e.id == id; });
        require(it != order.end(), L"找不到对应效果。");
        const auto i = static_cast<A_long>(it - order.begin());
        const auto parent = parade();
        const auto stream = group(parent, i);
        require(session_id(stream) == it->session && match(stream) == it->match &&
                name(stream) == it->name, L"效果顺序已变化，请重新读取。");
        return i;
    }
    Formula formula(AEGP_StreamRefH stream) const {
        StringHandle expr(ae);
        A_Boolean on{};
        check(ae.streams->AEGP_GetExpressionState(ae.id, stream, &on), L"读取表达式状态失败");
        check(ae.streams->AEGP_GetExpression(ae.id, stream, &expr.h), L"读取表达式失败");
        auto text = expr.read();
        // AE can return carriage returns for its expression editor. Only
        // normalize the data record's separator, never a user's formula.
        if (text.starts_with(L"// BAE-PORTS ") && text.ends_with(L"\rvalue;"))
            text[text.size() - 7] = L'\n';
        else if (text.starts_with(L"// BAE-PORTS ") && text.ends_with(L"\r\nvalue;"))
            text.erase(text.size() - 8, 1);
        return {std::move(text), on != 0};
    }
    Stream metadata(AEGP_EffectRefH ref) const {
        A_long count{};
        check(ae.streams->AEGP_GetEffectNumParamStreams(ref, &count), corrupt_data);
        require(count >= slots::limit, L"BAE Controls 版本不匹配，请安装同一版本的两个插件。");
        auto stream = parameter(ref, slots::record);
        AEGP_StreamType type{};
        check(ae.streams->AEGP_GetStreamType(stream, &type), corrupt_data);
        require(type == AEGP_StreamType_ARB, corrupt_data);
        return stream;
    }
    Text record(AEGP_EffectRefH ref) const {
        auto stream = metadata(ref);
        Suite<PF_HandleSuite1> handles(ae.basic, kPFHandleSuite, kPFHandleSuiteVersion1);
        A_Time zero{0, 1};
        AEGP_StreamValue2 value{};
        check(ae.streams->AEGP_GetNewStreamValue(
                ae.id, stream, AEGP_LTimeMode_LayerTime, &zero, true, &value), corrupt_data);
        struct Dispose {
            Services& ae;
            AEGP_StreamValue2& value;
            ~Dispose() { ae.streams->AEGP_DisposeStreamValue(&value); }
        } cleanup{ae, value};
        return widen_record(read_record(handles.operator->(), reinterpret_cast<PF_Handle>(value.val.arbH)));
    }
    void refresh_labels(AEGP_EffectRefH ref, const Store& store) const {
        // Opening an AEP can leave default slot names until AE's first UI pass.
        // Request that pass only for our own controller on an explicit read.
        if (std::none_of(store.sources.begin(), store.sources.end(),
                         [](const Source& src) { return src.slot() != 0; })) return;
        A_Time time{};
        if (ae.layers->AEGP_GetLayerCurrentTime(layer, AEGP_LTimeMode_LayerTime, &time)) return;
        // Cosmetic only. On unsupported hosts the normal UI pass still runs.
        (void)ae.effects->AEGP_EffectCallGeneric(ae.id, ref, &time, PF_Cmd_UPDATE_PARAMS_UI, nullptr);
    }
    void store_record(AEGP_EffectRefH ref, const Text& text) const {
        const auto data = text.empty() ? Store{} : decode(text);
        require(data.dedicated, corrupt_data);
        const auto prior = record(ref);
        const auto before = prior.empty() ? Store{} : decode(prior);
        auto stream = metadata(ref);
        Suite<PF_HandleSuite1> handles(ae.basic, kPFHandleSuite, kPFHandleSuiteVersion1);
        const auto bytes = narrow_record(text);
        const auto handle = make_record(handles.operator->(), bytes);
        AEGP_StreamValue2 value{};
        value.streamH = stream;
        value.val.arbH = reinterpret_cast<A_Handle>(handle);
        const auto err = ae.streams->AEGP_SetStreamValue(ae.id, stream, &value);
        handles->host_dispose_handle(handle);
        check(err, L"BAE Controls 保存接口失败");
        // Only a user edit changes visibility. No stream walk on idle, UI
        // refresh or frame evaluation. Include changes in the same undo group.
        const auto visibility = [&](int i, bool hidden) {
            auto param = parameter(ref, i);
            AEGP_DynStreamFlags flags{};
            check(ae.groups->AEGP_GetDynamicStreamFlags(param, &flags), corrupt_data);
            if (hidden != !!(flags & AEGP_DynStreamFlag_HIDDEN)) {
                check(ae.groups->AEGP_SetDynamicStreamFlag(
                      param, AEGP_DynStreamFlag_HIDDEN, true, hidden), L"无法切换控制可见性");
            }
        };
        for (const auto& src : data.sources)
            if (src.slot() && !before.source(src.id)) visibility(src.slot(), false);
        for (const auto& src : before.sources)
            if (src.slot() && !data.source(src.id)) visibility(src.slot(), true);
    }
    bool slot_type(AEGP_EffectRefH fx, AEGP_StreamRefH param, int index) const {
        PF_ParamType def{};
        AEGP_StreamType type{};
        return slots::kind(index) != Kind{} &&
               !ae.effects->AEGP_GetEffectParamUnionByIndex(ae.id, fx, index, &def, nullptr) &&
               !ae.streams->AEGP_GetStreamType(param, &type) && classify(def, type) == slots::kind(index);
    }
    A_long selected_index() const {
        Collection list(ae.collections->AEGP_DisposeCollection);
        if (ae.comps->AEGP_GetNewCollectionFromCompSelection(ae.id, comp, &list.h)) return -1;
        A_u_long n{};
        if (ae.collections->AEGP_GetCollectionNumItems(list, &n) || n > max_params) return -1;
        A_long found = -1;
        for (A_u_long i = 0; i < n; ++i) {
            AEGP_CollectionItemV2 item{};
            if (ae.collections->AEGP_GetCollectionItemByIndex(list, i, &item)) continue;
            const AEGP_EffectCollectionItem* picked{};
            if (item.type == AEGP_CollectionItemType_EFFECT) picked = &item.u.effect;
            if (item.type == AEGP_CollectionItemType_STREAM &&
                item.u.stream.type == AEGP_StreamCollectionItemType_EFFECT)
                picked = &item.u.stream.u.effect_stream.effect;
            if (!picked || picked->layerH != layer) continue;
            if (found >= 0 && found != picked->index) return -1;
            found = picked->index;
        }
        return found;
    }
    Text layer_label(AEGP_LayerIDVal id) const {
        AEGP_LayerH ref{};
        if (!id || ae.layers->AEGP_GetLayerFromLayerID(comp, id, &ref) || !ref) return {};
        StringHandle label(ae), source(ae);
        if (ae.layers->AEGP_GetLayerName(ae.id, ref, &label.h, &source.h)) return {};
        auto text = label.read();
        return text.empty() ? source.read() : text;
    }
    void properties(Snapshot& s) const {
        const auto ref = effect(locate(s.target));
        A_long count{};
        check(ae.streams->AEGP_GetEffectNumParamStreams(ref, &count), L"读取参数数量失败");
        require(count >= 0 && count <= static_cast<A_long>(max_params), L"效果参数过多。");
        const auto* node = s.node();
        A_Time time{};
        if (node) check(ae.layers->AEGP_GetLayerCurrentTime(
                            layer, AEGP_LTimeMode_LayerTime, &time), L"读取图层时间失败");
        std::unordered_set<Id> safe_offsets;
        if (node) for (const auto& pin : node->pins) {
            if (!pin.source || s.offsets.contains(pin.source)) continue;
            const auto* src = s.store.source(pin.source);
            if (!src || !s.usable(*src)) continue;
            const auto controller = effect(locate(s.controller(*src)));
            const auto offset = parameter(controller, src->index());
            if (src->slot() && !slot_type(controller, offset, src->slot())) {
                s.issue = L"偏移类型已改变，请检查 BAE Controls 版本。";
                continue;
            }
            if (formula(offset) != Formula{}) {
                s.expression_sources.insert(pin.source);
                s.offsets.emplace(pin.source, L"表达式");
                continue;
            }
            AEGP_StreamValue2 value{};
            if (ae.streams->AEGP_GetNewStreamValue(
                    ae.id, offset, AEGP_LTimeMode_LayerTime, &time, true, &value)) continue;
            const auto sample = value.val;
            ae.streams->AEGP_DisposeStreamValue(&value);
            Property p{};
            p.type = src->type;
            show(p, sample);
            s.offsets.emplace(pin.source, std::move(p.value));
            safe_offsets.insert(pin.source);
        }
        std::vector<Text> groups;
        std::unordered_set<Text> seen, duplicate;
        for (int i = 1; i < count; ++i) {
            PF_ParamType param{};
            if (ae.effects->AEGP_GetEffectParamUnionByIndex(ae.id, ref, i, &param, nullptr)) continue;
            if (param == PF_Param_GROUP_END) {
                if (!groups.empty()) groups.pop_back();
                continue;
            }
            Stream stream(ae.streams->AEGP_DisposeStream);
            const auto err = ae.streams->AEGP_GetNewEffectStreamByIndex(ae.id, ref, i, &stream.h);
            if (param == PF_Param_GROUP_START) {
                groups.push_back(!err && stream.h ? name(stream) : Text{});
                continue;
            }
            if (err || !stream.h) continue;
            AEGP_DynStreamFlags flags{};
            AEGP_StreamType type{};
            if (ae.groups->AEGP_GetDynamicStreamFlags(stream, &flags) ||
                (flags & (AEGP_DynStreamFlag_HIDDEN | AEGP_DynStreamFlag_ELIDED)) ||
                ae.streams->AEGP_GetStreamType(stream, &type)) continue;
            Property p{};
            p.type.kind = classify(param, type);
            if (!static_cast<unsigned>(p.type.kind)) continue;
            p.key = match(stream);
            if (p.key.empty()) continue;
            if (!seen.insert(p.key).second) { duplicate.insert(p.key); continue; }
            p.index = i;
            p.label = name(stream);
            if (p.label.empty()) p.label = p.key;
            for (const auto& g : groups) {
                if (g.empty()) continue;
                if (!p.group.empty()) p.group += L" / ";
                p.group += g;
            }
            p.enabled = !(flags & AEGP_DynStreamFlag_DISABLED);
            if (p.type.kind == Kind::menu) {
                PF_ParamDefUnion desc{};
                if (!ae.effects->AEGP_GetEffectParamUnionByIndex(ae.id, ref, i, &param, &desc) &&
                    param == PF_Param_POPUP) p.choices = menu_choices(desc.pd);
            }
            A_Boolean animate{};
            char unit[AEGP_MAX_STREAM_UNITS_SIZE + 1]{};
            const bool known = !ae.streams->AEGP_GetStreamUnitsText(stream, true, unit);
            if (known) p.type.unit = utf8(unit);
            p.connectable = known && (!unit[0] || !p.type.unit.empty()) &&
                            !p.type.control().empty() &&
                            !ae.streams->AEGP_CanVaryOverTime(stream, &animate) && animate;
            if (p.connectable) {
                auto f = formula(stream);
                p.expression = std::move(f.text);
                p.expression_on = f.enabled;
            }
            if (const auto* pin = node ? node->pin(p.key) : nullptr) {
                // Only sample a post-expression value for a generated formula
                // whose sole input is an unmodified, single native control.
                const auto* src = s.store.source(pin->source);
                const bool driven = src && p.expression_on && src->type == p.type &&
                                    safe_offsets.contains(pin->source) &&
                                    p.expression == expression(*src, pin->mode);
                AEGP_StreamValue2 value{};
                if (p.expression_on && !driven) p.value = L"表达式";
                else if (!ae.streams->AEGP_GetNewStreamValue(
                        ae.id, stream, AEGP_LTimeMode_LayerTime, &time, !driven, &value)) {
                    const auto sample = value.val;
                    ae.streams->AEGP_DisposeStreamValue(&value);
                    show(p, sample);
                    if (p.type.kind == Kind::layer && sample.layer_id) {
                        auto label = layer_label(sample.layer_id);
                        p.layer_bound = !label.empty();
                        if (p.layer_bound) p.value = std::move(label);
                    }
                }
            }
            s.properties.push_back(std::move(p));
        }
        if (!duplicate.empty())
            std::erase_if(s.properties, [&](const Property& p){ return duplicate.contains(p.key); });
        s.mark_duplicates();
    }
    AEGP_InstalledEffectKey find_control(View wanted) const {
        A_long count{};
        check(ae.effects->AEGP_GetNumInstalledEffects(&count), L"读取已安装效果失败");
        AEGP_InstalledEffectKey key = AEGP_InstalledEffectKey_NONE;
        for (A_long i = 0; i < count; ++i) {
            char m[AEGP_MAX_EFFECT_MATCH_NAME_SIZE + 1]{};
            check(ae.effects->AEGP_GetNextInstalledEffect(key, &key), L"查找原生控制器失败");
            if (key == AEGP_InstalledEffectKey_NONE) break;
            if (!ae.effects->AEGP_GetEffectMatchName(key, m) && utf8(m) == wanted) return key;
        }
        if (wanted == controls_type)
            throw Error{L"未找到 BAE Controls.aex，请与面板一起安装，重启 AE 后再试。"};
        throw Error{L"未安装需要的 AE 原生控制器。"};
    }
public:
    explicit Session(Services& services) : ae(services) {}
    Snapshot read(Id expected_layer, Id target) override {
        Snapshot s;
        check(ae.layers->AEGP_GetActiveLayer(&layer), L"获取所选图层失败");
        require(layer, L"请在 AE 里只选一个图层，再点「读取」。");
        AEGP_LayerIDVal layer_id{};
        check(ae.layers->AEGP_GetLayerID(layer, &layer_id), L"读取图层标识失败");
        s.layer = static_cast<Id>(layer_id);
        require(s.layer && (!expected_layer || expected_layer == s.layer),
                L"当前图层已切换，请重新读取。");
        AEGP_LayerFlags flags{};
        check(ae.layers->AEGP_GetLayerFlags(layer, &flags), L"读取图层状态失败");
        s.locked = (flags & AEGP_LayerFlag_LOCKED) != 0;
        check(ae.layers->AEGP_GetLayerParentComp(layer, &comp), L"读取合成失败");
        StringHandle label(ae), source(ae);
        check(ae.layers->AEGP_GetLayerName(ae.id, layer, &label.h, &source.h), L"读取图层名称失败");
        s.layer_name = label.read();
        if (s.layer_name.empty()) s.layer_name = source.read();
        A_long count{};
        check(ae.effects->AEGP_GetLayerNumEffects(layer, &count), L"读取效果数量失败");
        require(count > 0, L"此图层没有效果，请先添加一个效果。");
        require(count <= static_cast<A_long>(max_effects), L"该层效果过多，无法安全枚举。");
        const auto parent = parade();
        A_long children{};
        check(ae.groups->AEGP_GetNumStreamsInGroup(parent, &children), L"读取效果组失败");
        require(count == children, L"效果组与宿主不一致，已取消操作。");
        s.effects.reserve(count);
        bool has_storage = false;
        for (A_long i = 0; i < count; ++i) {
            const auto stream = group(parent, i);
            const auto ref = effect(i);
            AEGP_EffectFlags f{};
            check(ae.effects->AEGP_GetEffectFlags(ref, &f), L"读取效果状态失败");
            Effect e{0, name(stream), match(stream), !(f & AEGP_EffectFlags_MISSING),
                     session_id(stream)};
            if (e.name == storage_name)
                require(e.match == storage_type && e.available, L"「BAE - Ports」重名或不可用。");
            if (e.name == controls_name || e.match == controls_type) {
                require(e.available && e.match == controls_type,
                        L"BAE Controls 缺失或重名，请检查安装和效果名称。");
                require(e.name == controls_name, L"请先将专用控制效果的名称恢复为 BAE Controls。");
                require(!has_storage, L"同一图层有多个 BAE 控制效果，请先检查。");
                has_storage = true;
                s.raw = record(ref);
                if (!s.raw.empty()) {
                    s.store = decode(s.raw);
                    require(s.store.dedicated, corrupt_data);
                    if (!expected_layer && !target) refresh_labels(ref, s.store);
                }
            }
            if (e.match == storage_type && e.available) {
                auto data = formula(parameter(ref, 1));
                if (e.name == storage_name) {
                    require(!has_storage && !data.enabled, L"端口记录重名或被启用，已停止写入。");
                    has_storage = true;
                    s.raw = std::move(data.text);
                    s.store = decode(s.raw);
                    require(!s.store.dedicated, corrupt_data);
                } else require(!data.text.starts_with(L"// BAE-PORTS "),
                               L"端口记录已改名，请先恢复名称 BAE - Ports。");
            }
            s.effects.push_back(std::move(e));
        }
        unused = s.assign_ids();
        order = s.effects;
        order.reserve(count + 1);
        const auto selectable = [&](Id id) {
            const auto* e = s.effect(id);
            return e && e->available && !e->match.empty() && id != s.storage && !s.store.source(id);
        };
        if (!target) {
            const auto index = selected_index();
            if (index >= 0 && index < count && selectable(order[index].id)) target = order[index].id;
            if (!target)
                for (const auto& e : s.effects)
                    if (selectable(e.id) && s.store.node(e.id)) { target = e.id; break; }
            if (!target)
                for (const auto& e : s.effects)
                    if (selectable(e.id)) { target = e.id; break; }
        }
        require(selectable(target), L"没有可读取的效果，或所选效果已移除。");
        s.target = target;
        const auto* picked = s.effect(target);
        if (!s.unique(picked->name)) s.issue = L"请先给同层重名的效果改名。";
        if (picked->name.empty()) s.issue = L"请先给该效果命名。";
        if (!s.node() && (std::any_of(s.store.nodes.begin(), s.store.nodes.end(),
                 [&](const Node& n){ return n.name == picked->name; }) ||
            std::any_of(s.store.sources.begin(), s.store.sources.end(),
                 [&](const Source& src){ return !src.slot() && src.name == picked->name; })))
            s.issue = L"效果类型或名称已改变，原有记录已保留。";
        properties(s);
        return s;
    }
    void begin() override {
        check(ae.utility->AEGP_StartUndoGroup("BAE Enhanced - Effect node"), L"新建撤销组失败");
    }
    void end() override { check(ae.utility->AEGP_EndUndoGroup(), L"结束撤销组失败"); }
    Id create(View wanted, View label) override {
        const auto key = find_control(wanted);
        const auto index = static_cast<A_long>(order.size());
        EffectRef created(ae.effects->AEGP_DisposeEffect);
        check(ae.effects->AEGP_ApplyEffect(ae.id, layer, key, &created.h), L"新建控制器失败");
        try {
            const auto parent = parade();
            const auto stream = group(parent, index);
            require(unused && match(stream) == wanted, L"新增控制器位置异常。");
            check(ae.groups->AEGP_SetStreamName(stream, utf16(Text(label))), L"设置控制器名称失败");
            require(name(stream) == label, L"AE 未能保留控制器名称。");
            if (wanted == controls_type) {
                require(record(created).empty(), L"新控制器已有数据，已取消操作。");
            } else {
                const auto param = parameter(created, 1);
                AEGP_StreamValue2 zero{};
                zero.streamH = param;
                check(ae.streams->AEGP_SetStreamValue(ae.id, param, &zero), L"控制器归零失败");
            }
            const Id id = std::exchange(unused, 0);
            order.push_back({id, Text(label), Text(wanted), true, session_id(stream)});
            return id;
        } catch (...) {
            check(ae.effects->AEGP_DeleteLayerEffect(created), L"无法移除未完成的控制器，请撤销");
            throw;
        }
    }
    void remove(Id id) override {
        const auto i = locate(id);
        check(ae.effects->AEGP_DeleteLayerEffect(effect(i)), L"移除控制器失败");
        order.erase(order.begin() + i);
    }
    bool vacant(Id id, int index) override {
        const auto i = locate(id);
        require(order[i].match == controls_type && slots::kind(index) != Kind{}, corrupt_data);
        const auto ref = effect(i);
        const auto param = parameter(ref, index);
        require(slot_type(ref, param, index), corrupt_data);
        if (formula(param) != Formula{}) return false;
        Suite<AEGP_KeyframeSuite4> keys(ae.basic, kAEGPKeyframeSuite, kAEGPKeyframeSuiteVersion4);
        A_long count{};
        check(keys->AEGP_GetStreamNumKFs(param, &count), L"检查偏移关键帧失败");
        if (count != 0) return false;
        A_Time zero{0, 1};
        AEGP_StreamValue2 value{};
        check(ae.streams->AEGP_GetNewStreamValue(
              ae.id, param, AEGP_LTimeMode_LayerTime, &zero, true, &value), L"检查偏移初值失败");
        const auto v = value.val;
        ae.streams->AEGP_DisposeStreamValue(&value);
        switch (slots::kind(index)) {
        case Kind::scalar:
        case Kind::angle: return v.one_d == 0;
        case Kind::point: return v.two_d.x == 0 && v.two_d.y == 0;
        case Kind::point3: return v.three_d.x == 0 && v.three_d.y == 0 && v.three_d.z == 0;
        default: return false;
        }
    }
    Formula get(Id id, int index) override {
        const auto i = locate(id);
        const auto ref = effect(i);
        if (order[i].match == controls_type && index == slots::record) return {record(ref), false};
        const auto param = parameter(ref, index);
        if (order[i].match == controls_type) require(slot_type(ref, param, index), corrupt_data);
        return formula(param);
    }
    void set(Id id, int index, const Formula& data) override {
        const auto i = locate(id);
        const auto ref = effect(i);
        if (order[i].match == controls_type) {
            require(index == slots::record && !data.enabled, corrupt_data);
            store_record(ref, data.text);
            return;
        }
        const auto param = parameter(ref, index);
        check(ae.streams->AEGP_SetExpression(ae.id, param, utf16(data.text)), L"设置表达式失败");
        if (!data.text.empty())
            check(ae.streams->AEGP_SetExpressionState(ae.id, param, data.enabled),
                  L"设置表达式状态失败");
    }
    void reveal(Id id, int index) override {
        const auto i = locate(id);
        constexpr View manual = L"无法自动定位，请在 AE 效果控件中选择属性。";
        AEGP_LayerIDVal layer_id{};
        A_Boolean available{};
        check(ae.layers->AEGP_GetLayerID(layer, &layer_id), manual);
        check(ae.utility->AEGP_IsScriptingAvailable(&available), manual);
        require(available && layer_id > 0 && index > 0, manual);
        // Invoked exclusively on a user's reveal command. No names, project
        // text or paths are ever interpolated. No script runs on playback.
        const std::string script =
            "(function(lid,fx,k){try{"
            "var c=app.project.activeItem;"
            "if(!(c instanceof CompItem)||c.selectedLayers.length!=1)return 0;"
            "var l=c.selectedLayers[0];if(l.id!=lid)return 0;"
            "var p=l.property('ADBE Effect Parade').property(fx).property(k);"
            "if(!p)return 0;p.selected=true;return p.selected?1:0;"
            "}catch(e){return 0;}})(" +
            std::to_string(layer_id) + "," + std::to_string(i + 1) + "," + std::to_string(index) + ")";
        StringHandle result(ae), error(ae);
        check(ae.utility->AEGP_ExecuteScript(ae.id, script.c_str(), false, &result.h, &error.h), manual);
        require(result.h, manual);
        AEGP_MemSize bytes{};
        check(ae.memory->AEGP_GetMemHandleSize(result, &bytes), manual);
        require(bytes > 0, manual);
        void* data{};
        check(ae.memory->AEGP_LockMemHandle(result, &data), manual);
        const bool selected = data && *static_cast<const char*>(data) == '1';
        ae.memory->AEGP_UnlockMemHandle(result);
        require(selected, manual);
    }
};
} // namespace

Snapshot perform(Services& ae, const Snapshot& snapshot, const Request& request) {
    Session session(ae);
    return execute(session, snapshot, request);
}
} // namespace bae::ae
