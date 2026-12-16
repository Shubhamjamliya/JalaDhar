const nodemailer = require('nodemailer');
const MailComposer = require('nodemailer/lib/mail-composer');
const { ImapFlow } = require('imapflow');
const path = require('path');
const fs = require('fs');

// Replies go to a monitored mailbox, since emails are sent from noreply@
const SUPPORT_REPLY_TO = process.env.EMAIL_REPLY_TO_SUPPORT || 'support@jaladhaaraapp.in';
const EXPERTS_REPLY_TO = process.env.EMAIL_REPLY_TO_EXPERTS || SUPPORT_REPLY_TO;

// Create transporter
const createTransporter = (useExperts = false) => {
  return nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.gmail.com',
    port: process.env.EMAIL_PORT || 587,
    secure: false,
    auth: {
      user: useExperts ? process.env.EXPERTS_EMAIL_USER : process.env.EMAIL_USER,
      pass: useExperts ? process.env.EXPERTS_EMAIL_PASS : process.env.EMAIL_PASS
    }
  });
};

// SMTP does not save to Sent, so we upload a copy over IMAP.
// Gmail saves its own copy, so it is skipped.
const getImapHost = () => {
  const smtpHost = process.env.EMAIL_HOST || 'smtp.gmail.com';
  if (smtpHost.includes('gmail')) return null;
  return process.env.EMAIL_IMAP_HOST || smtpHost.replace(/^smtp\./, 'imap.');
};

const appendToSent = async (mailOptions, auth) => {
  const host = getImapHost();
  if (!host) return;

  const raw = await new MailComposer(mailOptions).compile().build();
  const client = new ImapFlow({ host, port: 993, secure: true, auth, logger: false, socketTimeout: 30000 });
  client.on('error', (error) => console.warn('⚠️ IMAP connection error:', error.message));

  try {
    await client.connect();
    const folders = await client.list();
    const sent = folders.find((folder) => folder.specialUse === '\\Sent');
    await client.append(sent ? sent.path : 'Sent', raw, ['\\Seen']);
    await client.logout();
  } finally {
    client.close();
  }
};

// One upload at a time, so bulk sends do not open many IMAP connections
let sentQueue = Promise.resolve();
const saveToSent = (mailOptions, auth) => {
  sentQueue = sentQueue
    .then(() => appendToSent(mailOptions, auth))
    .catch((error) => console.warn('⚠️ Could not save copy to Sent:', error.message));
};

/**
 * Send email
 * @param {Object} options - { to, subject, html, text, attachments, replyTo, keepCopy }
 */
