#include "ae.hpp"
#include "panel.hpp"

#include <memory>

namespace bae::ae {
namespace {
constexpr char name[] = "BAE Enhanced";
const A_u_char* match() { return reinterpret_cast<const A_u_char*>(name); }

struct Plugin final : ui::Wakeup {
    Services ae;
    Suite<AEGP_CommandSuite1> commands{ae.basic, kAEGPCommandSuite, kAEGPCommandSuiteVersion1};
    Suite<AEGP_RegisterSuite5> hooks{ae.basic, kAEGPRegisterSuite, kAEGPRegisterSuiteVersion5};
    Suite<AEGP_PanelSuite1> panels{ae.basic, kAEGPPanelSuite, kAEGPPanelSuiteVersion1};
    AEGP_Command menu{};
    ui::Panel panel{*this};
    bool ready{};

    Plugin(SPBasicSuite* basic, AEGP_PluginID id) : ae{basic, id} {}
    void wake() override {
        check(ae.utility->AEGP_CauseIdleRoutinesToBeCalled(), L"无法唤醒 AE 主线程");
    }
};

Plugin* instance(AEGP_GlobalRefcon ref) { return reinterpret_cast<Plugin*>(ref); }

A_Err action(AEGP_GlobalRefcon ref, AEGP_CommandRefcon, AEGP_Command command,
             AEGP_HookPriority, A_Boolean handled, A_Boolean* done) {
    auto* p = instance(ref);
    if (!p || !p->ready || handled || !done || command != p->menu) return A_Err_NONE;
    *done = true;
    return p->panels->AEGP_ToggleVisibility(match());
}
A_Err update(AEGP_GlobalRefcon ref, AEGP_UpdateMenuRefcon, AEGP_WindowType) {
    auto* p = instance(ref);
    if (!p || !p->ready) return A_Err_NONE;
    A_Boolean visible{}, front{};
    if (auto err = p->commands->AEGP_EnableCommand(p->menu)) return err;
    if (auto err = p->panels->AEGP_IsShown(match(), &visible, &front)) return err;
    return p->commands->AEGP_CheckMarkMenuCommand(p->menu, visible && front);
}
A_Err sizes(AEGP_PanelRefcon, A_LPoint* list, A_long* n) {
    if (!list || !n) return A_Err_PARAMETER;
    list[0] = {360, 320};
    list[1] = {800, 440};
    *n = 2;
    return A_Err_NONE;
}
A_Err flyout(AEGP_PanelRefcon, AEGP_FlyoutMenuItem*, A_long* n) {
    if (n) *n = 0;
    return A_Err_NONE;
}
A_Err choice(AEGP_PanelRefcon, AEGP_FlyoutMenuCmdID) { return A_Err_NONE; }
A_Err attach(AEGP_GlobalRefcon ref, AEGP_CreatePanelRefcon, AEGP_PlatformViewRef hwnd,
             AEGP_PanelH, AEGP_PanelFunctions1* f, AEGP_PanelRefcon* context) {
    auto* p = instance(ref);
    if (!p || !hwnd || !f || !context) return A_Err_PARAMETER;
    try {
        p->panel.attach(hwnd);
        *f = {sizes, flyout, choice};
        *context = reinterpret_cast<AEGP_PanelRefcon>(&p->panel);
        return A_Err_NONE;
    } catch (...) { return A_Err_GENERIC; }
}
A_Err idle(AEGP_GlobalRefcon ref, AEGP_IdleRefcon, A_long*) {
    auto* p = instance(ref);
    if (!p || !p->ready) return A_Err_NONE;
    auto request = p->panel.take();
    if (!request) return A_Err_NONE;
    const auto hwnd = p->panel.handle();
    if (!hwnd) return A_Err_NONE;
    try {
        const Snapshot shown = p->panel.shown();
        auto result = perform(p->ae, shown, *request);
        if (p->panel.handle() == hwnd) p->panel.complete(std::move(result), *request);
    } catch (const Error& e) {
        if (p->panel.handle() == hwnd) p->panel.error(e.message);
    } catch (...) {
        if (p->panel.handle() == hwnd) p->panel.error(L"读取失败，请检查当前图层和效果。");
    }
    return A_Err_NONE;
}
A_Err shutdown(AEGP_GlobalRefcon ref, AEGP_DeathRefcon) {
    std::unique_ptr<Plugin> p(instance(ref));
    if (p && p->ready) {
        p->ready = false;
        p->panels->AEGP_UnRegisterCreatePanelHook(match());
    }
    return A_Err_NONE;
}
} // namespace
} // namespace bae::ae

extern "C" __declspec(dllexport) A_Err EntryPointFunc(
    SPBasicSuite* basic, A_long, A_long, AEGP_PluginID id, AEGP_GlobalRefcon* out) {
    using namespace bae::ae;
    if (!basic || !out) return A_Err_PARAMETER;
    *out = nullptr;
    try {
        auto p = std::make_unique<Plugin>(basic, id);
        const auto& hooks = p->hooks;
        if (auto err = p->commands->AEGP_GetUniqueCommand(&p->menu)) return err;
        if (auto err = hooks->AEGP_RegisterDeathHook(id, shutdown, nullptr)) return err;
        if (auto err = hooks->AEGP_RegisterIdleHook(id, idle, nullptr)) return err;
        if (auto err = hooks->AEGP_RegisterUpdateMenuHook(id, update, nullptr)) return err;
        if (auto err = hooks->AEGP_RegisterCommandHook(
                id, AEGP_HP_BeforeAE, p->menu, action, nullptr)) return err;
        if (auto err = p->commands->AEGP_InsertMenuCommand(
                p->menu, name, AEGP_Menu_WINDOW, AEGP_MENU_INSERT_SORTED)) return err;
        *out = reinterpret_cast<AEGP_GlobalRefcon>(p.get());
        if (auto err = p->panels->AEGP_RegisterCreatePanelHook(id, match(), attach, nullptr, false)) {
            *out = nullptr;
            p->commands->AEGP_RemoveMenuCommand(p->menu);
            return err;
        }
        p->ready = true;
        p.release(); // sole owner is the AE death hook
        return A_Err_NONE;
    } catch (...) { return A_Err_GENERIC; }
}
