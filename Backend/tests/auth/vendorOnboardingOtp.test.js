/**
 * Integration tests for:
 *  1. Expert OTP-first login/signup -> Name & Quick Location -> INCOMPLETE account creation
 *  2. Progressive save-per-step profile updates & application submission validation
 *  3. Isolation of INCOMPLETE experts from booking matching, go-online toggle, and Admin pending KYC queue
 *  4. Admin custom Push + In-App notification preview & dispatch for Experts and Farmers/Users
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key';
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || 'test-refresh-secret-key';
process.env.ALLOW_DEMO_OTP = 'true';

const assert = require('assert');
const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

// Stub outbound email, SMS, and Firebase push side effects in isolated test environment
const customNotificationEmailCalls = [];
const emailServicePath = require.resolve('../../services/emailService');
require.cache[emailServicePath] = {
  id: emailServicePath,
  filename: emailServicePath,
  loaded: true,
  exports: {
    sendOTPEmail: async () => ({ success: true }),
    sendWelcomeEmail: async () => ({ success: true }),
    sendVendorApprovalEmail: async () => ({ success: true }),
    sendVendorRejectionEmail: async () => ({ success: true }),
    sendAdminCustomNotificationEmail: async (payload) => {
      customNotificationEmailCalls.push(payload);
      return { success: true, messageId: `mock-msg-${customNotificationEmailCalls.length}` };
    }
  }
};

const smsServicePath = require.resolve('../../services/smsService');
require.cache[smsServicePath] = {
  id: smsServicePath,
  filename: smsServicePath,
  loaded: true,
  exports: {
    sendSMSOTP: async () => ({ success: true }),
    sendSMS: async () => ({ success: true })
  }
};

const pushCalls = [];
const firebaseAdminPath = require.resolve('../../services/firebaseAdmin');
require.cache[firebaseAdminPath] = {
  id: firebaseAdminPath,
  filename: firebaseAdminPath,
  loaded: true,
  exports: {
    sendPushNotification: async (tokens, payload) => {
      pushCalls.push({ tokens, payload });
      return { successCount: tokens.length, failureCount: 0, invalidTokens: [] };
    }
  }
};

const Admin = require('../../models/Admin');
const User = require('../../models/User');
const Vendor = require('../../models/Vendor');
const VendorDocument = require('../../models/VendorDocument');
require('../../models/Zone');
require('../../models/City');
const Booking = require('../../models/Booking');
const Notification = require('../../models/Notification');
const NotificationCampaign = require('../../models/NotificationCampaign');
const FCMToken = require('../../models/FCMToken');
const { generateAccessToken } = require('../../utils/tokenService');
const { VENDOR_VERIFICATION_STATUS } = require('../../utils/constants');

const vendorAuthRoutes = require('../../routes/vendor-routes/auth.routes');
const vendorProfileRoutes = require('../../routes/vendor-routes/profile.routes');
const vendorAgreementRoutes = require('../../routes/vendor-routes/expertAgreement.routes');
const adminVendorRoutes = require('../../routes/admin-routes/vendorApproval.routes');
const adminNotificationRoutes = require('../../routes/admin-routes/adminNotification.routes');
const adminSettingsRoutes = require('../../routes/admin-routes/settings.routes');
const publicSettingsRoutes = require('../../routes/settings.routes');
const path = require('path');
const fs = require('fs');

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/public', express.static(path.join(__dirname, '..', '..', 'public')));
  app.use('/api/vendors/auth', vendorAuthRoutes);
  app.use('/api/vendors/agreement', vendorAgreementRoutes);
  app.use('/api/vendors', vendorProfileRoutes);
  app.use('/api/admin/settings', adminSettingsRoutes);
  app.use('/api/admin', adminVendorRoutes);
  app.use('/api/admin/notifications', adminNotificationRoutes);
  app.use('/api/settings', publicSettingsRoutes);
  return app;
}

async function run() {
  const mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const app = buildApp();

  let passed = 0;
  const check = (cond, name) => {
    assert(cond, name);
    passed += 1;
    console.log(`  ✓ ${name}`);
  };

  try {
    console.log('\n=== Expert OTP-First Onboarding & Admin Custom Notifications Tests ===');

    const admin = await Admin.create({
      name: 'Super Admin',
      email: 'super@jaladhaara.test',
      password: 'password123',
      role: 'SUPER_ADMIN',
      isActive: true
    });
    const adminToken = generateAccessToken({ userId: admin._id, role: 'SUPER_ADMIN', email: admin.email });

    // 1. Send Login OTP for new expert phone
    const otpSendRes = await request(app)
      .post('/api/vendors/auth/send-login-otp')
      .send({ phone: '9876501234' });
    check(otpSendRes.status === 200 && otpSendRes.body.success === true, 'send-login-otp succeeds for new mobile number');
    check(otpSendRes.body.isNewVendor === true, 'send-login-otp flags isNewVendor = true');
    const loginToken = otpSendRes.body.data.token;
    const devOtp = otpSendRes.body.data.devOtp;
    check(Boolean(loginToken && devOtp), 'send-login-otp returns verification token and devOtp');

    // 2. Verify OTP without Name/Location -> requiresProfileBasics
    const step1Verify = await request(app)
      .post('/api/vendors/auth/verify-login-otp')
      .send({ token: loginToken, otp: devOtp });
    check(step1Verify.status === 200 && step1Verify.body.requiresProfileBasics === true, 'verify-login-otp asks for Name & Location when new');

    // 3a. Verify OTP with Name & Location but missing Email -> rejected without burning OTP
    const missingEmailVerify = await request(app)
      .post('/api/vendors/auth/verify-login-otp')
      .send({
        token: loginToken,
        otp: devOtp,
        name: 'Ramesh Hydro',
        state: 'Maharashtra',
        district: 'Pune'
      });
    check(missingEmailVerify.status === 400 && missingEmailVerify.body.success === false, 'verify-login-otp rejects new expert sign-up when email is missing');

    // 3b. Verify OTP with invalid Email -> rejected without burning OTP
    const invalidEmailVerify = await request(app)
      .post('/api/vendors/auth/verify-login-otp')
      .send({
        token: loginToken,
        otp: devOtp,
        name: 'Ramesh Hydro',
        email: 'not-an-email',
        state: 'Maharashtra',
        district: 'Pune'
      });
    check(invalidEmailVerify.status === 400 && invalidEmailVerify.body.success === false, 'verify-login-otp rejects invalid email without burning OTP');

    // 3c. Verify OTP with Name, Email & Quick Location -> creates INCOMPLETE Vendor & returns JWT
    const step2Verify = await request(app)
      .post('/api/vendors/auth/verify-login-otp')
      .send({
        token: loginToken,
        otp: devOtp,
        name: 'Ramesh Hydro',
        email: 'ramesh.hydro@example.com',
        state: 'Maharashtra',
        district: 'Pune'
      });
    check(step2Verify.status === 200 && step2Verify.body.success === true, 'verify-login-otp creates new vendor with Name + Email + Location');
    check(step2Verify.body.data.vendor.email === 'ramesh.hydro@example.com', 'new expert has normalized email stored on account');
    check(step2Verify.body.data.vendor.verificationStatus === VENDOR_VERIFICATION_STATUS.INCOMPLETE, 'new expert starts with verificationStatus INCOMPLETE');
    check(step2Verify.body.data.vendor.isApproved === false && step2Verify.body.data.vendor.isOnline === false, 'new expert starts unapproved and offline');
    check(step2Verify.body.data.vendor.profileCompletion.percentage === 0, 'initial profileCompletion is 0%');

    const vendorId = step2Verify.body.data.vendor.id;
    const vendorJwt = step2Verify.body.data.tokens.accessToken;

    // Register FCM token for this incomplete expert
    await FCMToken.saveToken(vendorId, 'Vendor', 'fcm-vendor-token-1', 'web');

    // 4. Online toggle blocked & agreement modal not triggered while INCOMPLETE
    const onlineBlocked = await request(app)
      .patch('/api/vendors/online-status')
      .set('Authorization', `Bearer ${vendorJwt}`)
      .send({ isOnline: true });
    check(onlineBlocked.status === 403, 'INCOMPLETE expert cannot toggle online status');

    const agreementStatusRes = await request(app)
      .get('/api/vendors/agreement/status')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(
      agreementStatusRes.status === 200 && agreementStatusRes.body.data.requiresAcceptance === false,
      'INCOMPLETE expert does not get prompted for Expert Agreement before KYC approval'
    );

    // 5. Incomplete expert appears in Admin INCOMPLETE leads, NOT in Pending KYC queue
    const adminPendingRes = await request(app)
      .get('/api/admin/vendors/pending')
      .set('Authorization', `Bearer ${adminToken}`);
    check(adminPendingRes.status === 200 && adminPendingRes.body.data.vendors.length === 0, 'INCOMPLETE expert does not pollute Admin Pending KYC queue');

    const adminLeadsRes = await request(app)
      .get('/api/admin/vendors?verificationStatus=INCOMPLETE')
      .set('Authorization', `Bearer ${adminToken}`);
    check(
      adminLeadsRes.status === 200 &&
      adminLeadsRes.body.data.vendors.length === 1 &&
      adminLeadsRes.body.data.incompleteCount === 1,
      'Admin can filter INCOMPLETE expert leads with incompleteCount'
    );

    const approveIncompleteRes = await request(app)
      .patch(`/api/admin/vendors/${vendorId}/approve`)
      .set('Authorization', `Bearer ${adminToken}`);
    check(approveIncompleteRes.status === 400, 'Admin cannot approve an INCOMPLETE expert before submission');

    // 6. Submit application before completing steps fails with missingFields
    const earlySubmit = await request(app)
      .post('/api/vendors/profile/submit-application')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(earlySubmit.status === 400 && Array.isArray(earlySubmit.body.data.profileCompletion.missingFields), 'submit-application blocks incomplete submission with missingFields');

    // 7. Progressive step saves via PUT /api/vendors/profile + docs/gallery -> submit succeeds
    const clearEmailRes = await request(app)
      .put('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`)
      .send({ email: '' });
    check(clearEmailRes.status === 400 && clearEmailRes.body.success === false, 'PUT /api/vendors/profile rejects clearing email to empty');

    const { computeVendorProfileCompletion, getOptionalExpertFields } = require('../../services/vendorOnboardingService');
    const Settings = require('../../models/Settings');
    await Settings.create({ key: 'EXPERT_OPTIONAL_FIELDS', value: ['email', 'gender'], label: 'Optional Expert Registration Fields', type: 'json', category: 'general' });
    const activeOptional = await getOptionalExpertFields();
    check(!activeOptional.includes('email') && activeOptional.includes('gender'), 'getOptionalExpertFields never allows email to become optional');
    await Settings.deleteOne({ key: 'EXPERT_OPTIONAL_FIELDS' });
    const noEmailCompletion = computeVendorProfileCompletion({ name: 'Test', phone: '9000000000' }, null, [], { optionalFields: ['email'] });
    check(noEmailCompletion.missingFields.includes('Email Address'), 'computeVendorProfileCompletion always requires Email Address even if email is in optionalFields');
    check(
      noEmailCompletion.missingFields.includes('College / University / Institution') &&
      !noEmailCompletion.missingFields.includes('Graduation Year'),
      'qualification requires College / University / Institution and keeps Graduation Year optional'
    );

    const stepBasicWithoutPhoto = await request(app)
      .put('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`)
      .send({
        name: 'Ramesh Hydro',
        email: 'ramesh.hydro@example.com',
        gender: 'Male',
        dob: '1990-05-10',
        bloodGroup: 'O+',
        designation: 'Hydrogeologist'
      });
    check(
      stepBasicWithoutPhoto.status === 200 &&
      stepBasicWithoutPhoto.body.data.profileCompletion.steps.basic === false &&
      stepBasicWithoutPhoto.body.data.profileCompletion.stepMissing.basic.includes('Passport Photo or Selfie'),
      'Basic step requires Passport Photo or Selfie by default'
    );

    await VendorDocument.create({
      vendor: vendorId,
      documentType: 'PROFILE_PICTURE',
      url: 'https://example.com/passport-photo.jpg',
      publicId: 'test_profile_photo',
      status: 'PENDING'
    });
    const stepBasicWithPhoto = await request(app)
      .get('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(stepBasicWithPhoto.status === 200 && stepBasicWithPhoto.body.data.profileCompletion.steps.basic === true, 'saving Basic tab + Passport Photo marks basic step complete (20%)');

    await request(app)
      .put('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`)
      .send({
        education: 'M.Sc Geology',
        specialization: 'Hydrogeology',
        institution: 'Pune University / Fergusson College',
        experience: 8,
        machineType: 'PQWT',
        servicePrice: 3500,
        isGstRegistered: 'No',
        panNo: 'ABCDE1234F',
        bankDetails: {
          accountHolderName: 'Ramesh Hydro',
          bankName: 'State Bank of India',
          ifscCode: 'SBIN0001234',
          accountNumber: '123456789012'
        },
        state: 'Maharashtra',
        district: 'Pune',
        waitlistCity: true,
        requestedCity: 'Pune',
        serviceRadius: '50 km',
        willingToTravel: 'Yes',
        modeOfTravel: ['Bike']
      });

    // Attach required documents + 3 gallery images
    await VendorDocument.create([
      { vendor: vendorId, documentType: 'CERTIFICATE', url: 'https://cdn.test/deg.pdf', publicId: 'deg1', status: 'PENDING' },
      { vendor: vendorId, documentType: 'EQUIPMENT_PHOTO', url: 'https://cdn.test/eq.jpg', publicId: 'eq1', status: 'PENDING' },
      { vendor: vendorId, documentType: 'PAN', url: 'https://cdn.test/pan.jpg', publicId: 'pan1', status: 'PENDING' },
      { vendor: vendorId, documentType: 'AADHAR', url: 'https://cdn.test/aadhar.jpg', publicId: 'aad1', status: 'PENDING' }
    ]);
    await Vendor.findByIdAndUpdate(vendorId, {
      $set: {
        gallery: [
          { url: 'https://cdn.test/g1.jpg', publicId: 'g1' },
          { url: 'https://cdn.test/g2.jpg', publicId: 'g2' },
          { url: 'https://cdn.test/g3.jpg', publicId: 'g3' }
        ]
      }
    });

    const fullSubmit = await request(app)
      .post('/api/vendors/profile/submit-application')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(fullSubmit.status === 200 && fullSubmit.body.data.vendor.verificationStatus === VENDOR_VERIFICATION_STATUS.APPLICATION_SUBMITTED, 'submit-application transitions INCOMPLETE -> APPLICATION_SUBMITTED');

    const adminNotifs = await Notification.find({ recipient: admin._id, recipientModel: 'Admin', type: 'NEW_VENDOR_REGISTRATION' });
    check(adminNotifs.length === 1, 'submit-application notifies Admin of new completed application');

    // 8. Admin Custom Notifications (Preview + Send for Incomplete Experts & Farmers without bookings)
    await Vendor.create({
      name: 'Suresh Incomplete',
      phone: '9988776655',
      state: 'Karnataka',
      district: 'Bengaluru',
      verificationStatus: 'INCOMPLETE',
      isApproved: false,
      isOnline: false
    });
    const incompleteVendor = await Vendor.findOne({ phone: '9988776655' });
    await FCMToken.saveToken(incompleteVendor._id, 'Vendor', 'fcm-incomplete-1', 'web');

    const farmerNoBooking = await User.create({
      name: 'Kisan Patel',
      phone: '9112233445',
      password: 'password123',
      address: { state: 'Gujarat', city: 'Surat' }
    });
    await FCMToken.saveToken(farmerNoBooking._id, 'User', 'fcm-farmer-1', 'web');

    const previewVendorRes = await request(app)
      .post('/api/admin/notifications/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ targetRole: 'VENDOR', vendorStatus: 'INCOMPLETE' });
    check(previewVendorRes.status === 200 && previewVendorRes.body.data.vendorCount === 1 && previewVendorRes.body.data.reachablePushCount === 1, 'Admin preview accurately counts INCOMPLETE experts & FCM reach');

    const sendVendorRes = await request(app)
      .post('/api/admin/notifications/send')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetRole: 'VENDOR',
        type: 'ONBOARDING_REMINDER',
        title: 'Finish your profile',
        body: 'Hi {{name}}, complete setup for {{city}} to get bookings.',
        actionUrl: '/vendor/complete-profile',
        filters: { vendorStatus: 'INCOMPLETE' },
        saveAsTemplate: true,
        templateName: 'Incomplete Expert Nudge'
      });
    check(sendVendorRes.status === 201 && sendVendorRes.body.data.stats.inAppCreated === 1 && sendVendorRes.body.data.stats.pushSent === 1, 'Admin custom notification delivers In-App + Push to INCOMPLETE experts');

    const expertNotif = await Notification.findOne({ recipient: incompleteVendor._id, recipientModel: 'Vendor' });
    check(
      expertNotif &&
      expertNotif.message.includes('Suresh Incomplete') &&
      expertNotif.actionUrl === '/vendor/complete-profile',
      'Personalized message and actionUrl stored on Expert notification'
    );

    const sendUserRes = await request(app)
      .post('/api/admin/notifications/send')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetRole: 'USER',
        type: 'CUSTOM_BROADCAST',
        title: 'Book Survey Today',
        body: 'Hello {{name}}, get your borewell point checked.',
        actionUrl: '/user/request-service',
        filters: { userSegment: 'NO_BOOKINGS' }
      });
    check(sendUserRes.status === 201 && sendUserRes.body.data.stats.inAppCreated === 1 && sendUserRes.body.data.stats.pushSent === 1, 'Admin custom notification delivers In-App + Push to NO_BOOKINGS Farmers');

    const campaignsRes = await request(app)
      .get('/api/admin/notifications/campaigns')
      .set('Authorization', `Bearer ${adminToken}`);
    const templatesRes = await request(app)
      .get('/api/admin/notifications/templates')
      .set('Authorization', `Bearer ${adminToken}`);
    check(campaignsRes.body.data.campaigns.length === 2, 'Campaign history lists both dispatched campaigns');
    check(templatesRes.body.data.templates.length === 1, 'Saved Admin template is listed for reuse');
    check(customNotificationEmailCalls.length === 0, 'Email is NOT dispatched when sendEmail defaults to false');

    // Dual-channel (Push + In-App + Email) Admin notification campaign & preview email reach
    const previewNoEmailRes = await request(app)
      .post('/api/admin/notifications/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ targetRole: 'VENDOR', vendorStatus: 'INCOMPLETE' });
    check(
      previewNoEmailRes.status === 200 && previewNoEmailRes.body.data.reachableEmailCount === 0,
      'Admin preview returns reachableEmailCount=0 when targeted experts lack email'
    );

    await Vendor.updateOne(
      { _id: incompleteVendor._id },
      { $set: { email: 'suresh.incomplete@example.com' } }
    );

    const previewDualRes = await request(app)
      .post('/api/admin/notifications/preview')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ targetRole: 'VENDOR', vendorStatus: 'INCOMPLETE' });
    check(
      previewDualRes.status === 200 &&
      typeof previewDualRes.body.data.reachableEmailCount === 'number' &&
      previewDualRes.body.data.reachableEmailCount === 1,
      'Admin preview reports reachableEmailCount for targets with valid email'
    );

    const sendDualRes = await request(app)
      .post('/api/admin/notifications/send')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        targetRole: 'VENDOR',
        type: 'ADMIN_ANNOUNCEMENT',
        title: 'Important Policy Update for {{name}}',
        body: 'Hi {{name}}, please review the updated guidelines in {{city}}.',
        actionUrl: '/vendor/profile',
        sendEmail: true,
        filters: { vendorStatus: 'INCOMPLETE' },
        saveAsTemplate: true,
        templateName: 'Policy Email + Push Broadcast'
      });
    check(
      sendDualRes.status === 201 &&
      sendDualRes.body.data.campaign.sendEmail === true &&
      sendDualRes.body.data.stats.emailEligible === 1 &&
      sendDualRes.body.data.stats.emailSent === 1 &&
      sendDualRes.body.data.stats.emailFailed === 0 &&
      customNotificationEmailCalls.length === 1 &&
      customNotificationEmailCalls[0].title.includes('Suresh Incomplete') &&
      customNotificationEmailCalls[0].body.includes('Suresh Incomplete') &&
      customNotificationEmailCalls[0].actionUrl === '/vendor/profile',
      'Admin notification with sendEmail=true sends personalized email alongside Push & In-App'
    );

    const dualTemplatesRes = await request(app)
      .get('/api/admin/notifications/templates')
      .set('Authorization', `Bearer ${adminToken}`);
    const savedDualTpl = dualTemplatesRes.body.data.templates.find((t) => t.templateName === 'Policy Email + Push Broadcast');
    check(savedDualTpl && savedDualTpl.sendEmail === true, 'Saved Admin template preserves sendEmail=true preference');

    // 9. Wallet activation gate: hasAcceptedBooking is false until expert accepts a booking
    const profileBeforeAccept = await request(app)
      .get('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(
      profileBeforeAccept.status === 200 &&
      profileBeforeAccept.body.data.hasAcceptedBooking === false &&
      profileBeforeAccept.body.data.vendor.hasAcceptedBooking === false,
      'GET /api/vendors/profile reports hasAcceptedBooking=false before accepting a booking'
    );

    const Service = require('../../models/Service');
    const svc = await Service.create({
      vendor: vendorId,
      name: 'Groundwater Survey',
      category: 'Hydrogeologist',
      machineType: 'PQWT',
      price: 3500,
      status: 'APPROVED'
    });
    const testBooking = await Booking.create({
      user: farmerNoBooking._id,
      vendor: vendorId,
      service: svc._id,
      status: 'ASSIGNED',
      vendorStatus: 'ASSIGNED',
      userStatus: 'ASSIGNED',
      scheduledDate: new Date(Date.now() + 86400000),
      address: { street: 'Plot 1', city: 'Pune', state: 'Maharashtra', pincode: '411001' },
      payment: {
        baseServiceFee: 3500,
        subtotal: 4130,
        gst: 630,
        totalAmount: 4130,
        advanceAmount: 1652,
        remainingAmount: 2478
      }
    });
    const profileAssignedOnly = await request(app)
      .get('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(profileAssignedOnly.body.data.hasAcceptedBooking === false, 'ASSIGNED booking alone does not unlock Wallet before expert acceptance');

    await Booking.findByIdAndUpdate(testBooking._id, {
      $set: { status: 'ACCEPTED', vendorStatus: 'ACCEPTED', acceptedAt: new Date() }
    });
    const profileAfterAccept = await request(app)
      .get('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(
      profileAfterAccept.status === 200 &&
      profileAfterAccept.body.data.hasAcceptedBooking === true &&
      profileAfterAccept.body.data.vendor.hasAcceptedBooking === true,
      'GET /api/vendors/profile reports hasAcceptedBooking=true once expert accepts a booking'
    );

    // 10. Admin WALTA Act PDF Upload, Public Retrieval, & Cleanup
    const invalidPdfRes = await request(app)
      .post('/api/admin/settings/policy/walta-pdf')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('pdf', Buffer.from('not-a-pdf'), { filename: 'walta.txt', contentType: 'text/plain' });
    check(invalidPdfRes.status === 400, 'WALTA PDF upload rejects non-PDF files');

    const fakePdfRes = await request(app)
      .post('/api/admin/settings/policy/walta-pdf')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('pdf', Buffer.from('fake-bytes-header'), { filename: 'spoof.pdf', contentType: 'application/pdf' });
    check(fakePdfRes.status === 400, 'WALTA PDF upload rejects spoofed .pdf without %PDF- signature');

    const samplePdfBytes = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n');
    const uploadPdfRes = await request(app)
      .post('/api/admin/settings/policy/walta-pdf')
      .set('Authorization', `Bearer ${adminToken}`)
      .attach('pdf', samplePdfBytes, { filename: 'Telangana-WALTA-Act.pdf', contentType: 'application/pdf' });
    const uploadedPdfUrl = uploadPdfRes.body?.data?.pdf?.url;
    check(
      uploadPdfRes.status === 200 &&
      uploadPdfRes.body.success === true &&
      typeof uploadedPdfUrl === 'string' &&
      uploadedPdfUrl.startsWith('/public/policies/') &&
      uploadPdfRes.body.data.pdf.fileName === 'Telangana-WALTA-Act.pdf',
      'Admin can upload WALTA Act PDF for policy settings'
    );

    const publicPolicyRes = await request(app).get('/api/settings?category=policy');
    const exposedWaltaPdf = publicPolicyRes.body?.data?.settings?.find((s) => s.key === 'walta_policy_pdf');
    check(
      publicPolicyRes.status === 200 &&
      exposedWaltaPdf?.value?.url === uploadedPdfUrl,
      'GET /api/settings?category=policy exposes walta_policy_pdf to Expert Profile'
    );

    const servedPdfRes = await request(app).get(uploadedPdfUrl);
    check(servedPdfRes.status === 200 && Buffer.from(servedPdfRes.body).toString('utf8').startsWith('%PDF-1.4'), 'Uploaded WALTA Act PDF is served via /public/policies');

    const deletePdfRes = await request(app)
      .delete('/api/admin/settings/policy/walta-pdf')
      .set('Authorization', `Bearer ${adminToken}`);
    const deletedLocalPath = path.join(__dirname, '..', '..', uploadedPdfUrl);
    const publicPolicyAfterDelete = await request(app).get('/api/settings?category=policy');
    const waltaPdfAfterDelete = publicPolicyAfterDelete.body?.data?.settings?.find((s) => s.key === 'walta_policy_pdf');
    check(
      deletePdfRes.status === 200 &&
      !waltaPdfAfterDelete &&
      !fs.existsSync(deletedLocalPath),
      'DELETE /api/admin/settings/policy/walta-pdf clears setting and removes stored file'
    );

    // 11. Multi-Document Retrieval & Individual Delete API
    const extraCert = await VendorDocument.create({
      vendor: vendorId,
      documentType: 'CERTIFICATE',
      url: 'https://example.com/extra-cert.pdf',
      publicId: 'test_extra_cert',
      name: 'Hydrogeology Diploma.pdf',
      status: 'PENDING'
    });
    const extraPan = await VendorDocument.create({
      vendor: vendorId,
      documentType: 'PAN',
      url: 'https://example.com/pan-back.jpg',
      publicId: 'test_pan_back',
      name: 'PAN-Back.jpg',
      status: 'PENDING'
    });

    const multiDocProfile = await request(app)
      .get('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(
      multiDocProfile.status === 200 &&
      multiDocProfile.body.data.vendor.documents.certificates.length >= 2 &&
      multiDocProfile.body.data.vendor.documents.panCards.length >= 2 &&
      Boolean(multiDocProfile.body.data.vendor.documents.panCard?.url),
      'GET /api/vendors/profile returns multi-document arrays alongside singular fallbacks'
    );

    const invalidDocMimeRes = await request(app)
      .post('/api/vendors/documents')
      .set('Authorization', `Bearer ${vendorJwt}`)
      .field('documentType', 'CERTIFICATE')
      .attach('document', Buffer.from('not-an-image'), { filename: 'script.js', contentType: 'application/javascript' });
    check(invalidDocMimeRes.status === 400, 'POST /api/vendors/documents returns 400 on unsupported file types');

    const invalidDeleteRes = await request(app)
      .delete('/api/vendors/documents/not-a-valid-id')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(invalidDeleteRes.status === 400, 'DELETE /api/vendors/documents/:documentId rejects invalid ObjectId with 400');

    const deleteExtraRes = await request(app)
      .delete(`/api/vendors/documents/${extraCert._id}`)
      .set('Authorization', `Bearer ${vendorJwt}`);
    const afterDeleteProfile = await request(app)
      .get('/api/vendors/profile')
      .set('Authorization', `Bearer ${vendorJwt}`);
    check(
      deleteExtraRes.status === 200 &&
      afterDeleteProfile.body.data.vendor.documents.certificates.length === 1 &&
      extraPan._id !== undefined,
      'DELETE /api/vendors/documents/:documentId removes one uploaded document while preserving others'
    );

    // Ensure soft-deleted documents are NOT resurrected even when active count reaches 0
    const tempNoDocVendor = await Vendor.create({
      name: 'Temp Vendor',
      email: 'tempnodoc@example.com',
      phone: '9888877777',
      verificationStatus: 'INCOMPLETE'
    });
    const tempJwt = generateAccessToken({ userId: tempNoDocVendor._id, role: 'VENDOR', email: tempNoDocVendor.email });
    const tempDoc = await VendorDocument.create({
      vendor: tempNoDocVendor._id,
      documentType: 'CERTIFICATE',
      url: 'https://example.com/temp-cert.pdf',
      publicId: 'test_temp_cert',
      status: 'PENDING'
    });
    await request(app).delete(`/api/vendors/documents/${tempDoc._id}`).set('Authorization', `Bearer ${tempJwt}`);
    const tempAfterDelete = await request(app).get('/api/vendors/profile').set('Authorization', `Bearer ${tempJwt}`);
    check(
      tempAfterDelete.status === 200 &&
      tempAfterDelete.body.data.vendor.documentsList.length === 0 &&
      !tempAfterDelete.body.data.vendor.documents.certificates,
      'Soft-deleted documents stay excluded when vendor has zero active documents'
    );

    const adminDetailRes = await request(app)
      .get(`/api/admin/vendors/${vendorId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    check(
      adminDetailRes.status === 200 &&
      adminDetailRes.body.data.vendor.documents.panCards.length >= 2 &&
      adminDetailRes.body.data.vendor.documents.certificates.length === 1 &&
      Boolean(adminDetailRes.body.data.vendor.profileCompletion?.steps),
      'GET /api/admin/vendors/:vendorId returns multi-document arrays and profileCompletion consistently'
    );

    console.log(`\nALL ${passed} INTEGRATION CHECKS PASSED!`);
  } finally {
    await mongoose.disconnect();
    await mongod.stop();
  }
}

run().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