const sendEmail = async ({ to, subject, html, text, attachments = [], replyTo = SUPPORT_REPLY_TO, sender, keepCopy = true }) => {
  try {
    // Expert onboarding mail uses its own mailbox; falls back to the default login if not configured
    const useExperts = sender === 'experts' && Boolean(process.env.EXPERTS_EMAIL_USER && process.env.EXPERTS_EMAIL_PASS);
    const transporter = createTransporter(useExperts);

    let fromEmail = process.env.EMAIL_FROM || (process.env.EMAIL_USER ? `"Jaladhaara" <${process.env.EMAIL_USER}>` : '"Jaladhaara" <noreply@jaladhaaraapp.com>');

    // Normalize display name to "Jaladhaara" if it's currently "jaladhar" or unbranded
    const emailMatch = fromEmail.match(/<([^>]+)>/);
    if (emailMatch) {
      const emailAddress = emailMatch[1].trim();
      const displayName = fromEmail.substring(0, fromEmail.indexOf('<')).replace(/["']/g, '').trim();
      if (!displayName || displayName.toLowerCase() === 'jaladhar' || displayName.toLowerCase() === 'noreply') {
        fromEmail = `"Jaladhaara" <${emailAddress}>`;
      }
    } else {
      fromEmail = `"Jaladhaara" <${fromEmail.replace(/["']/g, '').trim()}>`;
    }

    if (useExperts) {
      fromEmail = `"Jaladhaara Expert Team" <${process.env.EXPERTS_EMAIL_USER}>`;
    }

    // Automatically attach official brand logo as inline CID if referenced in html
    const mailAttachments = [...attachments];
    const logoPath = path.join(__dirname, '../assets/Header-logoo.png');
    if (html && html.includes('cid:jaladhaara-logo') && fs.existsSync(logoPath)) {
      if (!mailAttachments.some(a => a.cid === 'jaladhaara-logo')) {
        mailAttachments.push({
          filename: 'logo.png',
          path: logoPath,
          cid: 'jaladhaara-logo'
        });
      }
    }

    const mailOptions = {
      from: fromEmail,
      to,
      replyTo,
      subject,
      html,
      text,
      attachments: mailAttachments
    };

    console.log('📧 Sending email:', {
      from: fromEmail,
      to,
      subject,
      emailFrom: process.env.EMAIL_FROM || fromEmail || 'NOT SET',
      emailHost: process.env.EMAIL_HOST || 'smtp.gmail.com'
    });

    const info = await transporter.sendMail(mailOptions);
    console.log('✅ Email sent successfully:', info.messageId);
    // Not awaited: a slow or failed upload must not affect the send
    if (keepCopy) saveToSent({ ...mailOptions, messageId: info.messageId }, transporter.options.auth);
    return { success: true, messageId: info.messageId };
  } catch (error) {
    console.error('❌ Email sending error:', {
      message: error.message,
      code: error.code,
      command: error.command,
      emailFrom: process.env.EMAIL_FROM || 'NOT SET',
      emailHost: process.env.EMAIL_HOST || 'smtp.gmail.com'
    });
    return { success: false, error: error.message };
  }
};

/**
 * Shared Jaladhaara Brand Email Shell
 */
const renderEmailShell = ({ title, badgeText, badgeBg = '#EFF6FF', badgeColor = '#0284C7', heroTitle, heroSubtitle, contentHtml, contactEmail = SUPPORT_REPLY_TO }) => {
  const frontendUrl = process.env.FRONTEND_URL || 'https://jaladhaaraapp.in';
  return `
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>${title}</title>
      <style>
        @media only screen and (max-width: 480px) {
          body { padding: 0 !important; }
          .shell { border-radius: 0 !important; border: 0 !important; }
          .pad { padding-left: 20px !important; padding-right: 20px !important; }
        }
      </style>
    </head>
    <body style="margin: 0; padding: 0; background-color: #FFFFFF; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; -webkit-font-smoothing: antialiased; color: #1E293B;">
      <table class="shell" width="100%" border="0" cellpadding="0" cellspacing="0" style="max-width: 580px; margin: 0 auto; background-color: #FFFFFF; ">
        
        <!-- Brand Header Bar -->
        <tr>
          <td class="pad" style="padding: 24px 32px; background: #FFFFFF; border-bottom: 1px solid #F1F5F9;">
            <table width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td align="left" vertical-align="middle">
                  <a href="${frontendUrl}" target="_blank" style="text-decoration: none; display: inline-block;">
                    <img src="cid:jaladhaara-logo" alt="Jaladhaara" style="height: 38px; max-height: 42px; width: auto; max-width: 175px; display: block; border: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 20px; font-weight: 800; color: #0284C7;" />
                  </a>
                </td>
                ${badgeText ? `
                <td align="right" vertical-align="middle">
                  <span style="display: inline-block; padding: 5px 12px; font-size: 11px; font-weight: 700; color: ${badgeColor}; background: ${badgeBg}; border-radius: 20px; text-transform: uppercase; letter-spacing: 0.5px;">
                    ${badgeText}
                  </span>
                </td>
                ` : ''}
              </tr>
            </table>
          </td>
        </tr>

        <!-- Hero Header -->
        ${heroTitle ? `
        <tr>
          <td class="pad" style="padding: 22px 32px 0 32px; ">
            <h1 style="margin: 0 0 6px 0; font-size: 22px; font-weight: 800; color: #0F172A; line-height: 1.3;">
              ${heroTitle}
            </h1>
            ${heroSubtitle ? `
            <p style="margin: 0; font-size: 13px; color: #64748B; line-height: 1.5;">
              ${heroSubtitle}
            </p>
            ` : ''}
          </td>
        </tr>
        ` : ''}

        <!-- Main Body Content -->
        <tr>
          <td class="pad" style="padding: 28px 32px; font-size: 14px; line-height: 1.6; color: #334155;">
            ${contentHtml}
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td class="pad" style="background: #FFFFFF; border-top: 1px solid #E2E8F0; padding: 24px 32px; font-size: 12px; line-height: 1.6; color: #64748B;">
            <p style="margin: 0 0 14px 0; color: #334155;">
              Need help? Reply to this email or write to
              <a href="mailto:${contactEmail}" style="color: #0284C7; text-decoration: none; font-weight: 600;">${contactEmail}</a>
            </p>
            <p style="margin: 0 0 14px 0;">
              <strong style="color: #0F172A;">Jaladhaara Groundwater Survey Pvt. Ltd.</strong><br>
              India's First Groundwater Survey Booking Platform<br>
              Raipur, Chhattisgarh, India
            </p>
            <p style="margin: 0; font-size: 11px; color: #94A3B8;">
              © ${new Date().getFullYear()} Jaladhaara. All rights reserved.
              &nbsp;·&nbsp; <a href="https://jaladhaaraapp.in/privacy" style="color: #64748B;">Privacy</a>
              &nbsp;·&nbsp; <a href="https://jaladhaaraapp.in/terms" style="color: #64748B;">Terms</a>
            </p>
          </td>
        </tr>

      </table>
    </body>
    </html>
  `;
};

/**
 * Send OTP email
 * @param {Object} params - { email, name, otp, type }
 */
const sendOTPEmail = async ({ email, name, otp, type = 'verification', target }) => {
  let subject = 'Email Verification Code – Jaladhaara';
  let badgeText = 'Email Verification';
  let badgeBg = '#EFF6FF';
  let badgeColor = '#0284C7';
  let heroTitle = 'Verify Your Email Address';
  let heroSubtitle = 'Use the 6-digit authentication code below to verify your account.';
  let purposeDescription = 'We received a request to verify your email address on the Jaladhaara platform.';

  if (type === 'admin_delete') {
    subject = 'Approve Admin Deletion – Jaladhaara';
    badgeText = 'Admin Deletion';
    badgeBg = '#FEE2E2';
    badgeColor = '#B91C1C';
    heroTitle = 'Approve Admin Deletion';
    heroSubtitle = 'This code deletes an administrator account.';
    const safeTarget = String(target || 'an admin').replace(/[<>&"]/g, '');
    purposeDescription = `Use this code only if you are deleting <strong>${safeTarget}</strong>. If you did not start this, do not share the code and change your password.`;
  } else if (type === 'password_reset') {
    subject = 'Password Reset Code – Jaladhaara';
    badgeText = 'Password Reset';
    badgeBg = '#FEF3C7';
    badgeColor = '#B45309';
    heroTitle = 'Reset Your Password';
    heroSubtitle = 'A password reset was requested for your Jaladhaara account.';
    purposeDescription = 'Please use the one-time security code below to securely reset your password.';
  } else if (type === 'admin_registration') {
    subject = '🔐 Admin Portal Registration OTP – Jaladhaara';
    badgeText = '🛡️ Internal Admin Access';
    badgeBg = '#F3E8FF';
    badgeColor = '#7E22CE';
    heroTitle = 'Internal Admin Registration';
    heroSubtitle = 'Complete your internal administrator account verification.';
    purposeDescription = 'You have been invited to register as an internal administrator on the <strong>Jaladhaara Governance & Operations Portal</strong>.';
  }

  const contentHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; color: #1E293B;">
      Hello <strong>${name || 'Team Member'}</strong>,
    </p>
    <p style="margin: 0 0 20px 0; color: #475569; font-size: 13.5px; line-height: 1.6;">
      ${purposeDescription}
    </p>

    <!-- OTP Display Box -->
    <div style="background: #F8FAFC; border: 1.5px solid #E2E8F0; border-radius: 16px; padding: 24px 20px; text-align: center; margin: 24px 0;">
      <div style="font-size: 11px; font-weight: 700; color: #64748B; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 10px;">
        One-Time Verification Code
      </div>
      <div style="display: inline-block; background: #FFFFFF; border: 1.5px solid #0284C7; border-radius: 12px; padding: 10px 24px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.08);">
        <span style="font-family: 'SF Pro Display', -apple-system, Roboto, Monaco, 'Courier New', monospace; font-size: 36px; font-weight: 800; color: #0284C7; letter-spacing: 8px; line-height: 1.2;">
          ${otp}
        </span>
      </div>
      <div style="margin-top: 14px; font-size: 12px; color: #64748B; font-weight: 500;">
        ⏱️ Code expires in <strong>10 minutes</strong> • Single use only
      </div>
    </div>

    <!-- Security Warning Box -->
    <div style="background: #FFFBEB; border-left: 4px solid #F59E0B; border-radius: 8px; padding: 12px 16px; margin-top: 24px;">
      <div style="font-size: 12px; font-weight: 700; color: #92400E; margin-bottom: 2px;">
        🔒 Security Advice
      </div>
      <div style="font-size: 11.5px; color: #B45309; line-height: 1.5;">
        Never share this verification code with anyone. Jaladhaara administrators or support agents will never ask for your OTP. If you did not make this request, you can safely disregard this email.
      </div>
    </div>
  `;

  const html = renderEmailShell({
    title: subject,
    badgeText,
    badgeBg,
    badgeColor,
    heroTitle,
    heroSubtitle,
    contentHtml
  });

  const text = `
Hello ${name},

Your OTP code for ${type === 'password_reset' ? 'password reset' : type === 'admin_registration' ? 'admin registration' : 'email verification'} is: ${otp}

This OTP is valid for 10 minutes. For your security, please do not share this OTP with anyone.

If you didn't request this, please ignore this email.

© ${new Date().getFullYear()} Jaladhaara. All rights reserved.
  `;

  // No mailbox copy: OTP codes must not pile up in a shared inbox
  return await sendEmail({ to: email, subject, html, text, keepCopy: false });
};

/**
 * Send welcome email
 * @param {Object} params - { email, name }
 */
const sendWelcomeEmail = async ({ email, name }) => {
  const subject = 'Welcome to Jaladhaara! 💧';
  const contentHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; color: #1E293B;">
      Hello <strong>${name}</strong>,
    </p>
    <p style="margin: 0 0 16px 0; color: #475569; font-size: 13.5px; line-height: 1.6;">
      Thank you for joining <strong>Jaladhaara</strong>! We're excited to have you on board India's premier groundwater survey and hydrogeological assessment platform.
    </p>
    <p style="margin: 0 0 20px 0; color: #475569; font-size: 13.5px; line-height: 1.6;">
      Your account is now active. You can explore certified hydrogeologists, request borewell surveys, track real-time assessments, and download certified QA survey reports.
    </p>
    <div style="text-align: center; margin: 28px 0;">
      <a href="${process.env.FRONTEND_URL || 'http://localhost:5173'}" style="display: inline-block; padding: 12px 28px; background: #0284C7; color: #FFFFFF; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.25);">
        Explore Jaladhaara Platform
      </a>
    </div>
  `;

  const html = renderEmailShell({
    title: subject,
    badgeText: '✨ New Account',
    heroTitle: 'Welcome to Jaladhaara',
    heroSubtitle: 'Groundwater Survey & Certified Hydrogeological Services',
    contentHtml
  });

  return await sendEmail({ to: email, subject, html });
};

/**
 * Send vendor approval email
 * @param {Object} params - { email, name }
 */
const sendVendorApprovalEmail = async ({ email, name }) => sendExpertEmail({
  email,
  name,
  subject: 'Documents verified: please sign your Expert Agreement',
  paragraphs: [
    'Your profile and documents have been verified by our team.',
    'One step remains. Please log in and accept the Expert Onboarding Agreement to activate your account.'
  ],
  ctaText: 'Sign Expert Agreement',
  ctaPath: '/vendor/dashboard'
});

/**
 * Send vendor rejection email
 * @param {Object} params - { email, name, rejectionReason }
 */
const sendVendorRejectionEmail = async ({ email, name, rejectionReason }) => {
  const subject = 'Application Status Update – Jaladhaara';
  const contentHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; color: #1E293B;">
      Hello <strong>${name}</strong>,
    </p>
    <p style="margin: 0 0 16px 0; color: #475569; font-size: 13.5px; line-height: 1.6;">
      Thank you for applying to become a certified Expert on Jaladhaara. After reviewing your credentials and submitted documents, our verification team was unable to approve your application at this time.
    </p>
    <div style="background: #FEF2F2; border-left: 4px solid #EF4444; border-radius: 8px; padding: 14px 16px; margin: 20px 0;">
      <div style="font-size: 12px; font-weight: 700; color: #991B1B; margin-bottom: 4px;">Review Feedback:</div>
      <p style="margin: 0; font-size: 13px; color: #B91C1C; line-height: 1.5;">${rejectionReason || 'Uploaded documents did not satisfy hydrogeological certification criteria.'}</p>
    </div>
    <p style="margin: 16px 0 0 0; color: #64748B; font-size: 12.5px; line-height: 1.5;">
      If you believe this decision was in error or have updated certifications to provide, please reply directly or contact <a href="mailto:support@jaladhaaraapp.com" style="color: #0284C7; text-decoration: none;">support@jaladhaaraapp.com</a>.
    </p>
  `;

  const html = renderEmailShell({
    title: subject,
    badgeText: '⚠️ Status Update',
    badgeBg: '#FEE2E2',
    badgeColor: '#B91C1C',
    heroTitle: 'Application Status Update',
    heroSubtitle: 'Feedback regarding your expert onboarding submission.',
    contentHtml,
    contactEmail: EXPERTS_REPLY_TO
  });

  return await sendEmail({ to: email, subject, html, replyTo: EXPERTS_REPLY_TO, sender: 'experts' });
};

/**
 * Helper to get survey category information and image
 */
const getCategoryDetails = (categoryName = '', baseUrl = '') => {
  const cat = (categoryName || '').toLowerCase();
  const host = baseUrl || process.env.BACKEND_URL || process.env.APP_URL || 'http://localhost:5000';

  if (cat.includes('residen')) {
    return {
      title: 'Residential Survey',
      imageUrl: `${host}/public/images/email/residential_survey.png`,
      description: 'This survey helps determine optimum groundwater points for independent houses, apartments, and residential properties.'
    };
  } else if (cat.includes('commerc')) {
    return {
      title: 'Commercial Survey',
      imageUrl: `${host}/public/images/email/commercial_survey.png`,
      description: 'This survey evaluates groundwater potential for commercial complexes, resorts, business parks, and institutions.'
    };
  } else if (cat.includes('industr')) {
    return {
      title: 'Industrial Survey',
      imageUrl: `${host}/public/images/email/industrial_survey.png`,
      description: 'This survey assesses high-capacity groundwater sources and deep aquifers required for industrial units and factories.'
    };
  } else {
    // Default to Agriculture
    return {
      title: 'Agriculture Survey',
      imageUrl: `${host}/public/images/email/agriculture_survey.png`,
      description: 'This survey helps in identifying the best borewell points to ensure better water yield for agricultural use and irrigation.'
    };
  }
};

/**
 * Send booking confirmation email
 * @param {Object} params
 */
const sendBookingConfirmationEmail = async ({
  email,
  name,
  bookingId,
  displayBookingId,
  serviceName = 'Groundwater Survey',
  surveyCategory = 'Agriculture Survey',
  surveyDate = '12 Aug 2026',
  location = 'Nizamabad, Telangana',
  propertyType = 'Residential',
  vendorName = 'Dr. Ramesh Kumar',
  vendorDesignation = 'Geophysicist',
  surveyPurpose = 'Borewell',
  area = '3.50 Acres',
  totalAmount = 15000,
  advancePaidPercentage = '40%',
  paymentStatus = 'Advance Paid',
  bookingUrl
}) => {
  const subject = 'Booking Confirmed – Your Groundwater Survey';
  const baseUrl = process.env.BACKEND_URL || process.env.APP_URL || 'http://localhost:5000';
  const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:5173';
  const categoryInfo = getCategoryDetails(surveyCategory, baseUrl);

  const formattedBookingId = displayBookingId || (bookingId && bookingId.startsWith('JLD') ? bookingId : `JLD-${(bookingId || '10245').toString().slice(-5).toUpperCase()}`);
  const viewBookingUrl = bookingUrl || `${frontendUrl}/user/bookings/${bookingId || ''}`;

  const formattedDate = surveyDate instanceof Date ? surveyDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : (surveyDate || '12 Aug 2026');
  const formattedPrice = typeof totalAmount === 'number' ? `₹${totalAmount.toLocaleString('en-IN')}` : totalAmount;

  const html = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Booking Confirmed – Your Groundwater Survey</title>
    </head>
    <body style="font-family: Arial, sans-serif; line-height: 1.5; color: #1E293B; background-color: #F1F5F9; margin: 0; padding: 20px 10px;">
      <div style="max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 16px; overflow: hidden; border: 1px solid #E2E8F0; box-shadow: 0 4px 15px rgba(0,0,0,0.05);">
        
        <!-- Header / Logo Bar -->
        <table width="100%" cellpadding="0" cellspacing="0" style="padding: 24px 30px; border-bottom: 1px solid #F1F5F9; background: #ffffff;">
          <tr>
            <td align="left" vertical-align="middle">
              <a href="${frontendUrl}" target="_blank" style="text-decoration: none; display: inline-block;">
                <img src="cid:jaladhaara-logo" alt="Jaladhaara" style="height: 38px; max-height: 42px; width: auto; max-width: 175px; display: block; border: 0; font-family: Arial, sans-serif; font-size: 22px; font-weight: 800; color: #0284C7;" />
              </a>
            </td>
            <td align="right" vertical-align="middle">
              <div style="font-size: 11px; font-weight: 700; color: #64748B; text-transform: uppercase; letter-spacing: 0.5px;">Booking ID</div>
              <div style="font-size: 18px; font-weight: 800; color: #0284C7;">${formattedBookingId}</div>
            </td>
          </tr>
        </table>

        <!-- Confirmation Banner -->
        <div style="padding: 28px 30px 20px; text-align: center;">
          <div style="display: inline-block; width: 60px; height: 60px; background: #22C55E; border-radius: 50%; line-height: 60px; text-align: center; color: white; font-size: 32px; font-weight: bold; margin-bottom: 16px; box-shadow: 0 4px 12px rgba(34, 197, 94, 0.3);">✓</div>
          <h2 style="font-size: 24px; font-weight: 800; color: #0F172A; margin: 0 0 10px 0;">Your Booking is Confirmed!</h2>
          <p style="font-size: 14px; color: #475569; margin: 0 auto; max-width: 480px; line-height: 1.6;">
            Great news! Your groundwater survey booking has been successfully confirmed. Our expert will contact you soon to proceed with the survey.
          </p>
        </div>

        <!-- Category Card -->
        <div style="margin: 15px 30px; border-radius: 12px; border: 1px solid #E2E8F0; overflow: hidden; background: #F8FAFC;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td width="35%" style="vertical-align: top; background: #E2E8F0;">
                <img src="${categoryInfo.imageUrl}" alt="${categoryInfo.title}" style="width: 100%; height: 140px; object-fit: cover; display: block;" />
              </td>
              <td width="65%" style="padding: 16px 20px; vertical-align: top;">
                <div style="font-size: 11px; font-weight: 700; color: #475569; text-transform: uppercase; letter-spacing: 0.5px;">Category of Survey</div>
                <div style="font-size: 17px; font-weight: 800; color: #16A34A; margin: 3px 0 6px 0;">${categoryInfo.title}</div>
                <div style="font-size: 12px; color: #64748B; line-height: 1.5;">${categoryInfo.description}</div>
              </td>
            </tr>
          </table>
        </div>

        <!-- Booking Details Grid -->
        <div style="margin: 20px 30px; border: 1px solid #E2E8F0; border-radius: 12px; padding: 20px 24px; background: #ffffff;">
          <div style="font-size: 16px; font-weight: 800; color: #2563EB; margin-bottom: 18px;">
            📋 Booking Details
          </div>

          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <!-- Column 1 -->
              <td width="50%" vertical-align="top" style="padding-bottom: 14px; padding-right: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">📅 Survey Date</div>
                <div style="font-size: 14px; font-weight: 700; color: #0F172A;">${formattedDate}</div>
              </td>
              <!-- Column 2 -->
              <td width="50%" vertical-align="top" style="padding-bottom: 14px; padding-left: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">📋 Service</div>
                <div style="font-size: 14px; font-weight: 700; color: #0F172A;">${serviceName}</div>
              </td>
            </tr>

            <tr>
              <!-- Column 1 -->
              <td width="50%" vertical-align="top" style="padding-bottom: 14px; padding-right: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">📍 Location</div>
                <div style="font-size: 14px; font-weight: 700; color: #0F172A;">${location}</div>
              </td>
              <!-- Column 2 -->
              <td width="50%" vertical-align="top" style="padding-bottom: 14px; padding-left: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">🎯 Survey Purpose</div>
                <div style="font-size: 14px; font-weight: 700; color: #0F172A;">${surveyPurpose}</div>
              </td>
            </tr>

            <tr>
              <!-- Column 1 -->
              <td width="50%" vertical-align="top" style="padding-bottom: 14px; padding-right: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">🏠 Property Type</div>
                <div style="font-size: 14px; font-weight: 700; color: #0F172A;">${propertyType}</div>
              </td>
              <!-- Column 2 -->
              <td width="50%" vertical-align="top" style="padding-bottom: 14px; padding-left: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">🗺️ Area</div>
                <div style="font-size: 14px; font-weight: 700; color: #0F172A;">${area}</div>
              </td>
            </tr>

            <tr>
              <!-- Column 1 -->
              <td width="50%" vertical-align="top" style="padding-bottom: 14px; padding-right: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">🔲 Category of Survey</div>
                <div style="font-size: 14px; font-weight: 700; color: #16A34A;">${categoryInfo.title}</div>
              </td>
              <!-- Column 2 -->
              <td width="50%" vertical-align="top" style="padding-bottom: 14px; padding-left: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">💰 Total Amount</div>
                <div style="font-size: 15px; font-weight: 800; color: #16A34A;">${formattedPrice}</div>
              </td>
            </tr>

            <tr>
              <!-- Column 1 -->
              <td width="50%" vertical-align="top" style="padding-right: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 2px;">👤 Expert</div>
                <div style="font-size: 14px; font-weight: 700; color: #0F172A;">
                  ${vendorName} ${vendorDesignation ? `<span style="font-size: 12px; color: #64748B; font-weight: normal;">(${vendorDesignation})</span>` : ''}
                </div>
              </td>
              <!-- Column 2 -->
              <td width="50%" vertical-align="top" style="padding-left: 10px;">
                <div style="font-size: 12px; color: #64748B; margin-bottom: 4px;">💳 Payment Status</div>
                <div>
                  <span style="display: inline-block; padding: 4px 10px; background: #DCFCE7; color: #15803D; font-weight: 700; font-size: 12px; border-radius: 6px;">
                    ${paymentStatus} (${advancePaidPercentage})
                  </span>
                </div>
              </td>
            </tr>
          </table>
        </div>

        <!-- Support Callout -->
        <div style="margin: 20px 30px; background: #F0FDF4; border: 1px solid #DCFCE7; border-radius: 12px; padding: 16px 20px;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td width="40" vertical-align="middle">
                <div style="width: 36px; height: 36px; background: #DCFCE7; border-radius: 50%; text-align: center; line-height: 36px; font-size: 18px;">🎧</div>
              </td>
              <td vertical-align="middle" style="padding-left: 10px;">
                <div style="font-size: 13px; color: #166534; font-weight: 600; line-height: 1.4;">
                  Our expert will contact you soon and share the next steps.<br>
                  <strong style="color: #15803D;">Thank you for choosing Jaladhaara!</strong>
                </div>
              </td>
            </tr>
          </table>
        </div>

        <!-- View Booking CTA Button -->
        <div style="text-align: center; margin: 28px 0 32px 0;">
          <a href="${viewBookingUrl}" style="display: inline-block; background: #0284C7; color: #ffffff !important; text-decoration: none; font-weight: 700; font-size: 15px; padding: 12px 32px; border-radius: 8px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.25);">
            View My Booking
          </a>
        </div>

        <!-- Footer -->
        <div style="background: #F8FAFC; border-top: 1px solid #E2E8F0; padding: 28px 30px; text-align: center; color: #64748B;">
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td align="left" vertical-align="top" width="45%">
                <img src="cid:jaladhaara-logo" alt="Jaladhaara" style="height: 24px; max-height: 28px; width: auto; max-width: 120px; display: block; border: 0; margin-bottom: 6px;" />
                <div style="font-size: 11px; color: #64748B; margin-top: 4px; line-height: 1.4;">
                  India's First Groundwater Survey Booking Platform
                </div>
              </td>

              <td align="left" vertical-align="top" width="30%" style="padding-left: 15px;">
                <div style="font-size: 12px; font-weight: 700; color: #0F172A; margin-bottom: 6px;">Need Help?</div>
                <div style="font-size: 12px; color: #475569; margin-bottom: 4px;">📞 +91 6300 123 456</div>
                <div style="font-size: 12px; color: #475569;">✉️ info@jaladhaaraapp.in</div>
              </td>

              <td align="right" vertical-align="top" width="25%">
                <div style="font-size: 12px; font-weight: 700; color: #0F172A; margin-bottom: 8px; text-align: right;">Follow Us</div>
                <div style="font-size: 16px;">
                  <a href="#" style="text-decoration: none; margin-left: 4px;">📘</a>
                  <a href="#" style="text-decoration: none; margin-left: 4px;">📷</a>
                  <a href="#" style="text-decoration: none; margin-left: 4px;">💼</a>
                  <a href="#" style="text-decoration: none; margin-left: 4px;">▶️</a>
                </div>
              </td>
            </tr>
          </table>

          <div style="border-top: 1px solid #E2E8F0; margin-top: 20px; padding-top: 16px; font-size: 11px; color: #94A3B8;">
            <a href="#" style="color: #64748B; text-decoration: underline; margin-right: 12px;">Privacy Policy</a> |
            <a href="#" style="color: #64748B; text-decoration: underline; margin-left: 12px;">Terms & Conditions</a>
            <div style="margin-top: 8px;">
              © ${new Date().getFullYear()} Jaladhaara Groundwater Survey Pvt Ltd. All rights reserved.
            </div>
          </div>
        </div>

      </div>
    </body>
    </html>
  `;

  return await sendEmail({ to: email, subject, html });
};

/**
 * Send booking status update email
 * @param {Object} params - { email, name, bookingId, status, message }
 */
const sendBookingStatusUpdateEmail = async ({ email, name, bookingId, status, message }) => {
  const subject = `Booking Update (${status}) – Jaladhaara`;
  const contentHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; color: #1E293B;">
      Hello <strong>${name}</strong>,
    </p>
    <p style="margin: 0 0 16px 0; color: #475569; font-size: 13.5px; line-height: 1.6;">
      There is an update regarding your groundwater survey booking.
    </p>
    <div style="background: #F8FAFC; border: 1.5px solid #E2E8F0; border-radius: 12px; padding: 18px 20px; margin: 20px 0;">
      <div style="display: flex; justify-content: space-between; margin-bottom: 10px;">
        <span style="font-size: 12px; color: #64748B; font-weight: 600;">Booking Reference:</span>
        <strong style="font-size: 13px; color: #0F172A;">${bookingId}</strong>
      </div>
      <div style="margin-bottom: 12px;">
        <span style="font-size: 12px; color: #64748B; font-weight: 600;">Current Status:</span>
        <span style="display: inline-block; padding: 3px 10px; background: #EFF6FF; color: #0284C7; font-weight: 700; font-size: 12px; border-radius: 6px; margin-left: 6px;">${status}</span>
      </div>
      <p style="margin: 0; font-size: 13px; color: #334155; line-height: 1.5; border-top: 1px solid #E2E8F0; padding-top: 10px;">
        ${message || 'Your survey schedule has been updated.'}
      </p>
    </div>
    <div style="text-align: center; margin: 24px 0;">
      <a href="${escapeEmailHtml(toEmailLink(process.env.FRONTEND_URL || 'http://localhost:5173', '/user/booking/' + bookingId))}" style="display: inline-block; padding: 12px 28px; background: #0284C7; color: #FFFFFF; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.25);">
        Track Live Status
      </a>
    </div>
  `;

  const html = renderEmailShell({
    title: subject,
    badgeText: `Status: ${status}`,
    heroTitle: 'Survey Status Update',
    heroSubtitle: `Update for Booking #${bookingId}`,
    contentHtml
  });

  return await sendEmail({ to: email, subject, html });
};

/**
 * Send payment confirmation email
 * @param {Object} params - { email, name, bookingId, amount, paymentType, invoiceUrl }
 */
const sendPaymentConfirmationEmail = async ({ email, name, bookingId, amount, paymentType, invoiceUrl }) => {
  const subject = '💳 Payment Received – Jaladhaara';
  const contentHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; color: #1E293B;">
      Hello <strong>${name}</strong>,
    </p>
    <p style="margin: 0 0 16px 0; color: #475569; font-size: 13.5px; line-height: 1.6;">
      We have successfully received your payment for the groundwater survey.
    </p>
    <div style="background: #F0FDF4; border: 1.5px solid #BBF7D0; border-radius: 14px; padding: 20px; margin: 20px 0; text-align: center;">
      <div style="font-size: 11px; font-weight: 700; color: #15803D; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 4px;">Payment Confirmed</div>
      <div style="font-size: 32px; font-weight: 800; color: #166534; margin-bottom: 8px;">₹${typeof amount === 'number' ? amount.toFixed(2) : amount}</div>
      <div style="font-size: 12px; color: #15803D;">Type: <strong>${paymentType}</strong> • Booking: <strong>#${bookingId}</strong></div>
    </div>
    ${invoiceUrl ? `
    <div style="text-align: center; margin: 24px 0;">
      <a href="${invoiceUrl}" style="display: inline-block; padding: 12px 28px; background: #0284C7; color: #FFFFFF; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.25);">
        Download Tax Invoice
      </a>
    </div>
    ` : ''}
  `;

  const html = renderEmailShell({
    title: subject,
    badgeText: 'Payment Success',
    badgeBg: '#DCFCE7',
    badgeColor: '#15803D',
    heroTitle: 'Payment Received',
    heroSubtitle: `Receipt for Booking #${bookingId}`,
    contentHtml
  });

  return await sendEmail({ to: email, subject, html });
};

