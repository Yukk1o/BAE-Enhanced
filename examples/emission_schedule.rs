//! Inspect the compiler's actual allocation and layout inputs without a renderer.
//! Deliberately does not estimate pixel coverage or report shader results.
use bae_graph_core::checked_program;

fn main() -> Result<(), String> {
    let mut args = std::env::args().skip(1);
    let file = args
        .next()
        .ok_or("usage: emission_schedule FILE FRAME...")?;
    let graph = checked_program(&std::fs::read(file).map_err(|e| e.to_string())?)?;
    if graph.emissions.is_empty() {
        return Err("No particle emitter in this graph".into());
    }
    let frames = args
        .map(|s| s.parse::<u32>().map_err(|_| format!("Invalid frame: {s}")))
        .collect::<Result<Vec<_>, _>>()?;
    if frames.is_empty() {
        return Err("Specify one or more nonnegative frames".into());
    }
    for schedule in graph.emissions.values() {
        for &frame in &frames {
            println!(
                "node={} frame={frame} emitting={} active={}",
                schedule.node,
                schedule.emitting(frame),
                schedule.active(frame).count()
            );
            for (b, age) in schedule.active(frame) {
                println!(
                    "  slot={} generation={} pid={} birth={} ordinal={} count={} offset={} age={age} alpha={}",
                    b.slot,
                    b.generation,
                    b.pid,
                    b.frame,
                    b.ordinal,
                    b.count,
                    b.offset,
                    1.0 - age as f64 / schedule.life_frames as f64
                );
                if let Some(line) = b.segment {
                    println!(
                        "    start={:?} end={:?} direction={} midpoint_fraction={}",
                        line.start,
                        line.end,
                        line.direction,
                        (b.ordinal as f64 + 0.5) / b.count as f64
                    );
                }
            }
        }
    }
    Ok(())
}
