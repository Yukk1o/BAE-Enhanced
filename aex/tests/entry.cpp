// Load both plugins. Calling a project API from paint or idle is a failure.
#include "record.hpp"

#include <AE_EffectCB.h>
#include <AE_EffectSuites.h>
#include <AE_PluginData.h>

#include <cstdio>
#include <cstdlib>
#include <cstring>

namespace {
void verify(bool ok, int line) {
    if (!ok) {
        std::fprintf(stderr, "Entry check failed at line %d\n", line);
        std::exit(2);
    }
}
#define CHECK(test) verify((test), __LINE__)

AEGP_RegisterSuite5 hooks{};
AEGP_CommandSuite1 commands{};
AEGP_PanelSuite1 panels{};
AEGP_UtilitySuite6 utility{};
AEGP_LayerSuite8 layers{};
AEGP_EffectSuite4 effects{};
AEGP_DynamicStreamSuite4 groups{};
AEGP_StreamSuite5 streams{};
AEGP_StreamSuite6 stream_ids{};
bool modern{};
int identity_requests{};
AEGP_CompSuite10 comps{};
AEGP_MemorySuite1 memory{};
AEGP_CollectionSuite2 collections{};
PF_ParamUtilsSuite3 param_utils{};

AEGP_CommandHook command{};
AEGP_DeathHook death{};
AEGP_IdleHook idle{};
AEGP_UpdateMenuHook update{};
AEGP_CreatePanelHook create{};
int acquired{}, released{}, toggles{}, enabled{}, checked{}, wakeups{}, reads{}, detached{};
bool reject{};

SPErr SPAPI acquire(const char* key, int32 rev, const void** out) {
    if (reject && !std::strcmp(key, kAEGPStreamSuite)) return 1;
#define MAP(suite, version, value) \
    if (!std::strcmp(key, suite) && rev == version) { *out = &value; ++acquired; return 0; }
    MAP(kAEGPRegisterSuite, kAEGPRegisterSuiteVersion5, hooks)
    MAP(kAEGPCommandSuite, kAEGPCommandSuiteVersion1, commands)
    MAP(kAEGPPanelSuite, kAEGPPanelSuiteVersion1, panels)
    MAP(kAEGPUtilitySuite, kAEGPUtilitySuiteVersion6, utility)
    MAP(kAEGPLayerSuite, kAEGPLayerSuiteVersion8, layers)
    MAP(kAEGPEffectSuite, kAEGPEffectSuiteVersion4, effects)
    MAP(kAEGPDynamicStreamSuite, kAEGPDynamicStreamSuiteVersion4, groups)
    if (!std::strcmp(key, kAEGPStreamSuite) && rev == kAEGPStreamSuiteVersion6) {
        ++identity_requests;
        if (!modern) return 1;
        *out = &stream_ids;
        ++acquired;
        return 0;
    }
    MAP(kAEGPStreamSuite, kAEGPStreamSuiteVersion5, streams)
    MAP(kAEGPCompSuite, kAEGPCompSuiteVersion10, comps)
    MAP(kAEGPMemorySuite, kAEGPMemorySuiteVersion1, memory)
    MAP(kAEGPCollectionSuite, kAEGPCollectionSuiteVersion2, collections)
    MAP(kPFParamUtilsSuite, kPFParamUtilsSuiteVersion3, param_utils)
#undef MAP
    return 1;
}

SPErr SPAPI release(const char*, int32) { ++released; return 0; }

void controller_labels(SPBasicSuite& basic) {
    using namespace bae;
    using Main = PF_Err (*)(PF_Cmd, PF_InData*, PF_OutData*, PF_ParamDef*[], PF_LayerDef*, void*);
    HMODULE dll = LoadLibraryW(L".\\BAE Controls.aex");
    CHECK(dll);
    auto effect = reinterpret_cast<Main>(GetProcAddress(dll, "EffectMain"));
    CHECK(effect);
    PF_UtilCallbacks utils{};
    utils.host_new_handle = [](A_u_longlong n) {
        return reinterpret_cast<PF_Handle>(GlobalAlloc(GMEM_MOVEABLE, n));
    };
    utils.host_dispose_handle = [](PF_Handle h) { GlobalFree(reinterpret_cast<HGLOBAL>(h)); };
    utils.host_lock_handle = [](PF_Handle h) { return GlobalLock(reinterpret_cast<HGLOBAL>(h)); };
    utils.host_unlock_handle = [](PF_Handle h) { GlobalUnlock(reinterpret_cast<HGLOBAL>(h)); };
    utils.host_get_handle_size = [](PF_Handle h) { return GlobalSize(reinterpret_cast<HGLOBAL>(h)); };
    PF_InData in{};
    PF_OutData out{};
    in.pica_basicP = &basic;
    in.utils = &utils;
    CHECK(!effect(PF_Cmd_GLOBAL_SETUP, &in, &out, nullptr, nullptr, nullptr));
#ifdef BAE_AE2020
    CHECK(out.out_flags2 == 0);
    const auto pipl = FindResourceW(dll, MAKEINTRESOURCEW(16000), L"PiPL");
    CHECK(pipl);
    const auto* data = static_cast<const char*>(LockResource(LoadResource(dll, pipl)));
    CHECK(data);
    const std::string_view props(data, SizeofResource(dll, pipl));
    // Windows PiPL properties store the reversed key, ID, byte count and value.
    const auto spec = props.find("MIB8RVSe");
    CHECK(spec != props.npos && spec + 20 <= props.size());
    std::uint16_t api[2]{};
    std::memcpy(api, data + spec + 16, sizeof api);
    CHECK(api[0] == 13 && api[1] == 18 && props.find("MIB8LRUe") == props.npos);
    auto entry = reinterpret_cast<PluginDataEntryFunctionPtr>(GetProcAddress(dll, "PluginDataEntryFunction"));
    CHECK(entry && !GetProcAddress(dll, "PluginDataEntryFunction2"));
    static bool registered = false;
    PF_PluginDataCB callback = [](PF_PluginDataPtr, const A_u_char*, const A_u_char* match,
                                  const A_u_char*, const A_u_char* main, A_long kind,
                                  A_long major, A_long minor, A_long) -> A_Err {
        CHECK(!std::strcmp(reinterpret_cast<const char*>(match), "BAE Enhanced Controls"));
        CHECK(!std::strcmp(reinterpret_cast<const char*>(main), "EffectMain"));
        CHECK(kind == 'eFKT' && major == 13 && minor == 18);
        registered = true;
        return 0;
    };
    CHECK(!entry(nullptr, callback, &basic, "After Effects", "17.0") && registered);
    std::puts("PASS: AE 17.0 controller entry, API 13.18, no threaded render flag");
#else
    CHECK(out.out_flags2 == PF_OutFlag2_SUPPORTS_THREADED_RENDERING);
    CHECK(GetProcAddress(dll, "PluginDataEntryFunction2"));
#endif
    static PF_ParamDef defs[slots::limit]{};
    static int next = 1;
    in.inter.add_param = [](PF_ProgPtr, PF_ParamIndex i, PF_ParamDefPtr p) -> PF_Err {
        CHECK(i == -1 && next < slots::limit);
        CHECK(!!(p->flags & PF_ParamFlag_SUPERVISE) == (next == slots::record));
        CHECK(!!(p->ui_flags & PF_PUI_INVISIBLE));
        CHECK(!!(p->ui_flags & PF_PUI_NO_ECW_UI) == (next == slots::record));
        CHECK((p->param_type == PF_Param_ARBITRARY_DATA) == (next == slots::record));
        defs[next++] = *p;
        return PF_Err_NONE;
    };
    CHECK(!effect(PF_Cmd_PARAMS_SETUP, &in, &out, nullptr, nullptr, nullptr));
    CHECK(next == slots::limit && out.num_params == next);
    PF_ParamDef* params[slots::limit]{};
    for (int i = 1; i < next; ++i) params[i] = &defs[i];
    auto& record = defs[slots::record].u.arb_d;
    utils.host_dispose_handle(record.dephault);
    static std::string label;
    param_utils.PF_UpdateParamUI = [](PF_ProgPtr, PF_ParamIndex index, const PF_ParamDef* p) -> PF_Err {
        CHECK(index == slots::first && p != &defs[index]);
        label = p->PF_DEF_NAME;
        return PF_Err_NONE;
    };
    Store store;
    store.sources.push_back({slots::id(slots::first), L"喷射速度", {Kind::scalar, {}}});
    record.value = ae::make_record(&utils, ae::narrow_record(encode(store)));
    PF_UserChangedParamExtra extra{slots::first};
    CHECK(!effect(PF_Cmd_USER_CHANGED_PARAM, &in, &out, params, nullptr, &extra));
    CHECK(label.empty());
    extra.param_index = slots::record;
    CHECK(!effect(PF_Cmd_USER_CHANGED_PARAM, &in, &out, params, nullptr, &extra));
    CHECK(label == "喷射速度");
    utils.host_dispose_handle(record.value);
    store.sources[0].name = L"Particle speed";
    store.nodes.push_back({1, L"CC Particle Systems II", L"Sparks",
                           {{L"CC Particle Systems II-0010", store.sources[0].type,
                             store.sources[0].id, Mode::direct}}});
    record.value = ae::make_record(&utils, ae::narrow_record(encode(store)));
    CHECK(!effect(PF_Cmd_UPDATE_PARAMS_UI, &in, &out, params, nullptr, nullptr));
    CHECK(label == "Particle speed");
    CHECK(!std::strcmp(defs[slots::first].PF_DEF_NAME, "Offset 1"));
    utils.host_dispose_handle(record.value);
    CHECK(acquired == released && FreeLibrary(dll));
    std::puts("PASS: controller supervision, immediate rename and restored slot labels");
}

void install() {
    hooks.AEGP_RegisterCommandHook = [](AEGP_PluginID, AEGP_HookPriority, AEGP_Command id,
                                        AEGP_CommandHook fn, AEGP_CommandRefcon) -> A_Err {
        CHECK(id == 195);
        command = fn;
        return 0;
    };
    hooks.AEGP_RegisterUpdateMenuHook = [](AEGP_PluginID, AEGP_UpdateMenuHook fn,
                                           AEGP_UpdateMenuRefcon) -> A_Err { update = fn; return 0; };
    hooks.AEGP_RegisterDeathHook = [](AEGP_PluginID, AEGP_DeathHook fn,
                                     AEGP_DeathRefcon) -> A_Err { death = fn; return 0; };
    hooks.AEGP_RegisterIdleHook = [](AEGP_PluginID, AEGP_IdleHook fn,
                                    AEGP_IdleRefcon) -> A_Err { idle = fn; return 0; };
    commands.AEGP_GetUniqueCommand = [](AEGP_Command* id) -> A_Err { *id = 195; return 0; };
    commands.AEGP_InsertMenuCommand = [](AEGP_Command id, const A_char* label,
                                         AEGP_MenuID parent, A_long) -> A_Err {
        CHECK(id == 195 && !std::strcmp(label, "BAE Enhanced") && parent == AEGP_Menu_WINDOW);
        return 0;
    };
    commands.AEGP_EnableCommand = [](AEGP_Command) -> A_Err { ++enabled; return 0; };
    commands.AEGP_CheckMarkMenuCommand = [](AEGP_Command, A_Boolean on) -> A_Err {
        checked += on; return 0;
    };
    panels.AEGP_IsShown = [](const A_u_char*, A_Boolean* on, A_Boolean* front) -> A_Err {
        *on = *front = true; return 0;
    };
    panels.AEGP_ToggleVisibility = [](const A_u_char*) -> A_Err { ++toggles; return 0; };
    panels.AEGP_RegisterCreatePanelHook = [](AEGP_PluginID, const A_u_char*, AEGP_CreatePanelHook fn,
                                            AEGP_CreatePanelRefcon, A_Boolean) -> A_Err {
        create = fn; return 0;
    };
    panels.AEGP_UnRegisterCreatePanelHook = [](const A_u_char*) -> A_Err { ++detached; return 0; };
    utility.AEGP_CauseIdleRoutinesToBeCalled = []() -> A_Err { ++wakeups; return 0; };
    layers.AEGP_GetActiveLayer = [](AEGP_LayerH* layer) -> A_Err {
        ++reads; *layer = nullptr; return 0;
    };
}
} // namespace

