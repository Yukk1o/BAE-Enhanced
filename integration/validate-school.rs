//! Standalone preflight. Link the same Naga and graph core as the desktop build.
use bae_graph_core::{Compiled, FIELD_SCHOOL, preview};
use naga::valid::{Capabilities, ValidationFlags, Validator};
use std::{fs, path::Path};

fn check(out: &Path, name: &str, code: &str) {
    fs::write(out.join(format!("{name}.wgsl")), code).unwrap();
    let module = naga::front::wgsl::parse_str(code)
        .unwrap_or_else(|err| panic!("{}", err.emit_to_string(code)));
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .unwrap();
    println!("Validated {name} ({} bytes)", code.len());
}

fn main() {
    let mut args = std::env::args_os().skip(1);
    let desktop = std::path::PathBuf::from(args.next().unwrap());
    let out = std::path::PathBuf::from(args.next().unwrap());
    fs::create_dir(&out).unwrap();
    for target in [
        None,
        Some(("field", "field")),
        Some(("noise", "field")),
        Some(("pulse", "field")),
        Some(("path", "instances")),
        Some(("scale", "instances")),
        Some(("tint", "instances")),
        Some(("rotate", "instances")),
        Some(("opacity", "instances")),
    ] {
        let graph = preview(FIELD_SCHOOL, target).unwrap();
        check(&out, target.map_or("monitor", |p| p.0), &graph.shader);
    }
    let effects = desktop.join("crates/bae-effects/src");
    let mut code = String::new();
    for path in [
        "shaders/channel_math.wgsl",
        "shaders/stored.wgsl",
        "shaders/image_grid.wgsl",
        "effects/sampled.wgsl",
        "categories/generate/image_graph.wgsl",
    ] {
        code.push_str(&fs::read_to_string(effects.join(path)).unwrap());
        code.push('\n');
    }
    code.push_str(&Compiled::new(FIELD_SCHOOL).unwrap().body.unwrap());
    check(&out, "effect", &code.replace("WORKING_FORMAT", "rgba16float"));
}
