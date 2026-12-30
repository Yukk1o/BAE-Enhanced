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
    Suite(SPBasicSuite* basic, const char* name, int rev)
        : broker(basic), key(name), version(rev) {
        const void* p{};
        require(broker && !broker->AcquireSuite(key, version, &p) && p,
                L"当前 After Effects 版本缺少所需的插件接口。");
        table = static_cast<const T*>(p);
    }
    Suite(const Suite&) = delete;
    Suite& operator=(const Suite&) = delete;
    ~Suite() { broker->ReleaseSuite(key, version); }
    const T* operator->() const noexcept { return table; }
};

// These suites belong to the plugin lifetime. Project-specific handles are
// acquired and disposed inside a single invocation of perform().
struct Services {
    SPBasicSuite* basic;
    AEGP_PluginID id;
    Suite<AEGP_LayerSuite9> layers{basic, kAEGPLayerSuite, kAEGPLayerSuiteVersion9};
    Suite<AEGP_CompSuite12> comps{basic, kAEGPCompSuite, kAEGPCompSuiteVersion12};
    Suite<AEGP_EffectSuite5> effects{basic, kAEGPEffectSuite, kAEGPEffectSuiteVersion5};
    Suite<AEGP_StreamSuite6> streams{basic, kAEGPStreamSuite, kAEGPStreamSuiteVersion6};
    Suite<AEGP_DynamicStreamSuite4> groups{
        basic, kAEGPDynamicStreamSuite, kAEGPDynamicStreamSuiteVersion4};
    Suite<AEGP_CollectionSuite2> collections{
        basic, kAEGPCollectionSuite, kAEGPCollectionSuiteVersion2};
    Suite<AEGP_UtilitySuite6> utility{basic, kAEGPUtilitySuite, kAEGPUtilitySuiteVersion6};
    Suite<AEGP_MemorySuite1> memory{basic, kAEGPMemorySuite, kAEGPMemorySuiteVersion1};
};

Snapshot perform(Services&, const Snapshot&, const Request&);

} // namespace bae::ae
