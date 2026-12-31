#include "record.hpp"

#include <AE_EffectCB.h>
#include <AE_EffectSuites.h>
#include <AE_PluginData.h>
#include <entry.h>
#include <cstdio>
#include <new>

namespace bae::ae {
namespace {

constexpr PF_OutFlags flags = PF_OutFlag_NOP_RENDER | PF_OutFlag_DEEP_COLOR_AWARE |
                              PF_OutFlag_SEND_UPDATE_PARAMS_UI;
#ifdef BAE_AE2020
constexpr PF_OutFlags2 flags2 = 0;
static_assert(PF_AE170_PLUG_IN_VERSION == 13 && PF_AE170_PLUG_IN_SUBVERS == 18);
#else
constexpr PF_OutFlags2 flags2 = PF_OutFlag2_SUPPORTS_THREADED_RENDERING;
static_assert(flags2 == 0x08000000);
#endif
constexpr auto version = PF_VERSION(0, 1, 0, PF_Stage_DEVELOP, 1);
static_assert(flags == 0x06040000 && version == 32769);

PF_Err setup(PF_InData* in, PF_OutData* out) {
    PF_ParamDef data{};
    data.param_type = PF_Param_ARBITRARY_DATA;
    data.uu.id = slots::record;
    data.u.arb_d.id = slots::record;
    // AEGP writes the per-instance record. AE may defer its next UI pass
    // until another command, especially with the Effect Controls tab hidden.
    data.flags = PF_ParamFlag_CANNOT_TIME_VARY | PF_ParamFlag_SUPERVISE;
    // Arbitrary data has no standard AE widget. INVISIBLE alone still lets
    // AE try to create one when the Effect Controls window changes layers.
    data.ui_flags = PF_PUI_INVISIBLE | PF_PUI_NO_ECW_UI;
    std::snprintf(data.PF_DEF_NAME, sizeof data.PF_DEF_NAME, "BAE interfaces");
    data.u.arb_d.dephault = make_record(in->utils, {});
    if (const auto err = PF_ADD_PARAM(in, -1, &data)) {
        in->utils->host_dispose_handle(data.u.arb_d.dephault);
        return err;
    }
    for (int i = slots::first; i < slots::limit; ++i) {
        PF_ParamDef p{};
        p.uu.id = i;
        p.flags = PF_ParamFlag_SKIP_REVEAL_WHEN_UNHIDDEN | PF_ParamFlag_START_COLLAPSED;
        p.ui_flags = PF_PUI_INVISIBLE;
        std::snprintf(p.PF_DEF_NAME, sizeof p.PF_DEF_NAME, "Offset %d", i - 1);
        switch (slots::kind(i)) {
        case Kind::scalar:
            p.param_type = PF_Param_FLOAT_SLIDER;
            p.u.fs_d.valid_min = -100000000.f;
            p.u.fs_d.valid_max = 100000000.f;
            p.u.fs_d.slider_min = -100.f;
            p.u.fs_d.slider_max = 100.f;
            p.u.fs_d.precision = static_cast<PF_Precision>(3);
            break;
        case Kind::angle: p.param_type = PF_Param_ANGLE; break;
        case Kind::point: p.param_type = PF_Param_POINT; break;
        case Kind::point3: p.param_type = PF_Param_POINT_3D; break;
        default: return PF_Err_INTERNAL_STRUCT_DAMAGED;
        }
        if (const auto err = PF_ADD_PARAM(in, -1, &p)) return err;
    }
    out->num_params = slots::limit;
    return PF_Err_NONE;
}

PF_Err arbitrary(PF_InData* in, PF_ArbParamsExtra& event) {
    if (event.id != slots::record) return PF_Err_BAD_CALLBACK_PARAM;
    const auto read = [&](PF_Handle h) { return read_record(in->utils, h); };
    const auto make = [&](std::string_view bytes) { return make_record(in->utils, bytes); };
    const auto put = [&](PF_Handle h, void* dst, A_u_long size) {
        const auto bytes = read(h);
        require(dst && size > bytes.size(), corrupt_data);
        std::memcpy(dst, bytes.c_str(), bytes.size() + 1);
    };
    const auto unpack = [&](const void* data, A_u_long size) {
        require(data && size && size <= max_blob, corrupt_data);
        std::string_view bytes{static_cast<const char*>(data), size};
        if (bytes.ends_with('\0')) bytes.remove_suffix(1);
        require(bytes.find('\0') == std::string_view::npos, corrupt_data);
        return bytes;
    };
    auto& u = event.u;
    switch (event.which_function) {
    case PF_Arbitrary_NEW_FUNC:
        *u.new_func_params.arbPH = make({});
        break;
    case PF_Arbitrary_DISPOSE_FUNC:
        if (u.dispose_func_params.arbH) in->utils->host_dispose_handle(u.dispose_func_params.arbH);
        break;
    case PF_Arbitrary_COPY_FUNC:
        *u.copy_func_params.dst_arbPH = make(read(u.copy_func_params.src_arbH));
        break;
    case PF_Arbitrary_FLAT_SIZE_FUNC:
        *u.flat_size_func_params.flat_data_sizePLu =
            static_cast<A_u_long>(read(u.flat_size_func_params.arbH).size() + 1);
        break;
    case PF_Arbitrary_FLATTEN_FUNC: {
        const auto& p = u.flatten_func_params;
        put(p.arbH, p.flat_dataPV, p.buf_sizeLu);
        break;
    }
    case PF_Arbitrary_UNFLATTEN_FUNC: {
        const auto& p = u.unflatten_func_params;
        *p.arbPH = make(unpack(p.flat_dataPV, p.buf_sizeLu));
        break;
    }
    case PF_Arbitrary_INTERP_FUNC: {
        const auto& p = u.interp_func_params;
        *p.interpPH = make(read(p.tF < 0.5 ? p.left_arbH : p.right_arbH));
        break;
    }
    case PF_Arbitrary_COMPARE_FUNC: {
        const auto& p = u.compare_func_params;
        *p.compareP = read(p.a_arbH) == read(p.b_arbH) ? PF_ArbCompare_EQUAL : PF_ArbCompare_NOT_EQUAL;
        break;
    }
    case PF_Arbitrary_PRINT_SIZE_FUNC:
        *u.print_size_func_params.print_sizePLu =
            static_cast<A_u_long>(read(u.print_size_func_params.arbH).size() + 1);
        break;
    case PF_Arbitrary_PRINT_FUNC: {
        const auto& p = u.print_func_params;
        put(p.arbH, p.print_bufferPC, p.print_sizeLu);
        break;
    }
    case PF_Arbitrary_SCAN_FUNC: {
        const auto& p = u.scan_func_params;
        try {
            const auto bytes = unpack(p.bufPC, p.bytes_to_scanLu);
            if (!bytes.empty() && !decode(widen_record(bytes)).dedicated)
                return PF_Err_CANNOT_PARSE_KEYFRAME_TEXT;
            *p.arbPH = make(bytes);
        } catch (const Error&) { return PF_Err_CANNOT_PARSE_KEYFRAME_TEXT; }
        break;
    }
    default: return PF_Err_BAD_CALLBACK_PARAM;
    }
    return PF_Err_NONE;
}

PF_Err update(PF_InData* in, PF_ParamDef* params[]) {
    if (!params || !params[slots::record]) return PF_Err_NONE;
    const auto bytes = read_record(in->utils, params[slots::record]->u.arb_d.value);
    if (bytes.empty()) return PF_Err_NONE;
    Store store;
    try { store = decode(widen_record(bytes)); }
    catch (const Error&) { return PF_Err_NONE; } // Preserve future versions on disk.
    if (!store.dedicated) return PF_Err_NONE;
    Suite<PF_ParamUtilsSuite3> utils(in->pica_basicP, kPFParamUtilsSuite, kPFParamUtilsSuiteVersion3);
    for (const auto& src : store.sources) {
        const auto i = src.slot();
        if (!i || !params[i]) continue;
        auto p = *params[i];
        if (!WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, src.name.c_str(), -1,
                                 p.PF_DEF_NAME, sizeof p.PF_DEF_NAME, nullptr, nullptr))
            return PF_Err_BAD_CALLBACK_PARAM;
        if (p.param_type == PF_Param_FLOAT_SLIDER) {
            const bool integral = src.type.kind == Kind::integer;
            p.u.fs_d.precision = static_cast<PF_Precision>(integral ? 0 : 3);
            p.u.fs_d.slider_min = integral ? -1000.f : -100.f;
            p.u.fs_d.slider_max = -p.u.fs_d.slider_min;
        }
        if (const auto err = utils->PF_UpdateParamUI(in->effect_ref, i, &p)) return err;
    }
    return PF_Err_NONE;
}
} // namespace
} // namespace bae::ae

