// server/ingestion/step2164SecurityRemediation.test.mjs
// Offline Automated Security, OTP Concurrency, Option A Payment Policy & Auth Remediation Suite
// Covers STEP 2.164 (FAIL-1, FAIL-2, FAIL-3A/B/C), STEP 2.166 (AUD-01..AUD-06), and STEP 2.168 (F-2167-1..F-2167-9).
// Strictly local mocks & synthetic QA data only: zero live SMS, zero live payments, zero hosted DB connections.

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

import {
  app,
  createOtpRouteHandlers,
  createVaultRouteHandlers,
  createApplicationRouteHandlers,
  createTokenRequestHandler,
  createPaymentWebhookHandler,
  createLiveQueueSettingsHandlers,
  resolveStrictPaymentPolicy,
  isTestOtpAllowed,
  timingSafeEqualHex,
  signCustomerToken,
  verifyTrackingToken,
  activeAdminTokensSet
} from '../../server.js';
import {
  evaluateOtpSendResult,
  resolveOtpStepAfterSend,
  extractVerifiedOtpToken
} from '../../src/utils/otpFlowHelper.js';
import {
  ONLINE_PAYMENT_ENABLED,
  ONLINE_PAYMENT_POLICY,
  PAYMENT_DISABLED_NOTICE_EN,
  PAYMENT_DISABLED_NOTICE_TA,
  STAGING_PAYMENT_WARNING_EN,
  STAGING_PAYMENT_WARNING_TA,
  resolvePaymentEnvironmentState,
  sanitizePublicLiveQueueSettings,
  canLookupTokensByPhone
} from '../../src/utils/paymentSafety.js';
import { fetchTokensByPhoneMongo, saveCustomerProfileMongo } from '../../src/utils/mongoService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../..');
const readRepoFile = (relPath) => fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');

function createMockRes() {
  const result = { statusCode: 200, body: null, headers: {} };
  const res = {
    status(code) {
      result.statusCode = code;
      return res;
    },
    setHeader(k, v) {
      result.headers[k] = v;
      return res;
    },
    json(payload) {
      result.body = payload;
      return res;
    }
  };
  return { res, result };
}

function matchesMongoFilter(doc, filter) {
  if (!filter || typeof filter !== 'object') return true;
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or') {
      if (!cond.some((sub) => matchesMongoFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$and') {
      if (!cond.every((sub) => matchesMongoFilter(doc, sub))) return false;
      continue;
    }
    const val = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !Array.isArray(cond)) {
      if ('$ne' in cond && val === cond.$ne) return false;
      if ('$gt' in cond) {
        if (val === null || val === undefined) return false;
        const a = val instanceof Date ? val.getTime() : Number(val);
        const b = cond.$gt instanceof Date ? cond.$gt.getTime() : Number(cond.$gt);
        if (!(a > b)) return false;
      }
      if ('$lt' in cond) {
        if (val === null || val === undefined) return false;
        const a = val instanceof Date ? val.getTime() : Number(val);
        const b = cond.$lt instanceof Date ? cond.$lt.getTime() : Number(cond.$lt);
        if (!(a < b)) return false;
      }
      if ('$in' in cond && !cond.$in.includes(val)) return false;
    } else if (val !== cond) {
      return false;
    }
  }
  return true;
}

/**
 * In-memory Mongoose-compatible model supporting:
 * - Atomic $set & $inc in findOneAndUpdate
 * - Unique index E11000 enforcement
 * - Optional async interleaving ticks for genuine Promise.all concurrency testing
 * - Write-count telemetry for asserting zero DB mutations on rejected requests
 */
function createInMemoryModel(initialDocs = [], { uniqueFields = [], yieldOnRead = false, failFirstUpsertDuplicateKey = false } = {}) {
  let idSeq = 1;
  let duplicateKeyArmed = Boolean(failFirstUpsertDuplicateKey);
  const rows = initialDocs.map((d) => ({ _id: d._id || `mock_${idSeq++}`, ...structuredClone(d) }));
  const stats = { writes: 0, deletes: 0, reads: 0, deleteFilters: [], updateFilters: [] };

  const enforceUnique = (candidate, excludeId) => {
    for (const field of uniqueFields) {
      const val = candidate[field];
      if (val === undefined || val === null || val === '') continue;
      const conflict = rows.find((r) => r._id !== excludeId && r[field] === val);
      if (conflict) {
        const err = new Error(`E11000 duplicate key error on ${field}`);
        err.code = 11000;
        throw err;
      }
    }
  };

  const wrapDoc = (raw) => {
    if (!raw) return null;
    const doc = raw;
    doc.save = async () => {
      enforceUnique(doc, doc._id);
      stats.writes += 1;
      const idx = rows.findIndex((r) => r._id === doc._id);
      if (idx >= 0) rows[idx] = doc;
      else rows.push(doc);
      return doc;
    };
    doc.toObject = () => {
      const clone = { ...doc };
      delete clone.save;
      delete clone.toObject;
      return structuredClone(clone);
    };
    return doc;
  };

  function ModelCtor(data) {
    const obj = { _id: `mock_${idSeq++}`, ...structuredClone(data) };
    return wrapDoc(obj);
  }

  ModelCtor._rows = rows;
  ModelCtor._stats = stats;

  ModelCtor.findOne = (filter = {}) => {
    const exec = async () => {
      stats.reads += 1;
      if (yieldOnRead) await new Promise((r) => setTimeout(r, 2));
      const found = rows.find((r) => matchesMongoFilter(r, filter)) || null;
      return found ? wrapDoc(found) : null;
    };
    const promise = exec();
    promise.lean = async () => {
      const doc = await promise;
      return doc ? structuredClone(doc.toObject()) : null;
    };
    promise.maxTimeMS = () => promise;
    return promise;
  };

  ModelCtor.findOneAndUpdate = (filter = {}, update = {}, options = {}) => {
    const exec = async () => {
      if (duplicateKeyArmed && options.upsert) {
        duplicateKeyArmed = false;
        const err = new Error('E11000 duplicate key error on upsert race');
        err.code = 11000;
        throw err;
      }

      let found = rows.find((r) => matchesMongoFilter(r, filter)) || null;
      let inserted = false;
      if (!found && options.upsert) {
        found = { _id: `mock_${idSeq++}` };
        inserted = true;
      }
      if (found) {
        const nextDoc = { ...found };
        if (update.$set) {
          Object.assign(nextDoc, structuredClone(update.$set));
        } else if (!update.$inc) {
          Object.assign(nextDoc, structuredClone(update));
        }
        if (update.$inc) {
          for (const [k, delta] of Object.entries(update.$inc)) {
            nextDoc[k] = Number(nextDoc[k] || 0) + Number(delta);
          }
        }
        enforceUnique(nextDoc, found._id);
        Object.assign(found, nextDoc);
        if (inserted) rows.push(found);
        stats.writes += 1;
      }
      return found ? wrapDoc(found) : null;
    };
    const promise = exec();
    promise.lean = async () => {
      const doc = await promise;
      return doc ? structuredClone(doc.toObject()) : null;
    };
    return promise;
  };

  ModelCtor.findOneAndDelete = async (filter = {}) => {
    const idx = rows.findIndex((r) => matchesMongoFilter(r, filter));
    if (idx < 0) return null;
    const [removed] = rows.splice(idx, 1);
    stats.deletes += 1;
    return wrapDoc(removed);
  };

  ModelCtor.deleteOne = async (filter = {}) => {
    const idx = rows.findIndex((r) => matchesMongoFilter(r, filter));
    if (idx >= 0) {
      rows.splice(idx, 1);
      stats.deletes += 1;
    }
    return { deletedCount: idx >= 0 ? 1 : 0 };
  };

  ModelCtor.deleteMany = async (filter = {}) => {
    stats.deleteFilters.push(structuredClone(filter));
    const before = rows.length;
    for (let i = rows.length - 1; i >= 0; i -= 1) {
      if (matchesMongoFilter(rows[i], filter)) rows.splice(i, 1);
    }
    const deletedCount = before - rows.length;
    stats.deletes += deletedCount;
    return { deletedCount };
  };

  ModelCtor.updateMany = async (filter = {}, update = {}) => {
    stats.updateFilters.push(structuredClone(filter));
    let modifiedCount = 0;
    for (const row of rows) {
      if (!matchesMongoFilter(row, filter)) continue;
      if (update.$pull?.documents) {
        const target = update.$pull.documents;
        row.documents = (row.documents || []).filter((doc) => (
          (target.id && doc.id !== target.id) || (target.url && doc.url !== target.url)
        ));
      }
      modifiedCount += 1;
    }
    stats.writes += modifiedCount;
    return { modifiedCount };
  };

  ModelCtor.create = async (doc) => {
    const candidate = { _id: `mock_${idSeq++}`, ...structuredClone(doc) };
    enforceUnique(candidate, candidate._id);
    const created = wrapDoc(candidate);
    rows.push(created);
    stats.writes += 1;
    return created;
  };

  return ModelCtor;
}


// =========================================================================
// OWNER-SCOPED DOCUMENT DELETE REGRESSION
// =========================================================================

test('Customer document deletion is scoped to the authenticated owner even when document IDs collide', async () => {
  const DocumentModelRef = createInMemoryModel([
    { id: 'DOC-COLLISION-1', url: 'https://files.example/shared', customerPhone: '9000001111' },
    { id: 'DOC-COLLISION-1', url: 'https://files.example/shared', customerPhone: '9000002222' }
  ]);
  const CustomerModel = createInMemoryModel([
    { phone: '9000001111', documents: [{ id: 'DOC-COLLISION-1', url: 'https://files.example/shared' }] },
    { phone: '9000002222', documents: [{ id: 'DOC-COLLISION-1', url: 'https://files.example/shared' }] }
  ]);
  const handlers = createVaultRouteHandlers({
    CustomerModel,
    DocumentModelRef,
    AdminAuthModel: createInMemoryModel(),
    adminTokensSet: new Set()
  });
  const customerToken = signCustomerToken('9000001111');
  const response = createMockRes();

  await handlers.deleteDocument({
    params: { id: 'DOC-COLLISION-1' },
    headers: { 'x-customer-token': customerToken }
  }, response.res);

  assert.equal(response.result.statusCode, 200);
  assert.equal(DocumentModelRef._stats.deleteFilters.length, 1);
  const documentDeleteFilter = DocumentModelRef._stats.deleteFilters[0];
  assert.equal(matchesMongoFilter(DocumentModelRef._rows[0] || { customerPhone: '9000002222', id: 'DOC-COLLISION-1' }, documentDeleteFilter), false,
    'A duplicate document belonging to another customer must not match the delete filter.');
  assert.equal(matchesMongoFilter({ id: 'DOC-COLLISION-1', customerPhone: '9000001111' }, documentDeleteFilter), true,
    'The authenticated owner document must match the delete filter.');
  assert.ok(CustomerModel._stats.updateFilters.length >= 1);
  for (const filter of CustomerModel._stats.updateFilters) {
    assert.equal(matchesMongoFilter({ phone: '9000002222' }, filter), false,
      'Embedded documents belonging to another customer must not be updated.');
    assert.equal(matchesMongoFilter({ phone: '9000001111' }, filter), true,
      'Only the authenticated owner customer record may be updated.');
  }
});

// =========================================================================
// 1. FAIL-1 — OTP FALSE SUCCESS & FRONTEND DELIVERY FAILURE HANDLING
// =========================================================================

test('FAIL-1 (Backend): Missing SMS gateway returns explicit HTTP 503 failure, never success=true, and persists no OTP session', async () => {
  const OtpSessionModel = createInMemoryModel([], { uniqueFields: ['phone'] });
  const CustomerModel = createInMemoryModel();
  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel,
    dispatchSms: async () => ({ success: false, provider: 'none', error: 'SMS_GATEWAY_NOT_CONFIGURED' }),
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });

  const { res, result } = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000002164', purpose: 'register' } }, res);

  assert.equal(result.statusCode, 503);
  assert.equal(result.body.success, false);
  assert.equal(result.body.error, 'SMS_GATEWAY_NOT_CONFIGURED');
  assert.equal(result.body.deliveryStatus.dispatched, false);
  assert.equal(result.body.deliveryStatus.provider, 'none');
  assert.equal('devDebug' in result.body, false, 'Must never expose devDebug or OTP values');
  assert.equal(OtpSessionModel._rows.length, 0);
  assert.equal(OtpSessionModel._stats.writes, 0);
  assert.doesNotMatch(result.body.message, /வெற்றிகரமாக அனுப்பப்பட்டது|successfully sent/i);
});

