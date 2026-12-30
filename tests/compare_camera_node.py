"""Optional live-camera GPU check. Requires Pillow and a BAE Enhanced executable."""
import argparse
import json
import math
import os
from pathlib import Path
import tempfile

from compare_controls import SIZE, TICKS, delta, host
from compare_hosts import ROOT

GRAPH = ROOT / 'examples/camera-target.baegraph'
GRID = ROOT / 'examples/camera-grid.baegraph'
FPS = 24
LENGTH = 144
STEP = 6
SAMPLES = [(0, 1), (15, .5), (30, 1), (47, .25), (72, 1), (96, 1), (123, .5), (143, 1)]
AIM = (480, 270, 0)
OFFSET = (0, 0, 620)


def pose(frame):
    angle = 2 * math.pi * frame / LENGTH
    return (480 + 540 * math.cos(angle), 270 + 270 * math.sin(angle),
            -900 + 115 * math.sin(2 * angle), 1170 + 210 * math.cos(angle - .7))


def grid_pose(frame):
    angle = 2 * math.pi * frame / LENGTH
    return (480 + 410 * math.sin(angle), 182 + 61 * math.cos(angle),
            -910 + 224 * math.cos(angle), 1080 + 80 * math.sin(2 * angle))


def expected(frame, path=pose, aim=AIM, offset=OFFSET):
    """Independent pinhole reference for a two-node camera without roll."""
    key = frame // STEP * STEP
    frac = (frame - key) / STEP
    x, y, z, zoom = [a + (b - a) * frac for a, b in zip(path(key), path(key + STEP))]
    dx, dy, dz = (a - e for a, e in zip(aim, (x, y, z)))
    horizontal, distance = math.hypot(dx, dz), math.hypot(dx, dy, dz)
    # Camera basis with local +Y down and +Z towards the point of interest.
    right = (dz / horizontal, 0, -dx / horizontal)
    forward = (dx / distance, dy / distance, dz / distance)
    down = (forward[1] * right[2], horizontal / distance, -forward[1] * right[0])
    point = (dx + offset[0], dy + offset[1], dz + offset[2])

    def dot(axis):
        return sum(a * b for a, b in zip(point, axis))

    return tuple(n / 2 + zoom * dot(axis) / dot(forward) for n, axis in zip(SIZE, (right, down)))


def check_center(image, frame, center=None):
    # The small central dot is the only solid white core in the template.
    w, h = image.size
    if w * SIZE[1] != h * SIZE[0]:
        raise AssertionError(f'Unexpected aspect ratio {image.size}')
    x, y = expected(frame) if center is None else center
    scale = w / SIZE[0]
    box = image.getchannel('R').point(lambda r: 255 if r >= 250 else 0).getbbox()
    if not box or max(box[2] - box[0], box[3] - box[1]) > 10:
        raise AssertionError(f'Frame {frame}: no unique marker at {image.size}, box={box}')
    u, v = (box[2] + box[0]) / 2, (box[3] + box[1]) / 2
    error = math.hypot(u - x * scale, v - y * scale)
    if error > 1.25:
        raise AssertionError(f'Frame {frame}: expected {(x * scale, y * scale)}, got {(u, v)}')
    return round(error, 4)


def direct_matrix(source):
    """Same eye and targets, multiplying the two mat4 inputs directly in WGSL."""
    graph = json.loads(source)
    graph['connections'] = [edge for edge in graph['connections'] if edge['to']['port'] != 'matrix']
    for key in ['projection', 'view']:
        graph['connections'].append({'from': {'node': 'camera', 'port': key},
                                     'to': {'node': 'project', 'port': key}})
    for edge in graph['connections']:
        if edge['from'] == {'node': 'project', 'port': 'uv'}:
            edge['from']['port'] = 'screen'
    clip = '(projection * view * vec4f(point, 1.0))'
    # The authored camera path stays entirely inside the frustum.
    graph['nodes'][2]['operation'] = {
        'kind': 'wgsl',
        'inputs': [{'key': 'projection', 'type': 'mat4'}, {'key': 'view', 'type': 'mat4'},
                   {'key': 'point', 'type': 'vec3'}],
        'outputs': [{'key': 'screen', 'type': 'vec2',
                     'expression': f'0.5 + vec2f(0.5,-0.5) * {clip}.xy / {clip}.w'},
                    {'key': 'visible', 'type': 'float', 'expression': '1.0'}],
    }
    return json.dumps(graph)


