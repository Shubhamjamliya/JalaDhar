/**
 * Expert onboarding emails: welcome, section progress, submission, review,
 * approval, correction requests and inactivity reminders.
 * Each automatic email is claimed in the database before sending, so it goes out once.
 */
const Vendor = require('../models/Vendor');
const { sendExpertEmail } = require('./emailService');
const { getVendorCompletionSummary } = require('./vendorOnboardingService');

// Order of the registration wizard
const SECTIONS = [
  { key: 'basic', name: 'Basic Information', cta: 'Complete Basic Information' },
  { key: 'qualification', name: 'Qualification', cta: 'Complete Qualification Details' },
  { key: 'training', name: 'Instrumentation', cta: 'Complete Instrumentation Details' },
  { key: 'address', name: 'Survey Areas & Availability Timings', cta: 'Complete Survey Areas & Availability Timings' },
  { key: 'kyc', name: 'KYC & Bank Details', cta: 'Complete KYC & Bank Details' }
];

const SECTION_COMPLETED = {
  basic: [
    'Your Basic Information section has been successfully completed.',
    'Please proceed to the next step and provide your educational and professional qualifications.'
  ],
  qualification: [
    'Your Qualification details have been successfully submitted.',
    'Please provide information about the instruments and equipment you use for groundwater surveys.'
  ],
  training: [
    'Your Instrumentation details have been successfully submitted.',
    'Please specify the geographical areas where you provide groundwater survey services and your available working timings.'
  ],
  address: [
    'Your Survey Areas & Availability Timings section has been successfully completed.',
    'You are now at the final registration step. Please provide your KYC documents and bank account details to complete your profile.'
  ]
};

const HOUR = 60 * 60 * 1000;
const REMINDERS = [
  { key: 'reminder24h', after: 24 * HOUR },
  { key: 'reminder72h', after: 72 * HOUR },
  { key: 'reminder7d', after: 7 * 24 * HOUR }
];

const stepPath = (key) => `/vendor/complete-profile?step=${key}`;
const sentPath = (key) => `onboardingEmails.sent.${key}`;

async function claim(vendorId, key) {
  const res = await Vendor.updateOne(
    { _id: vendorId, [sentPath(key)]: { $exists: false } },
    { $set: { [sentPath(key)]: new Date() } }
  );
  return res.modifiedCount === 1;
}

const release = (vendorId, key) => Vendor.updateOne({ _id: vendorId }, { $unset: { [sentPath(key)]: '' } });

async function sendOnce(vendor, key, mail) {
  if (!vendor?.email || !(await claim(vendor._id, key))) return;
  const result = await sendExpertEmail({ email: vendor.email, name: vendor.name, ...mail });
  if (!result?.success) await release(vendor._id, key);
  return result;
}

// Triggers run after the user's request, so a mail failure must never break it
const safely = (label, fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (err) {
    console.error(`[ExpertOnboardingEmail] ${label} failed:`, err.message);
  }
};

const findVendor = (vendorId) => Vendor.findById(vendorId)
  .select('name email expertId verificationStatus assignedTo onboardingEmails')
  .lean();

// A dropped mail connection must not lose the welcome email
const WELCOME_RETRY_DELAYS = [60 * 1000, 5 * 60 * 1000, 15 * 60 * 1000];

// Email 1
const onSignup = safely('welcome', async (vendorId, attempt = 0) => {
  const result = await sendOnce(await findVendor(vendorId), 'welcome', {
    subject: 'Welcome to Jaladhaara',
    paragraphs: [
      'Welcome to Jaladhaara!',
      "Your mobile number has been successfully verified. We are pleased to welcome you to India's groundwater survey professional network.",
      'To get started, please complete the five sections of your registration to submit your profile for verification.',
      'We look forward to having you onboard.'
    ],
    ctaText: SECTIONS[0].cta,
    ctaPath: stepPath('basic')
  });

  if (result && !result.success && attempt < WELCOME_RETRY_DELAYS.length) {
    setTimeout(() => onSignup(vendorId, attempt + 1), WELCOME_RETRY_DELAYS[attempt]).unref();
  }
});

