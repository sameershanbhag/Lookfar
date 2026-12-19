// The bridge exposed by src/preload/index.ts.
interface LookfarBridge {
  invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T>;
  on(channel: string, listener: (...args: unknown[]) => void): () => void;
}

interface Window {
  lookfar: LookfarBridge;
}
