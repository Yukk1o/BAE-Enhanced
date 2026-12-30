#include "AEConfig.h"
#include "AE_EffectVers.h"
resource 'PiPL' (16000) {
    {
        Kind { AEEffect },
        Name { "BAE Controls" },
        Category { "BAE Enhanced" },
        CodeWin64X86 { "EffectMain" },
        AE_PiPL_Version { 2, 0 },
#ifdef BAE_AE2020
        AE_Effect_Spec_Version { 13, 18 },
#else
        AE_Effect_Spec_Version { PF_PLUG_IN_VERSION, PF_PLUG_IN_SUBVERS },
#endif
        AE_Effect_Version { 32769 },
        AE_Effect_Info_Flags { 0 },
        AE_Effect_Global_OutFlags { 0x06040000 },
#ifdef BAE_AE2020
        AE_Effect_Global_OutFlags_2 { 0 },
#else
        AE_Effect_Global_OutFlags_2 { 0x08000000 },
#endif
        AE_Effect_Match_Name { "BAE Enhanced Controls" },
        AE_Reserved_Info { 0 },
#ifndef BAE_AE2020
        AE_Effect_Support_URL { "https://github.com/Yukk1o/BAE-Enhanced" }
#endif
    }
};
