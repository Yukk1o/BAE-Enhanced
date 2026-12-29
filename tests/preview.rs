use bae_graph_core::*;
use serde_json::{Value, json};

const PULSE: &[u8] = PULSE_PORTS;

#[test]
fn layer_preview_keeps_the_branch_and_only_binds_images_when_sampled() {
    for (bytes, port) in [
        (INVERT, None),
        (INVERT, Some(("image", "image"))),
        (WAVE, None),
        (PULSE, Some(("pulse", "light"))),
        (
            include_bytes!("../examples/published-gradient.baegraph").as_slice(),
            None,
        ),
    ] {
        let sample = preview(bytes, port).unwrap();
        let layer = Preview::for_layer(bytes, port).unwrap();
        assert_eq!(layer.plan, sample.plan);
        assert_eq!(layer.values, sample.values);
        assert_eq!(layer.sampled, sample.sampled);
        assert!(!sample.shader.contains("@binding(1)"));
        assert_eq!(layer.shader.contains("@binding(1)"), layer.sampled);
        assert_eq!(layer.shader.contains("@binding(2)"), layer.sampled);
        assert_eq!(layer.shader == sample.shader, !layer.sampled);
        assert_eq!(
            layer.shader.split_once("fn evaluate(").unwrap().1,
            sample.shader.split_once("fn evaluate(").unwrap().1
        );
        assert!(serde_json::to_value(&layer).unwrap().get("plan").is_none());
        if layer.plan.gradient.is_some() {
            assert!(Control::ALL.into_iter().all(|c| layer.plan.published(c)));
        }
    }
}

#[test]
fn monitor_uses_the_desktop_body_and_uniform_slots_for_all_templates() {
    for bytes in [
        PRISM_DIAL,
        EXAMPLE,
        INVERT,
        SOLID,
        UV_GRADIENT,
        TIME_MIX,
        UV_MAPPING,
        WAVE,
        RIPPLES,
        PULSE,
    ] {
        let shader = preview(bytes, None).unwrap();
        let native = Compiled::new(bytes).unwrap();
        assert_eq!(shader.timed, native.plan.timed);
        if let Some(body) = native.body {
            assert!(shader.shader.ends_with(body.as_ref()));
            assert_eq!(shader.values[6..], native.constants);
        }
        assert!(shader.values.len() * 16 + 32 <= Preview::UNIFORM_BYTES);
    }
    assert_eq!(
        Preview::frame([240, 135], 2.),
        [0., 0., 240., 135., 0.25, 0.25, 2., 30.]
    );
    let gradient = preview(EXAMPLE, None).unwrap();
    assert_eq!(
        gradient.values[2],
        compile(EXAMPLE).unwrap().gradient.unwrap().a
    );
    assert!(!gradient.sampled);
    assert!(preview(INVERT, None).unwrap().sampled);
}

#[test]
fn disconnected_and_reordered_ports_use_stable_keys_without_changing_export() {
    let mut doc: Value = serde_json::from_slice(PULSE).unwrap();
    doc["nodes"].as_array_mut().unwrap().truncate(1);
    doc["connections"] = json!([]);
    doc["nodes"][0]["operation"]["outputs"]
        .as_array_mut()
        .unwrap()
        .reverse();
    let bytes = serde_json::to_vec(&doc).unwrap();
    assert!(preview(&bytes, None).is_err());
    assert!(preview(&bytes, Some(("pulse", "color"))).is_err());
    let amount = preview(&bytes, Some(("pulse", "amount"))).unwrap();
    assert!(
        amount
            .shader
            .contains("graph_output(vec4f(vec3f(v4_0),1.0))")
    );
    let light = preview(&bytes, Some(("pulse", "light"))).unwrap();
    assert!(light.shader.contains("graph_output(v4_1)"));
    assert!(program(&bytes).is_none());
    assert!(plugin::export(&bytes, &plugin::Options::default()).is_err());
}

#[test]
fn changing_defaults_only_changes_uniforms_and_a_bad_draft_isolated_from_other_branches() {
    let mut doc: Value = serde_json::from_slice(PULSE).unwrap();
    let original = preview(PULSE, None).unwrap();
    doc["nodes"][0]["operation"]["inputs"][0]["default"] = json!(4.);
    let edited = preview(doc.to_string().as_bytes(), None).unwrap();
    assert_eq!(original.shader, edited.shader);
    assert_ne!(original.values, edited.values);
    doc["nodes"][0]["operation"]["outputs"][0]["expression"] = json!("oops(");
    let bytes = serde_json::to_vec(&doc).unwrap();
    assert!(preview(&bytes, None).unwrap_err().contains("pulse"));
    assert!(preview(&bytes, Some(("dark", "value"))).is_ok());
    assert!(preview(&bytes, Some(("unknown", "value"))).is_err());
}

#[test]
fn intermediate_values_and_image_handles_have_typed_visualizations() {
    let image = preview(INVERT, Some(("image", "image"))).unwrap();
    assert!(image.shader.contains("graph_output(graph_input(p))"));
    let uv = preview(EXAMPLE, Some(("uv", "value"))).unwrap();
    assert!(uv.shader.contains("graph_output(vec4f(v0,0.0,1.0))"));
    let mut doc: Value = serde_json::from_slice(EXAMPLE).unwrap();
    doc["nodes"][0]["operation"] = json!({"kind":"vec3","value":[0.1,0.2,0.3]});
    let v = preview(doc.to_string().as_bytes(), Some(("uv", "value"))).unwrap();
    assert!(v.shader.contains("graph_output(vec4f(v0,1.0))"));
    assert!(preview(doc.to_string().as_bytes(), None).is_err());
}

#[test]
fn missing_inputs_cycles_and_ambiguous_ids_are_rejected() {
    let mut doc: Value = serde_json::from_slice(EXAMPLE).unwrap();
    doc["connections"] = json!([]);
    let target = Some(("gradient", "color"));
    assert!(preview(doc.to_string().as_bytes(), target).is_err());
    doc["nodes"][0]["operation"] = json!({"kind":"uv_mapping"});
    doc["connections"] =
        json!([{"from":{"node":"uv","port":"value"},"to":{"node":"uv","port":"coordinate"}}]);
    assert!(preview(doc.to_string().as_bytes(), Some(("uv", "value"))).is_err());
    doc["nodes"][0]["id"] = json!("gradient");
    assert!(preview(doc.to_string().as_bytes(), target).is_err());
}
