use bae_graph_core::*;
use serde_json::{Value, json};

fn graph() -> Value {
    serde_json::from_slice(FIELD_SCHOOL).unwrap()
}

#[test]
fn school_slices_are_timed_and_versioned() {
    let mut old = graph();
    old["format_version"] = json!(8);
    assert!(program(old.to_string().as_bytes()).is_none());
    for node in ["path", "scale", "tint", "rotate", "opacity"] {
        let branch = Preview::for_layer(FIELD_SCHOOL, Some((node, "instances"))).unwrap();
        assert!(branch.timed);
        assert!(branch.shader.contains("fn path_render_"));
    }
    for node in ["noise", "pulse"] {
        let branch = preview(FIELD_SCHOOL, Some((node, "field"))).unwrap();
        assert!(branch.timed);
        assert!(!branch.shader.contains("fn path_item("));
    }
    let effect = Compiled::new(FIELD_SCHOOL).unwrap();
    assert!(effect.plan.timed);
    assert_eq!(effect.controls.len(), 16);
    assert!(
        plugin::export(FIELD_SCHOOL, &Default::default())
            .err()
            .unwrap()
            .contains("Field and Instances")
    );
}

#[test]
fn individual_field_disconnection_keeps_ids_and_ordinal_inputs() {
    let original = Compiled::new(FIELD_SCHOOL).unwrap();
    for dest in ["scale", "tint", "rotate", "opacity"] {
        let mut doc = graph();
        let wires = doc["connections"].as_array_mut().unwrap();
        let i = wires
            .iter()
            .position(|w| w["to"] == json!({"node":dest,"port":"field"}))
            .unwrap();
        wires[i]["from"] = json!({"node":"path","port":"instances"});
        assert!(program(doc.to_string().as_bytes()).is_none());
        doc["connections"].as_array_mut().unwrap().remove(i);
        let edited = Compiled::new(doc.to_string().as_bytes()).unwrap();
        for p in &original.controls {
            assert!(
                edited
                    .controls
                    .iter()
                    .any(|q| q.id == p.id && q.node == p.node && q.input.key == p.input.key)
            );
        }
    }
}

#[test]
fn grid_and_path_can_share_fields_without_changing_each_others_geometry() {
    let mut doc = graph();
    let nodes = doc["nodes"].as_array_mut().unwrap();
    for (id, kind) in [
        ("grid", "instance_grid"),
        ("spin", "instance_rotate"),
        ("tiles", "instance_render"),
    ] {
        nodes.push(json!({"id":id,"version":1,"position":[0,0],"operation":{"kind":kind}}));
    }
    nodes.push(json!({"id":"blend","version":1,"position":[0,0],"operation":{"kind":"color_math","operation":"multiply"}}));
    let wires = doc["connections"].as_array_mut().unwrap();
    wires.pop();
    for (a, p, b, q) in [
        ("grid", "instances", "spin", "instances"),
        ("noise", "field", "spin", "field"),
        ("spin", "instances", "tiles", "instances"),
        ("tiles", "color", "blend", "a"),
        ("draw", "color", "blend", "b"),
        ("blend", "color", "output", "color"),
    ] {
        wires.push(json!({"from":{"node":a,"port":p},"to":{"node":b,"port":q}}));
    }
    let result = preview(doc.to_string().as_bytes(), None).unwrap();
    assert!(
        result
            .shader
            .contains("object_sample(cell.center,cell.index)")
    );
    assert!(result.shader.contains("object_sample(item.center,id)"));
}
