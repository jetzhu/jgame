// A PyRunner port backed by a Node worker thread (the browser uses a Web Worker).
import { Worker } from 'node:worker_threads';

export function nodePort() {
  return () => {
    const w = new Worker(new URL('./node-worker.mjs', import.meta.url));
    return {
      post: (msg) => w.postMessage(msg),
      onMessage: (cb) => w.on('message', cb),
      terminate: () => w.terminate(),
    };
  };
}