#ifdef BAE_AE2020
// PF_REGISTER_EFFECT would advertise the build SDK's API instead of the PiPL baseline.
extern "C" __declspec(dllexport) A_Err PluginDataEntryFunction(
    PF_PluginDataPtr data, PF_PluginDataCB registration, SPBasicSuite*, const char*, const char*) {
    const auto text = [](const char* s) { return reinterpret_cast<const A_u_char*>(s); };
    return registration(data, text("BAE Controls"), text("BAE Enhanced Controls"), text("BAE Enhanced"),
                        text(AE_ENTRY_POINT), 'eFKT', PF_AE170_PLUG_IN_VERSION, PF_AE170_PLUG_IN_SUBVERS,
                        AE_RESERVED_INFO);
}
#else
extern "C" __declspec(dllexport) PF_Err PluginDataEntryFunction2(
    PF_PluginDataPtr data, PF_PluginDataCB2 registration, SPBasicSuite*, const char*, const char*) {
    PF_Err result{};
    PF_REGISTER_EFFECT_EXT2(data, registration, "BAE Controls", "BAE Enhanced Controls",
                            "BAE Enhanced", AE_RESERVED_INFO, "EffectMain",
                            "https://github.com/Yukk1o/BAE-Enhanced");
    return result;
}
#endif

