use bae_graph_core::{
    CAMERA_GRID, CAMERA_TARGET, Compiled, Operation, PRISM_DIAL, Preview, camera, compile, plugin,
    preview,
};
use serde_json::{Value, json};

fn target(edit: impl FnOnce(&mut Value)) -> Vec<u8> {
    let mut g: Value = serde_json::from_slice(CAMERA_TARGET).unwrap();
    edit(&mut g);
    serde_json::to_vec(&g).unwrap()
}

#[test]
fn live_scene_is_separate_from_time_and_static_plugin_export() {
    let graph = Compiled::new(CAMERA_TARGET).unwrap();
    assert!(graph.plan.camera && graph.plan.general);
    assert!(!graph.plan.timed && !graph.plan.resamples);
    assert_eq!(graph.controls.len(), 3);
    let monitor = Preview::for_layer(CAMERA_TARGET, None).unwrap();
    assert_eq!(monitor.plan, graph.plan);
    assert_eq!(
        &monitor.values[6..6 + graph.constants.len()],
        &graph.constants
    );
    assert_eq!(
        &monitor.values[camera::SLOT..],
        &camera::default_values(Preview::SIZE)
    );
    assert_eq!(monitor.values.len() * 16 + 32, Preview::UNIFORM_BYTES);
    assert!(monitor.shader.contains(graph.body.as_deref().unwrap()));
    assert!(
        plugin::export(CAMERA_TARGET, &Default::default())
            .err()
            .unwrap()
            .contains("camera")
    );
    let normal = preview(PRISM_DIAL, None).unwrap();
    assert!(!normal.plan.camera && !normal.shader.contains("camera_projection"));
    assert!(normal.values.len() < camera::SLOT);
}

#[test]
fn grid_template_shares_the_camera_across_ray_and_ground_previews() {
    let graph = Compiled::new(CAMERA_GRID).unwrap();
    assert!(graph.plan.camera && !graph.plan.timed);
    assert_eq!(graph.controls.len(), 5);
    for port in [("rays", "dir"), ("ground", "coord")] {
        let pass = Preview::for_layer(CAMERA_GRID, Some(port)).unwrap();
        assert!(pass.plan.camera && !pass.sampled);
        assert!(pass.shader.contains("camera_forward"));
        assert_eq!(
            &pass.values[camera::SLOT..],
            &camera::default_values(Preview::SIZE)
        );
    }
}

#[test]
fn all_camera_outputs_can_be_monitored_without_downstream_inputs() {
    let draft = target(|g| g["connections"] = json!([]));
    assert!(compile(&draft).is_none());
    for (key, _) in (Operation::Camera {}).ports().unwrap().1 {
        let pass = preview(&draft, Some(("camera", key))).unwrap();
        assert!(pass.plan.camera && !pass.sampled && !pass.timed);
        assert!(pass.controls.is_empty());
        assert!(pass.shader.contains(&format!("camera_{key}")));
    }
    for port in ["uv", "visible"] {
        assert!(
            preview(CAMERA_TARGET, Some(("project", port)))
                .unwrap()
                .plan
                .camera
        );
    }
    assert!(preview(CAMERA_TARGET, Some(("camera", "unknown"))).is_err());
}

#[test]
fn camera_requires_v6_and_strictly_typed_connections() {
    for bytes in [
        target(|g| g["format_version"] = json!(5)),
        target(|g| g["connections"][1]["from"]["port"] = json!("forward")),
        target(|g| g["connections"][2]["from"]["port"] = json!("size")),
        target(|g| {
            g["connections"].as_array_mut().unwrap().remove(1);
        }),
    ] {
        assert!(compile(&bytes).is_none());
    }
}

fn matrix_op(expr: &str, ty: &str, extra: Value) -> Operation {
    let mut port = json!({"key":"view", "type":"mat4"});
    port.as_object_mut()
        .unwrap()
        .extend(extra.as_object().unwrap().clone());
    serde_json::from_value(json!({
        "kind":"wgsl", "inputs":[port,{"key":"proj","type":"mat4"}],
        "outputs":[{"key":"clip","type":ty,"expression":expr}]
    }))
    .unwrap()
}

#[test]
fn matrix_expressions_are_checked_before_wgsl_is_emitted() {
    for (expr, ty) in [
        ("proj * view * vec4f(uv, 2.0, 1.0)", "color"),
        ("(proj * view)[3].xyz", "vec3"),
        ("vec4f(1.0) * transpose(view)", "color"),
        ("proj * view", "mat4"),
        ("mat4x4f(view[0],view[1],view[2],view[3])", "mat4"),
    ] {
        let op = matrix_op(expr, ty, json!({}));
        assert_eq!(op.minimum_version(), 6);
        op.validate_expression().unwrap();
    }
    for expr in [
        "view",
        "view.xyzw",
        "view + proj",
        "view * uv",
        "view * 2.0",
        "view[4]",
        "view[-1]",
        "view[uv.x]",
        "view[00]",
        "vec4f(proj)",
        "sin(view)",
        "transpose(uv)",
        "(-view)[0]",
    ] {
        assert!(
            matrix_op(expr, "color", json!({}))
                .validate_expression()
                .is_err(),
            "{expr}"
        );
    }
    for extra in [
        json!({"default":[1,0,0,0]}),
        json!({"expose":true}),
        json!({"id":42}),
        json!({"control":"slider"}),
    ] {
        assert!(
            matrix_op("view", "mat4", extra)
                .validate_expression()
                .is_err()
        );
    }
}

#[test]
fn explicit_matrices_can_still_compile_for_stock_bae() {
    let g = target(|g| {
        g["nodes"][0]["operation"] = json!({"kind":"wgsl","inputs":[],"outputs":[
            {"key":"resolution","type":"vec2","expression":"vec2f(960,540)"},
            {"key":"view_projection","type":"mat4","expression":"mat4x4f(vec4f(1,0,0,0),vec4f(0,1,0,0),vec4f(0,0,1,0),vec4f(0,0,0,1))"}
        ]});
    });
    assert!(!compile(&g).unwrap().camera);
    let source = plugin::export(&g, &Default::default()).unwrap();
    assert!(source.shader.contains("mat4x4f") && !source.shader.contains("camera_lens"));
}
