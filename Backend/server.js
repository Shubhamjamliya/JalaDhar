const dns = require('node:dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);

const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const morgan = require('morgan');
const dotenv = require('dotenv');
const connectDB = require('./config/db');
const rateLimiter = require('./middleware/rateLimiter');

// Load environment variables
dotenv.config();

// Connect to database
connectDB();

// Initialize default settings and language system after DB connection
setTimeout(async () => {
  try {
    const { initializeDefaultSettings } = require('./services/settingsService');
    await initializeDefaultSettings();
    const { initializeLanguageSystem } = require('./controllers/languageController');
    await initializeLanguageSystem();
    const { seedDefaultLandingContent } = require('./controllers/adminControllers/landingContentController');
    await seedDefaultLandingContent();
  } catch (err) {
    console.error('Error initializing default settings/languages:', err);
  }
}, 2000); // Wait 2 seconds for DB to be ready

// Initialize Express app
const app = express();

// Trust proxy for secure IP rate limiting behind reverse proxies (Vercel, Nginx, Cloudflare)
app.set('trust proxy', 1);

// CORS configuration
const allowedOrigins = [
  "https://jaladhaaraapp.in",
  "https://www.jaladhaaraapp.in",
  "https://jala-dhar.vercel.app",
  process.env.FRONTEND_URL,
  "http://localhost:5173",
  "http://localhost:5050",
  "http://localhost:3000"
].filter(Boolean).map(o => o.trim().replace(/\/$/, "")); // Remove trailing slashes and trim

const ALLOWED_CORS_HEADERS = [
  'Content-Type',
  'Authorization',
  'X-Requested-With',
  'Accept',
  'Origin',
  'fcm-token',
  'Cache-Control',
  'Pragma',
  'access-control-allow-origin'
];

// Manual CORS middleware to ensure headers are ALWAYS present
app.use((req, res, next) => {
  const origin = req.headers.origin;

  // Check if origin is allowed
  const isAllowed = !origin ||
    allowedOrigins.indexOf(origin) !== -1 ||
    (origin && (origin.startsWith('http://localhost:') || origin.endsWith('.jaladhaaraapp.in') || origin === 'https://jaladhaaraapp.in')) ||
    process.env.NODE_ENV === 'development';

  if (isAllowed) {
    res.header('Access-Control-Allow-Origin', origin || '*');
    res.header('Access-Control-Allow-Credentials', 'true');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    res.header('Access-Control-Allow-Headers', ALLOWED_CORS_HEADERS.join(', '));
  }

  // Handle preflight
  if (req.method === 'OPTIONS') {
    if (origin) {
      res.header('Access-Control-Allow-Origin', origin);
      res.header('Access-Control-Allow-Credentials', 'true');
      res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
      res.header('Access-Control-Allow-Headers', ALLOWED_CORS_HEADERS.join(', '));
    }
    return res.status(200).end();
  }
  next();
});

const corsOptions = {
  origin: function (origin, callback) {
    const isAllowed = !origin ||
      allowedOrigins.indexOf(origin) !== -1 ||
      (origin && (origin.endsWith('.jaladhaaraapp.in') || origin === 'https://jaladhaaraapp.in')) ||
      process.env.NODE_ENV === 'development';

    if (isAllowed) {
      callback(null, true);
    } else {
      callback(null, true); // Still allow to avoid blocking at middleware level, let manual headers/browser handle it
    }
  },
  credentials: true,
  methods: ['GET', 'POST, PUT, DELETE, PATCH, OPTIONS'.split(', ')].flat(),
  allowedHeaders: ALLOWED_CORS_HEADERS,
  optionsSuccessStatus: 200
};

app.use(cors(corsOptions));

// Security middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: false // Disable CSP if it causes issues with external APIs/Images
}));

