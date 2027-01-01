//! Reconstruct a finite pulse train from graph-local inputs. No playback cursor,
//! previous draw, host parameter snapshot or per-frame image is needed.
use crate::{Document, MathOp, Node, Operation as Op, Program, Type};
use std::fmt::Write;

const RATE: u32 = 24;
const MAX_BIRTHS: usize = 256;

#[derive(Clone, Copy, Debug)]
pub struct Segment {
    pub start: [f32; 2],
    pub end: [f32; 2],
    pub direction: f32,
}

#[derive(Debug)]
pub struct Birth {
    pub frame: u32,
    pub ordinal: u32,
    pub pid: u32,
    pub slot: u32,
    pub generation: u32,
    pub count: u32,
    pub offset: f32,
    /// Present for open segments. The four following wave inputs apply only to curves.
    pub segment: Option<Segment>,
    pub speed: f32,
    pub radius_scale: f32,
    pub height: f32,
    pub delay_frames: f32,
}

#[derive(Debug)]
pub struct Emission {
    pub node: String,
    pub first_frame: u32,
    pub stop_frame: u32,
    pub interval_frames: u32,
    pub life_frames: u32,
    pub speed: f32,
    pub speed_gain: f32,
    pub acceleration: [f32; 2],
    // Even an empty schedule needs the correct shader type.
    segment_layout: bool,
    /// Sorted by draw slot, then generation. Identity is independent of draw order.
    pub births: Vec<Birth>,
}

impl Emission {
    pub fn emitting(&self, frame: u32) -> bool {
        (self.first_frame..self.stop_frame).contains(&frame)
    }

    /// End age is transparent but still owns the slot.
    pub fn active(&self, frame: u32) -> impl Iterator<Item = (&Birth, u32)> {
        self.births.iter().filter_map(move |birth| {
            let age = frame.checked_sub(birth.frame)?;
            (age <= self.life_frames).then_some((birth, age))
        })
    }
}

pub(super) fn default_input(port: &str) -> Option<Op> {
    let value = match port {
        "first_frame" => 0.,
        "interval_frames" => 6.,
        "stop_frame" => 19.,
        "life_frames" => 36.,
        "capacity" => 16.,
        "speed" => 60.,
        "speed_gain" => 120.,
        "acceleration" => return Some(Op::Vec2 { value: [0., 240.] }),
        "step_rate" => RATE as f32,
        _ => return None,
    };
    Some(Op::Float { value })
}

pub(super) fn check_inputs(doc: &Document, node: &Node) -> Result<(), String> {
    let source = |id: &str, port: &str| {
        doc.connections
            .iter()
            .find(|w| w.to.node == id && w.to.port == port)
            .and_then(|w| doc.nodes.iter().find(|n| n.id == w.from.node))
            .ok_or_else(|| format!("MissingInput at {id}.{port}"))
    };
    let layout = source(&node.id, "layout")?;
    if !matches!(
        layout.operation,
        Op::InstanceCurve {} | Op::InstanceSegment {}
    ) {
        return Err(format!(
            "UnsupportedLayout at {}.layout: expected instance_curve or instance_segment",
            node.id
        ));
    }
    if !matches!(source(&node.id, "shape")?.operation, Op::ShapeArrow {}) {
        return Err(format!(
            "UnsupportedShape at {}.shape: expected shape_arrow",
            node.id
        ));
    }
    // Don't let the ordinary monitor's disconnected defaults invent a birth history.
    if matches!(layout.operation, Op::InstanceCurve {}) {
        for port in ["copies", "offset"] {
            source(&layout.id, port)?;
        }
    }
    Ok(())
}

// A host's current value says nothing about its value at a previous pulse.
// Propagate "unavailable" through the sorted graph instead of substituting it.
fn scalars(program: &Program, end: usize, frame: u32) -> Vec<Option<f32>> {
    use MathOp::*;
    let mut values: Vec<Option<f32>> = Vec::with_capacity(end);
    for step in &program.steps[..end] {
        let arg = |i: usize| values[step.args[i].0];
        let eval = || {
            Some(match step.operation {
                Op::Float { value } => value,
                Op::Time {} => frame as f32 / RATE as f32,
                Op::Math {
                    value_type: Type::Float,
                    operation,
                } => {
                    let a = arg(0)?;
                    let result = match operation {
                        Add => a + arg(1)?,
                        Subtract => a - arg(1)?,
                        Multiply => a * arg(1)?,
                        Divide => {
                            let b = arg(1)?;
                            if b.abs() > 1e-6 { a / b } else { 0. }
                        }
                        Min => a.min(arg(1)?),
                        Max => a.max(arg(1)?),
                        Floor => a.floor(),
                        Clamp => {
                            let (b, c) = (arg(1)?, arg(2)?);
                            a.clamp(b.min(c), b.max(c))
                        }
                        _ => return None,
                    };
                    result.clamp(-1e12, 1e12)
                }
                _ => return None,
            })
        };
        let value = eval();
        values.push(value);
    }
    values
}