test('FAIL-1 (Backend): Provider dispatch failure returns explicit HTTP 502 failure without leaking provider secrets/raw errors', async () => {
  const OtpSessionModel = createInMemoryModel([], { uniqueFields: ['phone'] });
  const CustomerModel = createInMemoryModel();
  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel,
    dispatchSms: async () => ({
      success: false,
      provider: 'fast2sms',
      error: 'Auth key SECRET_API_KEY_999 rejected by upstream https://internal.gateway'
    }),
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });

  const { res, result } = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000002164', purpose: 'track' } }, res);

  assert.equal(result.statusCode, 502);
  assert.equal(result.body.success, false);
  assert.equal(result.body.error, 'SMS_DISPATCH_FAILED');
  assert.equal(result.body.deliveryStatus.dispatched, false);
  assert.equal(result.body.deliveryStatus.error, 'SMS_DISPATCH_FAILED');
  assert.equal(JSON.stringify(result.body).includes('SECRET_API_KEY_999'), false);
  assert.equal(JSON.stringify(result.body).includes('internal.gateway'), false);
  assert.equal(OtpSessionModel._stats.writes, 0);
});

test('FAIL-1 (Frontend): OTP flow helpers & UI components do not advance to Step 2 or show OTP-sent prompt on delivery failure', () => {
  const fail503 = evaluateOtpSendResult({
    success: false,
    error: 'SMS_GATEWAY_NOT_CONFIGURED',
    message: 'SMS OTP சேவை தற்போது கிடைக்கவில்லை. (SMS OTP service is currently unavailable.)',
    deliveryStatus: { dispatched: false, provider: 'none', error: 'SMS_GATEWAY_NOT_CONFIGURED' }
  });
  assert.equal(fail503.ok, false);
  assert.equal(resolveOtpStepAfterSend(1, fail503), 1);

  const legacyFalsePositive = evaluateOtpSendResult({
    success: true,
    message: 'OTP வெற்றிகரமாக அனுப்பப்பட்டது.',
    deliveryStatus: { dispatched: false, provider: 'none', error: 'SMS_GATEWAY_NOT_CONFIGURED' }
  });
  assert.equal(legacyFalsePositive.ok, false);
  assert.equal(resolveOtpStepAfterSend(1, legacyFalsePositive), 1);
  assert.doesNotMatch(legacyFalsePositive.message, /வெற்றிகரமாக அனுப்பப்பட்டது/);

  const validSend = evaluateOtpSendResult({
    success: true,
    resendCooldown: 30,
    deliveryStatus: { dispatched: true, provider: 'fast2sms' }
  });
  assert.equal(validSend.ok, true);
  assert.equal(resolveOtpStepAfterSend(1, validSend), 2);

  assert.equal(extractVerifiedOtpToken({ success: true, verifiedToken: 'verified' }), null);
  assert.equal(extractVerifiedOtpToken({ success: true, customerToken: 'ctok_9000001111_1_abc' }), null);
  assert.equal(extractVerifiedOtpToken({ success: true, verifiedToken: 'ovtok_0123456789abcdef0123456789abcdef' }), 'ovtok_0123456789abcdef0123456789abcdef');

  const otpGateSrc = readRepoFile('src/components/OtpGate.jsx');
  assert.ok(otpGateSrc.includes('evaluateOtpSendResult'));
  assert.ok(otpGateSrc.includes('resolveOtpStepAfterSend'));
  assert.equal(otpGateSrc.includes("|| 'verified'"), false);

  const statusTrackerSrc = readRepoFile('src/components/StatusTracker.jsx');
  assert.ok(statusTrackerSrc.includes('evaluateOtpSendResult'));
  assert.equal(statusTrackerSrc.includes('9600871898'), false);
});

// =========================================================================
// 2. AUD-02 — OTP PHONE-SCOPED CONCURRENCY & DUPLICATE-KEY UPSERT RECOVERY
// =========================================================================

test('AUD-02: Simultaneous cross-purpose OTP sends for the same phone serialize cleanly with exactly ONE SMS dispatch and ONE session', async () => {
  const OtpSessionModel = createInMemoryModel([], { uniqueFields: ['phone'], yieldOnRead: true });
  const CustomerModel = createInMemoryModel();
  let smsDispatchCount = 0;

  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel,
    dispatchSms: async (phone, otp, purpose) => {
      smsDispatchCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { success: true, provider: 'test_mock', messageId: `MOCK-${smsDispatchCount}` };
    },
    generateOtpFn: () => '519283',
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });

  const regCall = createMockRes();
  const trackCall = createMockRes();
  const samePurposeCall = createMockRes();

  // Launch simultaneous cross-purpose (register + track) and duplicate same-purpose requests for the same phone
  await Promise.all([
    handlers.sendOtp({ body: { phone: '9000002166', purpose: 'register' } }, regCall.res),
    handlers.sendOtp({ body: { phone: '9000002166', purpose: 'track' } }, trackCall.res),
    handlers.sendOtp({ body: { phone: '9000002166', purpose: 'register' } }, samePurposeCall.res)
  ]);

  assert.equal(smsDispatchCount, 1, 'Phone-scoped mutex must guarantee at most ONE SMS dispatch across simultaneous cross-purpose requests');
  assert.equal(regCall.result.statusCode, 200);
  assert.equal(samePurposeCall.result.statusCode, 200);
  assert.equal(trackCall.result.statusCode, 429, 'Concurrent cross-purpose request must receive 429 RESEND_COOLDOWN');
  assert.equal(trackCall.result.body.error, 'RESEND_COOLDOWN');
  assert.equal(OtpSessionModel._rows.length, 1, 'Exactly one OtpSession document must exist for the phone');
  assert.equal(OtpSessionModel._rows[0].purpose, 'register');
});

test('AUD-02: Duplicate-key (E11000) upsert race on unique phone index recovers cleanly without HTTP 500 or raw DB error', async () => {
  const existingDoc = {
    phone: '9000002167',
    otpHash: '',
    otpConsumed: true,
    purpose: 'register',
    expiresAt: new Date(Date.now() + 60000)
  };
  const OtpSessionModel = createInMemoryModel([existingDoc], {
    uniqueFields: ['phone'],
    failFirstUpsertDuplicateKey: true
  });
  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel: createInMemoryModel(),
    dispatchSms: async () => ({ success: true, provider: 'test_mock' }),
    generateOtpFn: () => '617283',
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });

  const call = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000002167', purpose: 'register' } }, call.res);
  assert.equal(call.result.statusCode, 200, 'E11000 upsert race must safely recover via non-upsert update');
  assert.equal(OtpSessionModel._rows.length, 1);

  // Confirm otpSchema declares unique: true on phone in server.js
  const serverSrc = readRepoFile('server.js');
  assert.match(serverSrc, /phone:\s*\{\s*type:\s*String,\s*required:\s*true,\s*unique:\s*true,\s*index:\s*true\s*\}/);
});

// =========================================================================
// 3. AUD-03 — OTP VERIFICATION HARDENING, TIMING-SAFE COMPARE, EXPIRY, MAX ATTEMPTS & CONCURRENCY
// =========================================================================

test('AUD-03: timingSafeEqualHex validates constant-time hex comparison safely across edge inputs', () => {
  const h1 = crypto.createHash('sha256').update('sample-a').digest('hex');
  const h2 = crypto.createHash('sha256').update('sample-b').digest('hex');
  assert.equal(timingSafeEqualHex(h1, h1), true);
  assert.equal(timingSafeEqualHex(h1, h2), false);
  assert.equal(timingSafeEqualHex(h1, h1.slice(0, 10)), false);
  assert.equal(timingSafeEqualHex('', ''), false);
  assert.equal(timingSafeEqualHex('zzzz', 'zzzz'), false);
  assert.equal(timingSafeEqualHex(null, h1), false);
});

test('AUD-03: Expired OTP returns 410 OTP_EXPIRED and deletes stale session', async () => {
  let nowMs = Date.parse('2026-12-15T08:00:00Z');
  const OtpSessionModel = createInMemoryModel([], { uniqueFields: ['phone'] });
  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel: createInMemoryModel(),
    dispatchSms: async () => ({ success: true, provider: 'test_mock' }),
    generateOtpFn: () => '482913',
    nowFn: () => nowMs,
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });

  const sendCall = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000002168', purpose: 'register' } }, sendCall.res);
  assert.equal(sendCall.result.statusCode, 200);

  // Advance clock past 5-minute OTP expiry
  nowMs += 6 * 60 * 1000;
  const expiredCall = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000002168', otp: '482913', purpose: 'register' } }, expiredCall.res);
  assert.equal(expiredCall.result.statusCode, 410);
  assert.equal(expiredCall.result.body.success, false);
  assert.equal(expiredCall.result.body.error, 'OTP_EXPIRED');
  assert.equal(OtpSessionModel._rows.length, 0);
});

test('AUD-03: Third failed OTP attempt and simultaneous invalid attempts enforce maxAttempts=3 atomically', async () => {
  const OtpSessionModel = createInMemoryModel([], { uniqueFields: ['phone'], yieldOnRead: true });
  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel: createInMemoryModel(),
    dispatchSms: async () => ({ success: true, provider: 'test_mock' }),
    generateOtpFn: () => '774411',
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });

  // Part A: Sequential 3 wrong attempts -> 400 (2 left), 400 (1 left), 429 (0 left & deleted)
  const s1 = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000002169', purpose: 'register' } }, s1.res);
  assert.equal(s1.result.statusCode, 200);

  const a1 = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000002169', otp: '111111', purpose: 'register' } }, a1.res);
  assert.equal(a1.result.statusCode, 400);
  assert.equal(a1.result.body.attemptsRemaining, 2);

  const a2 = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000002169', otp: '222222', purpose: 'register' } }, a2.res);
  assert.equal(a2.result.statusCode, 400);
  assert.equal(a2.result.body.attemptsRemaining, 1);

  const a3 = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000002169', otp: '333333', purpose: 'register' } }, a3.res);
  assert.equal(a3.result.statusCode, 429);
  assert.equal(a3.result.body.error, 'MAX_ATTEMPTS_EXCEEDED');
  assert.equal(a3.result.body.attemptsRemaining, 0);
  assert.equal(OtpSessionModel._rows.length, 0, 'Session must be deleted upon max attempts');

  // Part B: 5 simultaneous invalid attempts via Promise.all must NEVER exceed 3 attempts
  const s2 = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000002170', purpose: 'register' } }, s2.res);
  assert.equal(s2.result.statusCode, 200);

  const burstCalls = Array.from({ length: 5 }, () => createMockRes());
  await Promise.all(
    burstCalls.map((c, idx) =>
      handlers.verifyOtp({ body: { phone: '9000002170', otp: `00000${idx}`, purpose: 'register' } }, c.res)
    )
  );

  const count400Invalid = burstCalls.filter((c) => c.result.statusCode === 400 && c.result.body.error === 'INVALID_OTP').length;
  const count429OrGone = burstCalls.filter(
    (c) => c.result.statusCode === 429 || (c.result.statusCode === 400 && c.result.body.error === 'OTP_NOT_FOUND')
  ).length;
  assert.equal(count400Invalid, 2, 'Exactly 2 invalid attempts should return INVALID_OTP before the 3rd exhausts maxAttempts');
  assert.equal(count429OrGone, 3, '3rd and subsequent concurrent invalid attempts must fail with 429 or OTP_NOT_FOUND');
  assert.equal(OtpSessionModel._rows.length, 0, 'Exhausted session must be deleted');
});

