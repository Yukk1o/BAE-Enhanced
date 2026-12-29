// The exported graph runs at a fixed reference resolution. Provide a local
// test pattern for effects that sample a preceding image in the desktop host.
const prelude = `
struct Rect {min:vec2i,max:vec2i}
struct Frame { time:f32, frame_rate:f32, flags:u32, layer_bounds:Rect }
const BAE_FRAME_LINEAR = 1u;
@group(0) @binding(0) var<uniform> frame:Frame;
fn bae_to_layer(v:vec2f)->vec2f {return v;}
fn bae_from_layer(v:vec2f)->vec2f {return v;}
fn bae_premultiply(c:vec4f)->vec4f {return vec4f(c.rgb*c.a,c.a);}
fn bae_unpremultiply(c:vec4f)->vec4f {return vec4f(c.rgb/max(c.a,1e-8),c.a);}
fn bae_rect_input()->Rect {return frame.layer_bounds;}
fn bae_sample_input(p:vec2f)->vec4f {
 let uv=p/vec2f(960.,540.);
 if any(uv<vec2f(0.)) || any(uv>vec2f(1.)) {return vec4f(0.);}
 let ring=length(p-vec2f(420.,250.));
 return vec4f(mix(vec3f(.07,.04,.26),vec3f(.14,.95,.94),.5+.5*cos(ring*.055)),1.);
}
@vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
 return vec4f(array<vec2f,3>(vec2f(-1,-1),vec2f(3,-1),vec2f(-1,3))[i],0,1);
}
`;
const fragment = `
@fragment fn pixel(@builtin(position) pos:vec4f)->@location(0) vec4f {
 let c=graph_eval(bae_sample_input(pos.xy),vec2i(pos.xy));
 return vec4f(clamp(c.rgb,vec3f(0.),vec3f(saturate(c.a))),saturate(c.a));
}`;
export async function renderer(canvas) {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) throw Error('浏览器未提供 WebGPU，可继续编辑和导出');
  const device = await adapter.requestDevice(),
    format = navigator.gpu.getPreferredCanvasFormat();
  const display = canvas.getContext('webgpu');
  display.configure({ device, format, alphaMode: 'premultiplied' });
  const data = new ArrayBuffer(32);
  new Float32Array(data)[1] = 30;
  new Int32Array(data).set([960, 540], 6);
  const buffer = device.createBuffer({
    size: 32,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  let current,
    serial = 0;
  return {
    async compile(shader) {
      const ticket = ++serial;
      const code = prelude + shader.split(/\n(?:@compute |fn graph_pixel\()/)[0] + fragment;
      const module = device.createShaderModule({ code });
      const errors = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
      if (errors.length) throw Error(errors[0].message);
      const pipeline = await device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'vertex' },
        fragment: { module, entryPoint: 'pixel', targets: [{ format }] },
      });
      const bindings = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: { buffer } }],
      });
      if (ticket === serial) current = { pipeline, bindings };
    },
    draw(t) {
      if (!current) return;
      new Float32Array(data)[0] = t;
      device.queue.writeBuffer(buffer, 0, data);
      const commands = device.createCommandEncoder(),
        pass = commands.beginRenderPass({
          colorAttachments: [
            {
              view: display.getCurrentTexture().createView(),
              loadOp: 'clear',
              storeOp: 'store',
              clearValue: [0, 0, 0, 0],
            },
          ],
        });
      pass.setPipeline(current.pipeline);
      pass.setBindGroup(0, current.bindings);
      pass.draw(3);
      pass.end();
      device.queue.submit([commands.finish()]);
    },
  };
}