extern "C" __declspec(dllexport) PF_Err EffectMain(
    PF_Cmd command, PF_InData* in, PF_OutData* out, PF_ParamDef* params[],
    PF_LayerDef* output, void* extra) {
    using namespace bae::ae;
    try {
        switch (command) {
        case PF_Cmd_GLOBAL_SETUP:
            out->my_version = version;
            out->out_flags = flags;
            out->out_flags2 = flags2;
            break;
        case PF_Cmd_PARAMS_SETUP: return setup(in, out);
        case PF_Cmd_ARBITRARY_CALLBACK:
            if (!extra) return PF_Err_BAD_CALLBACK_PARAM;
            return arbitrary(in, *static_cast<PF_ArbParamsExtra*>(extra));
        case PF_Cmd_USER_CHANGED_PARAM: {
            const auto* change = static_cast<const PF_UserChangedParamExtra*>(extra);
            if (!change || change->param_index != bae::slots::record) return PF_Err_NONE;
            return update(in, params);
        }
        case PF_Cmd_UPDATE_PARAMS_UI: return update(in, params);
        case PF_Cmd_RENDER:
            // NOP_RENDER normally bypasses this selector. No project access,
            // expression evaluation or graph traversal during rendering.
            if (!params || !params[0] || !output) return PF_Err_BAD_CALLBACK_PARAM;
            return in->utils->copy(in->effect_ref, &params[0]->u.ld, output, nullptr, nullptr);
        default: break;
        }
        return PF_Err_NONE;
    } catch (const std::bad_alloc&) { return PF_Err_OUT_OF_MEMORY; }
    catch (...) { return PF_Err_INTERNAL_STRUCT_DAMAGED; }
}
