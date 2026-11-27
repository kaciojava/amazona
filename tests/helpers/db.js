// Funções de apoio para os testes que usam o banco MongoDB de verdade.
import mongoose from 'mongoose';

export const TEST_DB_URL =
  process.env.MONGODB_URL || 'mongodb://127.0.0.1:27017/amazona_test';

// Trava de segurança: nunca limpar um banco que não seja de teste.
function assertTestDb() {
  const name = new URL(TEST_DB_URL).pathname.replace('/', '');
  if (!name.includes('test')) {
    throw new Error(
      `Recusando limpar o banco "${name}". O nome precisa conter "test".`
    );
  }
}

export async function connectDb() {
  assertTestDb();
  await mongoose.connect(TEST_DB_URL);
}

export async function clearDb() {
  assertTestDb();
  const collections = Object.values(mongoose.connection.collections);
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

export async function disconnectDb() {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}