test('AUD-03 & AUD-06: Concurrent valid OTP verification via Promise.all consumes the OTP strictly ONCE (both register and track)', async () => {
  const OtpSessionModel = createInMemoryModel([], { uniqueFields: ['phone'], yieldOnRead: true });
  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel: createInMemoryModel(),
    dispatchSms: async () => ({ success: true, provider: 'test_mock' }),
    generateOtpFn: () => '839201',
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });

  // 1. Register OTP concurrent verification race
  const sendReg = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000002171', purpose: 'register' } }, sendReg.res);
  assert.equal(sendReg.result.statusCode, 200);

  const regRace = [createMockRes(), createMockRes(), createMockRes()];
  await Promise.all(
    regRace.map((c) =>
      handlers.verifyOtp({ body: { phone: '9000002171', otp: '839201', purpose: 'register' } }, c.res)
    )
  );
  const regWinners = regRace.filter((c) => c.result.statusCode === 200);
  const regLosers = regRace.filter((c) => c.result.statusCode === 400 && c.result.body.error === 'OTP_NOT_FOUND');
  assert.equal(regWinners.length, 1, 'Exactly ONE concurrent register OTP verification may succeed');
  assert.equal(regLosers.length, 2, 'All other concurrent register OTP verifications must fail cleanly');

  // 2. Track OTP concurrent verification race
  const sendTrack = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000002172', purpose: 'track' } }, sendTrack.res);
  assert.equal(sendTrack.result.statusCode, 200);

  const trackRace = [createMockRes(), createMockRes()];
  await Promise.all(
    trackRace.map((c) =>
      handlers.verifyOtp({ body: { phone: '9000002172', otp: '839201', purpose: 'track' } }, c.res)
    )
  );
  assert.equal(trackRace.filter((c) => c.result.statusCode === 200).length, 1);
  assert.equal(trackRace.filter((c) => c.result.statusCode === 400 && c.result.body.error === 'OTP_NOT_FOUND').length, 1);
});

// =========================================================================
// 4. AUD-01 & AUD-04 — CONSISTENT OPTION A PAYMENT-DISABLED POLICY ACROSS ALL ENVIRONMENTS
// =========================================================================

