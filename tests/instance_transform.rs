use bae_graph_core::*;
use serde_json::{Value, json};

fn template() -> Value {
    serde_json::from_slice(INSTANCE_TRANSFORM).unwrap()
}

#[test]
fn transform_keeps_the_previous_controls_and_samples_once() {
    let old = preview(INSTANCE_FIELD, None).unwrap();
    let new = preview(INSTANCE_TRANSFORM, None).unwrap();
    assert_eq!(new.controls.len(), 12);
    for p in old.controls {
        assert!(
            new.controls
                .iter()
                .any(|q| { p.node == q.node && p.input.key == q.input.key && p.id == q.id })
        );
    }
    assert_eq!(
        new.shader.matches("let samples = object_sample(").count(),
        1
    );
    let line = new
        .shader
        .lines()
        .find(|s| s.starts_with("return ObjectSamples("))
        .unwrap();
    let fields: Vec<_> = line
        .split_once('(')
        .unwrap()
        .1
        .split(',')
        .step_by(2)
        .collect();
    assert_eq!(fields.len(), 4);
    assert!(fields.iter().all(|s| *s == fields[0]));
    assert!(
        plugin::export(INSTANCE_TRANSFORM, &Default::default())
            .err()
            .unwrap()
            .contains("Field and Instances")
    );
}

#[test]
fn transform_requires_v8_and_typed_geometry() {
    let mut doc = template();
    doc["format_version"] = json!(7);
    assert!(program(doc.to_string().as_bytes()).is_none());
    for node in ["rotate", "opacity"] {
        assert!(preview(INSTANCE_TRANSFORM, Some((node, "instances"))).is_ok());
        for port in ["field", "instances"] {
            let mut doc = template();
            let wires = doc["connections"].as_array_mut().unwrap();
            let i = wires
                .iter()
                .position(|w| w["to"] == json!({"node":node,"port":port}))
                .unwrap();
            wires[i]["from"] = json!({"node":"remap","port":"smooth"});
            assert!(program(doc.to_string().as_bytes()).is_none());
            doc["connections"].as_array_mut().unwrap().remove(i);
            assert_eq!(
                Compiled::new(doc.to_string().as_bytes()).is_some(),
                port == "field"
            );
        }
    }
}
