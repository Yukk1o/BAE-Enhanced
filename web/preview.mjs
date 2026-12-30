import { cameraRows, cameraSlot } from './camera.mjs';

// A new, unwired node can fail while Color Output still renders, or vice
// versa. Isolate synchronous graph errors as well as GPU rejections.
export async function prepareFrames(app, gpu, port, edit, hasSink) {
  const prepare = async (target) => gpu.prepare(app.preview(target, edit));
  const jobs = [prepare(port)];
  if (port.length && hasSink) jobs.push(prepare([]));
  const [branch, sink] = await Promise.allSettled(jobs);
  return { branch, final: port.length ? sink?.value : branch.value };
}

// The native monitor and WebGPU consume exactly the same WGSL, constants and
// 32-byte frame header. Each pipeline keeps the same bind group while scrubbing.
export async function renderer(canvas, lost) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('浏览器未提供 WebGPU，可继续编辑和导出');
  const device = await adapter.requestDevice(),
    format = navigator.gpu.getPreferredCanvasFormat();
  device.lost.then(() => lost?.('GPU 连接已中断，重新加载可恢复预览'));
  const lensOffset = (2 + cameraSlot) * 4;
  const data = new Float32Array(lensOffset + cameraRows * 4);
  const buffer = device.createBuffer({
    size: data.byteLength,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const pipelines = new Map();
  const snapshot = document.createElement('canvas');
  const configured = new WeakSet();
  async function compile(code) {
    device.pushErrorScope('validation');
    const module = device.createShaderModule({ code });
    const invalid = await device.popErrorScope();
    if (invalid) {
      const info = await module.getCompilationInfo();
      throw Error(info.messages.find((m) => m.type === 'error')?.message || invalid.message);
    }
    const pipeline = await device.createRenderPipelineAsync({
      layout: 'auto',
      vertex: { module, entryPoint: 'drawn_vs' },
      fragment: { module, entryPoint: 'drawn_fs', targets: [{ format }] },
    });
    const bindings = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [{ binding: 0, resource: { buffer } }],
    });
    return { pipeline, bindings };
  }
  async function prepare({ shader, values, timed, sampled }) {
    // Keep common port switches cheap and bound driver resources during typing.
    const entry = pipelines.get(shader) || compile(shader);
    pipelines.delete(shader);
    pipelines.set(shader, entry);
    if (pipelines.size > 6) pipelines.delete(pipelines.keys().next().value);
    const state = await entry;
    const usesCamera = values.length === cameraSlot + cameraRows;
    return { ...state, timed, sampled, usesCamera, values: new Float32Array(values.flat()) };
  }
  let last;
  function draw(frame, seconds, divisor, dest = canvas, camera) {
    const w = 960 / divisor,
      h = 540 / divisor;
    // Never clear the canvas for a failed or obsolete compile.
    if (dest.width !== w || dest.height !== h) {
      dest.width = w;
      dest.height = h;
    }
    if (!configured.has(dest)) {
      dest.getContext('webgpu').configure({ device, format, alphaMode: 'premultiplied' });
      configured.add(dest);
    }
    data.set([0, 0, w, h, 1 / divisor, 1 / divisor, seconds, camera?.fps ?? 30]);
    if (frame !== last) data.set(frame.values, 8);
    if (frame.usesCamera) {
      const rows = camera?.rows ?? frame.values.subarray(cameraSlot * 4);
      if (frame === last) device.queue.writeBuffer(buffer, lensOffset * 4, rows);
      else data.set(rows, lensOffset);
    }
    device.queue.writeBuffer(buffer, 0, data, 0, frame === last ? 8 : 8 + frame.values.length);
    last = frame;
    const commands = device.createCommandEncoder();
    const pass = commands.beginRenderPass({
      colorAttachments: [
        {
          view: dest.getContext('webgpu').getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: [0, 0, 0, 0],
        },
      ],
    });
    pass.setPipeline(frame.pipeline);
    pass.setBindGroup(0, frame.bindings);
    pass.draw(3);
    pass.end();
    device.queue.submit([commands.finish()]);
  }
  return {
    prepare,
    draw,
    thumbnail(frame, seconds, divisor, camera) {
      draw(frame, seconds, divisor, snapshot, camera);
      const c = document.createElement('canvas');
      c.width = 160;
      c.height = 90;
      c.getContext('2d').drawImage(snapshot, 0, 0, 160, 90);
      return c.toDataURL();
    },
  };
}
