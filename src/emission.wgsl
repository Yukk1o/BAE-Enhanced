// The birth table contains only layout inputs and identity, never trajectories.
struct ParticleBirth {
    frame: u32,
    ordinal: u32,
    pid: u32,
    slot: u32,
    generation: u32,
    count: u32,
    offset: f32,
    speed: f32,
    radius_scale: f32,
    height: f32,
    delay_frames: f32,
}
fn birth_route(b:ParticleBirth) -> CurveLayout {
    let travel = fract((f32(b.frame)/24.0)*b.speed);
    return CurveLayout(b.count,b.offset,travel,b.delay_frames*b.speed/24.0,b.radius_scale,b.height);
}