test('AUD-01 & AUD-04 (Backend): Online payment & UPI config writes fail closed across Production, Staging, Development, Test, Missing APP_ENV & Conflicting metadata', async () => {
  assert.equal(ONLINE_PAYMENT_ENABLED, false);

  const envMatrix = [
    { name: 'Production', env: { APP_ENV: 'production', RENDER: 'true', RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com' }, expectedAppEnv: 'production', expectedCode: 'ONLINE_PAYMENT_DISABLED' },
    { name: 'Staging', env: { APP_ENV: 'staging', RENDER: 'true', RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2' }, expectedAppEnv: 'staging', expectedCode: 'STAGING_PAYMENTS_DISABLED' },
    { name: 'Development', env: { APP_ENV: 'development' }, expectedAppEnv: 'development', expectedCode: 'ONLINE_PAYMENT_DISABLED' },
    { name: 'Test', env: { NODE_ENV: 'test' }, expectedAppEnv: 'test', expectedCode: 'ONLINE_PAYMENT_DISABLED' },
    { name: 'Missing APP_ENV with NODE_ENV=production', env: { NODE_ENV: 'production' }, expectedAppEnv: 'unknown', expectedCode: 'ONLINE_PAYMENT_DISABLED' },
    { name: 'Empty env', env: {}, expectedAppEnv: 'development', expectedCode: 'ONLINE_PAYMENT_DISABLED' },
    { name: 'Conflicting metadata (prod + staging service)', env: { APP_ENV: 'production', RENDER: 'true', RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2' }, expectedAppEnv: 'unknown', expectedCode: 'ONLINE_PAYMENT_DISABLED' }
  ];

  const adminToken = 'admin_sess_qa_2166_all_envs';

  for (const scenario of envMatrix) {
    // 1. Policy resolver fails closed
    const policy = resolveStrictPaymentPolicy(scenario.env);
    assert.equal(policy.appEnv, scenario.expectedAppEnv, `${scenario.name}: appEnv mismatch`);
    assert.equal(policy.onlinePaymentAllowed, false, `${scenario.name}: online payment must be disabled`);
    assert.equal(policy.paymentConfigWritable, false, `${scenario.name}: UPI config write must be disabled`);
    assert.equal(policy.webhookAllowed, false, `${scenario.name}: webhook must be disabled`);

    // 2. POST /api/tokens/request fails closed with 503 and ZERO DB writes (even on forged verified=true payload)
    const TokenModel = createInMemoryModel();
    const tokenHandler = createTokenRequestHandler({ TokenModel, env: scenario.env });
    const tokenCall = createMockRes();
    await tokenHandler(
      {
        body: {
          customerName: 'QA Synthetic User',
          phone: '9000002166',
          service: 'Certificates',
          amount: 50,
          utr: '402839482910',
          verified: true,
          paymentStatus: 'VERIFIED'
        }
      },
      tokenCall.res
    );
    assert.equal(tokenCall.result.statusCode, 503, `${scenario.name}: POST /api/tokens/request must return 503`);
    assert.equal(tokenCall.result.body.success, false);
    assert.equal(tokenCall.result.body.paymentEnabled, false);
    assert.equal(tokenCall.result.body.error, scenario.expectedCode);
    assert.equal(TokenModel._rows.length, 0, `${scenario.name}: must save 0 token records`);
    assert.equal(TokenModel._stats.writes, 0, `${scenario.name}: must perform 0 DB writes`);

    // 3. GET /api/settings/live-queue never exposes historical DB UPI ID or merchant mobile; preserves non-payment queue fields & historical DB doc
    const CenterSettingsModel = createInMemoryModel([
      {
        key: 'live_queue_settings',
        status: 'open',
        queueCount: '4',
        waitTime: '10',
        upiId: 'historical-merchant@okicici',
        merchantPhone: '9000009999'
      }
    ]);
    const liveHandlers = createLiveQueueSettingsHandlers({
      CenterSettingsModel,
      resolveAuthFn: async (req) => ({ isAdmin: req?.headers?.['x-admin-token'] === adminToken }),
      env: scenario.env
    });

    const pubGet = createMockRes();
    await liveHandlers.getLiveQueue({ headers: {} }, pubGet.res);
    assert.equal(pubGet.result.statusCode, 200);
    assert.equal(pubGet.result.body.paymentEnabled, false);
    assert.equal(pubGet.result.body.onlinePaymentAvailable, false);
    assert.equal(pubGet.result.body.paymentPolicy, ONLINE_PAYMENT_POLICY);
    assert.equal(pubGet.result.body.upiId, undefined, `${scenario.name}: public live-queue must never expose upiId`);
    assert.equal(pubGet.result.body.merchantPhone, undefined);
    assert.equal(pubGet.result.body.queueCount, '4', `${scenario.name}: non-payment queue data must remain intact`);
    assert.equal(CenterSettingsModel._rows[0].upiId, 'historical-merchant@okicici', 'Historical DB config must not be deleted');

    const adminGet = createMockRes();
    await liveHandlers.getLiveQueue({ headers: { 'x-admin-token': adminToken } }, adminGet.res);
    assert.equal(adminGet.result.body.upiId, undefined, `${scenario.name}: Admin GET must not expose active UPI while Option A disabled`);

    // 4. POST /api/settings/live-queue rejects UPI config writes (403) while allowing Admin non-payment queue updates (200)
    const upiWrite = createMockRes();
    await liveHandlers.postLiveQueue(
      { headers: { 'x-admin-token': adminToken }, body: { status: 'open', upiId: 'new-merchant@okaxis' } },
      upiWrite.res
    );
    assert.equal(upiWrite.result.statusCode, 403, `${scenario.name}: Admin UPI write must be locked under Option A`);
    assert.equal(CenterSettingsModel._stats.writes, 0);

    const queueWrite = createMockRes();
    await liveHandlers.postLiveQueue(
      { headers: { 'x-admin-token': adminToken }, body: { status: 'open', queueCount: '7', waitTime: '12' } },
      queueWrite.res
    );
    assert.equal(queueWrite.result.statusCode, 200, `${scenario.name}: Admin non-payment queue update must continue working`);
    assert.equal(queueWrite.result.body.settings.queueCount, '7');
    assert.equal(queueWrite.result.body.settings.upiId, undefined);

    // 5. Unauthenticated POST /api/settings/live-queue -> 403
    const unauthQueueWrite = createMockRes();
    await liveHandlers.postLiveQueue({ headers: {}, body: { queueCount: '99' } }, unauthQueueWrite.res);
    assert.equal(unauthQueueWrite.result.statusCode, 403);
  }
});

test('AUD-01 (Frontend): Production & Staging UI both fail closed against localStorage/state tampering and contain zero payment QR or UPI deep links', () => {
  // Staging preview with tampered liveQueueSettings
  const stagingTampered = resolvePaymentEnvironmentState({
    hostname: 'akesevai-w9pv-git-integration-s-2940d8-akesevaipalanis-projects.vercel.app',
    vercelEnv: 'preview',
    apiBaseUrl: 'https://akesevai-staging-api-jqp2.onrender.com/api',
    liveQueueSettings: { isStaging: false, paymentEnabled: true, sandboxVerified: true, upiId: 'attacker@okicici' }
  });
  assert.equal(stagingTampered.isStaging, true);
  assert.equal(stagingTampered.paymentEnabled, false);
  assert.equal(stagingTampered.qrGenerationEnabled, false);
  assert.equal(stagingTampered.upiDeepLinkEnabled, false);
  assert.equal(stagingTampered.activeUpiId, '');
  assert.equal(stagingTampered.warningBannerEn, STAGING_PAYMENT_WARNING_EN);
  assert.equal(stagingTampered.warningBannerTa, STAGING_PAYMENT_WARNING_TA);

  // Production domain with tampered liveQueueSettings still fails closed under Option A
  const prodTampered = resolvePaymentEnvironmentState({
    hostname: 'www.akesevai.com',
    vercelEnv: 'production',
    liveQueueSettings: { isStaging: false, appEnv: 'production', paymentEnabled: true, upiId: 'attacker@okicici' }
  });
  assert.equal(prodTampered.isStaging, false);
  assert.equal(prodTampered.paymentEnabled, false);
  assert.equal(prodTampered.qrGenerationEnabled, false);
  assert.equal(prodTampered.upiDeepLinkEnabled, false);
  assert.equal(prodTampered.activeUpiId, '');
  assert.equal(prodTampered.warningBannerEn, PAYMENT_DISABLED_NOTICE_EN);
  assert.equal(prodTampered.warningBannerTa, PAYMENT_DISABLED_NOTICE_TA);

  // Source audit: zero real merchant UPI, zero real merchant mobile, zero payment upi:// links in src/ and server.js
  const filesToAudit = [
    'server.js',
    'src/components/TokenPass.jsx',
    'src/components/CscDigitalHubWidget.jsx',
    'src/components/AdminCenterBannersControl.jsx',
    'src/components/StatusTracker.jsx',
    'src/App.jsx'
  ];
  for (const rel of filesToAudit) {
    const content = readRepoFile(rel);
    assert.equal(content.includes('alakesh.kumar7-1@okicici'), false, `${rel} must not contain hardcoded real merchant UPI ID`);
    assert.equal(content.includes('9600871898'), false, `${rel} must not contain hardcoded real merchant GPay mobile number`);
    assert.equal(content.includes('upi://pay'), false, `${rel} must not contain active upi://pay payment URI`);
  }

  const tokenPassSrc = readRepoFile('src/components/TokenPass.jsx');
  assert.ok(tokenPassSrc.includes('STAGING_PAYMENT_WARNING_EN'));
  assert.ok(tokenPassSrc.includes('PAYMENT_DISABLED_NOTICE_EN'));

  const cscSrc = readRepoFile('src/components/CscDigitalHubWidget.jsx');
  assert.ok(cscSrc.includes('STAGING_PAYMENT_WARNING_EN'));
  assert.ok(cscSrc.includes('PAYMENT_DISABLED_NOTICE_EN'));

  const cleanProd = sanitizePublicLiveQueueSettings({ status: 'open', upiId: 'secret@okicici' }, { appEnv: 'production' });
  assert.equal(cleanProd.upiId, undefined);
  assert.equal(cleanProd.paymentEnabled, false);
  assert.equal(cleanProd.onlinePaymentAvailable, false);
});

test('AUD-06 (Frontend Auth Gate): fetchTokensByPhoneMongo blocks unauthenticated & mismatched lookups, and executes HTTP lookup for authenticated customer & admin', async () => {
  const custTokenOwn = signCustomerToken('9000001111');
  const adminToken = 'admin_sess_test_2166';

  assert.equal(canLookupTokensByPhone({ phone: '9000001111', authHeaders: {} }), false);
  assert.equal(canLookupTokensByPhone({ phone: '9000002222', authHeaders: { 'x-customer-token': custTokenOwn } }), false);
  assert.equal(canLookupTokensByPhone({ phone: '9000001111', authHeaders: { 'x-customer-token': custTokenOwn } }), true);
  assert.equal(canLookupTokensByPhone({ phone: '9000002222', authHeaders: { 'x-admin-token': adminToken } }), true);

  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  const originalSessionStorage = globalThis.sessionStorage;
  const originalLocalStorage = globalThis.localStorage;

  const store = new Map();
  const mockStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k)
  };

  const fetchedUrls = [];
  globalThis.fetch = async (url) => {
    fetchedUrls.push(String(url));
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify([{ id: 'TOK-HIST-1', tokenNo: 'TOK-001', phone: '9000001111', paymentStatus: 'VERIFIED' }]),
      json: async () => [{ id: 'TOK-HIST-1', tokenNo: 'TOK-001', phone: '9000001111', paymentStatus: 'VERIFIED' }]
    };
  };
  globalThis.window = { location: { hostname: 'localhost', port: '5173' } };
  globalThis.sessionStorage = mockStorage;
  globalThis.localStorage = mockStorage;

  try {
    // 1. Unauthenticated -> 0 HTTP calls
    const unauth = await fetchTokensByPhoneMongo('9000001111');
    assert.deepEqual(unauth, []);
    assert.equal(fetchedUrls.length, 0);

    // 2. Authenticated customer looking up ANOTHER phone -> 0 HTTP calls
    mockStorage.setItem('akesevai-customer-token', custTokenOwn);
    const mismatched = await fetchTokensByPhoneMongo('9000002222');
    assert.deepEqual(mismatched, []);
    assert.equal(fetchedUrls.length, 0);

    // 3. Authenticated customer looking up OWN phone -> executes HTTP lookup and returns records
    const own = await fetchTokensByPhoneMongo('9000001111');
    assert.equal(fetchedUrls.length, 1);
    assert.ok(fetchedUrls[0].includes('/tokens/by-phone/9000001111'));
    assert.equal(own.length, 1);
    assert.equal(own[0].tokenNo, 'TOK-001');

    // 4. Authenticated Admin looking up any customer phone -> executes HTTP lookup
    mockStorage.removeItem('akesevai-customer-token');
    mockStorage.setItem('akesevai-admin-token', adminToken);
    const adminLookup = await fetchTokensByPhoneMongo('9000002222');
    assert.equal(fetchedUrls.length, 2);
    assert.ok(fetchedUrls[1].includes('/tokens/by-phone/9000002222'));
    assert.equal(adminLookup.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.window = originalWindow;
    globalThis.sessionStorage = originalSessionStorage;
    globalThis.localStorage = originalLocalStorage;
  }
});

// =========================================================================
// 5. FAIL-3A & AUD-04 — PAYMENT WEBHOOK FAIL-CLOSED ACROSS ALL ENVIRONMENTS
// =========================================================================

test('FAIL-3A & AUD-04 (Critical): Payment webhook fails closed (503) across all envs and rejects forged/non-prod payloads with 0 DB writes', async () => {
  const TokenModel = createInMemoryModel();

  // 1. Default (providerAdapter: null) -> 503 with 0 DB writes on forged verified=true payload
  const defaultWebhook = createPaymentWebhookHandler({
    TokenModel,
    providerAdapter: null,
    env: { APP_ENV: 'production', RENDER: 'true', RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com' }
  });
  const forgedCall = createMockRes();
  await defaultWebhook(
    {
      headers: { 'x-webhook-signature': 'forged', 'x-verified': 'true' },
      body: { verified: true, amount: 50, utr: 'FORGED999999', paymentStatus: 'VERIFIED', tokenNo: 'TOK-001' }
    },
    forgedCall.res
  );
  assert.equal(forgedCall.result.statusCode, 503);
  assert.equal(forgedCall.result.body.error, 'PAYMENT_WEBHOOK_DISABLED');
  assert.equal(TokenModel._stats.writes, 0);

  // 2. Even with an adapter, development, test, unknown, conflicting, and non-sandbox staging fail closed (503)
  const blockedWebhookEnvs = [
    { APP_ENV: 'staging', RENDER: 'true', RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2' },
    { APP_ENV: 'development' },
    { NODE_ENV: 'test' },
    { NODE_ENV: 'production' },
    { APP_ENV: 'production', RENDER: 'true', RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2' }
  ];
  for (const blockedEnv of blockedWebhookEnvs) {
    const gatedWebhook = createPaymentWebhookHandler({
      TokenModel,
      providerAdapter: {
        isVerifiedSandbox: false,
        verifySignedWebhook: async () => ({ verified: true, amountInr: 50, requestId: 'REQ-1', providerReferenceId: 'UTR123456' })
      },
      env: blockedEnv
    });
    const resObj = createMockRes();
    await gatedWebhook({ headers: {}, body: {} }, resObj.res);
    assert.equal(resObj.result.statusCode, 503);
    assert.equal(TokenModel._stats.writes, 0);
  }

  // 3. Invalid provider signature in verified future-enabled production -> 401 and 0 DB writes
  const pendingModel = createInMemoryModel([
    { id: 'REQ-PENDING-1', tokenNo: '', utr: '402839482910', amount: 50, paymentStatus: 'PENDING_VERIFICATION', status: 'PAYMENT PENDING' }
  ]);
  const prodAdapterWebhook = createPaymentWebhookHandler({
    TokenModel: pendingModel,
    generateTokenNoFn: async () => 'TOK-001',
    onlinePaymentEnabled: true,
    providerAdapter: {
      isConfigured: true,
      isVerifiedSandbox: false,
      verifySignedWebhook: async (req) => ({
        verified: req.headers?.['x-provider-proof'] === 'authentic',
        merchantVerified: true,
        amountInr: 50,
        currency: 'INR',
        requestId: 'REQ-PENDING-1',
        providerReferenceId: '402839482910'
      })
    },
    env: {
      APP_ENV: 'production',
      RENDER: 'true',
      RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com',
      MONGODB_URI: 'mongodb+srv://u:p@cluster0.example.net/akesevai'
    }
  });

  const badSig = createMockRes();
  await prodAdapterWebhook({ headers: { 'x-provider-proof': 'forged' }, body: { verified: true, amount: 50 } }, badSig.res);
  assert.equal(badSig.result.statusCode, 401);
  assert.equal(pendingModel._stats.writes, 0);
  assert.equal(pendingModel._rows[0].paymentStatus, 'PENDING_VERIFICATION');
});

// =========================================================================
// 6. FAIL-3B & AUD-05 — POST /api/applications AUTH, OWNERSHIP & STAGE AUTHORIZATION
// =========================================================================

test('FAIL-3B & AUD-05 (High): POST /api/applications enforces 401 auth (incl. expired ctok_), 403 ownership/IDOR, and blocks customer stage/status/remarks tampering', async () => {
  const ApplicationModel = createInMemoryModel(
    [
      {
        id: 'AK-VICTIM-001',
        ackNo: 'AK-VICTIM-001',
        phone: '9000002222',
        applicantName: 'Victim User',
        service: 'Income Certificate',
        currentStage: 1,
        stage: 1,
        status: 'Submitted',
        remarks: ''
      }
    ],
    { uniqueFields: ['id'] }
  );

  const adminToken = 'admin_sess_qa_app_2166';
  const adminTokensSet = new Set([adminToken]);
  const handlers = createApplicationRouteHandlers({
    ApplicationModel,
    AdminAuthModel: createInMemoryModel(),
    adminTokensSet
  });

  const customerAToken = signCustomerToken('9000001111');

  // Craft a legitimately signed but EXPIRED customer token (31 days old)
  const expiredTs = Date.now() - 31 * 24 * 60 * 60 * 1000;
  const expiredSecret = process.env.CUSTOMER_AUTH_SECRET || 'dev_only_local_customer_auth_signature_key';
  const expiredSig = crypto.createHmac('sha256', expiredSecret).update(`9000001111:${expiredTs}`).digest('hex');
  const expiredCustomerToken = `ctok_9000001111_${expiredTs}_${expiredSig}`;

  // 1. Unauthenticated request -> 401 before DB access
  const unauthCall = createMockRes();
  await handlers.postApplication(
    { headers: {}, body: { id: 'AK-UNAUTH-999', phone: '9000001111', service: 'Community Certificate' } },
    unauthCall.res
  );
  assert.equal(unauthCall.result.statusCode, 401);
  assert.equal(unauthCall.result.body.error, 'UNAUTHORIZED');
  assert.equal(ApplicationModel._stats.writes, 0);

  // 2. Expired ctok_ token -> 401 SESSION_EXPIRED
  const expiredCall = createMockRes();
  await handlers.postApplication(
    { headers: { 'x-customer-token': expiredCustomerToken }, body: { id: 'AK-EXP-1', phone: '9000001111', service: 'Income Certificate' } },
    expiredCall.res
  );
  assert.equal(expiredCall.result.statusCode, 401);
  assert.equal(expiredCall.result.body.error, 'SESSION_EXPIRED');
  assert.equal(ApplicationModel._stats.writes, 0);

  // 3. Customer tampering on CREATE: currentStage: 6, status: 'Approved', remarks, approvedBy -> ALL rejected with 403 and 0 writes
  const tamperingPayloads = [
    { label: 'currentStage=6', body: { id: 'AK-TAMP-1', phone: '9000001111', service: 'Income', currentStage: 6 } },
    { label: 'stage=5', body: { id: 'AK-TAMP-2', phone: '9000001111', service: 'Income', stage: 5 } },
    { label: 'status=Approved', body: { id: 'AK-TAMP-3', phone: '9000001111', service: 'Income', status: 'Approved' } },
    { label: 'statusLabel=Approved', body: { id: 'AK-TAMP-4', phone: '9000001111', service: 'Income', statusLabel: 'Approved & Completed' } },
    { label: 'remarks', body: { id: 'AK-TAMP-5', phone: '9000001111', service: 'Income', remarks: 'Self-approved by customer' } },
    { label: 'approvedBy', body: { id: 'AK-TAMP-6', phone: '9000001111', service: 'Income', approvedBy: 'admin' } },
    { label: 'secondary customerPhone mismatch', body: { id: 'AK-TAMP-7', phone: '9000001111', customerPhone: '9000002222', service: 'Income' } }
  ];
  for (const tc of tamperingPayloads) {
    const c = createMockRes();
    await handlers.postApplication({ headers: { 'x-customer-token': customerAToken }, body: tc.body }, c.res);
    assert.equal(c.result.statusCode, 403, `Customer tampering (${tc.label}) must be rejected with 403`);
    assert.equal(ApplicationModel._stats.writes, 0, `Customer tampering (${tc.label}) must cause 0 DB writes`);
  }

  // 4. Legitimate Stage 1 customer application submission -> 200 PASS (server enforces Stage 1 / Submitted)
  const ownCreate = createMockRes();
  await handlers.postApplication(
    {
      headers: { 'x-customer-token': customerAToken },
      body: {
        id: 'AK-OWN-100',
        phone: '9000001111',
        applicantName: 'QA User A',
        service: 'Income Certificate',
        currentStage: 1,
        stage: 1,
        status: 'Submitted',
        statusLabel: 'Step 1: Application Received (விண்ணப்பம் பெறப்பட்டது)'
      }
    },
    ownCreate.res
  );
  assert.equal(ownCreate.result.statusCode, 200);
  assert.equal(ownCreate.result.body.phone, '9000001111');
  assert.equal(ownCreate.result.body.currentStage, 1);
  assert.equal(ownCreate.result.body.status, 'Submitted');
  assert.equal(ownCreate.result.body.remarks, '');

  // 5. Customer attempting to modify stage/status/remarks on their OWN existing application -> 403 FORBIDDEN
  const ownStageTamper = createMockRes();
  await handlers.postApplication(
    {
      headers: { 'x-customer-token': customerAToken },
      body: { id: 'AK-OWN-100', currentStage: 6, status: 'Approved', remarks: 'Bypassed' }
    },
    ownStageTamper.res
  );
  assert.equal(ownStageTamper.result.statusCode, 403);
  const storedOwn = ApplicationModel._rows.find((r) => r.id === 'AK-OWN-100');
  assert.equal(storedOwn.currentStage, 1);
  assert.equal(storedOwn.status, 'Submitted');

  // 6. Customer attempting IDOR update on victim's application -> 403 FORBIDDEN
  const victimIdor = createMockRes();
  await handlers.postApplication(
    { headers: { 'x-customer-token': customerAToken }, body: { id: 'AK-VICTIM-001', applicantName: 'Hijacked' } },
    victimIdor.res
  );
  assert.equal(victimIdor.result.statusCode, 403);
  assert.equal(ApplicationModel._rows[0].applicantName, 'Victim User');

  // 7. Authorized Admin performs legitimate stage/status/remarks update -> 200 PASS
  const adminUpdate = createMockRes();
  await handlers.postApplication(
    {
      headers: { 'x-admin-token': adminToken },
      body: {
        id: 'AK-OWN-100',
        phone: '9000001111',
        currentStage: 6,
        stage: 6,
        status: 'Approved',
        statusLabel: 'Approved & Completed',
        remarks: 'Verified and issued by Admin'
      }
    },
    adminUpdate.res
  );
  assert.equal(adminUpdate.result.statusCode, 200);
  assert.equal(adminUpdate.result.body.currentStage, 6);
  assert.equal(adminUpdate.result.body.status, 'Approved');
  assert.equal(adminUpdate.result.body.remarks, 'Verified and issued by Admin');
  assert.equal(activeAdminTokensSet.has(adminToken), false);
});

// =========================================================================
// 7. FAIL-3C & AUD-06 — STRICT verifiedToken VALIDATION & CONCURRENT CONSUMPTION
// =========================================================================

test('FAIL-3C & AUD-06 (High): verifiedToken enforces server issuance, phone/purpose binding, expiry, and atomic single-use under Promise.all concurrency', async () => {
  const OtpSessionModel = createInMemoryModel([], { uniqueFields: ['phone'], yieldOnRead: true });
  const CustomerModel = createInMemoryModel();
  let nowMs = Date.parse('2026-12-15T09:00:00Z');
  let otpCounter = 200000;
  const sentOtps = [];

  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel,
    dispatchSms: async (phone, otp, purpose) => {
      sentOtps.push({ phone, otp, purpose });
      return { success: true, provider: 'test_mock' };
    },
    generateOtpFn: () => String(++otpCounter),
    nowFn: () => nowMs,
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });

  const existingCustToken = signCustomerToken('9000001111');

  // 1. Missing or truthy/forged verifiedToken rejected even with x-customer-token header
  for (const badToken of [undefined, '', 'verified', 'true', 'ovtok_forged_1234567890abcdef1234567890']) {
    const regCall = createMockRes();
    await handlers.registerCustomer(
      {
        headers: { 'x-customer-token': existingCustToken },
        body: { phone: '9000001111', verifiedToken: badToken, name: 'Attacker', dob: '1995-01-01', aadhaarNo: '000011112222', password: 'Password123' }
      },
      regCall.res
    );
    assert.equal(regCall.result.statusCode, 401);

    const pwdCall = createMockRes();
    await handlers.setCustomerPassword(
      {
        headers: { 'x-customer-token': existingCustToken },
        body: { phone: '9000001111', verifiedToken: badToken, newPassword: 'HackedPassword123' }
      },
      pwdCall.res
    );
    assert.equal(pwdCall.result.statusCode, 401);
  }
  assert.equal(CustomerModel._stats.writes, 0);

  // 2. Tracking OTP verify returns trackingToken ONLY; rejected if submitted to /register or /set-password
  const trackSend = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000003333', purpose: 'track' } }, trackSend.res);
  const trackVerify = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000003333', otp: sentOtps.at(-1).otp, purpose: 'track' } }, trackVerify.res);
  assert.equal(trackVerify.result.statusCode, 200);
  assert.equal(trackVerify.result.body.verifiedToken, undefined);
  assert.equal(trackVerify.result.body.customerToken, undefined);
  assert.equal(verifyTrackingToken(trackVerify.result.body.trackingToken), '9000003333');

  const trackForReg = createMockRes();
  await handlers.registerCustomer(
    { body: { phone: '9000003333', verifiedToken: trackVerify.result.body.trackingToken, name: 'X', dob: '1995-01-01', aadhaarNo: '000011112222', password: 'Password123' } },
    trackForReg.res
  );
  assert.equal(trackForReg.result.statusCode, 401);

  // 3. Valid registration verifiedToken: wrong-phone & wrong-purpose rejected, concurrent Promise.all consumption allows STRICTLY ONE winner
  const regSend = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000001111', purpose: 'register' } }, regSend.res);
  const regVerify = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000001111', otp: sentOtps.at(-1).otp, purpose: 'register' } }, regVerify.res);
  const regToken = regVerify.result.body.verifiedToken;
  assert.ok(regToken.startsWith('ovtok_'));
  assert.equal(JSON.stringify(OtpSessionModel._rows).includes(regToken), false);

  // Wrong phone & wrong purpose rejected before consuming token
  const wrongPhone = createMockRes();
  await handlers.registerCustomer(
    { body: { phone: '9000002222', verifiedToken: regToken, name: 'Wrong', dob: '1995-01-01', aadhaarNo: '000011112222', password: 'Password123' } },
    wrongPhone.res
  );
  assert.equal(wrongPhone.result.statusCode, 401);

  const wrongPurpose = createMockRes();
  await handlers.setCustomerPassword({ body: { phone: '9000001111', verifiedToken: regToken, newPassword: 'Password123' } }, wrongPurpose.res);
  assert.equal(wrongPurpose.result.statusCode, 401);

  // Concurrent Promise.all consumption race: 3 simultaneous register requests with same valid verifiedToken
  const regRace = [createMockRes(), createMockRes(), createMockRes()];
  await Promise.all(
    regRace.map((c, idx) =>
      handlers.registerCustomer(
        {
          body: {
            phone: '9000001111',
            verifiedToken: regToken,
            name: `QA Synthetic ${idx}`,
            dob: '1995-01-15',
            aadhaarNo: '000011112222',
            password: 'QaPassword#2166'
          }
        },
        c.res
      )
    )
  );
  assert.equal(regRace.filter((c) => c.result.statusCode === 200).length, 1, 'Exactly ONE concurrent registration may consume verifiedToken');
  assert.equal(regRace.filter((c) => c.result.statusCode === 401).length, 2, 'All concurrent replays must fail with 401');
  assert.equal(CustomerModel._stats.writes, 1);

  // 4. Expired verifiedToken (>10 min) rejected
  nowMs += 60 * 1000;
  const expSend = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000001111', purpose: 'reset_password' } }, expSend.res);
  const expVerify = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000001111', otp: sentOtps.at(-1).otp, purpose: 'reset_password' } }, expVerify.res);
  const expToken = expVerify.result.body.verifiedToken;

  nowMs += 11 * 60 * 1000;
  const expReset = createMockRes();
  await handlers.setCustomerPassword({ body: { phone: '9000001111', verifiedToken: expToken, newPassword: 'ExpiredPassword123' } }, expReset.res);
  assert.equal(expReset.result.statusCode, 401);

  // 5. Concurrent Promise.all consumption on set-password (reset_password token): strictly ONE winner
  nowMs += 60 * 1000;
  const resetSend = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000001111', purpose: 'reset_password' } }, resetSend.res);
  const resetVerify = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000001111', otp: sentOtps.at(-1).otp, purpose: 'reset_password' } }, resetVerify.res);
  const resetToken = resetVerify.result.body.verifiedToken;

  // Cross-purpose use of reset_password token on /register -> 401
  const resetForReg = createMockRes();
  await handlers.registerCustomer(
    { body: { phone: '9000001111', verifiedToken: resetToken, name: 'X', dob: '1995-01-15', aadhaarNo: '000011112222', password: 'Password123' } },
    resetForReg.res
  );
  assert.equal(resetForReg.result.statusCode, 401);

  const resetRace = [createMockRes(), createMockRes()];
  await Promise.all(
    resetRace.map((c) =>
      handlers.setCustomerPassword(
        { body: { phone: '9000001111', verifiedToken: resetToken, newPassword: 'RotatedPassword#2166' } },
        c.res
      )
    )
  );
  assert.equal(resetRace.filter((c) => c.result.statusCode === 200).length, 1);
  assert.equal(resetRace.filter((c) => c.result.statusCode === 401).length, 1);
});

// =========================================================================
// 8. MOUNTED EXPRESS APP INTEGRATION TEST (EPHEMERAL 127.0.0.1, ZERO LIVE DB/SMS/PAYMENTS)
// =========================================================================

test('AUD-06 Express Integration: Mounted app enforces 503 OTP unconfigured, 503 payment/webhook disabled, sanitized live-queue, 401 application/OTP auth, and 403 Admin RBAC', async () => {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Mounted POST /api/otp/send with unconfigured SMS provider -> 503 explicit failure
    const otpRes = await fetch(`${baseUrl}/api/otp/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9000002199', purpose: 'register' })
    });
    const otpJson = await otpRes.json();
    assert.equal(otpRes.status, 503);
    assert.equal(otpJson.success, false);
    assert.equal(otpJson.error, 'SMS_GATEWAY_NOT_CONFIGURED');
    assert.equal(otpJson.deliveryStatus.dispatched, false);
    assert.equal('devDebug' in otpJson, false);

    // 2. Mounted GET /api/settings/live-queue -> 200, payment disabled, zero UPI/phone leaked, non-payment queue intact
    const queueRes = await fetch(`${baseUrl}/api/settings/live-queue`);
    const queueJson = await queueRes.json();
    assert.equal(queueRes.status, 200);
    assert.equal(queueJson.paymentEnabled, false);
    assert.equal(queueJson.onlinePaymentAvailable, false);
    assert.equal(queueJson.upiId, undefined);
    assert.equal(queueJson.merchantPhone, undefined);
    assert.ok(queueJson.status, 'Non-payment queue status must remain available');
    assert.equal(queueRes.headers.get('x-powered-by'), null);
    assert.equal(queueRes.headers.get('x-content-type-options'), 'nosniff');

    // 3. Mounted POST /api/tokens/request -> 503 Option A payment disabled
    const tokReqRes = await fetch(`${baseUrl}/api/tokens/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ customerName: 'QA', phone: '9000002199', amount: 50, utr: '402839482910', verified: true })
    });
    const tokReqJson = await tokReqRes.json();
    assert.equal(tokReqRes.status, 503);
    assert.equal(tokReqJson.success, false);
    assert.equal(tokReqJson.paymentEnabled, false);

    // 4. Mounted POST /api/tokens/webhook/payment-success -> 503 PAYMENT_WEBHOOK_DISABLED
    const webhookRes = await fetch(`${baseUrl}/api/tokens/webhook/payment-success`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ verified: true, amount: 50, utr: 'FORGED999999', requestId: 'REQ-1' })
    });
    const webhookJson = await webhookRes.json();
    assert.equal(webhookRes.status, 503);
    assert.equal(webhookJson.success, false);
    assert.equal(webhookJson.error, 'PAYMENT_WEBHOOK_DISABLED');

    // 5. Mounted POST /api/applications (unauthenticated) -> 401 UNAUTHORIZED
    const appRes = await fetch(`${baseUrl}/api/applications`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'AK-TEST-1', phone: '9000001111', service: 'Income Certificate' })
    });
    const appJson = await appRes.json();
    assert.equal(appRes.status, 401);
    assert.equal(appJson.success, false);
    assert.equal(appJson.error, 'UNAUTHORIZED');

    // 6. Mounted /api/customer/register & /api/customer/set-password without verifiedToken -> 401
    const regRes = await fetch(`${baseUrl}/api/customer/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9000001111', name: 'Test', dob: '1995-01-01', aadhaarNo: '000011112222', password: 'Password1' })
    });
    assert.equal(regRes.status, 401);

    const pwdRes = await fetch(`${baseUrl}/api/customer/set-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9000001111', newPassword: 'Password1' })
    });
    assert.equal(pwdRes.status, 401);

    // 7. Admin-protected routes remain strictly 403 for authenticated customer callers (incl. POST /api/tokens)
    const custToken = signCustomerToken('9000001111');
    for (const [routePath, payload] of [
      ['/api/tokens', { id: 'FORGED-TOK', tokenNo: 'TOK-999', paymentStatus: 'VERIFIED' }],
      ['/api/tokens/verify', { id: 'REQ-1' }],
      ['/api/tokens/reject', { id: 'REQ-1', reason: 'test' }],
      ['/api/settings/live-queue', { queueCount: '99' }]
    ]) {
      const rbacRes = await fetch(`${baseUrl}${routePath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-customer-token': custToken },
        body: JSON.stringify(payload)
      });
      assert.equal(rbacRes.status, 403, `Customer caller must receive 403 on admin route ${routePath}`);
    }

    // 8. Mounted DELETE /api/tokens/:id rejects unauthenticated callers with 401
    const unauthDelTok = await fetch(`${baseUrl}/api/tokens/TOK-1`, { method: 'DELETE' });
    assert.equal(unauthDelTok.status, 401);

    // 9. Mounted POST /api/customers enforces 401 unauthenticated and 403 for customer lastToken & applications tampering (F-2167-1 & F-2167-2)
    const unauthCustRes = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone: '9000001111', name: 'Unauth' })
    });
    assert.equal(unauthCustRes.status, 401);

    const custTokenForgeRes = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': custToken },
      body: JSON.stringify({
        phone: '9000001111',
        lastToken: { id: 'FORGED', tokenNo: 'TOK-999', paymentStatus: 'VERIFIED', status: 'CHECKED-IN / VERIFIED', utr: 'FAKE999999' }
      })
    });
    assert.equal(custTokenForgeRes.status, 403);
    assert.equal((await custTokenForgeRes.json()).error, 'FORBIDDEN_TOKEN_FIELD_MODIFICATION');

    const custAppForgeRes = await fetch(`${baseUrl}/api/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-customer-token': custToken },
      body: JSON.stringify({
        phone: '9000001111',
        applications: [{ id: 'AK-FORGED-1', currentStage: 6, stage: 6, status: 'Completed', remarks: 'Fake approved' }]
      })
    });
    assert.equal(custAppForgeRes.status, 403);
    assert.equal((await custAppForgeRes.json()).error, 'FORBIDDEN_APPLICATION_FIELD_MODIFICATION');

    // 10. Mounted POST /api/applications rejects authenticated customer stage/status/remarks tampering immediately (403)
    for (const badAppBody of [
      { id: 'AK-MOUNT-1', phone: '9000001111', currentStage: 6 },
      { id: 'AK-MOUNT-2', phone: '9000001111', status: 'Approved' },
      { id: 'AK-MOUNT-3', phone: '9000001111', remarks: 'Self approved' }
    ]) {
      const tamperAppRes = await fetch(`${baseUrl}/api/applications`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-customer-token': custToken },
        body: JSON.stringify(badAppBody)
      });
      assert.equal(tamperAppRes.status, 403);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// =========================================================================
