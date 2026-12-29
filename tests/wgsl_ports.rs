use bae_graph_core::{
    Compiled, compile,
    plugin::{Options, Source, export},
};
use serde_json::{Value, json};

const GRAPH: &[u8] = include_bytes!("../examples/pulse-ports.baegraph");
fn graph() -> Value {
    serde_json::from_slice(GRAPH).unwrap()
}
fn plugin(g: &Value) -> Result<Source, String> {
    export(&serde_json::to_vec(g).unwrap(), &Options::default())
}
fn ids(s: &Source) -> std::collections::BTreeMap<&str, u64> {
    s.wgsl_controls
        .iter()
        .map(|v| (v["port"].as_str().unwrap(), v["id"].as_u64().unwrap()))
        .collect()
}

#[test]
fn typed_outputs_and_stable_controls() {
    let mut g = graph();
    let a = plugin(&g).unwrap();
    let native = Compiled::new(GRAPH).unwrap();
    assert!(native.plan.timed);
    assert_eq!(native.constants.len(), 5);
    assert_eq!(a.control_count, 4);
    assert_eq!(ids(&a).len(), 4);
    for ty in ["float", "point", "point3d", "color"] {
        assert!(a.manifest.contains(&format!("type = \"{ty}\"")));
    }
    for id in ids(&a).values() {
        assert!(a.shader.contains(&format!("params.p{id}")));
    }
    assert!(a.locale_zh.contains("速度"));
    assert!(a.shader.contains("bae_to_layer(params."));
    let op = &mut g["nodes"][0]["operation"];
    op["inputs"].as_array_mut().unwrap().reverse();
    op["outputs"].as_array_mut().unwrap().reverse();
    op["inputs"][0]["name"] = json!("改名");
    g["nodes"].as_array_mut().unwrap().reverse();
    let b = plugin(&g).unwrap();
    assert_eq!(ids(&a), ids(&b));
}
#[test]
fn host_controls_follow_each_compilation_not_the_display_order() {
    use bae_graph_core::{PRISM_DIAL, Preview};
    for bytes in [GRAPH, PRISM_DIAL] {
        let mut g: Value = serde_json::from_slice(bytes).unwrap();
        let expected = plugin(&g).unwrap();
        let keys = ids(&expected);
        g["nodes"][0]["operation"]["inputs"]
            .as_array_mut()
            .unwrap()
            .reverse();
        g["nodes"].as_array_mut().unwrap().reverse();
        let bytes = serde_json::to_vec(&g).unwrap();
        let native = Compiled::new(&bytes).unwrap();
        assert_eq!(native.controls.len(), 4);
        for control in &native.controls {
            assert_eq!(keys[control.input.key.as_str()], u64::from(control.id));
            assert_eq!(native.constants[control.slot], control.default);
        }
        for target in [None, Some(("pulse", "light")), Some(("pulse", "amount"))] {
            let preview = Preview::for_layer(&bytes, target).unwrap();
            assert_eq!(preview.controls.len(), 4);
            for control in &preview.controls {
                assert_eq!(keys[control.input.key.as_str()], u64::from(control.id));
                assert_eq!(preview.values[control.slot + 6], control.default);
            }
        }
        let dark = Preview::for_layer(&bytes, Some(("dark", "value"))).unwrap();
        assert!(dark.controls.is_empty());
    }
}

