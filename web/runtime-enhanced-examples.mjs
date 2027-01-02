import { prepareTemplate, templates } from './graph.mjs';

export { templates };

export function loadExample(key) {
  return prepareTemplate(key, async (file) => {
    const response = await fetch('./graphs/' + file);
    if (!response.ok) throw Error('加载示例失败');
    return response.json();
  });
}
