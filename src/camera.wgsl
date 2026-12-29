
// Camera axes (right, down, forward) carry the eye position in w.
// The signed lens encodes perspective zoom or negative orthographic scale.
let camera_right = u.values[226].xyz;
let camera_up = -u.values[227].xyz;
let camera_forward = u.values[228].xyz;
let camera_position = vec3f(u.values[226].w,u.values[227].w,u.values[228].w);
let camera_view = transpose(mat4x4f(u.values[229],u.values[230],u.values[231],vec4f(0.0,0.0,0.0,1.0)));
let camera_resolution = u.values[232].xy;
let camera_lens = u.values[232].z;
let camera_active = u.values[232].w;
let camera_zoom = max(camera_lens,0.0);
let camera_focal_mm = 36.0 * camera_zoom / camera_resolution.x;
// BAE looks along +Z with +Y down. Clip space uses +Y up, near 1,
// and an infinite far plane. Orthographic views have no depth clip.
let camera_factor = 2.0 * abs(camera_lens) / camera_resolution;
let camera_perspective = select(0.0,1.0,camera_lens > 0.0);
let camera_projection = mat4x4f(
    vec4f(camera_factor.x,0.0,0.0,0.0),
    vec4f(0.0,-camera_factor.y,0.0,0.0),
    vec4f(0.0,0.0,camera_perspective,camera_perspective),
    vec4f(0.0,0.0,-camera_perspective,1.0-camera_perspective));
let camera_view_projection = camera_projection * camera_view;
