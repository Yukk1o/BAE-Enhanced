//! Print the exact plug-in profiles and generated shaders for the two desktop fixtures.
use bae_graph_core::plugin::{self, Options};
use std::{fs, path::PathBuf};
fn main() {
    let folder = PathBuf::from(std::env::args_os().nth(1).expect("output folder"));
    fs::create_dir(&folder).unwrap();
    for name in ["effect-tint", "stardust-glow"] {
        let bytes = fs::read(format!("examples/{name}.baegraph")).unwrap();
        let export = plugin::export(&bytes, &Options::default()).unwrap();
        let again = plugin::export(&bytes, &export.profile).unwrap();
        assert_eq!(export.manifest, again.manifest);
        assert_eq!(export.shader, again.shader);
        assert_eq!(export.wgsl_controls, again.wgsl_controls);
        let controls = serde_json::to_string_pretty(&export.wgsl_controls).unwrap();
        fs::write(folder.join(format!("{name}.controls.json")), controls).unwrap();
        fs::write(folder.join(format!("{name}.toml")), export.manifest).unwrap();
        fs::write(folder.join(format!("{name}.wgsl")), export.shader).unwrap();
        let profile = serde_json::to_string_pretty(&export.profile).unwrap();
        fs::write(folder.join(format!("{name}.export.json")), &profile).unwrap();
        println!("{} {profile}", export.match_name);
    }
}