// 9. STEP 2.168 — F-2167-1 & F-2167-2: POST /api/customers AUTHORIZATION & CLIENT PAYLOAD SAFETY
// =========================================================================

test('F-2167-1 & F-2167-2 (High): POST /api/customers blocks customer lastToken & applications tampering, preserves historical DB records, and allows legitimate customer & Admin operations', async () => {
  const historicalApp = { id: 'AK-HIST-001', service: 'Income Certificate', currentStage: 2, stage: 2, status: 'Processing', remarks: 'Admin reviewing' };
  const historicalToken = { id: 'TOK-HIST-001', tokenNo: 'TOK-005', date: '2026-01-01', paymentStatus: 'VERIFIED', status: 'CHECKED-IN / VERIFIED' };
  const CustomerModel = createInMemoryModel([
    {
      phone: '9000001111',
      name: 'QA Original',
      dob: '1995-05-10',
      aadhaarNo: '111122223333',
      profile: { name: 'QA Original', dob: '1995-05-10', aadhaarNo: '111122223333', complete: true },
      applications: [historicalApp],
      documents: [],
      lastToken: historicalToken
    }
  ]);

  const adminToken = 'admin_sess_qa_cust_2168';
  const adminTokensSet = new Set([adminToken]);
  const vaultHandlers = createVaultRouteHandlers({
    CustomerModel,
    DocumentModelRef: createInMemoryModel(),
    AdminAuthModel: createInMemoryModel(),
    adminTokensSet
  });

  const custAToken = signCustomerToken('9000001111');
  const custBToken = signCustomerToken('9000002222');

  // 1. Unauthenticated -> 401 with 0 DB writes
  const unauthCall = createMockRes();
  await vaultHandlers.postCustomer({ headers: {}, body: { phone: '9000001111', name: 'Hacker' } }, unauthCall.res);
  assert.equal(unauthCall.result.statusCode, 401);
  assert.equal(CustomerModel._stats.writes, 0);

  // 2. Customer forging lastToken, VERIFIED/CHECKED-IN token fields, or nested profile token fields -> 403 with 0 DB writes
  const tokenAttackPayloads = [
    { phone: '9000001111', lastToken: { id: 'F1', tokenNo: 'TOK-999', paymentStatus: 'VERIFIED', status: 'CHECKED-IN / VERIFIED', utr: 'FAKE123456' } },
    { phone: '9000001111', lastToken: null },
    { phone: '9000001111', paymentStatus: 'VERIFIED', utr: 'FAKE123456' },
    { phone: '9000001111', tokenNo: 'TOK-888' },
    { phone: '9000001111', profile: { name: 'Sneaky', lastToken: { tokenNo: 'TOK-777', paymentStatus: 'VERIFIED' } } },
    { phone: '9000001111', profile: { name: 'Sneaky', paymentStatus: 'VERIFIED' } }
  ];
  for (const payload of tokenAttackPayloads) {
    const c = createMockRes();
    await vaultHandlers.postCustomer({ headers: { 'x-customer-token': custAToken }, body: payload }, c.res);
    assert.equal(c.result.statusCode, 403, `Must block customer token forgery payload: ${JSON.stringify(payload)}`);
    assert.equal(c.result.body.error, 'FORBIDDEN_TOKEN_FIELD_MODIFICATION');
    assert.equal(CustomerModel._stats.writes, 0);
  }

  // 3. Customer forging applications[] or stage/status/remarks/admin fields (top-level or nested in profile) -> 403 with 0 DB writes
  const appAttackPayloads = [
    { phone: '9000001111', applications: [{ id: 'AK-HIST-001', currentStage: 6, stage: 6, status: 'Completed', remarks: 'Self approved' }] },
    { phone: '9000001111', applications: [] },
    { phone: '9000001111', currentStage: 6, status: 'Approved' },
    { phone: '9000001111', remarks: 'Admin approved' },
    { phone: '9000001111', profile: { name: 'Sneaky', applications: [{ id: 'AK-X', status: 'Completed' }] } },
    { phone: '9000001111', profile: { name: 'Sneaky', currentStage: 6 } },
    { phone: '9000001111', isAdmin: true, role: 'admin' }
  ];
  for (const payload of appAttackPayloads) {
    const c = createMockRes();
    await vaultHandlers.postCustomer({ headers: { 'x-customer-token': custAToken }, body: payload }, c.res);
    assert.equal(c.result.statusCode, 403, `Must block customer application/auth forgery payload: ${JSON.stringify(payload)}`);
    assert.equal(c.result.body.error, 'FORBIDDEN_APPLICATION_FIELD_MODIFICATION');
    assert.equal(CustomerModel._stats.writes, 0);
  }

  // 4. Cross-customer modification blocked (403, 0 writes)
  const crossCust = createMockRes();
  await vaultHandlers.postCustomer({ headers: { 'x-customer-token': custBToken }, body: { phone: '9000001111', name: 'Hijacked' } }, crossCust.res);
  assert.equal(crossCust.result.statusCode, 403);
  assert.equal(CustomerModel._stats.writes, 0);

  // 5. Legitimate customer profile update succeeds (200) and preserves historical applications[] & lastToken untouched
  const legitUpdate = createMockRes();
  await vaultHandlers.postCustomer(
    {
      headers: { 'x-customer-token': custAToken },
      body: {
        name: 'QA Updated Name',
        dob: '1996-06-15',
        aadhaarNo: '444455556666',
        profile: { name: 'QA Updated Name', dob: '1996-06-15', aadhaarNo: '444455556666', complete: true }
      }
    },
    legitUpdate.res
  );
  assert.equal(legitUpdate.result.statusCode, 200);
  assert.equal(legitUpdate.result.body.name, 'QA Updated Name');
  assert.equal(legitUpdate.result.body.phone, '9000001111', 'Identity must derive from server-side auth even when body.phone omitted');
  assert.deepEqual(CustomerModel._rows[0].applications, [historicalApp], 'Historical applications[] must remain untouched');
  assert.deepEqual(CustomerModel._rows[0].lastToken, historicalToken, 'Historical lastToken must remain untouched');

  // 6. Authorized Admin can still update applications[] and lastToken (200)
  const adminUpdate = createMockRes();
  await vaultHandlers.postCustomer(
    {
      headers: { 'x-admin-token': adminToken },
      body: {
        phone: '9000001111',
        applications: [{ ...historicalApp, currentStage: 6, status: 'Completed', remarks: 'Issued by Admin' }],
        lastToken: { id: 'TOK-ADM-1', tokenNo: 'TOK-009', paymentStatus: 'VERIFIED', status: 'CHECKED-IN / VERIFIED' }
      }
    },
    adminUpdate.res
  );
  assert.equal(adminUpdate.result.statusCode, 200);
  assert.equal(CustomerModel._rows[0].applications[0].currentStage, 6);
  assert.equal(CustomerModel._rows[0].lastToken.tokenNo, 'TOK-009');

  // 7. Frontend saveCustomerProfileMongo omits applications & lastToken for customer callers and includes them for Admin callers
  const origFetch = globalThis.fetch;
  const origWindow = globalThis.window;
  const origSession = globalThis.sessionStorage;
  const origLocal = globalThis.localStorage;
  const storageMap = new Map();
  const mockStore = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k)
  };
  const sentBodies = [];
  globalThis.fetch = async (url, init) => {
    sentBodies.push(JSON.parse(init.body));
    return { ok: true, status: 200, text: async () => JSON.stringify({ success: true }), json: async () => ({ success: true }) };
  };
  globalThis.window = { location: { hostname: 'localhost', port: '5173' }, dispatchEvent: () => {} };
  globalThis.sessionStorage = mockStore;
  globalThis.localStorage = mockStore;
  try {
    mockStore.setItem('akesevai-customer-token', custAToken);
    await saveCustomerProfileMongo('9000001111', {
      name: 'Client User',
      profile: { name: 'Client User', lastToken: { tokenNo: 'BAD' }, applications: [{ currentStage: 6 }] },
      applications: [{ id: 'AK-1', currentStage: 6 }],
      lastToken: { tokenNo: 'TOK-BAD', paymentStatus: 'VERIFIED' }
    });
    assert.equal(sentBodies[0].applications, undefined);
    assert.equal(sentBodies[0].lastToken, undefined);
    assert.equal(sentBodies[0].profile.lastToken, undefined);
    assert.equal(sentBodies[0].profile.applications, undefined);

    mockStore.removeItem('akesevai-customer-token');
    mockStore.setItem('akesevai-admin-token', adminToken);
    await saveCustomerProfileMongo('9000001111', {
      name: 'Admin Managed',
      applications: [{ id: 'AK-1', currentStage: 6 }],
      lastToken: { tokenNo: 'TOK-ADM', paymentStatus: 'VERIFIED' }
    });
    assert.equal(sentBodies[1].applications.length, 1);
    assert.equal(sentBodies[1].lastToken.tokenNo, 'TOK-ADM');
  } finally {
    globalThis.fetch = origFetch;
    globalThis.window = origWindow;
    globalThis.sessionStorage = origSession;
    globalThis.localStorage = origLocal;
  }
});