// Emails 2-5 (new signups only)
const onProfileSaved = safely('section progress', async (vendorId) => {
  const vendor = await findVendor(vendorId);
  if (!vendor?.onboardingEmails?.enabled || vendor.verificationStatus !== 'INCOMPLETE') return;
  await Vendor.updateOne({ _id: vendorId }, { $set: { 'onboardingEmails.lastActivityAt': new Date() } });

  const completion = await getVendorCompletionSummary(vendorId);
  const next = SECTIONS.find((s) => !completion?.steps?.[s.key]);
  if (!vendor.email || !next) return;

  // If one save completes several sections, send only the latest
  const claimed = [];
  for (const { key } of SECTIONS) {
    if (SECTION_COMPLETED[key] && completion.steps[key] && (await claim(vendorId, key))) claimed.push(key);
  }
  const latest = claimed[claimed.length - 1];
  if (!latest) return;

  const result = await sendExpertEmail({
    email: vendor.email,
    name: vendor.name,
    subject: `${SECTIONS.find((s) => s.key === latest).name} completed`,
    paragraphs: SECTION_COMPLETED[latest],
    ctaText: next.cta,
    ctaPath: stepPath(next.key)
  });
  if (!result?.success) await Promise.all(claimed.map((key) => release(vendorId, key)));
});

// Email 7
async function sendUnderReview(vendor) {
  await sendOnce(vendor, 'underReview', {
    subject: 'Your profile is under review',
    paragraphs: [
      'Thank you for completing your registration with Jaladhaara.',
      'Your profile and submitted documents are currently under review by our verification team.',
      'Once the verification process is completed, you will receive an email notification regarding your profile approval status.',
      'We appreciate your patience and look forward to welcoming you to the Jaladhaara professional network.'
    ]
  });
}

// Email 6 (and 7 when an admin is already assigned)
const onSubmitted = safely('submission', async (vendorId) => {
  const vendor = await findVendor(vendorId);
  if (vendor?.verificationStatus !== 'APPLICATION_SUBMITTED') return;
  await Vendor.updateOne({ _id: vendorId }, { $set: { correctionRequest: null, rejectionReason: null } });

  await sendOnce(vendor, 'submitted', {
    subject: 'Registration completed successfully',
    paragraphs: [
      'Congratulations!',
      'You have successfully completed all five sections of your Jaladhaara Expert registration:'
    ],
    list: SECTIONS.map((s) => s.name),
    closing: [
      'Your registration has been successfully submitted to Jaladhaara.',
      'Our verification team will review your profile and documents. You will receive an email notification once the review process begins and your verification status is updated.',
      'Thank you for choosing Jaladhaara.'
    ]
  });
  if (vendor.assignedTo) await sendUnderReview(vendor);
});

const onAssigned = safely('under review', async (vendorId) => {
  const vendor = await findVendor(vendorId);
  if (vendor?.assignedTo && vendor.verificationStatus === 'APPLICATION_SUBMITTED') await sendUnderReview(vendor);
});

// Email 8 (after the agreement is signed)
const onActivated = safely('approval', async (vendorId) => {
  const vendor = await findVendor(vendorId);
  if (vendor?.verificationStatus !== 'ACTIVATED') return;
  await sendOnce(vendor, 'approved', {
    subject: 'Your Jaladhaara Expert profile is approved',
    paragraphs: [
      'Congratulations!',
      'Your Jaladhaara Expert profile has been successfully verified and approved.',
      `Your Expert ID: ${vendor.expertId}`,
      'Please keep this unique Expert ID for future communication and reference with Jaladhaara.',
      'You are now eligible to receive survey opportunities through the Jaladhaara Expert App, subject to your service coverage and availability.',
      'Log in to the app, update your availability and get ready to receive survey assignments.',
      'Welcome aboard!'
    ],
    ctaText: 'Open Jaladhaara Expert App',
    ctaPath: '/vendor/login'
  });
});