#[test]
fn wires_replace_defaults_and_required_inputs_need_a_source() {
    let mut g = graph();
    let saved = plugin(&g).unwrap();
    g["nodes"]
        .as_array_mut()
        .unwrap()
        .push(json!({"id":"clock","version":1,"operation":{"kind":"time"},"position":[0,0]}));
    g["connections"]
        .as_array_mut()
        .unwrap()
        .push(json!({"from":{"node":"clock","port":"value"},"to":{"node":"pulse","port":"rate"}}));
    let wired = plugin(&g).unwrap();
    assert_eq!(wired.control_count, 3);
    let wired_native = Compiled::new(&serde_json::to_vec(&g).unwrap()).unwrap();
    assert_eq!(wired_native.controls.len(), 3);
    assert!(wired_native.controls.iter().all(|c| c.input.key != "rate"));
    let mut conflict = g.clone();
    conflict["nodes"][0]["operation"]["inputs"][1]["id"] = json!(ids(&saved)["rate"]);
    assert!(compile(&serde_json::to_vec(&conflict).unwrap()).is_none());
    assert!(
        !wired
            .shader
            .contains(&format!("params.p{}", ids(&saved)["rate"]))
    );
    g["nodes"][0]["operation"]["inputs"][0] = json!({"key":"rate","type":"float"});
    assert_eq!(plugin(&g).unwrap().shader, wired.shader);
    g["nodes"].as_array_mut().unwrap().pop();
    g["connections"].as_array_mut().unwrap().pop();
    assert!(plugin(&g).is_err());
}
#[test]
fn explicit_controls_and_conflicts() {
    let mut g = graph();
    g["nodes"][0]["operation"]["inputs"][0]["id"] = json!(33);
    g["nodes"][0]["operation"]["inputs"][1]["expose"] = json!(false);
    let a = plugin(&g).unwrap();
    assert_eq!(a.control_count, 3);
    assert_eq!(ids(&a)["rate"], 33);
    assert!(!ids(&a).contains_key("center"));
    let native = Compiled::new(&serde_json::to_vec(&g).unwrap()).unwrap();
    assert_eq!(native.controls[0].id, 33);
    assert_eq!(native.controls.len(), 3);
    let opts: Options = serde_json::from_value(
        json!({"controls":[{"node":"dark","id":33,"name":"底色","english_name":"Dark"}]}),
    )
    .unwrap();
    assert!(
        export(&serde_json::to_vec(&g).unwrap(), &opts)
            .unwrap_err()
            .contains("duplicate control id")
    );
    g["nodes"][0]["operation"]["inputs"][2]["id"] = json!(33);
    assert!(plugin(&g).unwrap_err().contains("pulse.phase"));
    assert!(
        bae_graph_core::checked_program(&serde_json::to_vec(&g).unwrap())
            .unwrap_err()
            .contains("pulse.phase")
    );
}
#[test]
fn reject_invalid_port_definitions_before_lowering() {
    for (path, v) in [
        ("/format_version", json!(4)),
        ("/nodes/0/operation/inputs/0/key", json!("uv")),
        ("/nodes/0/operation/inputs/0/key", json!("center")),
        ("/nodes/0/operation/inputs/1/default", json!([1, 2, 3])),
        ("/nodes/0/operation/inputs/0/range", json!([2, 3])),
        ("/nodes/0/operation/outputs/0/type", json!("vec2")),
        ("/nodes/0/operation/outputs/1/expression", json!("light.r")),
        ("/nodes/0/operation/outputs/1/key", json!("light")),
        ("/nodes/0/operation/inputs/3/default", json!([0, 1, 2, 1])),
    ] {
        let mut g = graph();
        *g.pointer_mut(path).unwrap() = v;
        assert!(
            compile(&serde_json::to_vec(&g).unwrap()).is_none(),
            "{path}"
        );
        assert!(plugin(&g).is_err());
    }
}

#[test]
fn scalar_controls_match_the_bae_shader_abi() {
    let mut g: Value =
        serde_json::from_slice(include_bytes!("../examples/prism-dial.baegraph")).unwrap();
    let src = plugin(&g).unwrap();
    for kind in ["angle", "checkbox", "popup", "float"] {
        assert!(src.manifest.contains(&format!("type = \"{kind}\"")));
    }
    assert!(src.manifest.contains("default = false"));
    for key in ["flip", "bands"] {
        assert!(
            src.shader
                .contains(&format!("f32(params.p{})", ids(&src)[key]))
        );
    }
    for (i, v) in [(1, 2.0), (2, 0.), (2, 1.5), (2, 4.)] {
        let mut copy = g.clone();
        copy["nodes"][0]["operation"]["inputs"][i]["default"] = json!(v);
        assert!(plugin(&copy).is_err());
    }
    g["nodes"][0]["operation"]["outputs"][1]["expression"] = json!("1.0 +\n  missing");
    assert!(plugin(&g).unwrap_err().contains("'amount': 2:3:"));
}
