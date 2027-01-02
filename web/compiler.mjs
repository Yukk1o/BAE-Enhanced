const text = new TextEncoder(),
  utf8 = new TextDecoder();
export async function compiler(bytes) {
  const {
    instance: { exports: wasm },
  } = await WebAssembly.instantiate(bytes, {});
  function request(input) {
    const raw = text.encode(JSON.stringify(input));
    const ptr = wasm.prepare(raw.length);
    if (!ptr) throw Error('请求过大');
    new Uint8Array(wasm.memory.buffer, ptr, raw.length).set(raw);
    const size = wasm.run();
    const result = JSON.parse(
      utf8.decode(new Uint8Array(wasm.memory.buffer, wasm.result_ptr(), size)),
    );
    if (result.error) throw Error(result.error);
    return result;
  }
  return {
    packPlugin: pack,
    ports: (operation) => request({ operation }),
    preview: (graph, preview = []) => request({ graph: JSON.stringify(graph), preview }),
    compile: (graph, options = {}) =>
      graph.nodes?.some((n) => n.operation?.kind === 'camera')
        ? request({ document: JSON.stringify(graph) })
        : request({ graph: JSON.stringify(graph), options }),
  };
}

// Three UTF-8 files with fixed ASCII names, stored without compression. BAE
// accepts standard ZIP archives. Keep manifest metadata outside the archive.
export function pack({ manifest, shader, locale }) {
  const files = { 'bae-plugin.toml': manifest, 'graph.wgsl': shader, 'locales/zh-CN.toml': locale };
  const parts = [],
    directory = [];
  let offset = 0,
    length = 0;
  for (const [name, source] of Object.entries(files)) {
    const body = text.encode(source),
      path = text.encode(name);
    let crc = 0xffffffff;
    for (const b of body) {
      crc ^= b;
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    const local = new Uint8Array(30 + path.length),
      header = new DataView(local.buffer);
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true);
    header.setUint32(14, ~crc, true);
    header.setUint32(18, body.length, true);
    header.setUint32(22, body.length, true);
    header.setUint16(26, path.length, true);
    local.set(path, 30);
    const record = new Uint8Array(46 + path.length),
      field = new DataView(record.buffer);
    field.setUint32(0, 0x02014b50, true);
    field.setUint16(4, 20, true);
    record.set(local.subarray(4, 30), 6);
    field.setUint32(42, offset, true);
    record.set(path, 46);
    directory.push(record);
    length += record.length;
    parts.push(local, body);
    offset += local.length + body.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, directory.length, true);
  end.setUint16(10, directory.length, true);
  end.setUint32(12, length, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end], { type: 'application/zip' });
}