/**
 * Send settlement notification email to vendor
 * @param {Object} params - { email, name, bookingId, settlementAmount, settlementType, incentive, penalty }
 */
const sendSettlementNotificationEmail = async ({ email, name, bookingId, settlementAmount, settlementType, incentive, penalty }) => {
  const isSuccess = settlementType === 'SUCCESS';
  const subject = `Payout Settlement ${isSuccess ? 'Processed' : 'Failed'} – Jaladhaara`;
  const contentHtml = `
    <p style="margin: 0 0 16px 0; font-size: 15px; color: #1E293B;">
      Hello <strong>${name}</strong>,
    </p>
    <p style="margin: 0 0 16px 0; color: #475569; font-size: 13.5px; line-height: 1.6;">
      Your expert survey payout settlement has been processed for booking <strong>#${bookingId}</strong>.
    </p>
    <div style="background: ${isSuccess ? '#F0FDF4' : '#FEF2F2'}; border: 1.5px solid ${isSuccess ? '#BBF7D0' : '#FECACA'}; border-radius: 14px; padding: 20px; margin: 20px 0;">
      <div style="font-size: 12px; color: ${isSuccess ? '#15803D' : '#B91C1C'}; font-weight: 600; margin-bottom: 4px;">Settlement Amount:</div>
      <div style="font-size: 28px; font-weight: 800; color: ${isSuccess ? '#166534' : '#991B1B'}; margin-bottom: 10px;">₹${typeof settlementAmount === 'number' ? settlementAmount.toFixed(2) : settlementAmount}</div>
      ${incentive > 0 ? `<div style="font-size: 12px; color: #15803D; margin-bottom: 3px;">+ Incentive: ₹${incentive.toFixed(2)}</div>` : ''}
      ${penalty > 0 ? `<div style="font-size: 12px; color: #B91C1C; margin-bottom: 3px;">- Penalty: ₹${penalty.toFixed(2)}</div>` : ''}
    </div>
    <p style="margin: 0; color: #64748B; font-size: 12px; line-height: 1.5;">
      ${isSuccess ? 'Funds will reflect in your registered bank account per standard banking settlement cycles (T+2 business days).' : 'Please check your bank details in settings or contact support.'}
    </p>
  `;

  const html = renderEmailShell({
    title: subject,
    badgeText: isSuccess ? 'Payout Processed' : 'Payout Failed',
    badgeBg: isSuccess ? '#DCFCE7' : '#FEE2E2',
    badgeColor: isSuccess ? '#15803D' : '#B91C1C',
    heroTitle: 'Survey Payout Settlement',
    heroSubtitle: `Settlement for Booking #${bookingId}`,
    contentHtml,
    contactEmail: EXPERTS_REPLY_TO
  });

  return await sendEmail({ to: email, subject, html, replyTo: EXPERTS_REPLY_TO });
};

