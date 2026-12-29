//! Single-instance request buffer for the static editor. A returned pointer
//! stays valid until the next call. Only the JS side writes into WASM memory.
use bae_graph_core::{
    Operation,
    plugin::{Options, export},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::cell::RefCell;

thread_local! {
    static BUFFER: RefCell<Vec<u8>> = const {RefCell::new(Vec::new())};
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Request {
    Ports { operation: Operation },
    Compile { graph: String, options: Options },
}

fn dispatch(bytes: &[u8]) -> Result<Value, String> {
    match serde_json::from_slice(bytes).map_err(|err| err.to_string())? {
        Request::Ports { operation } => {
            operation.validate_expression()?;
            operation
                .ports()
                .map(|(inputs, outputs)| json!({"inputs":inputs,"outputs":outputs}))
                .ok_or("Invalid node operation".into())
        }
        Request::Compile { graph, options } => {
            let source = export(graph.as_bytes(), &options)?;
            Ok(
                json!({"matchName":source.match_name,"manifest":source.manifest,"shader":source.shader,"locale":source.locale_zh,"controlCount":source.control_count,"wgslControls":source.wgsl_controls}),
            )
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn prepare(size: usize) -> *mut u8 {
    if size > 1024 * 1024 {
        return std::ptr::null_mut();
    }
    BUFFER.with_borrow_mut(|buf| {
        buf.resize(size, 0);
        buf.as_mut_ptr()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn run() -> usize {
    BUFFER.with_borrow_mut(|buf| {
        let result = dispatch(buf).unwrap_or_else(|error| json!({"error":error}));
        *buf = result.to_string().into_bytes();
        buf.len()
    })
}
#[unsafe(no_mangle)]
pub extern "C" fn result_ptr() -> *const u8 {
    BUFFER.with_borrow(|buf| buf.as_ptr())
}
