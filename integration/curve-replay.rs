//! Headless single-pass replay, with no compositor, project, or frame cache.
use bae_gpu::{GpuContext, GpuContextDescriptor, transfer, wgpu::*};
use std::{fs, path::PathBuf};

fn main() {
    let mut args = std::env::args_os().skip(1).map(PathBuf::from);
    let shader = fs::read_to_string(args.next().unwrap()).unwrap();
    let dir = args.next().unwrap();
    fs::create_dir(&dir).unwrap();
    let gpu = GpuContext::new_headless(GpuContextDescriptor::default().with_env()).unwrap();
    println!("{:?}", gpu.adapter_info());
    let dev = gpu.device();
    let format = if shader.contains("texture_storage_2d<rgba32float") {
        TextureFormat::Rgba32Float
    } else {
        TextureFormat::Rgba16Float
    };
    let tex = dev.create_texture(&TextureDescriptor {
        label: None,
        size: Extent3d {
            width: 1280,
            height: 672,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: TextureDimension::D2,
        format,
        usage: TextureUsages::STORAGE_BINDING | TextureUsages::COPY_SRC,
        view_formats: &[],
    });
    let view = tex.create_view(&Default::default());
    let uniform = dev.create_buffer(&BufferDescriptor {
        label: None,
        size: 4 << 20,
        usage: BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let module = dev.create_shader_module(ShaderModuleDescriptor {
        label: None,
        source: ShaderSource::Wgsl(shader.into()),
    });
    let layout = dev.create_bind_group_layout(&BindGroupLayoutDescriptor {
        label: None,
        entries: &[
            BindGroupLayoutEntry {
                binding: 0,
                visibility: ShaderStages::COMPUTE,
                count: None,
                ty: BindingType::Buffer {
                    ty: BufferBindingType::Uniform,
                    has_dynamic_offset: true,
                    min_binding_size: BufferSize::new(3952),
                },
            },
            BindGroupLayoutEntry {
                binding: 6,
                visibility: ShaderStages::COMPUTE,
                count: None,
                ty: BindingType::StorageTexture {
                    access: StorageTextureAccess::WriteOnly,
                    format,
                    view_dimension: TextureViewDimension::D2,
                },
            },
        ],
    });
    let pipeline_layout = dev.create_pipeline_layout(&PipelineLayoutDescriptor {
        label: None,
        bind_group_layouts: &[Some(&layout)],
        immediate_size: 0,
    });
    let pipeline = dev.create_compute_pipeline(&ComputePipelineDescriptor {
        label: None,
        layout: Some(&pipeline_layout),
        module: &module,
        entry_point: Some("main"),
        compilation_options: PipelineCompilationOptions {
            zero_initialize_workgroup_memory: false,
            constants: &[],
        },
        cache: None,
    });
    let group = dev.create_bind_group(&BindGroupDescriptor {
        label: None,
        layout: &pipeline.get_bind_group_layout(0),
        entries: &[
            BindGroupEntry {
                binding: 0,
                resource: BindingResource::Buffer(BufferBinding {
                    buffer: &uniform,
                    offset: 0,
                    size: BufferSize::new(3952),
                }),
            },
            BindGroupEntry {
                binding: 6,
                resource: BindingResource::TextureView(&view),
            },
        ],
    });
    for (i, path) in args.enumerate() {
        let bytes = fs::read(&path).unwrap();
        assert_eq!(bytes.len(), 3952);
        let offset = if i == 2 { 4096 } else { 0 };
        if i == 1 {
            std::thread::sleep(std::time::Duration::from_secs(2));
        }
        gpu.queue().write_buffer(&uniform, offset, &bytes);
        let mut encoder = dev.create_command_encoder(&Default::default());
        {
            let mut pass = encoder.begin_compute_pass(&Default::default());
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &group, &[offset as u32]);
            pass.dispatch_workgroups(160, 84, 1);
        }
        gpu.queue().submit([encoder.finish()]);
        let image = transfer::read_texture(&gpu, &tex).unwrap();
        fs::write(dir.join(format!("{i}.raw")), image.data).unwrap();
        println!("{i} {format:?} {path:?}");
    }
}
