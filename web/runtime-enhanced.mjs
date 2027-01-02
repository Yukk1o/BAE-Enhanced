import { startEditor } from './app.mjs';
import { compiler } from './compiler.mjs';
import { renderer } from './preview.mjs';
import { loadExample, templates } from './runtime-enhanced-examples.mjs';
import { tools, register, connectionHelp } from './tools.mjs';
import { defineRuntime } from './runtime.mjs';

function download(name, blob) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function bindOpen({ trigger, revision, receive, onError }) {
  const input = document.getElementById('file');
  trigger.onclick = () => input.click();
  input.onchange = async event => {
    const base = revision();
    try {
      const file = event.target.files[0];
      if (!file) return;
      if (file.size > 524288) throw Error('文件过大');
      const data = JSON.parse(await file.text());
      if (revision() === base) receive(data);
    } catch (error) {
      if (revision() === base) onError(error);
    } finally {
      event.target.value = '';
    }
  };
}

const runtime = defineRuntime({
  id: 'enhanced-web',
  loadCore: () => fetch('./graph.wasm').then(r => r.arrayBuffer()).then(compiler),
  examples: {
    titles: templates,
    initial() {
      const key = new URLSearchParams(location.search).get('template');
      return loadExample(Object.hasOwn(templates, key) ? key : 'tidal-light');
    },
    load: loadExample,
  },
  preview: { renderer, initialMessage: '正在初始化 WebGPU…' },
  files: {
    bindOpen,
    write({ name, text }) {
      download(name, new Blob([text], { type: 'application/json' }));
    },
  },
  effectExport: {
    write(editor) {
      const blob = editor.plugin();
      const file = editor.current.graph.id + '.baeplugin';
      download(file, blob);
      return { file, bytes: blob.size, matchName: editor.status().matchName, downloadRequested: true };
    },
  },
  tools: {
    shortcut: ['WebMCP', '选中节点后复制局部编辑指令'],
    label: count => count ? `${count} 个工具已注册` : '查看 WebMCP 启用方法',
    connect: ({ editor, snapshot, exportEffect, scope }) =>
      register(tools(editor, snapshot, exportEffect, scope)),
    help: connectionHelp,
  },
});

const ready = startEditor(runtime).catch(error => {
  document.getElementById('status').textContent = '初始化失败 · ' + error.message;
  console.error(error);
});
document.modelContext?.waitForToolsUntil?.(ready);