int main() {
    using Entry = A_Err (*)(SPBasicSuite*, A_long, A_long, AEGP_PluginID, AEGP_GlobalRefcon*);
    HMODULE dll = LoadLibraryW(L".\\BAE Enhanced.aex");
    CHECK(dll);
    auto pipl = FindResourceW(dll, MAKEINTRESOURCEW(16000), L"PiPL");
    CHECK(pipl && SizeofResource(dll, pipl) >= 120);
    const auto* data = static_cast<const char*>(LockResource(LoadResource(dll, pipl)));
    CHECK(data);
    const std::string_view props(data, SizeofResource(dll, pipl));
    CHECK(props.find("xgEA") != props.npos && props.find("EntryPointFunc") != props.npos);
    const auto entry = reinterpret_cast<Entry>(GetProcAddress(dll, "EntryPointFunc"));
    CHECK(entry);
    SPBasicSuite basic{};
    basic.AcquireSuite = acquire;
    basic.ReleaseSuite = release;
    controller_labels(basic);
    AEGP_GlobalRefcon state{};
    install();
    reject = true;
    CHECK(entry(&basic, 1, 0, 42, &state) != 0);
    CHECK(!state && acquired == released && acquired > 0);
    reject = false;
    // AE 17 has the required legacy tables, but no stream ID suite.
    CHECK(!entry(&basic, 1, 0, 42, &state) && state);
    CHECK(identity_requests == 1);
    CHECK(command && update && death && create && idle);
    A_Boolean handled{};
    CHECK(!command(state, nullptr, 195, AEGP_HP_BeforeAE, false, &handled) && handled);
    CHECK(!command(state, nullptr, 195, AEGP_HP_BeforeAE, true, &handled) && toggles == 1);
    CHECK(!update(state, nullptr, 0) && enabled == 1 && checked == 1);
    A_long delay = 77;
    for (int i = 0; i < 3; ++i) {
        HWND hwnd = CreateWindowExW(0, L"STATIC", L"", WS_POPUP, 0, 0, 680, 440, nullptr,
                                    nullptr, GetModuleHandleW(nullptr), nullptr);
        CHECK(hwnd);
        AEGP_PanelFunctions1 table{};
        AEGP_PanelRefcon ref{};
        CHECK(!create(state, nullptr, hwnd, nullptr, &table, &ref) && ref);
        CHECK(GetDlgItem(hwnd, 1301));
        A_LPoint snap[5]{};
        A_long count{};
        CHECK(!table.GetSnapSizes(ref, snap, &count) && count == 2);
        for (int j = 0; j < 50; ++j) SendMessageW(hwnd, WM_PAINT, 0, 0);
        for (int j = 0; j < 10000; ++j) CHECK(!idle(state, nullptr, &delay));
        CHECK(reads == i && delay == 77 && wakeups == 2 * i);
        SendMessageW(hwnd, WM_KEYDOWN, VK_F5, 0);
        CHECK(wakeups == 2 * i + 1 && reads == i);
        CHECK(!idle(state, nullptr, &delay) && reads == i + 1);
        SendMessageW(hwnd, WM_KEYDOWN, VK_F5, 0);
        DestroyWindow(hwnd);
        CHECK(!idle(state, nullptr, &delay) && reads == i + 1);
        CHECK(wakeups == 2 * i + 2);
    }
    CHECK(!death(state, nullptr) && acquired == released && detached == 1);
    state = nullptr;
    modern = true;
    CHECK(!entry(&basic, 1, 0, 42, &state) && state);
    CHECK(identity_requests == 2);
    CHECK(!death(state, nullptr) && acquired == released && detached == 2);
    CHECK(FreeLibrary(dll));
    std::puts("PASS: legacy and modern suite acquisition, x64 PiPL, DLL callbacks, 3 panel lifetimes, 30000 idle ticks, 0 idle project reads");
}
