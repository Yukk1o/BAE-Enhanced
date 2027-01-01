//! Full-resolution neighborhood glow. The host owns all four texture leases.
use crate::{Operation as Op, Program};
use std::sync::Arc;

#[derive(Debug)]
pub struct Glow {
    pub materialize: Arc<str>,
    pub threshold: f32,
    pub gain: f32,
    pub replicate: bool,
}

pub(crate) fn default_input(port: &str) -> Option<Op> {
    Some(match port {
        "threshold" => Op::Float { value: 0.1 },
        "gain" => Op::Float { value: 4. },
        "edge" => Op::Float { value: 0. },
        "tint" => Op::Color {
            value: [1., 0.7977377, 0.4845292, 1.],
        },
        _ => return None,
    })
}

pub(crate) fn settings(program: &Program) -> Result<Option<Glow>, String> {
    let mut nodes = program
        .steps
        .iter()
        .filter(|s| matches!(s.operation, Op::NeighborhoodGlow {}));
    let Some(node) = nodes.next() else {
        return Ok(None);
    };
    if nodes.next().is_some() {
        return Err("Neighborhood Glow supports one materialized branch per graph".into());
    }
    let constant = |i: usize, name: &str| {
        program.steps[node.args[i].0]
            .operation
            .constant()
            .map(|v| v.0)
            .ok_or_else(|| format!("Neighborhood Glow.{name} requires a constant"))
    };
    let threshold = constant(1, "threshold")?[0];
    let gain = constant(2, "gain")?[0];
    let tint = constant(3, "tint")?;
    let edge = constant(4, "edge")?[0];
    if threshold < 0. || gain < 0. {
        return Err("Neighborhood Glow.threshold and gain must be nonnegative".into());
    }
    if tint[3] != 1. {
        return Err("Neighborhood Glow.tint requires an opaque color".into());
    }
    if edge != 0. && edge != 1. {
        return Err("Neighborhood Glow.edge must be 0 (zero) or 1 (replicate)".into());
    }
    Ok(Some(Glow {
        materialize: Arc::from(""),
        threshold,
        gain,
        replicate: edge == 1.,
    }))
}

pub const LIMIT: u64 = 128 * 1024 * 1024;

/// Requested texels in lease order: linear input, horizontal, vertical, output.
/// Vertical reads both neighbor rows. Horizontal must produce them too.
pub fn extents(width: u32, rows: u32, height: u32) -> Result<[[u32; 2]; 4], String> {
    if width == 0 || rows == 0 || rows > height {
        return Err("Neighborhood Glow: invalid frame or band".into());
    }
    let padded = rows
        .checked_add(2)
        .ok_or("Neighborhood Glow: row overflow")?;
    Ok([
        [width, padded],
        [width, padded],
        [width, rows],
        [width, height],
    ])
}

/// Accept either requested extents or actual pool sizes (including larger reuse).
pub fn footprint(sizes: [[u32; 2]; 4], color_bytes: u32) -> Result<u64, String> {
    if !matches!(color_bytes, 8 | 16) {
        return Err("Neighborhood Glow: expected RGBA16F or RGBA32F".into());
    }
    let bucket = |n| u64::from(n).div_ceil(64) * 64;
    let mut bytes = 0u64;
    for ([w, h], bpp) in sizes.into_iter().zip([color_bytes, 4, 4, color_bytes]) {
        bytes = bucket(w)
            .checked_mul(bucket(h))
            .and_then(|pixels| pixels.checked_mul(u64::from(bpp)))
            .and_then(|layer| bytes.checked_add(layer))
            .ok_or("Neighborhood Glow: texture size overflow")?;
    }
    Ok(bytes)
}

pub fn check_budget(sizes: [[u32; 2]; 4], color_bytes: u32) -> Result<(), String> {
    let bytes = footprint(sizes, color_bytes)?;
    if bytes > LIMIT {
        return Err(format!(
            "Neighborhood Glow: {bytes} bytes exceed 128 MiB for {sizes:?}. Precision unchanged."
        ));
    }
    Ok(())
}

/// Largest full-width strip with a complete output. Plan once before allocation
/// and again with the physical output lease. Scratch leases are checked separately.
pub fn band_rows(
    [width, height]: [u32; 2],
    output: [u32; 2],
    color_bytes: u32,
    side: u32,
) -> Result<u32, String> {
    if output[0] < width || output[1] < height || output[0].max(output[1]) > side || side < 3 {
        return Err("Neighborhood Glow: full output or neighbor rows exceed texture limits".into());
    }
    let sizes = |rows| {
        let mut layers = extents(width, rows, height)?;
        layers[3] = output;
        Ok::<_, String>(layers)
    };
    let mut high = height.min(side - 2);
    if footprint(sizes(high)?, color_bytes)? <= LIMIT {
        return Ok(high);
    }
    check_budget(sizes(1)?, color_bytes)?;
    let mut low = 1;
    while high - low > 1 {
        let mid = low + (high - low) / 2;
        if footprint(sizes(mid)?, color_bytes)? <= LIMIT {
            low = mid;
        } else {
            high = mid;
        }
    }
    Ok(low)
}
