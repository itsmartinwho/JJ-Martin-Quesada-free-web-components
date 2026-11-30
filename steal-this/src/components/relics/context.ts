/*
 * A WebGL2 context for one of /steal-this's two canvases, or none.
 *
 * Try high-performance without major caveat first, then fall back to allowing
 * caveats (e.g. Safari/macOS Low Power Mode or integrated GPU fallback) while
 * still rejecting true CPU software rasterizers (SwiftShader, llvmpipe, VMs)
 * by renderer string — so real hardware GPUs never drop into the CSS fallback
 * unnecessarily.
 */

const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

export function makeContext(canvas: HTMLCanvasElement, attributes: WebGLContextAttributes): WebGL2RenderingContext | null {
  let gl = canvas.getContext("webgl2", {
    ...attributes,
    powerPreference: "high-performance",
    failIfMajorPerformanceCaveat: true,
  });
  if (!gl) {
    gl = canvas.getContext("webgl2", {
      ...attributes,
      powerPreference: "default",
      failIfMajorPerformanceCaveat: false,
    });
  }
  if (!gl) return null;
  let renderer = String(gl.getParameter(gl.RENDERER) ?? "");
  if (/^webkit webgl$/i.test(renderer)) {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? "");
  }
  if (SOFTWARE.test(renderer)) {
    loseContext(gl);
    return null;
  }
  return gl;
}

export function loseContext(gl: WebGL2RenderingContext) {
  gl.getExtension("WEBGL_lose_context")?.loseContext();
}
