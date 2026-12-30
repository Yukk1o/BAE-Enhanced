use bae_graph_core::{
    plugin::{Options, export},
    *,
};
use serde_json::{Value, json};
use std::{fs, process::Command};
const GRADIENT: &[u8] = include_bytes!("../examples/published-gradient.baegraph");
fn profile() -> Options {
    serde_json::from_str(include_str!("../examples/time-mix.export.json")).unwrap()
}

#[test]
fn standalone_effects_follow_the_checked_plan() {
    let mut ids = std::collections::HashSet::new();
    for data in [
        EXAMPLE,
        INVERT,
        SOLID,
        UV_GRADIENT,
        TIME_MIX,
        UV_MAPPING,
        WAVE,
        RIPPLES,
        GRADIENT,
    ] {
        let src = export(data, &Options::default()).unwrap();
        let plan = compile(data).unwrap();
        assert!(src.match_name.len() <= 31);
        assert!(ids.insert(src.match_name));
        assert_eq!(src.manifest.contains("non-param-vary"), plan.timed);
        assert_eq!(
            src.manifest.contains("class = \"filter\""),
            plan.resamples || data == INVERT
        );
        assert_eq!(src.manifest.contains("whole_input = true"), plan.resamples);
        assert_eq!(src.shader.contains("bae_sample_input("), plan.resamples);
        assert_eq!(src.shader.contains("fn graph_pixel("), !plan.resamples);
        assert!(
            src.shader
                .contains("Copyright (c) 2026 Motion Studio contributors")
        );
        assert!(!src.shader.contains("u.values") && !src.shader.contains("u.layer"));
        assert!(!src.shader.contains("u.time") && !src.shader.contains("u.scale"));
    }
}

#[test]
fn published_inputs_use_stable_ids_and_pixel_points() {
    let src = export(GRADIENT, &Options::default()).unwrap();
    let mut graph: Value = serde_json::from_slice(GRADIENT).unwrap();
    graph["public_parameters"].as_array_mut().unwrap().reverse();
    let reordered = export(graph.to_string().as_bytes(), &Options::default()).unwrap();
    assert_eq!(src.manifest, reordered.manifest);
    assert_eq!(src.shader, reordered.shader);
    assert_eq!(src.manifest.matches("[[effect.param]]").count(), 5);
    assert!(
        src.shader
            .contains("params.p3/size,params.p4/size,params.p5")
    );
    assert!(src.locale_zh.contains("p1 = \"起始颜色\""));
    assert!(
        !export(EXAMPLE, &Options::default())
            .unwrap()
            .shader
            .contains("params.")
    );
}

#[test]
fn profile_binds_by_node_id_and_preserves_the_installed_effect() {
    let opts = profile();
    let src = export(TIME_MIX, &opts).unwrap();
    assert_eq!(src.match_name, "io.github.yukk1o.time-mix/pulse");
    assert_eq!(src.manifest.matches("[[effect.param]]").count(), 3);
    assert!(src.shader.contains("1.5707964f*params.p3"));
    let mut doc: Value = serde_json::from_slice(TIME_MIX).unwrap();
    doc["nodes"].as_array_mut().unwrap().reverse();
    assert_eq!(
        src.manifest,
        export(doc.to_string().as_bytes(), &opts).unwrap().manifest
    );
    assert!(
        !export(TIME_MIX, &Options::default())
            .unwrap()
            .manifest
            .contains("effect.param")
    );
}

