import { isServerReady, readPort, startBackgroundServer } from './server-util.mjs';

async function main() {
  const port = readPort();
  if (await isServerReady(port)) return;
  startBackgroundServer();
}

main().catch(() => {
  process.exit(0);
});
