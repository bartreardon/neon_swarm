// Frame timing. Browsers cap requestAnimationFrame at the display refresh rate, so FPS alone can't
// show headroom above 60/120 Hz. "cpu" is the time our update + render calls take; "gpu" comes from
// EXT_disjoint_timer_query_webgl2 where the browser offers it (Chrome does, Safari doesn't).
export function createPerf(renderer) {
  const N = 240;
  const frame = new Float32Array(N);
  const work = new Float32Array(N);
  let i = 0, filled = 0, last = 0, t0 = 0;

  const gl = renderer.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  let query = null, queryRunning = false, gpuMs = null;

  function pollGpu() {
    if (!query || queryRunning) return;
    if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpuMs = gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
    gl.deleteQuery(query);
    query = null;
  }

  return {
    hasGpuTimer: !!ext,

    begin(now) {
      if (last) frame[i] = now - last;
      last = now;
      t0 = now;
      if (ext) {
        pollGpu();
        if (!query) { query = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, query); queryRunning = true; }
      }
    },

    end(now) {
      if (queryRunning) { gl.endQuery(ext.TIME_ELAPSED_EXT); queryRunning = false; }
      work[i] = now - t0;
      i = (i + 1) % N;
      filled = Math.min(filled + 1, N);
    },

    stats() {
      const n = Math.max(1, filled - 1);
      const frames = Array.from(frame.subarray(0, filled)).filter((x) => x > 0).sort((a, b) => a - b);
      const avg = frames.reduce((s, x) => s + x, 0) / Math.max(1, frames.length);
      const worst = frames[Math.floor(frames.length * 0.99)] ?? 0;
      const cpu = work.subarray(0, filled).reduce((s, x) => s + x, 0) / n;
      return { fps: avg ? 1000 / avg : 0, avg, worst, cpu, gpu: gpuMs };
    },
  };
}
