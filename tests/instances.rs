use bae_graph_core::*;
use serde_json::{Value, json};

fn template() -> Value {
    serde_json::from_slice(INSTANCE_FIELD).unwrap()
}

#[test]
fn instance_ports_are_typed_and_versioned() {
    use Type::*;
    let (inputs, outputs) = Operation::AsField {}.ports().unwrap();
    assert_eq!(inputs, [("weight", Float)]);
    assert_eq!(outputs, [("field", Field)]);
    for op in [Operation::InstanceScale {}, Operation::InstanceTint {}] {
        let (inputs, outputs) = op.ports().unwrap();
        assert_eq!(inputs[..2], [("instances", Instances), ("field", Field)]);
        assert_eq!(outputs, [("instances", Instances)]);
    }
    let mut doc = template();
    doc["format_version"] = json!(6);
    assert!(program(doc.to_string().as_bytes()).is_none());
    for (port, node, source) in [
        ("field", "remap", "smooth"),
        ("field", "grid", "instances"),
        ("instances", "field", "field"),
    ] {
        let mut doc = template();
        let edge = doc["connections"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|e| e["to"] == json!({"node":"scale","port":port}))
            .unwrap();
        edge["from"] = json!({"node":node,"port":source});
        assert!(program(doc.to_string().as_bytes()).is_none());
    }
}

#[test]
fn optional_field_wires_and_required_geometry_are_distinct() {
    for node in ["scale", "tint"] {
        for port in ["field", "instances"] {
            let mut doc = template();
            doc["connections"]
                .as_array_mut()
                .unwrap()
                .retain(|edge| edge["to"] != json!({"node":node,"port":port}));
            let compiled = Compiled::new(doc.to_string().as_bytes());
            assert_eq!(compiled.is_some(), port == "field");
        }
    }
}

#[test]
fn instance_previews_and_export_limits() {
    for (node, port) in [
        ("field", "field"),
        ("grid", "instances"),
        ("scale", "instances"),
        ("tint", "instances"),
    ] {
        let shader = preview(INSTANCE_FIELD, Some((node, port))).unwrap().shader;
        assert_eq!(shader.contains("fn object_grid("), node != "field");
    }
    let result = preview(INSTANCE_FIELD, None).unwrap();
    assert_eq!(result.controls.len(), 10);
    assert_eq!(
        result
            .shader
            .matches("let samples = object_sample(")
            .count(),
        1
    );
    assert!(
        plugin::export(INSTANCE_FIELD, &Default::default())
            .err()
            .unwrap()
            .contains("Field and Instances")
    );
    for data in [CAMERA_GRID, CAMERA_TARGET] {
        let body = Compiled::new(data).unwrap().body.unwrap();
        assert_eq!(body.matches("let camera_right =").count(), 1);
        assert!(!body.contains("fn object_grid("));
    }
}
