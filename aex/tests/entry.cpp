// Load the actual DLL. Only the callbacks needed to open an empty panel are
// provided. Calling a project API from paint or an idle tick is a failure.
#include "ae.hpp"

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
AEGP_LayerSuite9 layers{};
AEGP_EffectSuite5 effects{};
AEGP_DynamicStreamSuite4 groups{};
AEGP_StreamSuite6 streams{};
AEGP_CompSuite12 comps{};
AEGP_MemorySuite1 memory{};
AEGP_CollectionSuite2 collections{};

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
    MAP(kAEGPLayerSuite, kAEGPLayerSuiteVersion9, layers)
    MAP(kAEGPEffectSuite, kAEGPEffectSuiteVersion5, effects)
    MAP(kAEGPDynamicStreamSuite, kAEGPDynamicStreamSuiteVersion4, groups)
    MAP(kAEGPStreamSuite, kAEGPStreamSuiteVersion6, streams)
    MAP(kAEGPCompSuite, kAEGPCompSuiteVersion12, comps)
    MAP(kAEGPMemorySuite, kAEGPMemorySuiteVersion1, memory)
    MAP(kAEGPCollectionSuite, kAEGPCollectionSuiteVersion2, collections)
#undef MAP
    return 1;
}

SPErr SPAPI release(const char*, int32) { ++released; return 0; }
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
    AEGP_GlobalRefcon state{};
    install();
    reject = true;
    CHECK(entry(&basic, 1, 0, 42, &state) != 0);
    CHECK(!state && acquired == released && acquired > 0);
    reject = false;
    CHECK(!entry(&basic, 1, 0, 42, &state) && state);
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
    CHECK(FreeLibrary(dll));
    std::puts("PASS: x64 PiPL, DLL callbacks, 3 panel lifetimes, 30000 idle ticks, 0 idle project reads");
}
