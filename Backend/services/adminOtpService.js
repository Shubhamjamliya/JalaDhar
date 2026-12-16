const Token = require('../models/Token');
const { TOKEN_TYPES } = require('../utils/constants');
const { generateOTP, generateToken } = require('../utils/generateOTP');

const MAX_ATTEMPTS = 5;

/**
 * Sends a code to an admin. Returns where it went, or null if nothing could be delivered.
 * Super Admin: mobile, with email only if the SMS cannot be sent.
 * Role admins: email, and mobile too when they have one.
 */
const deliverAdminOtp = async (admin, otp, deletion) => {
  const isSuper = admin.role === 'SUPER_ADMIN';
  const sent = [];

  const sms = async () => {
    if (!admin.phone) return;
    try {
      const result = await require('./smsService').sendSMSOTP({ phone: admin.phone, otp });
      // A "mocked" result means SMS is switched off, so nothing reached the phone
      if (result?.success && !result.mocked) sent.push(`mobile ending ${admin.phone.slice(-4)}`);
    } catch (error) {
      console.warn('[AdminOTP] SMS failed:', error.message);
    }
  };
  const email = async () => {
    try {
      const result = await require('./emailService').sendOTPEmail({
        email: admin.email, name: admin.name, otp, type: deletion ? 'admin_delete' : 'admin_login', target: deletion
      });
      if (result?.success) sent.push(`email ${admin.email}`);
    } catch (error) {
      console.warn('[AdminOTP] Email failed:', error.message);
    }
  };

  await sms();
  // The SMS template cannot say what a code is for, so a deletion code is also emailed with the details
  if (!isSuper || deletion || sent.length === 0) await email();

  // Local development without SMS or email set up
  if (sent.length === 0 && process.env.NODE_ENV !== 'production') {
    console.log(`[AdminOTP] Development code for ${admin.email}: ${otp}`);
    sent.push('the server log');
  }
  return sent.length ? sent.join(' and ') : null;
};

// `subject` ties a code to one action, such as the admin being deleted
const issueAdminOtp = async (admin, type, subject = '', deletion) => {
  const otp = generateOTP(6);
  const token = generateToken(32);
  // Earlier login codes stay valid until they expire, so a stranger's request cannot cancel yours
  if (type !== TOKEN_TYPES.ADMIN_LOGIN) await Token.deleteMany({ userId: admin._id, type });
  await Token.create({
    userId: admin._id,
    userModel: 'Admin',
    token,
    type,
    otp,
    email: subject || undefined,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000)
  });
  const destination = await deliverAdminOtp(admin, otp, deletion);
  if (!destination) await Token.deleteOne({ token });
  return destination ? { token, destination } : null;
};

// Strict check: no demo codes, limited attempts, single use
const consumeAdminOtp = async ({ token, otp, type, userId, subject }) => {
  if (!token || !otp) return null;
  const query = { token: String(token), type, isUsed: false, expiresAt: { $gt: new Date() } };
  if (userId) query.userId = userId;
  if (subject) query.email = subject;

  const doc = await Token.findOneAndUpdate(query, { $inc: { attempts: 1 } }, { new: true });
  if (!doc || doc.attempts > MAX_ATTEMPTS || doc.otp !== String(otp)) return null;

  const used = await Token.findOneAndUpdate({ _id: doc._id, isUsed: false }, { isUsed: true });
  return used ? doc : null;
};

module.exports = { deliverAdminOtp, issueAdminOtp, consumeAdminOtp };
