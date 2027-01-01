// The same effect path can acquire new input wires without a source menu
// change. Track the relevant ordered stack only, excluding later effects.
#[derive(PartialEq)]
struct InputEffect {
    path: PrimPath,
    kind: Option<Value>,
    state: Option<Value>,
    wires: Option<Value>,
}

impl Source {
    fn inputs_changed(&mut self, cx: &PanelContext<'_>) -> bool {
        let Some(bound) = self.bound.as_ref() else {
            return false;
        };
        let revision = cx.stage.revision();
        if self.inputs.as_ref().is_some_and(|(rev, _)| *rev == revision) {
            return false;
        }
        let mut inputs = Vec::new();
        for path in bae_motion::effect::effects_of(cx.stage, &bound.layer) {
            let end = bound.effect.as_ref() == Some(&path);
            if let Some(prim) = cx.stage.prim(&path) {
                inputs.push(InputEffect {
                    kind: prim.value("match_name").cloned(),
                    state: prim.value(STATE_ATTR).cloned(),
                    // bae_motion::effect::node::canvas::WIRES is private.
                    wires: prim.value("bae:node_connections").cloned(),
                    path: path.clone(),
                });
            }
            if end {
                break;
            }
        }
        let changed = self.inputs.as_ref().is_some_and(|(_, old)| old != &inputs);
        self.inputs = Some((revision, inputs));
        changed
    }
}
