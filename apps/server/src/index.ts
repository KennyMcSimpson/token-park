import { createParkServer } from './server.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

async function main(): Promise<void> {
  const server = await createParkServer();

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceExit = setTimeout(() => {
      console.warn('[TokenPark] Shutdown timeout reached, forcing exit');
      process.exit(0);
    }, 4000);
    forceExit.unref?.();
    await server.close();
    clearTimeout(forceExit);
    process.exit(0);
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  await server.app.listen({ port: PORT, host: HOST });
  console.log(`[TokenPark] Server listening on http://${HOST}:${PORT}`);
}

main().catch((err) => {
  console.error('[TokenPark] Fatal startup error:', err);
  process.exit(1);
});
