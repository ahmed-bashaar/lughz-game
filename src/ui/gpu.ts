let gpu: boolean | undefined;

/** False when WebGL is missing or drawn in software (no GPU): the 3D board would crawl there, so it isn't offered. */
export function hasGpu() {
  if (gpu !== undefined) return gpu;
  const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(gl!.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gpu = !!gl && !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return gpu;
}
