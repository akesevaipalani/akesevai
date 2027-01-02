// src/utils/otpFlowHelper.js
// Shared OTP delivery evaluation and strict verification token helpers for Customer Portal & Status Tracker.
// Fail-closed: never treat an undispatched or failed SMS response as delivered.

export const OTP_GATEWAY_UNAVAILABLE_TA =
  'SMS OTP சேவை தற்போது கிடைக்கவில்லை. தயவுசெய்து பின்னர் முயற்சிக்கவும் அல்லது மையத்தைத் தொடர்பு கொள்ளவும்.';
export const OTP_GATEWAY_UNAVAILABLE_EN =
  'SMS OTP service is currently unavailable. Please try again later or contact the centre.';

export const OTP_DELIVERY_FAILED_TA =
  'SMS OTP அனுப்ப முடியவில்லை. தயவுசெய்து சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.';
export const OTP_DELIVERY_FAILED_EN =
  'Failed to deliver SMS OTP. Please try again later.';

export const OTP_NETWORK_ERROR_TA =
  'OTP சேவை இணைப்பில் பிழை ஏற்பட்டது. தயவுசெய்து சிறிது நேரம் கழித்து மீண்டும் முயற்சிக்கவும்.';
export const OTP_NETWORK_ERROR_EN =
  'OTP service connection error. Please try again later.';

const SAFE_ERROR_MESSAGES = {
  SMS_GATEWAY_NOT_CONFIGURED: `${OTP_GATEWAY_UNAVAILABLE_TA} (${OTP_GATEWAY_UNAVAILABLE_EN})`,
  SMS_DISPATCH_FAILED: `${OTP_DELIVERY_FAILED_TA} (${OTP_DELIVERY_FAILED_EN})`,
  NETWORK_ERROR: `${OTP_NETWORK_ERROR_TA} (${OTP_NETWORK_ERROR_EN})`
};

/**
 * Evaluates a POST /api/otp/send response fail-closed.
 * Returns { ok: true, resendCooldown, message } ONLY when success===true AND deliveryStatus.dispatched!==false.
 */
export function evaluateOtpSendResult(res) {
  if (!res || typeof res !== 'object') {
    return {
      ok: false,
      errorCode: 'SMS_DISPATCH_FAILED',
      message: SAFE_ERROR_MESSAGES.SMS_DISPATCH_FAILED,
      resendCooldown: 0
    };
  }

  // Strict fail-closed check (F-2167-9): missing deliveryStatus must NEVER be treated as confirmed SMS dispatch
  const deliveryDispatched = Boolean(res.deliveryStatus && res.deliveryStatus.dispatched === true);
  const isSuccess = res.success === true && deliveryDispatched;

  if (isSuccess) {
    const cooldown = Number(res.resendCooldown);
    return {
      ok: true,
      errorCode: null,
      message: typeof res.message === 'string' ? res.message : '',
      resendCooldown: Number.isFinite(cooldown) && cooldown > 0 ? cooldown : 30
    };
  }

  const rawCode = String(res.error || res.deliveryStatus?.error || 'SMS_DISPATCH_FAILED').trim().toUpperCase();
  const errorCode =
    rawCode === 'SMS_GATEWAY_NOT_CONFIGURED' ||
    rawCode === 'RESEND_COOLDOWN' ||
    rawCode === 'INVALID_PHONE' ||
    rawCode === 'INVALID_OTP_PURPOSE' ||
    rawCode === 'RATE_LIMIT_EXCEEDED' ||
    rawCode === 'NETWORK_ERROR'
      ? rawCode
      : 'SMS_DISPATCH_FAILED';

  // Never propagate a misleading "OTP sent" message if success was mistakenly true while dispatched===false
  const canUseServerMessage =
    res.success === false &&
    typeof res.message === 'string' &&
    res.message.trim().length > 0 &&
    errorCode !== 'SMS_DISPATCH_FAILED';

  const message = canUseServerMessage
    ? res.message.trim()
    : (SAFE_ERROR_MESSAGES[errorCode] ||
        (res.success === false && typeof res.message === 'string' && res.message.trim()) ||
        SAFE_ERROR_MESSAGES.SMS_DISPATCH_FAILED);

  return {
    ok: false,
    errorCode,
    message,
    resendCooldown: errorCode === 'RESEND_COOLDOWN' && Number(res.retryAfter) > 0 ? Number(res.retryAfter) : 0
  };
}

/**
 * Determines the next OTP wizard step after attempting OTP send.
 * Never advances to step 2 unless OTP delivery actually succeeded.
 */
export function resolveOtpStepAfterSend(currentStep, sendEvaluation) {
  if (sendEvaluation && sendEvaluation.ok === true) {
    return 2;
  }
  return currentStep;
}

/**
 * Extracts a server-issued OTP verification token strictly without insecure fallbacks.
 */
export function extractVerifiedOtpToken(verifyRes) {
  if (!verifyRes || verifyRes.success !== true) return null;
  if (typeof verifyRes.verifiedToken !== 'string') return null;
  const trimmed = verifyRes.verifiedToken.trim();
  if (trimmed.length < 16) return null;
  return trimmed;
}