/**
 * Send Contact Inquiry Notification Email to Admin
 */
const sendContactInquiryAdminEmail = async ({ inquiry }) => {
  const adminEmails = process.env.ADMIN_NOTIFICATION_EMAILS
    ? process.env.ADMIN_NOTIFICATION_EMAILS.split(',').map(e => e.trim())
    : [process.env.EMAIL_USER || 'jaladhaaragroundwatersurvey@gmail.com'];

  const subject = `🔔 New Contact Inquiry: ${inquiry.name} (${inquiry.userType})`;

  const contentHtml = `
    <p style="margin: 0 0 16px; color: #334155; font-size: 14px; line-height: 1.6;">
      A new customer inquiry has just been submitted via the Jaladhaara Landing Page contact form:
    </p>
    <div style="background: #F8FAFC; border: 1px solid #E2E8F0; border-radius: 12px; padding: 18px; margin-bottom: 20px;">
      <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
        <tr>
          <td style="padding: 6px 0; color: #64748B; width: 120px;"><strong>Full Name:</strong></td>
          <td style="padding: 6px 0; color: #0F172A; font-weight: 600;">${inquiry.name}</td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #64748B;"><strong>Mobile Number:</strong></td>
          <td style="padding: 6px 0; color: #0077B6; font-weight: 600;">
            <a href="tel:${inquiry.mobile}" style="color: #0077B6; text-decoration: none;">${inquiry.mobile}</a>
            &nbsp;|&nbsp;
            <a href="https://wa.me/91${inquiry.mobile.replace(/\D/g, '')}" style="color: #16A34A; text-decoration: none; font-size: 12px;">Chat on WhatsApp 💬</a>
          </td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #64748B;"><strong>Email Address:</strong></td>
          <td style="padding: 6px 0; color: #0F172A;">
            <a href="mailto:${inquiry.email}" style="color: #0077B6; text-decoration: none;">${inquiry.email}</a>
          </td>
        </tr>
        <tr>
          <td style="padding: 6px 0; color: #64748B;"><strong>User Category:</strong></td>
          <td style="padding: 6px 0; color: #0F172A;"><span style="display: inline-block; padding: 2px 8px; background: #E0F2FE; color: #0284C7; border-radius: 6px; font-weight: 600; font-size: 12px;">${inquiry.userType}</span></td>
        </tr>
      </table>
    </div>
    <div style="margin-bottom: 20px;">
      <div style="font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; color: #64748B; margin-bottom: 6px;">Message:</div>
      <div style="background: #FFFFFF; border-left: 4px solid #0077B6; border-radius: 4px; padding: 14px 16px; font-size: 14px; color: #1E293B; line-height: 1.6; white-space: pre-wrap; box-shadow: 0 1px 3px rgba(0,0,0,0.05);">${inquiry.message}</div>
    </div>
    <p style="margin: 0; color: #94A3B8; font-size: 12px; line-height: 1.5;">
      You can review and manage this lead directly inside the Jaladhaara Admin Portal under <strong>Contact Inquiries</strong>.
    </p>
  `;

  const html = renderEmailShell({
    title: subject,
    badgeText: 'New Lead Alert',
    badgeBg: '#E0F2FE',
    badgeColor: '#0284C7',
    heroTitle: 'New Contact Inquiry Received',
    heroSubtitle: `${inquiry.name} • ${inquiry.userType}`,
    contentHtml
  });

  const results = await Promise.allSettled(
    adminEmails.map(adminEmail => sendEmail({ to: adminEmail, subject, html }))
  );
  return results;
};

const escapeEmailHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

// App pages in emails go through /open, which opens the app or the Play Store on Android
const APP_PATH = /^\/(vendor|user|booking)\//;
const toEmailLink = (base, path) => {
  const site = String(base).replace(/\/+$/, '');
  return APP_PATH.test(path) ? `${site}/open?to=${encodeURIComponent(path)}` : `${site}${path}`;
};

const resolveNotificationActionHref = (actionUrl, frontendUrl) => {
  if (!actionUrl || typeof actionUrl !== 'string') return null;
  const trimmed = actionUrl.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/')) {
    return toEmailLink(frontendUrl || process.env.FRONTEND_URL || 'https://jaladhaaraapp.in', trimmed);
  }
  return null;
};

/**
 * Send admin custom announcement / notification email
 * @param {Object} params - { email, name, title, body, type, actionUrl, frontendUrl }
 */
const sendAdminCustomNotificationEmail = async ({
  email,
  name,
  title,
  body,
  type = 'ADMIN_ANNOUNCEMENT',
  actionUrl = null,
  frontendUrl = null,
  recipientModel = null
}) => {
  const safeSubjectTitle = String(title || 'Jaladhaara Update').replace(/[\r\n]+/g, ' ').trim();
  const safeName = escapeEmailHtml(String(name || 'there').trim() || 'there');
  const safeTitle = escapeEmailHtml(safeSubjectTitle);
  const safeBodyHtml = escapeEmailHtml(String(body || '').trim()).replace(/\r?\n/g, '<br />');
  const hasGreeting = /^\s*(hi|hello|hey|dear|namaste)\b/i.test(String(body || ''));
  const buttonLabel = type === 'ONBOARDING_REMINDER' ? 'Complete Profile' : 'View Details';
  const resolvedHref = resolveNotificationActionHref(actionUrl, frontendUrl);

  const badgeMap = {
    SYSTEM_ALERT: { text: 'System Alert', bg: '#FEF3C7', color: '#B45309' },
    ONBOARDING_REMINDER: { text: 'Onboarding Reminder', bg: '#FEF3C7', color: '#B45309' },
    CUSTOM_BROADCAST: { text: 'Broadcast Update', bg: '#E0F2FE', color: '#0284C7' },
    PROMOTION: { text: 'Special Update', bg: '#DCFCE7', color: '#15803D' },
    ADMIN_ANNOUNCEMENT: { text: 'Official Announcement', bg: '#E0F2FE', color: '#0284C7' }
  };
  const badge = badgeMap[type] || badgeMap.ADMIN_ANNOUNCEMENT;

  const contentHtml = `
    ${hasGreeting ? '' : `<p style="margin: 0 0 14px 0; font-size: 15px; color: #1E293B;">Hello <strong>${safeName}</strong>,</p>`}
    <p style="margin: 0; font-size: 15px; line-height: 1.7; color: #1E293B;">
      ${safeBodyHtml}
    </p>
    ${resolvedHref ? `
    <div style="text-align: center; margin: 26px 0 12px 0;">
      <a href="${escapeEmailHtml(resolvedHref)}" target="_blank" style="display: inline-block; padding: 12px 28px; background: #0284C7; color: #FFFFFF; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px; box-shadow: 0 4px 12px rgba(2, 132, 199, 0.25);">
        ${buttonLabel}
      </a>
    </div>
    ` : ''}
    <p style="margin: 18px 0 0 0; color: #475569; font-size: 14px;">– Team Jaladhaara</p>
  `;

  const html = renderEmailShell({
    title: safeSubjectTitle,
    badgeText: badge.text,
    badgeBg: badge.bg,
    badgeColor: badge.color,
    heroTitle: safeTitle,
    contentHtml,
    contactEmail: recipientModel === 'Vendor' ? EXPERTS_REPLY_TO : SUPPORT_REPLY_TO
  });

  const plainLines = [
    ...(hasGreeting ? [] : [`Hello ${String(name || 'there').trim() || 'there'},`, '']),
    safeSubjectTitle,
    '',
    String(body || '').trim()
  ];
  if (resolvedHref) {
    plainLines.push('', `${buttonLabel}: ${resolvedHref}`);
  }
  plainLines.push('', '– Team Jaladhaara');

  return await sendEmail({
    to: email,
    replyTo: recipientModel === 'Vendor' ? EXPERTS_REPLY_TO : SUPPORT_REPLY_TO,
    sender: recipientModel === 'Vendor' ? 'experts' : undefined,
    subject: safeSubjectTitle,
    html,
    text: plainLines.join('\n')
  });
};

