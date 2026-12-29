use bae_graph_core::{
    Compiled, compile,
    plugin::{Options, export},
};
use serde_json::{Value, json};
const AURORA: &[u8] = include_bytes!("../examples/aurora.baegraph");
fn graph(code: &str) -> Vec<u8> {
    let mut g: Value = serde_json::from_slice(AURORA).unwrap();
    g["nodes"][2]["operation"]["expression"] = json!(code);
    serde_json::to_vec(&g).unwrap()
}
#[test]
fn expression_uses_the_host_clock_and_color_wire() {
    let native = Compiled::new(AURORA).unwrap();
    assert!(native.plan.general && native.plan.timed);
    let plugin = export(AURORA, &Options::default()).unwrap();
    assert!(native.body.unwrap().contains("u.time"));
    assert!(plugin.shader.contains("frame.time") && plugin.shader.contains("v1.rgb"));
    assert!(plugin.manifest.contains("non-param-vary"));
    assert!(
        !compile(&graph("vec4f(1.0 - color.rgb, color.a)"))
            .unwrap()
            .timed
    );
    assert!(compile(&graph("vec4f(uv.yx, sin(-1.2e-2f), 1.0)")).is_some());
}
#[test]
fn rejects_invalid_code_and_unsupported_graph_versions() {
    for code in [
        "time",
        "uv",
        "color;",
        "vec4f(uv, 1)",
        "uv.zzzz",
        "color.xrba",
        "color + uv",
        "loop {}",
        "vec4f(0.0); } fn leak(){",
        "vec4f(textureLoad(x))",
        "vec4f(1e67)",
        "vec4f(0.0) /* */",
        "vec4f(0.0) + unknown",
    ] {
        assert!(compile(&graph(code)).is_none(), "{code}");
    }
    assert!(
        compile(&graph(&format!(
            "{}color{}",
            "(".repeat(50),
            ")".repeat(50)
        )))
        .is_none()
    );
    let mut g: Value = serde_json::from_slice(AURORA).unwrap();
    g["format_version"] = json!(3);
    assert!(compile(&serde_json::to_vec(&g).unwrap()).is_none());
}