// Email 9 (sent every time an admin asks for a correction)
async function sendCorrectionRequired(vendor, sectionKey, reason) {
  const section = SECTIONS.find((s) => s.key === sectionKey);
  await Promise.all(['submitted', 'underReview'].map((key) => release(vendor._id, key)));
  if (!vendor.email) return { success: false, error: 'Expert has no email address' };
  return sendExpertEmail({
    email: vendor.email,
    name: vendor.name,
    subject: `Correction required: ${section.name}`,
    paragraphs: [
      'During the verification process, our team identified certain details or documents that require correction.',
      'Please log in to the Jaladhaara Expert App and review the feedback provided by our verification team.',
      `Correction Required: ${section.name}`,
      `Reason: ${reason}`,
      `How to re-upload: log in, open ${section.name}, remove the old file and upload a clear, correct one. Then go to KYC & Bank Details and tap "Submit for Verification".`,
      'Your profile will be reviewed again only after you submit it.'
    ],
    ctaText: `Update ${section.name}`,
    ctaPath: stepPath(section.key)
  });
}

// Inactivity reminders (new signups only)
async function runOnboardingReminders(now = Date.now()) {
  const vendors = await Vendor.find({
    'onboardingEmails.enabled': true,
    verificationStatus: 'INCOMPLETE',
    isActive: { $ne: false },
    email: { $nin: [null, ''] },
    'onboardingEmails.lastActivityAt': { $lte: new Date(now - REMINDERS[0].after) },
    [sentPath('reminder7d')]: { $exists: false }
  }).select('name email onboardingEmails').lean();

  for (const vendor of vendors) {
    const idle = now - new Date(vendor.onboardingEmails.lastActivityAt).getTime();
    const due = REMINDERS.filter((r) => idle >= r.after);
    const stage = due[due.length - 1];
    if (!stage || vendor.onboardingEmails.sent?.[stage.key]) continue;

    const completion = await getVendorCompletionSummary(vendor._id);
    const next = SECTIONS.find((s) => !completion?.steps?.[s.key]);
    // All sections filled but not submitted: point at the last step, where Submit is
    const target = next || SECTIONS[SECTIONS.length - 1];

    // Skipped earlier stages are marked so they are not sent afterwards
    for (const earlier of due.slice(0, -1)) await claim(vendor._id, earlier.key);
    await sendOnce(vendor, stage.key, {
      subject: 'Your Jaladhaara registration is incomplete',
      paragraphs: [
        'Your Jaladhaara Expert registration is still incomplete.',
        'Continue where you left off and complete the remaining sections to submit your profile for verification.',
        next ? `Pending Section: ${next.name}` : 'All sections are filled. Please submit your profile for verification.',
        'We look forward to welcoming you to the Jaladhaara professional network.'
      ],
      ctaText: next ? next.cta : 'Submit for Verification',
      ctaPath: stepPath(target.key)
    });
  }
}

function startOnboardingReminderCron() {
  const run = safely('reminders', () => runOnboardingReminders());
  setTimeout(run, 60 * 1000);
  setInterval(run, HOUR);
}

// Route middleware: run a trigger for the logged-in expert once the request succeeds
const afterSuccess = (trigger) => (req, res, next) => {
  res.on('finish', () => {
    if (res.statusCode < 300) trigger(req.params.vendorId || req.userId);
  });
  next();
};

module.exports = {
  SECTIONS,
  onSignup,
  onProfileSaved,
  onSubmitted,
  onAssigned,
  onActivated,
  sendCorrectionRequired,
  runOnboardingReminders,
  startOnboardingReminderCron,
  afterSuccess
};