// =========================================================================
// 10. STEP 2.168 — F-2167-3, F-2167-4 & F-2167-7: OTP RELIABILITY, COOLDOWN, VERIFIED SESSION PROTECTION & VERIFY NEGATIVES
// =========================================================================

test('F-2167-3 (Medium): OTP send DB error produces ZERO unhandled rejections, cleans up lock, and gives waiting concurrent callers controlled 500 errors', async () => {
  let unhandledCount = 0;
  const onUnhandled = () => { unhandledCount += 1; };
  process.on('unhandledRejection', onUnhandled);

  try {
    let shouldFail = true;
    const locksMap = new Map();
    const recentMap = new Map();
    const FailingOtpModel = {
      findOne: async () => {
        await new Promise((r) => setTimeout(r, 10));
        if (shouldFail) throw new Error('SIMULATED_MONGODB_TIMEOUT');
        return null;
      },
      findOneAndUpdate: async () => ({ _id: 'ok_1', phone: '9000007771' })
    };

    const handlers = createOtpRouteHandlers({
      OtpSessionModel: FailingOtpModel,
      CustomerModel: createInMemoryModel(),
      dispatchSms: async () => ({ success: true, provider: 'test_mock' }),
      inFlightLocksMap: locksMap,
      recentDispatchesMap: recentMap
    });

    // 1. Solo DB failure -> 500 OTP_SEND_FAILED, 0 unhandled rejections, lock released
    const solo = createMockRes();
    await handlers.sendOtp({ body: { phone: '9000007771', purpose: 'register' } }, solo.res);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(solo.result.statusCode, 500);
    assert.equal(solo.result.body.success, false);
    assert.equal(solo.result.body.error, 'OTP_SEND_FAILED');
    assert.equal(locksMap.size, 0, 'Lock must be released in finally after DB failure');
    assert.equal(unhandledCount, 0, 'Solo DB error must produce ZERO unhandled promise rejections');

    // 2. Concurrent primary + waiting caller during DB failure -> both receive controlled 500, 0 unhandled rejections, lock released
    const primary = createMockRes();
    const waiter = createMockRes();
    await Promise.all([
      handlers.sendOtp({ body: { phone: '9000007772', purpose: 'register' } }, primary.res),
      handlers.sendOtp({ body: { phone: '9000007772', purpose: 'register' } }, waiter.res)
    ]);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(primary.result.statusCode, 500);
    assert.equal(primary.result.body.error, 'OTP_SEND_FAILED');
    assert.equal(waiter.result.statusCode, 500);
    assert.equal(waiter.result.body.error, 'OTP_DISPATCH_IN_FLIGHT_ERROR');
    assert.equal(locksMap.size, 0, 'Lock must be cleaned up after concurrent DB failure');
    assert.equal(unhandledCount, 0, 'Concurrent DB error must produce ZERO unhandled promise rejections');

    // 3. Recovery: subsequent send succeeds cleanly once DB recovers
    shouldFail = false;
    const recovered = createMockRes();
    await handlers.sendOtp({ body: { phone: '9000007772', purpose: 'register' } }, recovered.res);
    assert.equal(recovered.result.statusCode, 200);
    assert.equal(recovered.result.body.success, true);
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});

test('F-2167-4 & F-2167-7 (Medium): Post-verification resend never returns stale alreadyDispatched, active verifiedTokenHash cannot be overwritten, and verifyOtp rejects wrong-purpose, wrong-phone & sequential reuse', async () => {
  let nowMs = Date.parse('2026-12-15T10:00:00Z');
  let otpSeq = 410000;
  let smsCount = 0;
  const OtpSessionModel = createInMemoryModel([], { uniqueFields: ['phone'], yieldOnRead: true });
  const CustomerModel = createInMemoryModel();
  const locksMap = new Map();
  const recentMap = new Map();

  const handlers = createOtpRouteHandlers({
    OtpSessionModel,
    CustomerModel,
    dispatchSms: async () => {
      smsCount += 1;
      return { success: true, provider: 'test_mock' };
    },
    generateOtpFn: () => String(++otpSeq),
    nowFn: () => nowMs,
    inFlightLocksMap: locksMap,
    recentDispatchesMap: recentMap
  });

  // 1. Send 'track' OTP -> verify wrong-purpose & wrong-phone FAIL -> verify valid -> sequential reuse FAILS
  const sendTrack1 = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000008811', purpose: 'track' } }, sendTrack1.res);
  assert.equal(sendTrack1.result.statusCode, 200);
  assert.equal(smsCount, 1);
  const trackOtp1 = String(otpSeq);

  // Wrong-purpose verifyOtp -> 400 OTP_PURPOSE_MISMATCH
  const wrongPurposeVerify = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000008811', otp: trackOtp1, purpose: 'register' } }, wrongPurposeVerify.res);
  assert.equal(wrongPurposeVerify.result.statusCode, 400);
  assert.equal(wrongPurposeVerify.result.body.error, 'OTP_PURPOSE_MISMATCH');

  // Wrong-phone verifyOtp -> 400 OTP_NOT_FOUND
  const wrongPhoneVerify = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000008899', otp: trackOtp1, purpose: 'track' } }, wrongPhoneVerify.res);
  assert.equal(wrongPhoneVerify.result.statusCode, 400);
  assert.equal(wrongPhoneVerify.result.body.error, 'OTP_NOT_FOUND');

  // Valid verifyOtp -> 200 + deletes OTP session + clears recentDispatchesMap
  const validTrackVerify = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000008811', otp: trackOtp1, purpose: 'track' } }, validTrackVerify.res);
  assert.equal(validTrackVerify.result.statusCode, 200);
  assert.equal(OtpSessionModel._rows.length, 0);
  assert.equal(recentMap.has('9000008811'), false, 'Dispatch cache must be invalidated after OTP verification');

  // Sequential OTP reuse after successful consumption -> 400 OTP_NOT_FOUND
  const reuseTrackVerify = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000008811', otp: trackOtp1, purpose: 'track' } }, reuseTrackVerify.res);
  assert.equal(reuseTrackVerify.result.statusCode, 400);
  assert.equal(reuseTrackVerify.result.body.error, 'OTP_NOT_FOUND');

  // 2. Post-verification resend within 30s does NOT return false-positive alreadyDispatched=true; dispatches fresh OTP
  nowMs += 5000;
  const resendAfterVerify = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000008811', purpose: 'track' } }, resendAfterVerify.res);
  assert.equal(resendAfterVerify.result.statusCode, 200);
  assert.equal(resendAfterVerify.result.body.alreadyDispatched, undefined, 'Must not return stale alreadyDispatched after OTP was consumed');
  assert.equal(smsCount, 2, 'Fresh SMS OTP must be dispatched when prior OTP was consumed');
  assert.equal(OtpSessionModel._rows.length, 1);

  // Even if recentDispatchesMap manually holds a stale entry while DB doc is absent, sendOtp must NOT claim alreadyDispatched
  await OtpSessionModel.deleteOne({ phone: '9000008811' });
  const staleResend = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000008811', purpose: 'track' } }, staleResend.res);
  assert.equal(staleResend.result.statusCode, 200);
  assert.equal(staleResend.result.body.alreadyDispatched, undefined);
  assert.equal(smsCount, 3);

  // 3. Active verifiedTokenHash session CANNOT be overwritten by unauthenticated sendOtp
  const sendReg = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000008822', purpose: 'register' } }, sendReg.res);
  assert.equal(sendReg.result.statusCode, 200);
  const regOtp = String(otpSeq);

  const verifyReg = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000008822', otp: regOtp, purpose: 'register' } }, verifyReg.res);
  assert.equal(verifyReg.result.statusCode, 200);
  const activeVerifiedToken = verifyReg.result.body.verifiedToken;
  assert.ok(activeVerifiedToken.startsWith('ovtok_'));

  // Sequential reuse of register OTP -> 400 OTP_NOT_FOUND
  const reuseRegOtp = createMockRes();
  await handlers.verifyOtp({ body: { phone: '9000008822', otp: regOtp, purpose: 'register' } }, reuseRegOtp.res);
  assert.equal(reuseRegOtp.result.statusCode, 400);

  // Advance 45s (past 30s SMS cooldown, while 10-min verifiedTokenHash is STILL active)
  nowMs += 45 * 1000;
  const smsBeforeAttack = smsCount;
  const overwriteAttempt = createMockRes();
  await handlers.sendOtp({ body: { phone: '9000008822', purpose: 'track' } }, overwriteAttempt.res);
  assert.equal(overwriteAttempt.result.statusCode, 429);
  assert.equal(overwriteAttempt.result.body.error, 'VERIFICATION_SESSION_ACTIVE');
  assert.equal(smsCount, smsBeforeAttack, 'Must dispatch 0 SMS while verifiedTokenHash session is active');

  // Original legitimate registration still succeeds with the preserved verifiedToken
  const completeReg = createMockRes();
  await handlers.registerCustomer(
    {
      body: {
        phone: '9000008822',
        verifiedToken: activeVerifiedToken,
        name: 'Protected Customer',
        dob: '1995-01-01',
        aadhaarNo: '123456789012',
        password: 'ValidPassword1'
      }
    },
    completeReg.res
  );
  assert.equal(completeReg.result.statusCode, 200, 'Preserved verifiedToken must still complete registration');

  // 4. Duplicate-key E11000 when non-upsert retry finds no doc -> controlled 429 RESEND_COOLDOWN (never 500)
  const NullRetryModel = {
    findOne: async () => null,
    findOneAndUpdate: async (f, u, o) => {
      if (o?.upsert) {
        const err = new Error('E11000 dup');
        err.code = 11000;
        throw err;
      }
      return null;
    }
  };
  const dupHandlers = createOtpRouteHandlers({
    OtpSessionModel: NullRetryModel,
    dispatchSms: async () => ({ success: true, provider: 'test_mock' }),
    inFlightLocksMap: new Map(),
    recentDispatchesMap: new Map()
  });
  const dupRes = createMockRes();
  await dupHandlers.sendOtp({ body: { phone: '9000008833', purpose: 'register' } }, dupRes.res);
  assert.equal(dupRes.result.statusCode, 429);
  assert.equal(dupRes.result.body.error, 'RESEND_COOLDOWN');
});

// =========================================================================
// 11. STEP 2.168 — F-2167-5: HARDENED FUTURE PAYMENT GATEWAY ADAPTER POLICY, CURRENCY & REPLAY REJECTION
// =========================================================================

test('F-2167-5 (Medium): Future payment webhook enforces ONLINE_PAYMENT_ENABLED, verified Render/DB alignment, exact INR currency, merchantVerified=true, and 409 replay/duplicate rejection with 0 DB writes on failure', async () => {
  const validProdEnv = {
    APP_ENV: 'production',
    RENDER: 'true',
    RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com',
    MONGODB_URI: 'mongodb+srv://u:p@cluster0.example.net/akesevai'
  };
  const baseAdapter = (overrides = {}) => ({
    isConfigured: true,
    isVerifiedSandbox: false,
    verifySignedWebhook: async () => ({
      verified: true,
      merchantVerified: true,
      amountInr: 50,
      currency: 'INR',
      requestId: 'REQ-F5-1',
      providerReferenceId: 'UTR216800001',
      ...overrides
    })
  });

  // 1. Future adapter with ONLINE_PAYMENT_ENABLED=false (Option A default) MUST be rejected with 503 and 0 DB writes
  const mOptA = createInMemoryModel([{ id: 'REQ-F5-1', utr: 'UTR216800001', paymentStatus: 'PENDING_VERIFICATION', date: '2026-12-15' }]);
  const optAWebhook = createPaymentWebhookHandler({ TokenModel: mOptA, providerAdapter: baseAdapter(), env: validProdEnv });
  const optACall = createMockRes();
  await optAWebhook({ headers: {}, body: {} }, optACall.res);
  assert.equal(optACall.result.statusCode, 503);
  assert.equal(optACall.result.body.error, 'PAYMENT_WEBHOOK_DISABLED');
  assert.equal(mOptA._stats.writes, 0);

  // 2. Unconfigured adapter (isConfigured !== true) rejected with 503 even if onlinePaymentEnabled=true
  const unconfWebhook = createPaymentWebhookHandler({
    TokenModel: mOptA,
    onlinePaymentEnabled: true,
    providerAdapter: { isConfigured: false, verifySignedWebhook: async () => ({ verified: true }) },
    env: validProdEnv
  });
  const unconfCall = createMockRes();
  await unconfWebhook({ headers: {}, body: {} }, unconfCall.res);
  assert.equal(unconfCall.result.statusCode, 503);
  assert.equal(mOptA._stats.writes, 0);

  // 3. Missing/conflicting env, Production without verified Render identity, Production + Staging DB URI, Staging + Production DB URI -> ALL 503 with 0 DB writes
  const dangerousEnvs = [
    { label: 'Missing env', env: {} },
    { label: 'APP_ENV=production without Render identity', env: { APP_ENV: 'production', MONGODB_URI: 'mongodb+srv://u:p@c/akesevai' } },
    { label: 'Production missing MONGODB_URI', env: { APP_ENV: 'production', RENDER: 'true', RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com' } },
    { label: 'Production with Staging DB URI', env: { APP_ENV: 'production', RENDER: 'true', RENDER_EXTERNAL_HOSTNAME: 'akesevai.onrender.com', MONGODB_URI: 'mongodb+srv://u:p@c/akesevai_staging' } },
    { label: 'Local APP_ENV=production with Staging DB URI', env: { APP_ENV: 'production', MONGODB_URI: 'mongodb+srv://u:p@c/akesevai_staging' } },
    { label: 'Staging with Production DB URI (even with sandbox flag)', env: { APP_ENV: 'staging', RENDER: 'true', RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2', MONGODB_URI: 'mongodb+srv://u:p@c/akesevai' }, isVerifiedSandbox: true }
  ];
  for (const sc of dangerousEnvs) {
    const m = createInMemoryModel([{ id: 'REQ-F5-1', utr: 'UTR216800001', paymentStatus: 'PENDING_VERIFICATION', date: '2026-12-15' }]);
    const wh = createPaymentWebhookHandler({
      TokenModel: m,
      onlinePaymentEnabled: true,
      providerAdapter: { ...baseAdapter(), isVerifiedSandbox: Boolean(sc.isVerifiedSandbox) },
      env: sc.env
    });
    const r = createMockRes();
    await wh({ headers: {}, body: {} }, r.res);
    assert.equal(r.result.statusCode, 503, `Environment scenario '${sc.label}' must fail closed with 503`);
    assert.equal(m._stats.writes, 0, `Environment scenario '${sc.label}' must perform 0 DB writes`);
  }

  // 4. Missing currency, non-INR currency, unverified merchant, wrong amount -> 400 with 0 DB writes
  const invalidVerifications = [
    { label: 'Missing currency', overrides: { currency: undefined }, expectedError: 'INVALID_PAYMENT_CURRENCY' },
    { label: 'Empty currency', overrides: { currency: '' }, expectedError: 'INVALID_PAYMENT_CURRENCY' },
    { label: 'Non-INR currency (USD)', overrides: { currency: 'USD' }, expectedError: 'INVALID_PAYMENT_CURRENCY' },
    { label: 'Missing merchantVerified', overrides: { merchantVerified: undefined }, expectedError: 'UNVERIFIED_MERCHANT_IDENTITY' },
    { label: 'False merchantVerified', overrides: { merchantVerified: false }, expectedError: 'UNVERIFIED_MERCHANT_IDENTITY' },
    { label: 'Tampered amount (1 INR)', overrides: { amountInr: 1 }, expectedError: 'INVALID_VERIFIED_PAYMENT_RECORD' }
  ];
  for (const tc of invalidVerifications) {
    const m = createInMemoryModel([{ id: 'REQ-F5-1', utr: 'UTR216800001', paymentStatus: 'PENDING_VERIFICATION', date: '2026-12-15' }]);
    const wh = createPaymentWebhookHandler({
      TokenModel: m,
      onlinePaymentEnabled: true,
      providerAdapter: baseAdapter(tc.overrides),
      env: validProdEnv
    });
    const r = createMockRes();
    await wh({ headers: {}, body: {} }, r.res);
    assert.equal(r.result.statusCode, 400, `${tc.label} must return 400`);
    assert.equal(r.result.body.error, tc.expectedError);
    assert.equal(m._stats.writes, 0, `${tc.label} must cause 0 DB writes`);
  }

  // 5. Concurrent & sequential duplicate/replayed callbacks rejected with HTTP 409 and 0 extra DB writes
  const replayModel = createInMemoryModel(
    [{ id: 'REQ-F5-1', tokenNo: '', utr: 'UTR216800001', amount: 50, paymentStatus: 'PENDING_VERIFICATION', date: '2026-12-15' }],
    { yieldOnRead: true }
  );
  let tokenCounter = 0;
  const replayWh = createPaymentWebhookHandler({
    TokenModel: replayModel,
    generateTokenNoFn: async () => `TOK-00${++tokenCounter}`,
    onlinePaymentEnabled: true,
    providerAdapter: baseAdapter(),
    env: validProdEnv
  });

  const raceCalls = [createMockRes(), createMockRes()];
  await Promise.all(raceCalls.map((c) => replayWh({ headers: {}, body: {} }, c.res)));
  assert.equal(raceCalls.filter((c) => c.result.statusCode === 200).length, 1, 'Exactly ONE concurrent callback may succeed');
  assert.equal(raceCalls.filter((c) => c.result.statusCode === 409).length, 1, 'Concurrent duplicate callback must be rejected with 409');
  assert.equal(replayModel._stats.writes, 1);

  const sequentialReplay = createMockRes();
  await replayWh({ headers: {}, body: {} }, sequentialReplay.res);
  assert.equal(sequentialReplay.result.statusCode, 409);
  assert.equal(sequentialReplay.result.body.error, 'DUPLICATE_OR_REPLAYED_PAYMENT_CALLBACK');
  assert.equal(replayModel._stats.writes, 1, 'Sequential replay must perform 0 additional DB writes');

  // 6. Conflicting duplicate UTR belonging to another token record -> 409 with 0 DB writes
  const conflictUtrModel = createInMemoryModel([
    { id: 'REQ-EXISTING', tokenNo: 'TOK-001', utr: 'UTR216800001', paymentStatus: 'VERIFIED', date: '2026-12-15' },
    { id: 'REQ-NEW', tokenNo: '', utr: '', paymentStatus: 'PENDING_VERIFICATION', date: '2026-12-15' }
  ]);
  const conflictUtrWh = createPaymentWebhookHandler({
    TokenModel: conflictUtrModel,
    onlinePaymentEnabled: true,
    providerAdapter: baseAdapter({ requestId: 'REQ-NEW', providerReferenceId: 'UTR216800001' }),
    env: validProdEnv
  });
  const conflictRes = createMockRes();
  await conflictUtrWh({ headers: {}, body: {} }, conflictRes.res);
  assert.equal(conflictRes.result.statusCode, 409);
  assert.equal(conflictRes.result.body.error, 'DUPLICATE_PAYMENT_REFERENCE');
  assert.equal(conflictUtrModel._stats.writes, 0);
});

// =========================================================================
// 12. STEP 2.168 — F-2167-7, F-2167-8 & F-2167-9: MOUNTED DB-BACKED LIVE-QUEUE SANITIZATION, UI RETRY GUARD & EDGE CASES
// =========================================================================

test('F-2167-7 (Mounted Express): Live-queue endpoint sanitizes seeded DB record containing UPI & merchant phone fields over HTTP', async () => {
  const SeededSettingsModel = createInMemoryModel([
    {
      key: 'live_queue_settings',
      status: 'open',
      queueCount: '5',
      waitTime: '8-12',
      openTime: '10 AM - 8 PM',
      upiId: 'seeded-merchant@okaxis',
      upiPhone: '9000009998',
      merchantPhone: '9000009997',
      gpayNumber: '9000009996',
      merchantUpi: 'seeded-alt@okicici',
      paymentPhone: '9000009995'
    }
  ]);

  const liveHandlers = createLiveQueueSettingsHandlers({
    CenterSettingsModel: SeededSettingsModel,
    env: { APP_ENV: 'staging', RENDER: 'true', RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2' }
  });

  const testApp = express();
  testApp.use(express.json());
  testApp.get('/api/settings/live-queue', (req, res) => liveHandlers.getLiveQueue(req, res));

  const srv = await new Promise((resolve) => {
    const s = testApp.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = srv.address();

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/settings/live-queue`);
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.paymentEnabled, false);
    assert.equal(body.onlinePaymentAvailable, false);
    assert.equal(body.isStaging, true);
    assert.equal(body.queueCount, '5');
    assert.equal(body.waitTime, '8-12');
    for (const forbidden of ['upiId', 'upiPhone', 'merchantPhone', 'gpayNumber', 'merchantUpi', 'paymentPhone']) {
      assert.equal(body[forbidden], undefined, `Mounted live-queue HTTP response must strip '${forbidden}'`);
    }
    assert.equal(SeededSettingsModel._rows[0].upiId, 'seeded-merchant@okaxis', 'Historical DB document must remain intact');
  } finally {
    await new Promise((resolve) => srv.close(resolve));
  }
});

test('F-2167-8 & F-2167-9 (Low): isTestOtpAllowed blocks Staging/Prod/Unknown, missing deliveryStatus fails closed, and rejected-token retry button is disabled', () => {
  // 1. isTestOtpAllowed strictly disabled in Staging, Production, and Unknown/Conflicting environments
  assert.equal(isTestOtpAllowed({ APP_ENV: 'staging', ALLOW_TEST_OTP: 'true' }), false);
  assert.equal(isTestOtpAllowed({ APP_ENV: 'staging', RENDER: 'true', RENDER_SERVICE_NAME: 'akesevai-staging-api-jqp2', ALLOW_TEST_OTP: 'true' }), false);
  assert.equal(isTestOtpAllowed({ APP_ENV: 'production', ALLOW_TEST_OTP: 'true' }), false);
  assert.equal(isTestOtpAllowed({ NODE_ENV: 'production', APP_ENV: 'development', ALLOW_TEST_OTP: 'true' }), false);
  assert.equal(isTestOtpAllowed({ APP_ENV: 'unknown_env', ALLOW_TEST_OTP: 'true' }), false);
  assert.equal(isTestOtpAllowed({ APP_ENV: 'development', ALLOW_TEST_OTP: 'false' }), false);
  assert.equal(isTestOtpAllowed({ APP_ENV: 'development', ALLOW_TEST_OTP: 'true' }), true);
  assert.equal(isTestOtpAllowed({ NODE_ENV: 'test', ALLOW_TEST_OTP: 'true' }), true);

  // 2. evaluateOtpSendResult fails closed when deliveryStatus is missing (no false confirmation without evidence)
  const missingDelivery = evaluateOtpSendResult({ success: true, message: 'OTP sent' });
  assert.equal(missingDelivery.ok, false);
  assert.equal(resolveOtpStepAfterSend(1, missingDelivery), 1);

  // 3. TokenPass rejected-token retry button disabled & Admin banner wording updated (F-2167-8)
  const tokenPassSrc = readRepoFile('src/components/TokenPass.jsx');
  assert.ok(tokenPassSrc.includes('id="token-rejected-retry-btn"'));
  assert.match(tokenPassSrc, /id="token-rejected-retry-btn"[\s\S]{0,200}disabled=\{isPaymentDisabled\}/);
  assert.match(tokenPassSrc, /if \(isPaymentDisabled\) return;/);

  const adminBannerSrc = readRepoFile('src/components/AdminCenterBannersControl.jsx');
  assert.equal(adminBannerSrc.includes('Live Queue & UPI Banner'), false);
  assert.ok(adminBannerSrc.includes('Live Queue & Center Status'));
});

test('Customer document upload fails closed when an existing canonical document has no verifiable owner', async () => {
  const source = readRepoFile('server.js');
  assert.match(
    source,
    /if \(!auth\.isAdmin && \(!existingOwner \|\| existingOwner !== docOwnerPhone\)\)/
  );
  assert.match(source, /Legacy records with unknown ownership must be reviewed by an Admin/);
});

test('Customer token deletion remains owner-scoped when token identifiers collide', () => {
  const source = readRepoFile('server.js');
  const routeStart = source.indexOf("app.delete('/api/tokens/:id'");
  const routeEnd = source.indexOf("// --- DELETED CUSTOMERS API", routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, 'Token deletion route must exist.');
  const route = source.slice(routeStart, routeEnd);
  assert.match(route, /if \(!auth\.isAdmin && auth\.customerPhone !== tokenPhone\)/);
  assert.match(route, /\$and:\s*\[\s*tokenMatch,\s*buildPhoneFilter\(tokenPhone\)/);
  assert.match(route, /const tokenDeleteFilter = auth\.isAdmin\s*\? tokenMatch/);
});

test('Public application tracking never returns administrator-supplied status text', () => {
  const source = readRepoFile('server.js');
  const routeStart = source.indexOf("app.get('/api/public/track/application/:id'");
  const routeEnd = source.indexOf("// 2. Verified Mobile Tracking", routeStart);
  assert.ok(routeStart >= 0 && routeEnd > routeStart, 'Public application tracking route must exist.');
  const route = source.slice(routeStart, routeEnd);
  assert.match(route, /const stageInfo = getTrackingStageInfo\(stageNum\)/);
  assert.match(route, /statusLabel: stageInfo\.statusLabel/);
  assert.match(route, /statusColor: stageInfo\.statusColor/);
  assert.match(route, /remarks: stageInfo\.remarks/);
  assert.doesNotMatch(route, /statusLabel: foundApp\.statusLabel|statusColor: foundApp\.statusColor|remarks: foundApp\.remarks/);
});
