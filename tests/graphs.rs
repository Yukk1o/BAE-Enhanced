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
        include_bytes!("../examples/procedural-field.baegraph"),
        include_bytes!("../examples/local-fields.baegraph"),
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
fn effect_examples_preserve_host_controls_and_layer_samples() {
    // Saved host animations address a public port by ID, never by its uniform slot.
    for (graph, samples, ports) in [
        (
            include_bytes!("../examples/effect-tint.baegraph").as_slice(),
            1,
            &[
                ("filter", "gain", 1_226_908_430),
                ("filter", "tint", 1_812_696_220),
            ][..],
        ),
        (
            include_bytes!("../examples/stardust-glow.baegraph").as_slice(),
            5,
            &[("glow", "gain", 2_048_760_439)][..],
        ),
    ] {
        let program = checked_program(graph).unwrap();
        let compiled = Compiled::new(graph).unwrap();
        let preview = Preview::for_layer(graph, None).unwrap();
        assert!(preview.sampled);
        assert_eq!(compiled.plan.resamples, samples > 1);
        assert_eq!(compiled.plan, preview.plan);
        assert_eq!(
            program
                .steps
                .iter()
                .filter(|s| matches!(s.operation, Operation::SampleImage { .. }))
                .count(),
            samples
        );
        assert_eq!(program.controls.len(), ports.len());
        assert_eq!(preview.controls, program.controls);
        for (param, &port) in program.controls.iter().zip(ports) {
            assert_eq!(
                (param.node.as_str(), param.input.key.as_str(), param.id),
                port
            );
            assert_eq!(compiled.constants[param.slot], param.default);
            assert_eq!(preview.values[6 + param.slot], param.default);
        }
    }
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
