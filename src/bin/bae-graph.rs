use bae_graph_core::plugin::{Options, Source, export};
use std::{
    env, fs,
    io::{self, Read, Write},
    path::{Path, PathBuf},
    process::{Command, ExitCode},
};

const HELP: &str = "bae-graph export GRAPH.baegraph -o FILE.baeplugin [--bae PATH]
bae-graph source GRAPH.baegraph -o NEW_DIRECTORY
bae-graph profile GRAPH.baegraph -o NEW_PROFILE.json

Options: --profile FILE.json  --id com.example.effect  --version 0.1.0
Packing uses --bae, BAE_EXE or bae on PATH. Existing outputs are never replaced.";

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

fn read(path: &Path) -> Result<Vec<u8>> {
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(|e| format!("{}: {e}", path.display()))?
        .take(256 * 1024 + 1)
        .read_to_end(&mut bytes)?;
    if bytes.len() > 256 * 1024 {
        return Err(format!("{} exceeds 256 KiB", path.display()).into());
    }
    Ok(bytes)
}

fn write_source(dir: &Path, source: &Source) -> io::Result<()> {
    fs::create_dir(dir)?;
    fs::create_dir(dir.join("locales"))?;
    fs::write(dir.join("bae-plugin.toml"), &source.manifest)?;
    fs::write(dir.join("graph.wgsl"), &source.shader)?;
    fs::write(dir.join("locales/zh-CN.toml"), &source.locale_zh)
}

struct Scratch(PathBuf);
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn pack(bae: PathBuf, source: &Source, output: &Path) -> Result<()> {
    if output.extension().is_none_or(|ext| ext != "baeplugin") {
        return Err("expected a .baeplugin output path".into());
    }
    if output.try_exists()? {
        return Err(format!("output already exists: {}", output.display()).into());
    }
    // BAE also writes a sibling bae-plugin.json. Keep both inside a fresh
    // directory and publish only the finished archive, without replacing files.
    let dir = output.with_file_name(format!(".bae-graph-{}", std::process::id()));
    fs::create_dir(&dir)?;
    let scratch = Scratch(dir);
    let root = scratch.0.join("source");
    let packed = scratch.0.join("effect.baeplugin");
    write_source(&root, source)?;
    let result = Command::new(&bae)
        .args(["plugin", "pack"])
        .arg(&root)
        .arg("-o")
        .arg(&packed)
        .output()
        .map_err(|e| format!("could not run {} ({e}), specify --bae PATH", bae.display()))?;
    if !result.status.success() {
        return Err(format!(
            "BAE plugin pack failed ({})\n{}{}",
            result.status,
            String::from_utf8_lossy(&result.stdout),
            String::from_utf8_lossy(&result.stderr)
        )
        .into());
    }
    let mut input = fs::File::open(&packed)?;
    let mut file = fs::File::create_new(output)?;
    if let Err(e) = io::copy(&mut input, &mut file).and_then(|_| file.sync_all()) {
        drop(file);
        let _ = fs::remove_file(output);
        return Err(e.into());
    }
    Ok(())
}

fn run() -> Result<()> {
    let mut args = env::args_os().skip(1);
    let cmd = args.next().unwrap_or_default();
    if cmd.is_empty() || cmd == "--help" || cmd == "-h" {
        println!("{HELP}");
        return Ok(());
    }
    if cmd != "export" && cmd != "source" && cmd != "profile" {
        return Err(HELP.into());
    }
    let graph = PathBuf::from(args.next().ok_or(HELP)?);
    let (mut output, mut profile, mut bae, mut id, mut version) = (None, None, None, None, None);
    while let Some(arg) = args.next() {
        let val = args.next().ok_or(HELP)?;
        match arg.to_str() {
            Some("-o") => output = Some(PathBuf::from(val)),
            Some("--profile") => profile = Some(PathBuf::from(val)),
            Some("--bae") if cmd == "export" => bae = Some(val),
            Some("--id") => id = Some(val.into_string().map_err(|_| "invalid id")?),
            Some("--version") => version = Some(val.into_string().map_err(|_| "invalid version")?),
            _ => return Err(HELP.into()),
        }
    }
    let output = output.ok_or(HELP)?;
    let mut options: Options = if let Some(path) = &profile {
        serde_json::from_slice(&read(path)?)?
    } else {
        Options::default()
    };
    options.id = id.or(options.id);
    options.version = version.or(options.version);
    let source = export(&read(&graph)?, &options)?;
    if profile.is_some()
        && options.id.is_none()
        && options.wgsl_ids.is_empty()
        && !source.wgsl_controls.is_empty()
    {
        return Err("This WGSL profile has no plugin identity or port map. Keep the original and choose a new --id, or provide the verified profile".into());
    }
    if cmd == "profile" {
        let mut body = serde_json::to_vec_pretty(&source.profile)?;
        body.push(b'\n');
        if body.len() > 256 * 1024 {
            return Err("the export profile exceeds 256 KiB".into());
        }
        let mut file = fs::File::create_new(&output)?;
        if let Err(error) = file.write_all(&body).and_then(|_| file.sync_all()) {
            drop(file);
            let _ = fs::remove_file(&output);
            return Err(error.into());
        }
    } else if cmd == "source" {
        write_source(&output, &source)?;
    } else {
        let exe = bae
            .or_else(|| env::var_os("BAE_EXE"))
            .unwrap_or_else(|| "bae".into());
        pack(exe.into(), &source, &output)?;
    }
    println!("{} -> {}", source.match_name, output.display());
    Ok(())
}
fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("bae-graph: {e}");
            ExitCode::FAILURE
        }
    }
}
