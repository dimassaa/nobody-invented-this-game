import { runPipeline } from './js/search.js';

self.onmessage = (event) => {
  try {
    const result = runPipeline({
      seed: event.data?.seed,
      onProgress: (progress) => self.postMessage({ type: 'progress', progress }),
    });
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error?.message || error), stack: error?.stack });
  }
};
