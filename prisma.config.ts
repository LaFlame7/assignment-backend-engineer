import 'dotenv/config';
import { defineConfig } from 'prisma/config';

// Connection URL for the CLI/Migrate. The runtime client uses a driver adapter.
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DATABASE_URL'],
  },
});
