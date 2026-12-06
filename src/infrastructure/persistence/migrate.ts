import { createDbFromEnv } from './drizzle/client.js';

const handle = createDbFromEnv();
try {
  await handle.migrate();
  console.log('Migrations aplicadas.');
} finally {
  await handle.close();
}