#[test]
fn reject_invalid_controls_and_escape_metadata() {
    for case in 0..6 {
        let mut opts = profile();
        match case {
            0 => opts.controls[1].id = 1,
            1 => opts.controls[1].node = "cold".into(),
            2 => opts.controls[2].range = Some([3., 9.]),
            3 => opts.controls[1].node = "absent".into(),
            4 => opts.controls[1].node = "wave".into(),
            _ => opts.controls[0].multiplier = true,
        }
        assert!(export(TIME_MIX, &opts).is_err());
    }
    let mut opts = profile();
    opts.controls[1].name = "x\"\\y".into();
    let src = export(TIME_MIX, &opts).unwrap();
    assert!(src.locale_zh.contains(r#"p2 = "x\"\\y""#));
    assert_eq!(src.shader, export(TIME_MIX, &profile()).unwrap().shader);
    opts.effect_id = Some("x]\n[effect".into());
    assert!(export(TIME_MIX, &opts).is_err());
    for id in ["bae.reserved", "a..b", "com.test\"", "A.b", "foo"] {
        let opts = Options {
            id: Some(id.into()),
            ..Default::default()
        };
        assert!(export(TIME_MIX, &opts).is_err());
    }
    assert!(export(b"{}", &Options::default()).is_err());
}

#[test]
fn graph_identity_does_not_depend_on_titles_or_filenames() {
    let mut doc: Value = serde_json::from_slice(SOLID).unwrap();
    let mut ids = std::collections::HashSet::new();
    for id in ["x_y", "x-y", "x.y", "X_y", "x__y", "_x_"] {
        doc["id"] = json!(id);
        let src = export(doc.to_string().as_bytes(), &Options::default()).unwrap();
        assert!(ids.insert(src.match_name.clone()));
        doc["english_name"] = json!(format!("New display name {id}"));
        assert_eq!(
            src.match_name,
            export(doc.to_string().as_bytes(), &Options::default())
                .unwrap()
                .match_name
        );
    }
}

#[test]
fn cli_preserves_existing_files_and_cleans_failed_packs() {
    let root = std::env::temp_dir().join(format!("bae-graph-test-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let run = |cmd: &str, dest: &str| {
        Command::new(env!("CARGO_BIN_EXE_bae-graph"))
            .args([cmd, "assets/node-graphs/wave.baegraph", "-o"])
            .arg(root.join(dest))
            .env("BAE_EXE", root.join("missing-bae"))
            .output()
            .unwrap()
            .status
            .success()
    };
    assert!(run("source", "源文件"));
    assert!(root.join("源文件/locales/zh-CN.toml").is_file());
    assert!(!run("source", "源文件"));
    fs::write(root.join("old.baeplugin"), "keep").unwrap();
    assert!(!run("export", "old.baeplugin"));
    assert_eq!(
        fs::read_to_string(root.join("old.baeplugin")).unwrap(),
        "keep"
    );
    assert!(!run("export", "new.baeplugin"));
    assert_eq!(fs::read_dir(&root).unwrap().count(), 2);
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn aep_ids_have_exact_limits_and_preserve_short_legacy_names() {
    let mut opts = profile();
    assert_eq!(export(TIME_MIX, &opts).unwrap().match_name.len(), 31);
    opts.id.as_mut().unwrap().push('x');
    assert!(export(TIME_MIX, &opts).unwrap_err().contains("31 ASCII"));
    opts.id = Some("org.example.test".into());
    opts.controls[0].id = 9_999_999;
    assert!(
        export(TIME_MIX, &opts)
            .unwrap()
            .manifest
            .contains("id = 9999999")
    );
    opts.controls[0].id = 10_000_000;
    assert!(export(TIME_MIX, &opts).unwrap_err().contains("9999999"));
    let mut doc: Value = serde_json::from_slice(SOLID).unwrap();
    let mut labels = std::collections::HashSet::new();
    for tail in ['x', 'X', 'y'] {
        doc["id"] = json!(format!("{}{tail}", "a".repeat(127)));
        let source = export(&serde_json::to_vec(&doc).unwrap(), &Options::default()).unwrap();
        assert!(source.match_name.len() <= 31);
        assert!(labels.insert(source.match_name));
    }
}

#[test]
fn authoring_profiles_pin_both_community_effects() {
    for (graph, config, expected) in [
        (
            include_bytes!("../examples/prism-dial.baegraph").as_slice(),
            include_str!("../examples/prism-dial.export.json"),
            "io.yukk1o.prism/graph",
        ),
        (
            include_bytes!("../examples/pulse-ports.baegraph").as_slice(),
            include_str!("../examples/pulse-ports.export.json"),
            "io.yukk1o.pulse/graph",
        ),
    ] {
        let opts = serde_json::from_str(config).unwrap();
        let src = export(graph, &opts).unwrap();
        assert_eq!(src.match_name, expected);
        assert_eq!(src.profile.version.as_deref(), Some("0.2.1"));
        assert_eq!(src.wgsl_controls.len(), 4);
        for (i, control) in src.wgsl_controls.iter().enumerate() {
            assert_eq!(control["id"], 101 + i);
            assert!(control["native_id"].as_u64().unwrap() > 9_999_999);
        }
        let saved: Options =
            serde_json::from_slice(&serde_json::to_vec(&src.profile).unwrap()).unwrap();
        assert_eq!(export(graph, &saved).unwrap().manifest, src.manifest);
    }
}

#[test]
fn cli_profile_roundtrip_never_overwrites_an_existing_map() {
    let root = std::env::temp_dir().join(format!("bae-profile-test-{}", std::process::id()));
    fs::create_dir(&root).unwrap();
    let path = root.join("profile.json");
    let run = || {
        Command::new(env!("CARGO_BIN_EXE_bae-graph"))
            .args(["profile", "examples/pulse-ports.baegraph", "-o"])
            .arg(&path)
            .output()
            .unwrap()
            .status
            .success()
    };
    assert!(run());
    let bytes = fs::read(&path).unwrap();
    let opts: Options = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(opts.wgsl_ids.len(), 4);
    assert!(opts.id.is_some());
    assert!(!run());
    assert_eq!(bytes, fs::read(&path).unwrap());
    fs::remove_dir_all(&root).unwrap();
}
