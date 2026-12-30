//! Stable host and plug-in controls, independent of the shader's topological order.
use crate::{Document, Operation, Program, WgslInput};
use std::collections::HashSet;

#[derive(Clone, Debug, PartialEq)]
pub struct WgslParam {
    /// Parameter identity for persisted values, keyframes and expressions.
    pub id: u32,
    pub node: String,
    pub input: WgslInput,
    /// Zero-based index in Compiled::constants. Never persist it.
    pub slot: usize,
    pub default: [f32; 4],
    pub(crate) step: usize,
}

impl WgslParam {
    pub fn names(&self) -> (&str, &str) {
        let en = self
            .input
            .english_name
            .as_deref()
            .unwrap_or(&self.input.key);
        (en, self.input.name.as_deref().unwrap_or(en))
    }
}

pub(super) fn collect(
    doc: &Document,
    program: &Program,
    order: &[Option<usize>],
) -> Result<Vec<WgslParam>, String> {
    if !doc
        .nodes
        .iter()
        .any(|n| matches!(&n.operation, Operation::Wgsl { inputs, .. } if !inputs.is_empty()))
    {
        return Ok(Vec::new());
    }
    let mut ids = HashSet::new();
    let wired: HashSet<_> = doc
        .connections
        .iter()
        .map(|c| (c.to.node.as_str(), c.to.port.as_str()))
        .collect();
    // Ordinary constants and defaults for mapping nodes consume slots too.
    let mut count = 0;
    let slots: Vec<_> = program
        .steps
        .iter()
        .map(|s| {
            let slot = count;
            count += usize::from(s.operation.constant().is_some());
            slot
        })
        .collect();
    let mut result = Vec::new();
    for (i, node) in doc.nodes.iter().enumerate() {
        let Operation::Wgsl { inputs, .. } = &node.operation else {
            continue;
        };
        let step = &program.steps[order[i].ok_or("missing WGSL step")?];
        for (row, input) in inputs.iter().enumerate().filter(|(_, p)| p.public()) {
            let id = input.disk_id(&node.id);
            // Reserve the identity even while a wire overrides this control.
            if !ids.insert(id) || (program.plan.gradient.is_some() && id <= 5) {
                return Err(format!(
                    "{}.{}: reserved or duplicate control id {id}, set a unique id",
                    node.id, input.key
                ));
            }
            if wired.contains(&(node.id.as_str(), input.key.as_str())) {
                continue;
            }
            let index = step.args[row].0;
            let (default, _) = program.steps[index]
                .operation
                .constant()
                .ok_or("missing WGSL default")?;
            result.push(WgslParam {
                id,
                node: node.id.clone(),
                input: input.clone(),
                slot: slots[index],
                default,
                step: index,
            });
        }
    }
    Ok(result)
}
