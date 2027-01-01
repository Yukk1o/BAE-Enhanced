//! Dump the exact instance body emitted by the linked desktop graph core.
use std::{env, fs};

fn main() {
    let mut args = env::args_os().skip(1);
    let doc = fs::read(args.next().unwrap()).unwrap();
    let compiled = bae_graph_core::Compiled::new(&doc).unwrap();
    fs::write(args.next().unwrap(), compiled.body.unwrap().as_bytes()).unwrap();
}
