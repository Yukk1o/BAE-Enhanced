use bae_graph_core::{Compiled, FIELD_CURVE, FIELD_SCHOOL, Preview, program};
use serde_json::{Value, json};

#[test]
fn curve_is_opt_in_and_preserves_existing_controls() {
    let old = Compiled::new(FIELD_SCHOOL).unwrap();
    let new = Compiled::new(FIELD_CURVE).unwrap();
    assert_eq!(new.controls.len(), 18);
    assert!(new.plan.timed);
    assert!(!old.body.unwrap().contains("curve_arc"));
    for a in old.controls {
        assert!(
            new.controls
                .iter()
                .any(|b| a.node == b.node && a.input.key == b.input.key && a.id == b.id)
        );
    }
    let mut invalid: Value = serde_json::from_slice(FIELD_CURVE).unwrap();
    invalid["format_version"] = json!(9);
    assert!(program(invalid.to_string().as_bytes()).is_none());
}

#[test]
fn curve_ports_have_independent_defaults_and_reject_field_sources() {
    for port in ["height", "delay_frames"] {
        let mut graph: Value = serde_json::from_slice(FIELD_CURVE).unwrap();
        let wires = graph["connections"].as_array_mut().unwrap();
        let idx = wires
            .iter()
            .position(|wire| wire["to"] == json!({"node":"path","port":port}))
            .unwrap();
        wires[idx]["from"] = json!({"node":"noise","port":"field"});
        assert!(program(graph.to_string().as_bytes()).is_none());
        graph["connections"].as_array_mut().unwrap().remove(idx);
        assert!(Compiled::new(graph.to_string().as_bytes()).is_some());
    }
}

#[test]
fn both_paths_share_pixel_frequency_and_ellipse_normalizes_after_translation() {
    let selector = "const CURVE_PIXEL_FREQUENCY = true;";
    let curve = Compiled::new(FIELD_CURVE).unwrap().body.unwrap();
    assert!(curve.contains(selector));
    assert!(curve.contains("(uv*size)*(scale/max(1.0,size.y))"));
    for graph in [FIELD_CURVE, FIELD_SCHOOL] {
        for node in ["rotate", "opacity"] {
            let preview = Preview::for_layer(graph, Some((node, "instances"))).unwrap();
            assert!(preview.shader.contains(selector));
        }
    }
    let ellipse = Compiled::new(FIELD_SCHOOL).unwrap().body.unwrap();
    assert!(ellipse.contains(selector));
    assert!(ellipse.contains("(0.5*full_size+delta*route.radius_scale)/full_size"));
}

#[test]
fn each_instance_preview_uses_the_curve_geometry() {
    for node in ["path", "scale", "tint", "rotate", "opacity"] {
        let branch = Preview::for_layer(FIELD_CURVE, Some((node, "instances"))).unwrap();
        assert!(branch.timed);
        assert!(branch.shader.contains("var item = curve_item(route,id)"));
        assert!(!branch.shader.contains("var item = path_item(route,id)"));
    }
}
