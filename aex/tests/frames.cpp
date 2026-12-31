#include "ae.hpp"
#include <cstdio>
#include <memory>
using namespace bae;
using namespace bae::ae;
namespace {
AEGP_Command cmd{};
std::unique_ptr<Services> service;
Text root, logfile;
void logline(View line) {
    FILE *out{};
    if (!_wfopen_s(&out, logfile.c_str(), L"a, ccs=UTF-8")) {
        std::fwprintf(out, L"%.*ls\n", static_cast<int>(line.size()), line.data());
        std::fclose(out);
    }
}
void verify(bool ok, View message) {
    if (!ok)
        throw Error{Text(message)};
}
// A layer parameter's persistent render stage is independent of one-off frame requests.
void probeStage(SPBasicSuite *basic) {
    const void *table{};
    const auto err = basic->AcquireSuite(kAEGPStreamSuite, kAEGPStreamSuiteVersion7, &table);
    if (err || !table) {
        logline(L"StreamSuite7 unavailable, AcquireSuite=" + std::to_wstring(err));
        return;
    }
    auto *s = static_cast<const AEGP_StreamSuite7 *>(table);
    const bool complete =
        s->AEGP_GetStreamLayerParamStageValue && s->AEGP_SetStreamLayerParamStageValue &&
        s->AEGP_GetStreamLayerParamAndStageValue && s->AEGP_SetStreamLayerParamAndStageValue &&
        s->AEGP_GetStreamInputStageCycleSafeLimit;
    basic->ReleaseSuite(kAEGPStreamSuite, kAEGPStreamSuiteVersion7);
    logline(complete ? L"StreamSuite7 available" : L"StreamSuite7 incomplete");
}
// All frames belong to the temporary project created by frames.jsx.
struct Job {
    Text path;
    const AEGP_RenderSuite5 *render;
    const AEGP_WorldSuite3 *worlds;
};
std::unique_ptr<Suite<AEGP_RenderSuite5>> renderer;
std::unique_ptr<Suite<AEGP_WorldSuite3>> worlds;

A_Err ready(AEGP_AsyncRequestId, A_Boolean cancelled, A_Err error, AEGP_FrameReceiptH receipt,
            AEGP_AsyncFrameRequestRefcon data) {
    std::unique_ptr<Job> job(reinterpret_cast<Job *>(data));
    try {
        check(error, L"render");
        verify(!cancelled && receipt, L"cancelled or empty");
        AEGP_WorldH world{};
        check(job->render->AEGP_GetReceiptWorld(receipt, &world), L"receipt");
        A_long w{}, h{};
        A_u_long stride{};
        PF_Pixel8 *pixels{};
        check(job->worlds->AEGP_GetSize(world, &w, &h), L"size");
        check(job->worlds->AEGP_GetRowBytes(world, &stride), L"stride");
        check(job->worlds->AEGP_GetBaseAddr8(world, &pixels), L"8 bpc");
        verify(w == 640 && h == 360 && stride >= 640 * 4 && pixels, L"unexpected frame");
        std::vector<unsigned char> rgba;
        rgba.reserve(640 * 360 * 4);
        for (int y = 0; y < h; ++y) {
            const auto *line = reinterpret_cast<const PF_Pixel8 *>(
                reinterpret_cast<const unsigned char *>(pixels) + y * stride);
            for (int x = 0; x < w; ++x) {
                const auto p = line[x];
                rgba.insert(rgba.end(), {p.red, p.green, p.blue, p.alpha});
            }
        }
        auto err = job->render->AEGP_CheckinFrame(receipt);
        receipt = nullptr;
        check(err, L"checkin");
        FILE *f{};
        const auto tmp = job->path + L".tmp";
        verify(!_wfopen_s(&f, tmp.c_str(), L"wbx"), L"open frame");
        auto bytes = std::fwrite(rgba.data(), 1, rgba.size(), f);
        auto status = std::fclose(f);
        verify(!status && bytes == rgba.size() && MoveFileW(tmp.c_str(), job->path.c_str()),
               L"save frame");
    } catch (const Error &e) {
        logline(L"FAIL " + job->path + L" " + e.message);
    } catch (...) {
        logline(L"FAIL writing frame");
    }
    if (receipt)
        job->render->AEGP_CheckinFrame(receipt);
    return A_Err_NONE;
}

struct Effect {
    AEGP_EffectRefH h{};
    ~Effect() {
        if (h)
            service->effects->AEGP_DisposeEffect(h);
    }
};
struct Options {
    const AEGP_LayerRenderOptionsSuite2 *suite;
    AEGP_LayerRenderOptionsH h{};
    ~Options() {
        if (h)
            suite->AEGP_Dispose(h);
    }
};
void run() {
    auto &ae = *service;
    const auto snapshot = perform(ae, {}, {});
    const bool direct = snapshot.layer_name == L"BAE-QA-direct";
    const bool solo = direct || snapshot.layer_name == L"BAE-QA-solo";
    verify(snapshot.layer_name.starts_with(L"BAE-QA-") && snapshot.effects.size() == (solo ? 1u : 2u),
           L"scratch only");
    const auto task = snapshot.layer_name.substr(7);
    verify(!task.empty() && task.size() < 24 &&
               task.find_first_not_of(L"abcdefghijklmnopqrstuvwxyz0123456789") == Text::npos,
           L"test id");
    const auto &first = snapshot.effects.front().match;
    verify(solo ? first == L"tc Particular"
                : ((first == L"ADBE Fill" || first == L"tc Particular") &&
                   snapshot.effects[1].match == L"ADBE Invert"),
           L"unexpected chain");
    logline(L"START " + task + L" " + first);
    AEGP_LayerH layer{};
    check(ae.layers->AEGP_GetActiveLayer(&layer), L"active layer");
    Effect a, b;
    check(ae.effects->AEGP_GetLayerEffectByIndex(ae.id, layer, 0, &a.h), L"first effect");
    if (!solo)
        check(ae.effects->AEGP_GetLayerEffectByIndex(ae.id, layer, 1, &b.h), L"last effect");
    if (first == L"tc Particular") {
        auto p = snapshot.property(L"tc Particular-0146");
        verify(p && p->connectable && p->expression.empty() && !p->expression_on,
               L"unknown or protected rate");
        struct Stream {
            AEGP_StreamRefH h{};
            ~Stream() {
                if (h)
                    service->streams->AEGP_DisposeStream(h);
            }
        } stream;
        check(ae.streams->AEGP_GetNewEffectStreamByIndex(ae.id, a.h, p->index, &stream.h),
              L"rate stream");
        AEGP_StreamType type{};
        check(ae.streams->AEGP_GetStreamType(stream.h, &type), L"rate type");
        verify(type == AEGP_StreamType_OneD, L"rate is not a scalar");
        Suite<AEGP_KeyframeSuite4> keys(ae.basic, kAEGPKeyframeSuite, kAEGPKeyframeSuiteVersion4);
        A_long n{};
        check(keys->AEGP_GetStreamNumKFs(stream.h, &n), L"keys");
        if (task == L"high" || task == L"restore") {
            verify(!n, L"never overwrite keys");
            AEGP_StreamValue2 v{};
            v.streamH = stream.h;
            v.val.one_d = task == L"high" ? 600. : 100.;
            check(ae.streams->AEGP_SetStreamValue(ae.id, stream.h, &v), L"set rate");
        }
        AEGP_StreamValue2 value{};
        A_Time t{1, 1};
        check(ae.streams->AEGP_GetNewStreamValue(ae.id, stream.h, AEGP_LTimeMode_LayerTime, &t, true,
                                                 &value),
              L"read rate");
        const auto rate = value.val.one_d;
        check(ae.streams->AEGP_DisposeStreamValue(&value), L"dispose rate");
        logline(task + L" rate=" + std::to_wstring(rate) + L" keys=" + std::to_wstring(n) + L" index=" +
                std::to_wstring(p->index));
    }
    Suite<AEGP_LayerRenderOptionsSuite2> opt(ae.basic, kAEGPLayerRenderOptionsSuite,
                                             kAEGPLayerRenderOptionsSuiteVersion2);
    for (const Text kind : {L"source", L"after", L"before", L"last", L"all"}) {
        if (direct && kind != L"after")
            continue;
        if (solo && (kind == L"before" || kind == L"last"))
            continue;
        Options o{opt.operator->()};
        if (kind == L"all")
            check(opt->AEGP_NewFromLayer(ae.id, layer, &o.h), kind);
        else if (kind == L"source" || kind == L"before")
            check(opt->AEGP_NewFromUpstreamOfEffect(ae.id, kind == L"source" ? a.h : b.h, &o.h), kind);
        else
            check(opt->AEGP_NewFromDownstreamOfEffect(ae.id, kind == L"after" ? a.h : b.h, &o.h), kind);
        check(opt->AEGP_SetTime(o.h, direct ? A_Time{37, 24} : A_Time{1, 1}), L"time");
        check(opt->AEGP_SetWorldType(o.h, AEGP_WorldType_8), L"depth");
        auto job = std::make_unique<Job>(
            Job{root + task + L"-" + kind + L".rgba", renderer->operator->(), worlds->operator->()});
        AEGP_AsyncRequestId request{};
        auto *raw = job.release();
        auto err = raw->render->AEGP_RenderAndCheckoutLayerFrame_Async(
            o.h, ready, reinterpret_cast<AEGP_AsyncFrameRequestRefcon>(raw), &request);
        if (err) {
            delete raw;
            check(err, kind);
        }
    }
}

A_Err call(AEGP_GlobalRefcon, AEGP_CommandRefcon, AEGP_Command c, AEGP_HookPriority, A_Boolean handled,
           A_Boolean *done) {
    if (c == cmd && !handled && done) {
        *done = true;
        try {
            run();
        } catch (const Error &e) {
            logline(L"FAIL " + e.message);
        } catch (...) {
            logline(L"FAIL unknown");
        }
    }
    return 0;
}
A_Err update(AEGP_GlobalRefcon, AEGP_UpdateMenuRefcon, AEGP_WindowType) {
    try {
        Suite<AEGP_CommandSuite1> commands(service->basic, kAEGPCommandSuite, kAEGPCommandSuiteVersion1);
        return commands->AEGP_EnableCommand(cmd);
    } catch (...) {
        return A_Err_GENERIC;
    }
}
A_Err death(AEGP_GlobalRefcon, AEGP_DeathRefcon) {
    worlds.reset();
    renderer.reset();
    service.reset();
    return 0;
}
} // namespace
extern "C" __declspec(dllexport) A_Err EntryPointFunc(SPBasicSuite *p, A_long, A_long, AEGP_PluginID id,
                                                      AEGP_GlobalRefcon *out) {
    try {
        *out = nullptr;
        wchar_t dir[1024]{};
        auto n = GetEnvironmentVariableW(L"BAE_FRAME_TEST", dir, 1024);
        if (!n || n >= 1024)
            return 0;
        root = Text(dir) + L"/";
        logfile = root + L"native.txt";
        service.reset(new Services{p, id});
        probeStage(p);
        renderer =
            std::make_unique<Suite<AEGP_RenderSuite5>>(p, kAEGPRenderSuite, kAEGPRenderSuiteVersion5);
        worlds = std::make_unique<Suite<AEGP_WorldSuite3>>(p, kAEGPWorldSuite, kAEGPWorldSuiteVersion3);
        Suite<AEGP_CommandSuite1> commands(p, kAEGPCommandSuite, kAEGPCommandSuiteVersion1);
        Suite<AEGP_RegisterSuite5> hooks(p, kAEGPRegisterSuite, kAEGPRegisterSuiteVersion5);
        if (commands->AEGP_GetUniqueCommand(&cmd) || hooks->AEGP_RegisterDeathHook(id, death, nullptr) ||
            hooks->AEGP_RegisterCommandHook(id, AEGP_HP_BeforeAE, cmd, call, nullptr) ||
            hooks->AEGP_RegisterUpdateMenuHook(id, update, nullptr) ||
            commands->AEGP_InsertMenuCommand(cmd, "BAE Frame Check", AEGP_Menu_WINDOW,
                                             AEGP_MENU_INSERT_SORTED))
            return A_Err_GENERIC;
        commands->AEGP_EnableCommand(cmd);
        logline(L"Ready " + std::to_wstring(cmd));
        return 0;
    } catch (...) {
        return A_Err_GENERIC;
    }
}
