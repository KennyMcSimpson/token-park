import { createParkServer } from './server.js';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

async function main(): Promise<void> {
  const server = await createParkServer();

  const shutdown = async () => {
    await server.close();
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
