// Local WGSL edits lower to the existing named ports supported by both
// desktop builds. No replacement of the whole operation is required by AI.
const number = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?f?$/;

function scalar(s) {
  const v = Number(s.replace(/f$/, ''));
  if (!number.test(s) || !Number.isFinite(v) || Math.abs(v) > 1e7)
    throw Error('请选择完整数值或常量向量');
  return v;
}
function constant(s) {
  const vector = s.match(/^vec([234])f\s*\(([^()]*)\)$/);
  if (!vector) return { type: 'float', default: scalar(s) };
  const width = Number(vector[1]);
  let values = vector[2].split(',').map((x) => scalar(x.trim()));
  if (values.length === 1) values = Array(width).fill(values[0]);
  if (values.length !== width) throw Error('向量分量数不匹配');
  if (width === 4 && values.some((v) => v < 0 || v > 1)) throw Error('颜色分量范围为 0 到 1');
  return { type: ['vec2', 'vec3', 'color'][width - 2], default: values };
}

// Only match complete tokens. An exponent, matrix column, identifier or
// binary minus is not an independent constant.
function occurrences(source, literal) {
  const offsets = [];
  for (
    let start = source.indexOf(literal);
    start >= 0;
    start = source.indexOf(literal, start + literal.length)
  ) {
    const head = source.slice(0, start);
    const tail = source.slice(start + literal.length);
    if (/[\w.]$/.test(head) || /^\w/.test(tail) || (tail.startsWith('.') && !literal.endsWith(')')))
      continue;
    if (/\[\s*$/.test(head) || /[\d.]e[+-]$/i.test(head)) continue;
    if (literal.startsWith('-') && /[\w.)\]]\s*$/.test(head)) continue;
    offsets.push(start);
  }
  return offsets;
}

export function literalSelection(text, start, end) {
  const s = text.slice(start, end);
  const literal = s.trim();
  if (!literal) throw Error('请先选中一个数值或常量向量，例如 2.0 或 vec2f(0.5, 0.5)');
  const value = constant(literal);
  const index = start + s.indexOf(literal);
  const occurrence = occurrences(text, literal).indexOf(index) + 1;
  if (!occurrence) throw Error('请选中完整的常量，不含运算符或矩阵下标');
  return { literal, occurrence, type: value.type };
}

function outputPort(op, output) {
  if (op.kind !== 'wgsl') throw Error('请选择 WGSL 节点');
  if (!op.outputs?.length && output === 'color') return op;
  const port = op.outputs?.find((p) => p.key === output);
  if (!port) throw Error('找不到 WGSL 输出 ' + output);
  return port;
}
export function changeExpression(op, { output, expression }) {
  if (typeof expression !== 'string' || !expression.trim() || expression.length > 2048)
    throw Error('请提供有效的 WGSL 表达式');
  outputPort(op, output).expression = expression;
}
export function extractControl(
  op,
  { output, literal, occurrence, key, name, english_name, range },
) {
  if (
    typeof key !== 'string' ||
    !/^[A-Za-z][A-Za-z0-9_]{0,47}$/.test(key) ||
    ['uv', 'time'].includes(key)
  )
    throw Error('键名应以英文字母开头，不能使用 uv 或 time');
  if (typeof literal !== 'string' || !literal.trim() || literal.length > 2048)
    throw Error('请指定要提取的常量');
  const port = outputPort(op, output);
  const input = { key, ...constant(literal), expose: true };
  const source = port.expression;
  const offsets = occurrences(source, literal);
  if (!offsets.length) throw Error('未找到完整常量 ' + literal);
  if (occurrence === undefined && offsets.length > 1)
    throw Error('存在多个相同常量，请用 occurrence 指定第几个，从 1 开始');
  const i = occurrence ?? 1;
  if (!Number.isInteger(i) || i < 1 || i > offsets.length) throw Error('常量序号无效');
  const start = offsets[i - 1];
  const inputs = op.inputs ?? (op.input ? [{ key: 'color', type: 'color' }] : []);
  if (inputs.length >= 32) throw Error('WGSL 最多支持 32 个输入');
  if (inputs.some((p) => p.key === key)) throw Error('输入键名已经存在');
  if (name !== undefined) input.name = name;
  if (english_name !== undefined) input.english_name = english_name;
  if (range !== undefined) {
    if (
      input.type !== 'float' ||
      !Array.isArray(range) ||
      range.length !== 2 ||
      !range.every(Number.isFinite) ||
      range[0] >= range[1] ||
      input.default < range[0] ||
      input.default > range[1]
    )
      throw Error('滑块范围应包含原始数值，且最小值小于最大值');
    input.range = [...range];
  }
  const expression = source.slice(0, start) + key + source.slice(start + literal.length);
  if (expression.length > 2048) throw Error('提取后表达式超过 2048 字节');
  const outputs = op.outputs?.length
    ? op.outputs.map((p) => (p === port ? { ...p, expression } : p))
    : [{ key: 'color', type: 'color', expression }];
  return { kind: 'wgsl', inputs: [...inputs, input], outputs };
}