fn spatial_field(program: &Program, root: usize) -> bool {
    let mut needed = vec![false; root + 1];
    needed[root] = true;
    for i in (0..=root).rev() {
        if !needed[i] {
            continue;
        }
        let step = &program.steps[i];
        match step.operation {
            Op::AsField {}
            | Op::Position {}
            | Op::Uv {}
            | Op::Resolution {}
            | Op::Float { .. }
            | Op::Vec2 { .. }
            | Op::SplitVec2 {}
            | Op::CombineVec2 {}
            | Op::Splat {
                value_type: Type::Vec2,
            }
            | Op::Math { .. } => {}
            _ => return false,
        }
        for &(j, _) in &step.args {
            needed[j] = true;
        }
    }
    true
}

pub(super) fn schedule(program: &Program, index: usize, id: &str) -> Result<Emission, String> {
    let step = &program.steps[index];
    let ports = step.operation.ports().unwrap().0;
    let input = |row: usize| &program.steps[step.args[row].0];
    let number = |row: usize| match input(row).operation {
        Op::Float { value } => Ok(value),
        _ => Err(format!("StaticInputRequired at {id}.{}", ports[row].0)),
    };
    let integer = |row: usize, min: u32, max: u32| {
        let value = number(row)?;
        if value.fract() != 0. || value < min as f32 || value > max as f32 {
            return Err(format!(
                "InvalidValue at {id}.{}: integer {min}..{max}",
                ports[row].0
            ));
        }
        Ok(value as u32)
    };
    let first = integer(3, 0, 1_000_000)?;
    let interval = integer(4, 1, 1_000_000)?;
    let stop = integer(5, 0, 1_000_000)?;
    let life = integer(6, 1, 1_000_000)?;
    let capacity = integer(7, 1, 16)?;
    let Op::Vec2 {
        value: acceleration,
    } = input(10).operation
    else {
        return Err(format!("StaticInputRequired at {id}.acceleration"));
    };
    integer(11, RATE, RATE)?;
    if !spatial_field(program, step.args[2].0) {
        return Err(format!(
            "MissingHistory at {id}.birth_field frame={first}: static spatial field required"
        ));
    }
    let path = input(0);
    let mut result = Emission {
        node: id.into(),
        first_frame: first,
        stop_frame: stop,
        interval_frames: interval,
        life_frames: life,
        speed: number(8)?,
        speed_gain: number(9)?,
        acceleration,
        segment_layout: matches!(path.operation, Op::InstanceSegment {}),
        births: Vec::new(),
    };
    let names = path.operation.ports().unwrap().0;
    let mut slots = vec![(0u32, 0u32); capacity as usize];
    for frame in (first..stop).step_by(interval as usize) {
        let values = scalars(program, step.args[0].0, frame);
        let scalar = |row: usize, source: usize| {
            let value = values[source].ok_or_else(|| {
                format!(
                    "MissingHistory at {id}.layout.{} frame={frame}",
                    names[row].0
                )
            })?;
            if !value.is_finite() || value.abs() > 1e7 {
                return Err(format!(
                    "InvalidValue at {id}.layout.{} frame={frame}",
                    names[row].0
                ));
            }
            Ok(value)
        };
        let read = |row: usize| scalar(row, path.args[row].0);
        let point = |row: usize| {
            let step = &program.steps[path.args[row].0];
            match step.operation {
                Op::Vec2 { value } => Ok(value),
                Op::CombineVec2 {} => {
                    Ok([scalar(row, step.args[0].0)?, scalar(row, step.args[1].0)?])
                }
                _ => Err(format!(
                    "MissingHistory at {id}.layout.{} frame={frame}",
                    names[row].0
                )),
            }
        };
        let (count, offset, segment, wave) = if result.segment_layout {
            let copies = read(2)?;
            if copies.fract() != 0. || !(0.0..=28.0).contains(&copies) {
                return Err(format!(
                    "InvalidValue at {id}.layout.copies frame={frame}: integer 0..28"
                ));
            }
            if copies == 0. {
                continue;
            }
            let segment = Segment {
                start: point(0)?,
                end: point(1)?,
                direction: read(4)?,
            };
            (copies as u32, read(3)?, Some(segment), [0.; 4])
        } else {
            let count = (read(0)? + 0.5).floor().clamp(1., 28.) as u32;
            (
                count,
                read(1)?,
                None,
                [read(2)?, read(3)?, read(4)?, read(5)?],
            )
        };
        let [speed, radius_scale, height, delay_frames] = wave;
        for ordinal in 0..count {
            let pid = result.births.len() as u32;
            let Some(slot) = slots.iter().position(|&(free, _)| free <= frame) else {
                return Err(format!(
                    "CapacityExceeded at {id}.capacity frame={frame} pid={pid} limit={capacity}"
                ));
            };
            if result.births.len() >= MAX_BIRTHS {
                return Err(format!(
                    "BirthLimit at {id} frame={frame} pid={pid} limit={MAX_BIRTHS}"
                ));
            }
            let generation = slots[slot].1;
            slots[slot] = (frame + life + 1, generation + 1);
            result.births.push(Birth {
                frame,
                ordinal,
                pid,
                slot: slot as u32,
                generation,
                count,
                offset,
                segment,
                speed,
                radius_scale: radius_scale.max(0.),
                height,
                delay_frames,
            });
        }
    }
    result.births.sort_by_key(|b| (b.slot, b.generation));
    Ok(result)
}

