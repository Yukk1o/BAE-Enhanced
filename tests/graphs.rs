use bae_graph_core::*;
use serde_json::{Value, json};

#[test]
fn all_templates_have_resolved_inputs_in_dependency_order() {
    for data in [
        EXAMPLE,
        INVERT,
        SOLID,
        UV_GRADIENT,
        RIPPLES,
        TIME_MIX,
        UV_MAPPING,
        WAVE,
    ] {
        let program = program(data).unwrap();
        assert!(matches!(
            program.steps.last().unwrap().operation,
            Operation::ColorOutput {}
        ));
        for (index, step) in program.steps.iter().enumerate() {
            assert!(step.args.iter().all(|&(source, _)| source < index));
        }
        let shader = Compiled::new(data).unwrap();
        assert_eq!(shader.plan, program.plan);
        assert_eq!(shader.body.is_some(), shader.plan.general);
    }
}

#[test]
fn fast_paths_and_sampling_requirements() {
    assert!(Compiled::new(EXAMPLE).unwrap().body.is_none());
    let invert = Compiled::new(INVERT).unwrap();
    assert!(invert.plan.invert && !invert.plan.resamples && invert.body.is_none());
    assert!(compile(TIME_MIX).unwrap().timed);
    assert!(!compile(TIME_MIX).unwrap().resamples);
    assert!(compile(UV_MAPPING).unwrap().resamples);
    let wave = Compiled::new(WAVE).unwrap();
    assert!(wave.plan.timed && wave.plan.resamples);
    assert!(wave.body.unwrap().contains("graph_input("));
}

#[test]
fn editing_constants_does_not_change_the_shader() {
    let mut doc: Value = serde_json::from_slice(TIME_MIX).unwrap();
    let before = Compiled::new(TIME_MIX).unwrap();
    doc["nodes"][1]["operation"]["value"] = json!(2.5);
    doc["nodes"][1]["display_name"] = json!("untrusted shader text");
    let after = Compiled::new(doc.to_string().as_bytes()).unwrap();
    assert_eq!(before.body, after.body);
    assert_ne!(before.constants, after.constants);
}

#[test]
fn validate_before_codegen() {
    for (ptr, value) in [
        ("/format", json!("msgraph")),
        ("/format_version", json!(99)),
        ("/connections/0/to/port", json!("missing")),
        ("/nodes/1/input_defaults/a/type", json!("float")),
    ] {
        let mut doc: Value = serde_json::from_slice(EXAMPLE).unwrap();
        *doc.pointer_mut(ptr).unwrap() = value;
        assert!(Compiled::new(doc.to_string().as_bytes()).is_none(), "{ptr}");
    }
    let mut doc: Value = serde_json::from_slice(TIME_MIX).unwrap();
    let duplicate = doc["connections"][0].clone();
    doc["connections"].as_array_mut().unwrap().push(duplicate);
    assert!(program(doc.to_string().as_bytes()).is_none());
    assert!(compile(&vec![b' '; 256 * 1024 + 1]).is_none());
}
