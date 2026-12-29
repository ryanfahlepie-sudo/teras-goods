// A fixed window of 60 requests a minute for each visitor address, kept in this server's memory. A site that runs
// several copies, as serverless hosts do, has one count per copy.

const LIMIT = 60;
const WINDOW_MS = 60_000;
const MAX_ADDRESSES = 10_000;

export function createRateLimit() {
  const windows = new Map<string, { start: number; count: number }>();
  // Counts one request. Returns 0 when it may pass, or the seconds to wait when it may not.
  return (request: Request, now = Date.now()): number => {
    // X-Real-IP is set by Vercel and nginx, which overwrite whatever the visitor sent.
    const address = request.headers.get('x-real-ip') ?? 'unknown';
    // A Map keeps the order the windows started in, so the ended ones are at the front.
    for (const [key, window] of windows) {
      if (now - window.start < WINDOW_MS) break;
      windows.delete(key);
    }
    let window = windows.get(address);
    if (!window) {
      if (windows.size >= MAX_ADDRESSES) return WINDOW_MS / 1000;
      window = { start: now, count: 0 };
      windows.set(address, window);
    }
    window.count += 1;
    return window.count <= LIMIT ? 0 : Math.ceil((window.start + WINDOW_MS - now) / 1000);
  };
}
