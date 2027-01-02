// A new, unwired node can fail while Color Output still renders, or vice
// versa. Isolate synchronous graph errors as well as backend rejections.
export async function prepareFrames(app, backend, port, edit, hasSink) {
  const prepare = async (target) => backend.prepare(app.preview(target, edit));
  const jobs = [prepare(port)];
  if (port.length && hasSink) jobs.push(prepare([]));
  const [branch, sink] = await Promise.allSettled(jobs);
  return { branch, final: port.length ? sink?.value : branch.value };
}