// Body parser middleware
// Capture raw body for webhook signature verification
// Middleware to normalize Content-Type header and fix "unsupported charset" errors
app.use((req, res, next) => {
  if (req.headers['content-type']) {
    let contentType = req.headers['content-type'];

    // If the content type contains "utf-8" or "utf8" (with or without quotes/spaces)
    if (/charset\s*=\s*["']?utf-?8["']?/i.test(contentType)) {
      // Clean it up to the standard format that body-parser likes: "charset=utf-8"
      // Or even better, just remove the charset part as UTF-8 is the default for JSON anyway
      contentType = contentType.replace(/;\s*charset\s*=\s*["']?utf-?8["']?/i, '');

      // If we accidentally removed the base type, or it's now just empty, handle that
      // But usually it's "application/json; charset=utf-8" -> "application/json"
      req.headers['content-type'] = contentType;
    }
    // For other charsets, at least remove quotes which is a common source of failure
    else if (contentType.includes('charset=')) {
      req.headers['content-type'] = contentType.replace(/charset\s*=\s*["']([^"']+)["']/i, 'charset=$1');
    }
  }
  next();
});

// Serve static files from public directory
const path = require('path');
app.use('/public', express.static(path.join(__dirname, 'public')));

// Middleware to handle requests without /api prefix (common in production with api. subdomain)
app.use((req, res, next) => {
  if (!req.url.startsWith('/api') && !req.url.startsWith('/public') && req.url !== '/health' && !req.url.startsWith('/socket.io')) {
    // If request comes as /users/auth/login, rewrite to /api/users/auth/login
    req.url = '/api' + req.url;
  }
  next();
});

// Body parser middleware
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// Logging middleware
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Rate limiting
app.use('/api', rateLimiter);

// Health check route
app.get('/health', (req, res) => {
  res.json({
    success: true,
    message: 'Jaladhar API is running',
    timestamp: new Date().toISOString()
  });
});

// API Routes
// User routes
app.use('/api/users/auth', require('./routes/user-routes/auth.routes'));
app.use('/api/users', require('./routes/user-routes/profile.routes'));
app.use('/api/user/wallet', require('./routes/user-routes/userWallet.routes'));
app.use('/api/users/disputes', require('./routes/user-routes/dispute.routes'));
app.use('/api/agreements', require('./routes/user-routes/agreement.routes'));

// Vendor routes
app.use('/api/vendors/auth', require('./routes/vendor-routes/auth.routes'));
app.use('/api/vendors', require('./routes/vendor-routes/profile.routes'));
app.use('/api/vendors', require('./routes/vendor-routes/dashboard.routes'));
app.use('/api/vendors', require('./routes/vendor-routes/service.routes'));
app.use('/api/vendor/wallet', require('./routes/vendor-routes/vendorWallet.routes'));
app.use('/api/vendors/disputes', require('./routes/vendor-routes/dispute.routes'));
app.use('/api/vendors/agreement', require('./routes/vendor-routes/expertAgreement.routes'));

// Admin routes
app.use('/api/admin/auth', require('./routes/admin-routes/adminAuth.routes'));
app.use('/api/admin/dashboard', require('./routes/admin-routes/dashboard.routes'));
app.use('/api/admin', require('./routes/admin-routes/vendorApproval.routes'));
app.use('/api/admin', require('./routes/admin-routes/userManagement.routes'));
app.use('/api/admin', require('./routes/booking-routes/adminBooking.routes'));
app.use('/api/admin', require('./routes/payment-routes/adminPayment.routes'));
app.use('/api/admin/settings', require('./routes/admin-routes/settings.routes'));
app.use('/api/admin/zones', require('./routes/admin-routes/zone.routes'));
app.use('/api/admin/states', require('./routes/admin-routes/state.routes'));
app.use('/api/admin/cities', require('./routes/admin-routes/city.routes'));
app.use('/api/admin/withdrawals', require('./routes/admin-routes/withdrawal.routes'));
app.use('/api/admin/user-withdrawals', require('./routes/admin-routes/userWithdrawal.routes'));
app.use('/api/admin/wallets', require('./routes/admin-routes/walletAdjustment.routes'));

// Landing page content routes
const landingRoutes = require('./routes/admin-routes/landingContent.routes');
app.use('/api/landing', landingRoutes);                          // Public: GET landing content
app.use('/api/admin/landing', landingRoutes.adminRouter);        // Admin: PATCH + upload image
app.use('/api/admin/ratings', require('./routes/admin-routes/rating.routes'));

// Expert rewards and benefits
const benefitRoutes = require('./routes/benefit.routes');
app.use('/api/vendors/benefits', benefitRoutes.vendorRouter);
app.use('/api/admin/benefits', benefitRoutes.adminRouter);

// Landing page news, website reviews and visitor count
const siteRoutes = require('./routes/site.routes');
app.use('/api/site', siteRoutes.publicRouter);
app.use('/api/admin/site', siteRoutes.adminRouter);
app.use('/api/admin/bank-account', require('./routes/bankAccount.routes'));
app.use('/api/admin/disputes', require('./routes/admin-routes/dispute.routes'));
app.use('/api/admin/audit-logs', require('./routes/admin-routes/adminAudit.routes'));
app.use('/api/admin/notifications', require('./routes/admin-routes/adminNotification.routes'));

// Contact inquiries routes
const contactRoutes = require('./routes/contact.routes');
app.use('/api/contact', contactRoutes.publicRouter);             // Public: POST inquiry
app.use('/api/admin/inquiries', contactRoutes.adminRouter);       // Admin: GET/PATCH/DELETE inquiries

// Booking routes
app.use('/api/bookings', require('./routes/booking-routes/userBooking.routes'));
app.use('/api/vendors/bookings', require('./routes/booking-routes/vendorBooking.routes'));

// Payment routes
app.use('/api/payments', require('./routes/payment-routes/payment.routes'));

// Rating routes
app.use('/api/ratings', require('./routes/rating-routes/rating.routes'));

// Public settings route
app.use('/api/settings', require('./routes/settings.routes'));

// Public zone detection and active service zones
app.use('/api/zones', require('./routes/zone.routes'));

// Public geography: active states & cities for dropdowns
app.use('/api', require('./routes/geography.routes'));

// Language and translation routes
app.use('/api/languages', require('./routes/language.routes'));

// Notification routes
app.use('/api/notifications', require('./routes/notification.routes'));

app.use('/api/fcm-tokens', require('./routes/fcmToken.routes'));

// Public report verification route (no auth — QR scan use-case)
app.use('/api/verify', require('./routes/verify.routes'));

// 24/7 AI Customer Support Chatbot routes
app.use('/api/support', require('./routes/support.routes'));

// 404 handler
app.use((req, res) => {
  console.log(`[404 HANDLER] Route not found - Method: ${req.method}, Path: ${req.path}, OriginalUrl: ${req.originalUrl}`);
  res.status(404).json({
    success: false,
    message: 'Route not found',
    method: req.method,
    path: req.path
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal server error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

// Initialize Socket.io
let server;
if (process.env.VERCEL !== '1' && !process.env.VERCEL_ENV) {
  const PORT = process.env.PORT || 5000;
  server = app.listen(PORT, () => {
    console.log(`Server running on port ${PORT} in ${process.env.NODE_ENV || 'development'} mode`);
  });

  // Handle server errors (like EADDRINUSE)
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`ERROR: Port ${PORT} is already in use.`);
      console.error(`Please kill the process using this port: fuser -k ${PORT}/tcp`);
      process.exit(1);
    } else {
      console.error('Server error:', err);
    }
  });

  // Initialize Socket.io
  const { initializeSocket } = require('./sockets');
  initializeSocket(server);

  // Initialize Background Report Auto-Approval SLA Worker
  try {
    const { startAutoApprovalCron } = require('./services/reportAutoApprovalService');
    startAutoApprovalCron();
  } catch (slaErr) {
    console.error('Failed to start SLA auto-approval worker:', slaErr);
  }

  // Expert onboarding inactivity reminders (hourly)
  try {
    const { startOnboardingReminderCron } = require('./services/expertOnboardingEmailService');
    startOnboardingReminderCron();
  } catch (reminderErr) {
    console.error('Failed to start onboarding reminder worker:', reminderErr);
  }

  // Handle unhandled promise rejections
  process.on('unhandledRejection', (err) => {
    console.error('Unhandled Promise Rejection:', err);
    server.close(() => {
      process.exit(1);
    });
  });
} else {
  // For Vercel, create HTTP server for Socket.io
  const http = require('http');
  server = http.createServer(app);
  const { initializeSocket } = require('./sockets');
  initializeSocket(server);
}

module.exports = app;
