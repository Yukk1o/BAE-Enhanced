//! A pixel mask has its own input. Neither the instance's opacity control nor
//! the alpha of the same rendered branch can stand in for independent coverage.
use crate::{Document, Node, Operation as Op, Program};
use std::collections::HashSet;

// Shared by compositing operations. Only declared defaults may be unwired.
pub(super) fn check_inputs(doc: &Document, node: &Node) -> Result<(), String> {
    let incoming = || doc.connections.iter().filter(|w| w.to.node == node.id);
    for (port, ty) in node.operation.ports().unwrap().0 {
        let mut wires = incoming().filter(|w| w.to.port == port);
        let Some(wire) = wires.next() else {
            if (matches!(node.operation, Op::ApplyMask {}) && port == "strength")
                || (matches!(node.operation, Op::NeighborhoodGlow {})
                    && crate::glow::default_input(port).is_some())
            {
                continue;
            }
            return Err(format!("MissingInput at {}.{port}", node.id));
        };
        if wires.next().is_some() {
            return Err(format!("DuplicateInput at {}.{port}", node.id));
        }
        let actual = doc
            .nodes
            .iter()
            .find(|n| n.id == wire.from.node)
            .and_then(|n| n.operation.ports())
            .and_then(|(_, outputs)| {
                outputs
                    .into_iter()
                    .find(|&(name, _)| name == wire.from.port)
            })
            .map(|(_, ty)| ty);
        if actual != Some(ty) {
            return Err(format!(
                "InvalidInput at {}.{port}: expected {ty:?} from {}.{}",
                node.id, wire.from.node, wire.from.port
            ));
        }
    }
    Ok(())
}

type Output = (usize, usize);

// Track the output row as well as the instruction. Sharing e.g. an XY splitter
// does not make its X and Y outputs the same control.
fn upstream(program: &Program, root: Output) -> HashSet<Output> {
    let mut visited = HashSet::new();
    let mut pending = vec![root];
    while let Some(output) = pending.pop() {
        if visited.insert(output) {
            pending.extend(program.steps[output.0].args.iter().copied());
        }
    }
    visited
}

pub(super) fn check_sources(program: &Program, index: usize, id: &str) -> Result<(), String> {
    let args = &program.steps[index].args;
    let color = upstream(program, args[0]);
    let mut opacity = HashSet::new();
    for &(i, _) in &color {
        let step = &program.steps[i];
        match step.operation {
            Op::InstanceOpacity {} => {
                opacity.insert(step.args[2]);
            }
            Op::CombineColor {} => {
                opacity.insert(step.args[3]);
            }
            _ => {}
        }
    }
    for (port, source) in [("mask", args[1]), ("strength", args[2])] {
        for (i, row) in upstream(program, source) {
            let step = &program.steps[i];
            if opacity.contains(&(i, row))
                || (matches!(step.operation, Op::SplitColor {})
                    && row == 3
                    && color.contains(&step.args[0]))
            {
                return Err(format!(
                    "DependentMask at {id}.{port}: use independent coverage"
                ));
            }
        }
    }
    Ok(())
}
