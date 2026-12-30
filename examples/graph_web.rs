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
    Native { document: String },
    Compile { graph: String, options: Options },
    Preview { graph: String, preview: Vec<String> },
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
        Request::Preview { graph, preview } => {
            let target = match preview.as_slice() {
                [] => None,
                [id, port] => Some((id.as_str(), port.as_str())),
                _ => return Err("Expected [] or [node, port]".into()),
            };
            Ok(json!(bae_graph_core::preview(graph.as_bytes(), target)?))
        }
        Request::Native { document } => {
            let program = bae_graph_core::checked_program(document.as_bytes())?;
            let controls: Vec<_> = program
                .controls
                .iter()
                .map(|p| {
                    let (en, zh) = p.names();
                    let input = &p.input;
                    json!({
                        "node": p.node, "port": input.key, "id": p.id, "type": input.ty,
                        "name": zh, "english_name": en, "default": input.default,
                        "control": (input.ty == bae_graph_core::Type::Float)
                            .then(|| input.control.unwrap_or_default()),
                    })
                })
                .collect();
            let published = bae_graph_core::Control::ALL
                .into_iter()
                .filter(|&key| program.plan.published(key))
                .count();
            Ok(
                json!({"nativeOnly":true,"controlCount":published+controls.len(),"wgslControls":controls}),
            )
        }
        Request::Compile { graph, options } => {
            let source = export(graph.as_bytes(), &options)?;
            Ok(
                json!({"matchName":source.match_name,"wgslIds":source.profile.wgsl_ids,"manifest":source.manifest,"shader":source.shader,"locale":source.locale_zh,"controlCount":source.control_count,"wgslControls":source.wgsl_controls}),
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
