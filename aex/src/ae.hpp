#pragma once

#include "graph.hpp"
#include <windows.h>
#include <AEConfig.h>
#include <SPBasic.h>
#include <AE_GeneralPlug.h>
#include <AE_GeneralPlugPanels.h>

namespace bae::ae {

inline void check(A_Err result, View task) {
    if (result != A_Err_NONE)
        throw Error{Text(task) + L" · AE " + std::to_wstring(result)};
}

template<class T> class Suite {
    SPBasicSuite* broker;
    const char* key;
    int version;
    const T* table;
public:
    Suite(SPBasicSuite* basic, const char* name, int rev, bool optional = false)
        : broker(basic), key(name), version(rev) {
        const void* p{};
        const bool acquired = broker && !broker->AcquireSuite(key, version, &p) && p;
        require(acquired || optional, L"当前 After Effects 版本缺少所需的插件接口。");
        table = acquired ? static_cast<const T*>(p) : nullptr;
    }
    Suite(const Suite&) = delete;
    Suite& operator=(const Suite&) = delete;
    ~Suite() { if (table) broker->ReleaseSuite(key, version); }
    explicit operator bool() const noexcept { return table != nullptr; }
    const T* operator->() const noexcept { return table; }
};

// These suites belong to the plugin lifetime. Project-specific handles are
// acquired and disposed inside a single invocation of perform().
struct Services {
    SPBasicSuite* basic;
    AEGP_PluginID id;
    Suite<AEGP_LayerSuite8> layers{basic, kAEGPLayerSuite, kAEGPLayerSuiteVersion8};
    Suite<AEGP_CompSuite10> comps{basic, kAEGPCompSuite, kAEGPCompSuiteVersion10};
    Suite<AEGP_EffectSuite4> effects{basic, kAEGPEffectSuite, kAEGPEffectSuiteVersion4};
    Suite<AEGP_StreamSuite5> streams{basic, kAEGPStreamSuite, kAEGPStreamSuiteVersion5};
    // The optional session identity is not part of the saved project format.
    Suite<AEGP_StreamSuite6> stream_ids{basic, kAEGPStreamSuite, kAEGPStreamSuiteVersion6, true};
    Suite<AEGP_DynamicStreamSuite4> groups{
        basic, kAEGPDynamicStreamSuite, kAEGPDynamicStreamSuiteVersion4};
    Suite<AEGP_CollectionSuite2> collections{
        basic, kAEGPCollectionSuite, kAEGPCollectionSuiteVersion2};
    Suite<AEGP_UtilitySuite6> utility{basic, kAEGPUtilitySuite, kAEGPUtilitySuiteVersion6};
    Suite<AEGP_MemorySuite1> memory{basic, kAEGPMemorySuite, kAEGPMemorySuiteVersion1};
};

Snapshot perform(Services&, const Snapshot&, const Request&);

} // namespace bae::ae
