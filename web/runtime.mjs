/**
 * Services are selected at the entry point for one editor document.
 * See integration/runtime-adapter-426/RUNTIME-ADAPTER.md for the contracts.
 */
export function defineRuntime({id, loadCore, examples, preview, files, effectExport, tools,
  project, hostPreview, exchange}) {
  const capabilities = Object.freeze({
    examples: !!examples,
    preview: !!preview,
    openFile: !!files?.bindOpen,
    saveFile: !!files?.write,
    effectExport: !!effectExport,
    tools: !!tools,
    projectRead: typeof project?.readSnapshot === 'function',
    hostPreview: typeof hostPreview?.open === 'function',
    textExchange: !!exchange,
  });
  return Object.freeze({id, capabilities, loadCore, examples, preview, files, effectExport, tools,
    project, hostPreview, exchange});
}
