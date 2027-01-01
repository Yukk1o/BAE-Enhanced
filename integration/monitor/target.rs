// A new GraphPanel owns each loaded document. Inside it, the final stream
// also needs to distinguish reconnections from edits to the same endpoint.
type Sink = (String, Port);

fn sink(graph: &Graph) -> Option<Sink> {
    let (from, to) = graph.wires.iter().find(|(_, to)| {
        graph.nodes[to.node].operation.kind == "color_output"
    })?;
    let node = graph.nodes.get(from.node)?;
    Some((
        graph.nodes.get(to.node)?.id.clone(),
        (node.id.clone(), node.outputs.get(from.row)?.clone()),
    ))
}

impl Stream {
    fn retire(&mut self) {
        if let Some(gpu) = &mut self.gpu {
            gpu.retire();
        }
    }

    // Final and branch are independent. A hidden branch may stay warm
    // unless its port disappeared (including a local WGSL draft).
    fn park(&mut self, graph: &Graph, edit: &Edit) {
        let Some((id, key)) = self.cache.as_ref().and_then(|c| c.target.as_ref()) else {
            return;
        };
        if !graph.nodes.iter().enumerate().any(|(i, n)| {
            n.id == *id && ports(graph, edit, i).any(|k| k == key)
        }) {
            self.retire();
            self.cache = None;
        } else if let Some(gpu) = &mut self.gpu {
            gpu.cancel_pending();
        }
    }
}
