use bae_graph_core::{Compiled, program};
use std::{env, fs, process::ExitCode};

fn main() -> ExitCode {
    let mut paths = env::args_os().skip(1).peekable();
    if paths.peek().is_none() {
        eprintln!("Usage: check <graph.baegraph> ...");
        return ExitCode::FAILURE;
    }
    let mut result = ExitCode::SUCCESS;
    for path in paths {
        match fs::read(&path) {
            Ok(data) => {
                if let (Some(steps), Some(shader)) = (program(&data), Compiled::new(&data)) {
                    println!(
                        "{path:?}  steps={}  constants={}  timed={}  resamples={}",
                        steps.steps.len(),
                        shader.constants.len(),
                        shader.plan.timed,
                        shader.plan.resamples
                    );
                    continue;
                }
                eprintln!("{path:?}  Invalid or unsupported graph");
            }
            Err(err) => eprintln!("{path:?}  {err}"),
        }
        result = ExitCode::FAILURE;
    }
    result
}
