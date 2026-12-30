import { createRealtimeServer } from './realtime.js';

/** Mounts the Socket.IO live server on Vite's own HTTP server, so `npm run dev` supports live play too. */
export function realtimePlugin() {
  let realtime = null;
  const attach = (server) => {
    if (realtime || !server.httpServer) return;
    realtime = createRealtimeServer(server.httpServer);
    server.httpServer.once('close', () => {
      try { realtime?.io.close(); } catch { /* already closing */ }
      realtime = null;
    });
  };
  return {
    name: 'island-live-realtime',
    configureServer(server) { attach(server); },
    configurePreviewServer(server) { attach(server); },
  };
}
