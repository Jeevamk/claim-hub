// env must be imported first: it loads .env and fails fast on bad configuration.
import { env } from "../config/env";
import mongoose from "mongoose";
import { connectDB, disconnectDB } from "../config/db";
import { DEMO_PASSWORD, ORGANIZATIONS, SUPER_ADMIN } from "./catalog";
import { resetDatabase, seedDatabase } from "./seeder";

/**
 * npm run seed: wipes the configured database and fills it with demo data.
 * Refuses to run against production.
 */
const main = async () => {
  if (env.NODE_ENV === "production") {
    console.error("Refusing to seed: NODE_ENV is production and seeding deletes all data.");
    process.exit(1);
  }

  await connectDB();
  console.log(`Seeding database "${mongoose.connection.name}" (all existing data is replaced)...`);

  const started = Date.now();
  await resetDatabase();
  const counts = await seedDatabase({ log: (message) => console.log(`  ${message}`) });

  console.log(`\nDone in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  console.table(counts);

  console.log(`Demo logins (password for everyone: ${DEMO_PASSWORD})`);
  console.table([
    { organization: "(platform)", role: "super_admin", email: SUPER_ADMIN.email },
    ...ORGANIZATIONS.flatMap((organization) =>
      organization.people.map((person) => ({ organization: organization.name, role: person.role, email: person.email })),
    ),
  ]);
};

main()
  .catch((error) => {
    console.error("Seeding failed:", error?.details ? { message: error.message, details: error.details } : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectDB());
