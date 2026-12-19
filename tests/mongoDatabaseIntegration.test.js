import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { validateDatabaseEnvironmentIsolation, validateActualConnectedDatabase } from '../server/db/databaseIsolation.js';

const uri = process.env.MONGODB_TEST_URI;

test('real MongoDB test connection is restricted to akesevai_test and supports isolated CRUD', {
  skip: !uri ? 'MONGODB_TEST_URI is not configured; live MongoDB integration runs only in CI service job' : false
}, async () => {
  assert.equal(process.env.NODE_ENV, 'test', 'integration job must run in NODE_ENV=test');
  const preflight = validateDatabaseEnvironmentIsolation({
    uri,
    env: { NODE_ENV: 'test' },
    exitOnError: false
  });
  assert.equal(preflight.targetDb, 'akesevai_test');

  const connection = await mongoose.createConnection(uri, {
    serverSelectionTimeoutMS: 12000,
    maxPoolSize: 2
  }).asPromise();

  try {
    const actualDbName = connection.db.databaseName;
    validateActualConnectedDatabase({
      connectedDbName: actualDbName,
      appEnv: 'test',
      exitOnError: false
    });
    assert.equal(actualDbName, 'akesevai_test');

    const schema = new mongoose.Schema({
      marker: { type: String, required: true, unique: true },
      status: { type: String, required: true }
    }, { versionKey: false, collection: 'ci_notification_api_smoke' });
    const Model = connection.model('CiNotificationApiSmoke', schema);

    await Model.deleteMany({});
    const created = await Model.create({ marker: 'isolated-ci-record', status: 'pending' });
    assert.equal(created.status, 'pending');

    const updated = await Model.findOneAndUpdate(
      { marker: 'isolated-ci-record' },
      { $set: { status: 'published' } },
      { new: true }
    ).lean();
    assert.equal(updated.status, 'published');

    const count = await Model.countDocuments({ marker: 'isolated-ci-record', status: 'published' });
    assert.equal(count, 1);

    const deleted = await Model.deleteOne({ marker: 'isolated-ci-record' });
    assert.equal(deleted.deletedCount, 1);
  } finally {
    await connection.close();
  }
});