/// Open the same stable-order compositing loop as a path. Only the construction
/// of `item` differs. Time, delay and wave phase all belong to the birth step.
pub(super) fn open_loop(body: &mut String, end: usize, i: usize, schedule: &Emission) {
    let [ax, ay] = schedule.acceleration;
    let speed = schedule.speed;
    let gain = schedule.speed_gain;
    let life = schedule.life_frames;
    let count = schedule.births.len();
    // WGSL has no empty arrays. The sentinel is never visited.
    let size = count.max(1);
    let (record, sample) = if schedule.segment_layout {
        ("SegmentBirth", "segment_birth_item(birth)")
    } else {
        (
            "ParticleBirth",
            "curve_item(birth_route(birth),birth.ordinal)",
        )
    };
    writeln!(body, "const births_{end} = array<{record},{size}>(").unwrap();
    if count == 0 {
        writeln!(body, "{record}(),").unwrap();
    }
    for b in &schedule.births {
        if let Some(segment) = b.segment {
            let [x0, y0] = segment.start;
            let [x1, y1] = segment.end;
            writeln!(body,
                "SegmentBirth({}u,{}u,{}u,{}u,{}u,SegmentLayout(vec2f({x0:?},{y0:?}),vec2f({x1:?},{y1:?}),{}u,{:?},{:?})),",
                b.frame, b.ordinal, b.pid, b.slot, b.generation, b.count, b.offset, segment.direction
            ).unwrap();
            continue;
        }
        writeln!(
            body,
            "ParticleBirth({}u,{}u,{}u,{}u,{}u,{}u,{:?},{:?},{:?},{:?},{:?}),",
            b.frame,
            b.ordinal,
            b.pid,
            b.slot,
            b.generation,
            b.count,
            b.offset,
            b.speed,
            b.radius_scale,
            b.height,
            b.delay_frames
        )
        .unwrap();
    }
    writeln!(
        body,
        ");
fn path_render_{end}(frame:f32,pos:vec2f)->vec4f {{
    var acc = vec4f(0.0);
    for(var j=0u; j<{count}u; j++) {{
        let birth = births_{end}[j];
        let n = frame-f32(birth.frame);
        if n<0.0 || n>={life}.0 {{ continue; }}
        let id = birth.slot;
        var item = {sample};
        let origin_sample = object_sample(item.center,birth.ordinal);
        let weight = origin_sample.birth{i};
        let v0 = vec2f(cos(item.angle),sin(item.angle))*({speed:?} + {gain:?}*weight);
        let a = vec2f({ax:?},{ay:?});
        let velocity = v0 + a*(n/24.0);
        let delta = v0*(n/24.0) + a*(n*(n+1.0)/1152.0);
        item.index = id;
        item.center += delta/(object_size()/u.scale);
        var heading = velocity;
        if length(heading)==0.0 && n>0.0 {{ heading = v0+a*((n-1.0)/24.0); }}
        if length(heading)>0.0 {{ item.angle = atan2(heading.y,heading.x); }}
        item.ink.a *= 1.0-n/{life}.0;"
    )
    .unwrap();
}
