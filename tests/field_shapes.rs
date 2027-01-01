use bae_graph_core::{Compiled, FIELD_CURVE, FIELD_SHAPES, Preview, checked_program};
use serde_json::{Value, json};

fn graph() -> Value {
    serde_json::from_slice(FIELD_SHAPES).unwrap()
}

fn remove(g: &mut Value, node: &str, port: &str) {
    g["connections"]
        .as_array_mut()
        .unwrap()
        .retain(|w| w["to"]["node"] != node || w["to"]["port"] != port);
}

fn failure(g: &Value) -> String {
    checked_program(g.to_string().as_bytes()).err().unwrap()
}

#[test]
fn shape_controls_are_additive_and_old_graphs_keep_the_arrow_renderer() {
    let old = Compiled::new(FIELD_CURVE).unwrap();
    let new = Compiled::new(FIELD_SHAPES).unwrap();
    assert_eq!(new.controls.len(), old.controls.len() + 2);
    for a in old.controls {
        assert!(
            new.controls
                .iter()
                .any(|b| a.node == b.node && a.input.key == b.input.key && a.id == b.id)
        );
    }
    assert!(!old.body.unwrap().contains("shape_ink"));
    assert!(
        new.body
            .unwrap()
            .contains("shape_ink(item,pos,samples.shape")
    );
    let mut v10 = graph();
    v10["format_version"] = json!(10);
    assert!(Compiled::new(v10.to_string().as_bytes()).is_none());
}

#[test]
fn list_rejects_missing_sources_and_never_packs_holes() {
    for (node, port) in [
        ("list", "a"),
        ("list", "b"),
        ("list", "c"),
        ("list", "index"),
        ("path", "shape"),
    ] {
        let mut g = graph();
        remove(&mut g, node, port);
        assert_eq!(failure(&g), format!("MissingInput at {node}.{port}"));
        assert!(Compiled::new(g.to_string().as_bytes()).is_none());
    }
    for count in [0, 1, 4, 8, 9] {
        let mut g = graph();
        let list = g["nodes"]
            .as_array_mut()
            .unwrap()
            .iter_mut()
            .find(|n| n["id"] == "list")
            .unwrap();
        list["operation"]["count"] = json!(count);
        assert!(failure(&g).contains("list.count"));
    }
}

#[test]
fn shape_ports_reject_fields_and_keep_detached_geometry_editable() {
    let mut g = graph();
    let w = g["connections"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|w| w["to"]["port"] == "b" && w["to"]["node"] == "list")
        .unwrap();
    w["from"] = json!({"node":"field","port":"field"});
    assert!(Compiled::new(g.to_string().as_bytes()).is_none());
    let mut g = graph();
    remove(&mut g, "list", "c");
    let list = g["nodes"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|n| n["id"] == "list")
        .unwrap();
    list["operation"]["count"] = json!(2);
    remove(&mut g, "rotate", "field");
    let code = Compiled::new(g.to_string().as_bytes())
        .unwrap()
        .body
        .unwrap();
    assert!(code.contains("2u)==1u"));
}

#[test]
fn shape_previews_and_unmodified_path_are_valid_without_effectors() {
    for (id, port) in [
        ("list", "shape"),
        ("dot", "shape"),
        ("choose", "index"),
        ("path", "instances"),
    ] {
        let preview = Preview::for_layer(FIELD_SHAPES, Some((id, port))).unwrap();
        assert!(preview.shader.contains("fn shape_index"));
        if id == "path" {
            assert!(
                preview
                    .shader
                    .contains("let samples = object_sample(item.center,id)")
            );
        }
    }
}
