import 'reflect-metadata';
import { connect, disconnect, model } from 'mongoose';

import { envValidationSchema } from '../../src/config/env.validation';

async function main(): Promise<void> {
  const { error, value: env } = envValidationSchema.validate(process.env, {
    abortEarly: false,
    allowUnknown: true,
  });
  if (error) {
    console.error('Invalid environment variables:', error.message);
    process.exit(1);
  }

  await connect(env.MONGODB_URI);

  const UserModel = model<{ role?: string; active?: boolean }>('User');

  const filter = { role: { $exists: false } };
  const update = { $set: { role: 'customer', active: true } };
  const result = await UserModel.updateMany(filter, update).exec();

  console.log(
    `default-role migration: matched=${result.matchedCount} modified=${result.modifiedCount}`,
  );

  await disconnect();
}

main().catch(async (err) => {
  console.error('Migration failed:', err);
  try {
    await disconnect();
  } catch {
    /* noop */
  }
  process.exit(1);
});