def add_camera(call, comp, path, aim):
    camera = call('layer_create', comp=comp, name='Orbit', kind='camera',
                  camera=dict(camera_type='two_node', zoom=path(0)[3]),
                  position_3d=path(0)[:3], point_of_interest=aim)['path']
    for frame in range(0, LENGTH + 1, STEP):
        x, y, z, zoom = path(frame)
        for attr, kind, value in [('transform:position', 'vec3', [x, y, z]),
                                  ('camera:zoom', 'float', zoom)]:
            call('key_set', path=camera, attr=attr, time=frame * TICKS // FPS,
                 keyframe=dict(value=dict(type=kind, value=value), interp_out='linear'))


def save(call, comp, path):
    call('script_run', active_comp=comp,
         source='app.project.save(new File(' + json.dumps(path.as_posix()) + '));')
    if not path.is_file():
        raise AssertionError('Missing saved camera project')


def camera_cuts(exe, out):
    """Exercise two overlapping cameras, reverse seeks and a same-frame trim."""
    env = dict(os.environ, BAE_HOME=str(out / 'cuts-home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    with host(exe, env, out / 'Cuts.bae', native=True) as call:
        comp = call('comp_create', name='Cuts', width=SIZE[0], height=SIZE[1], fps=FPS,
                    duration=4 * TICKS)['path']
        layer = call('layer_create', comp=comp, name='Target', kind='solid',
                     size=list(SIZE), color=[0, 0, 0, 1])['path']
        result = call('node_graph_apply', layer=layer, source=GRAPH.read_text('utf8'))
        offset = next(p['attr'] for p in result['parameters'] if p['port'] == 'offset')
        call('attr_set', path=result['effects'][0], attr=offset,
             value=dict(type='vec3', value=OFFSET))

        def render(frame):
            return call('render_frame', comp=comp, frame=frame, scale=1)

        fallback = render(72)
        centers = []
        cameras = []
        for name, eye, start, stop in [('Base', (110, 170, -880, 1120), 0, 3),
                                       ('Insert', (900, 320, -740, 905), 1, 2)]:
            camera = call('layer_create', comp=comp, name=name, kind='camera', index=0,
                          camera=dict(camera_type='two_node', zoom=eye[3]),
                          position_3d=eye[:3], point_of_interest=AIM)['path']
            call('layer_trim', layers=[camera], in_point=start * TICKS, out_point=stop * TICKS)
            cameras.append(camera)
            centers.append(expected(0, lambda _, fixed=eye: fixed))

        errors = []
        for frame in (23, 24, 47, 48, 71, 72, 24, 23, 47):
            image = render(frame)
            if frame == 72:
                if max(delta(image, fallback)):
                    raise AssertionError('No active camera should restore the default view')
            else:
                selected = 1 if 24 <= frame < 48 else 0
                errors.append(check_center(image, frame, centers[selected]))
        call('layer_trim', layers=[cameras[1]], out_point=47 * TICKS // FPS)
        errors.append(check_center(render(47), 47, centers[0]))
        print(f'Camera cuts and reverse seeks: worst error {max(errors)} px')


def nested_camera(exe, out):
    """A 2D pre-comp uses the inner view at the source time, even after a seek."""
    env = dict(os.environ, BAE_HOME=str(out / 'nested-home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    with host(exe, env, out / 'CameraTarget.bae', native=True, reopen=True) as call:
        inner = '/comps/CameraTarget'
        outer = call('comp_create', name='Parent', width=SIZE[0], height=SIZE[1], fps=FPS,
                     duration=12 * TICKS)['path']
        child = call('layer_create', comp=outer, kind='pre_comp', source=inner)['path']
        camera = call('layer_create', comp=outer, kind='camera', name='Outer',
                      camera=dict(camera_type='two_node', zoom=865),
                      position_3d=[900, 510, -920], point_of_interest=AIM)['path']
        call('layer_time_stretch', layers=[child], stretch=200.0, hold='in_point')
        reference = {}

        def compare(frame):
            if frame not in reference:
                reference[frame] = call('render_frame', comp=inner, frame=frame, scale=1)
            image = call('render_frame', comp=outer, frame=frame * 2, scale=1)
            check_center(image, frame)
            difference = max(delta(image, reference[frame]))
            if difference > 1:
                raise AssertionError(f'Nested camera mismatch at source frame {frame}: {difference}')
            return difference

        results = [compare(frame) for frame in (0, 15, 30, 72, 96, 143, 30)]
        call('attr_set', path=camera, attr='camera:zoom', value=dict(type='float', value=1880.0))
        results.append(compare(30))
        print(f'Nested camera at 200% stretch: maximum channel delta {max(results)}')


def grid(exe, out):
    path = out / 'CameraGrid.bae'
    env = dict(os.environ, BAE_HOME=str(out / 'grid-home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    aim = (480, 332, 1300)
    # The glowing pad is at (480, 604, 1350), independently of camera motion.
    with host(exe, env, path, native=True) as call:
        comp = call('comp_create', name=path.stem, width=SIZE[0], height=SIZE[1], fps=FPS,
                    duration=LENGTH * TICKS // FPS)['path']
        layer = call('layer_create', comp=comp, name='Grid', kind='solid',
                     size=list(SIZE), color=[0, 0, 0, 1])['path']
        result = call('node_graph_apply', layer=layer, source=GRID.read_text('utf8'))
        if {p['port'] for p in result['parameters']} != {'sun', 'gold', 'floorY', 'ink', 'spacing'}:
            raise AssertionError('Unexpected grid controls')
        add_camera(call, comp, grid_pose, aim)
        save(call, comp, path)

    with host(exe, env, path, native=True, reopen=True) as call:
        for frame in [0, 36, 72, 108]:
            image = call('render_frame', comp=comp, frame=frame, scale=1)
            image.save(out / f'grid-{frame:03}.png')
            x, y = [round(v) for v in expected(frame, grid_pose, aim, (0, 272, 50))]
            # The ray-plane intersection should light the pad at the location
            # predicted by the independent world-to-camera projection.
            center = image.crop((x-2, y-2, x+3, y+3)).getchannel('R').getextrema()[1]
            if center < 170:
                raise AssertionError(f'Frame {frame}: missed grid pad at {(x, y)}, red={center}')
            print(f'grid frame={frame} pad={(x, y)} red={center}')


def run(exe, out):
    path = out / 'CameraTarget.bae'
    env = dict(os.environ, BAE_HOME=str(out / 'home'), BAE_AEX_ONLY_PLUGIN_PATH='1')
    source = GRAPH.read_text('utf8')
    with host(exe, env, path, native=True) as call:
        comp = call('comp_create', name=path.stem, width=SIZE[0], height=SIZE[1], fps=FPS,
                    duration=LENGTH * TICKS // FPS)['path']
        layer = call('layer_create', comp=comp, name='Target', kind='solid',
                     size=list(SIZE), color=[0, 0, 0, 1])['path']
        result = call('node_graph_apply', layer=layer, source=source)
        effect = result['effects'][0]
        attrs = {p['port']: p['attr'] for p in result['parameters']}
        if set(attrs) != {'offset', 'radius', 'tint'}:
            raise AssertionError(f'Unexpected camera controls {attrs}')
        call('attr_set', path=effect, attr=attrs['offset'], value=dict(type='vec3', value=OFFSET))
        add_camera(call, comp, pose, AIM)
        first = call('render_frame', comp=comp, frame=0, scale=1)
        check_center(first, 0)
        save(call, comp, path)

    frames = {}
    report = []
    with host(exe, env, path, native=True, reopen=True) as call:
        for frame, scale in SAMPLES:
            image = call('render_frame', comp=comp, frame=frame, scale=scale)
            if image.size != tuple(round(n * scale) for n in SIZE):
                raise AssertionError(f'Unexpected resolution {image.size}')
            if frame == 0 and max(delta(image, first)):
                raise AssertionError('Camera or controls changed when reopening the project')
            frames[frame] = image
            image.save(out / f'frame-{frame:03}.png')
            report.append(dict(frame=frame, scale=scale, error_px=check_center(image, frame)))
        # Modify the reopened copy in memory. The saved file keeps Project Point.
        call('node_graph_apply', layer=layer, effect=effect, source=direct_matrix(source))
        for item in report:
            frame = item['frame']
            direct = call('render_frame', comp=comp, frame=frame, scale=item['scale'])
            item['matrix_delta'] = max(delta(frames[frame], direct))
            if item['matrix_delta'] > 1:
                raise AssertionError(f'Projection and WGSL matrix disagree at frame {frame}: {item}')
    print(json.dumps(report, indent=2))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--enhanced', type=Path, required=True)
    parser.add_argument('--out', type=Path, help='New directory to retain the project and frames')
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        out = args.out.resolve() if args.out else Path(tmp)
        if args.out:
            out.mkdir(parents=True)
        run(args.enhanced.resolve(), out)
        grid(args.enhanced.resolve(), out)
        camera_cuts(args.enhanced.resolve(), out)
        nested_camera(args.enhanced.resolve(), out)


if __name__ == '__main__':
    main()