/**
 * Common layout for expert onboarding emails
 */
async function sendExpertEmail({ email, name, subject, paragraphs = [], list = [], closing = [], ctaText, ctaPath }) {
  const frontendUrl = (process.env.FRONTEND_URL || 'https://jaladhaaraapp.in').replace(/\/$/, '');
  const expertName = String(name || 'Expert').trim() || 'Expert';
  const href = ctaPath ? toEmailLink(frontendUrl, ctaPath) : null;
  const p = (text) => `<p style="margin: 0 0 14px 0; font-size: 15px; line-height: 1.7; color: #1E293B;">${escapeEmailHtml(String(text))}</p>`;

  const contentHtml = `
    ${p(`Dear ${expertName},`)}
    ${paragraphs.map(p).join('')}
    ${list.length ? `<ol style="margin: 0 0 14px 0; padding-left: 22px; font-size: 15px; line-height: 1.8; color: #1E293B;">${list.map((item) => `<li>${escapeEmailHtml(item)}</li>`).join('')}</ol>` : ''}
    ${closing.map(p).join('')}
    ${href ? `<div style="text-align: center; margin: 24px 0;"><a href="${escapeEmailHtml(href)}" style="display: inline-block; padding: 12px 28px; background: #0284C7; color: #FFFFFF; text-decoration: none; border-radius: 12px; font-weight: 700; font-size: 14px;">${escapeEmailHtml(ctaText)}</a></div>` : ''}
    <p style="margin: 18px 0 0 0; font-size: 14px; line-height: 1.6; color: #475569;">Regards,<br>Team Jaladhaara<br><a href="https://jaladhaaraapp.in" style="color: #0284C7;">www.jaladhaaraapp.in</a></p>
  `;

  const text = [
    `Dear ${expertName},`,
    ...paragraphs,
    ...list.map((item, i) => `${i + 1}. ${item}`),
    ...closing,
    ...(href ? [`${ctaText}: ${href}`] : []),
    'Regards,\nTeam Jaladhaara\nwww.jaladhaaraapp.in'
  ].join('\n\n');

  return sendEmail({
    to: email,
    subject,
    text,
    html: renderEmailShell({ title: escapeEmailHtml(subject), contentHtml }),
    sender: 'experts'
  });
}

module.exports = {
  sendExpertEmail,
  sendEmail,
  sendOTPEmail,
  sendWelcomeEmail,
  sendVendorApprovalEmail,
  sendVendorRejectionEmail,
  sendBookingConfirmationEmail,
  sendBookingStatusUpdateEmail,
  sendPaymentConfirmationEmail,
  sendSettlementNotificationEmail,
  sendContactInquiryAdminEmail,
  sendAdminCustomNotificationEmail
};

