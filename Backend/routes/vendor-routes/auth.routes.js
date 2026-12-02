const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { validateAccountNumber, validateIFSC } = require('../../utils/bankValidator');
const multer = require('multer');
const {
  sendRegistrationOTP,
  register,
  login,
  sendLoginOTP,
  verifyLoginOTP,
  refreshToken,
  forgotPassword,
  verifyResetOTP,
  resetPassword,
  verifyEmail,
  resendEmailVerification,
  logout
} = require('../../controllers/vendorControllers/vendorAuthController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');
const { authRateLimiter, otpRateLimiter } = require('../../middleware/rateLimiter');

// Configure multer for memory storage (to upload directly to Cloudinary)
const storage = multer.memoryStorage();

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024 // 5MB limit
  },
  fileFilter: (req, file, cb) => {
    // Accept images and PDFs
    if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only image and PDF files are allowed'), false);
    }
  }
});

// Configure multer fields for document uploads
const uploadDocuments = upload.fields([
  { name: 'aadharCards', maxCount: 2 },
  { name: 'panCard', maxCount: 1 },
  { name: 'profilePicture', maxCount: 1 },
  { name: 'certificates', maxCount: 10 }, // Allow multiple degree certificates
  { name: 'trainingCertificates', maxCount: 10 }, // Allow multiple training certificates
  { name: 'groundwaterRegDetails', maxCount: 1 },
  { name: 'cancelledCheque', maxCount: 1 },
  { name: 'serviceImages', maxCount: 10 },
  { name: 'equipmentPhoto', maxCount: 1 },
  { name: 'sampleReport', maxCount: 1 },
  { name: 'professionalMembership', maxCount: 1 },
  { name: 'registrationCertificate', maxCount: 1 }
]);

// Validation rules
const registerValidation = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Please provide a valid email'),
  body('phone').trim().notEmpty().withMessage('Phone number is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('bankDetails.accountHolderName').trim().notEmpty().withMessage('Account holder name is required'),
  body('bankDetails.accountNumber')
    .trim()
    .notEmpty().withMessage('Account number is required')
    .custom((val) => {
      const check = validateAccountNumber(val);
      if (!check.isValid) throw new Error(check.message);
      return true;
    }),
  body('bankDetails.ifscCode')
    .trim()
    .notEmpty().withMessage('IFSC code is required')
    .custom((val) => {
      const check = validateIFSC(val);
      if (!check.isValid) throw new Error(check.message);
      return true;
    }),
  body('bankDetails.bankName').trim().notEmpty().withMessage('Bank name is required'),
  body('experience').isInt({ min: 0 }).withMessage('Experience must be a valid number (years)')
];

const loginValidation = [
  body('email').trim().notEmpty().withMessage('Please provide a valid email or mobile number'),
  body('password').notEmpty().withMessage('Password is required')
];

const forgotPasswordValidation = [
  body('email').trim().notEmpty().withMessage('Please provide a valid email or mobile number')
];

const resetPasswordValidation = [
  body('email').trim().notEmpty().withMessage('Please provide a valid email or mobile number'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits'),
  body('newPassword').isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
];

const verifyEmailValidation = [
  body('email').isEmail().withMessage('Please provide a valid email'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits')
];

const resendEmailValidation = [
  body('email').isEmail().withMessage('Please provide a valid email')
];

// Validation for sending OTP
const sendOTPValidation = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Please provide a valid email'),
  body('phone').trim().notEmpty().withMessage('Phone number is required')
];

// Validation for registration with OTP
const registerWithOTPValidation = [
  body('name').trim().notEmpty().withMessage('Name is required'),
  body('email').isEmail().withMessage('Please provide a valid email'),
  body('phone').trim().notEmpty().withMessage('Phone number is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('OTP must be 6 digits'),
  body('token').trim().notEmpty().withMessage('Verification token is required'),
  body('bankDetails.accountHolderName').trim().notEmpty().withMessage('Account holder name is required'),
  body('bankDetails.accountNumber')
    .trim()
    .notEmpty().withMessage('Account number is required')
    .custom((val) => {
      const check = validateAccountNumber(val);
      if (!check.isValid) throw new Error(check.message);
      return true;
    }),
  body('bankDetails.ifscCode')
    .trim()
    .notEmpty().withMessage('IFSC code is required')
    .custom((val) => {
      const check = validateIFSC(val);
      if (!check.isValid) throw new Error(check.message);
      return true;
    }),
  body('bankDetails.bankName').trim().notEmpty().withMessage('Bank name is required'),
  body('experience').isInt({ min: 0 }).withMessage('Experience must be a valid number (years)')
];

// Routes
router.post('/register/send-otp', otpRateLimiter, sendOTPValidation, sendRegistrationOTP);
router.post('/register', authRateLimiter, uploadDocuments, registerWithOTPValidation, register);
router.post('/login', authRateLimiter, loginValidation, login);
router.post('/send-login-otp', otpRateLimiter, sendLoginOTP);
router.post('/verify-login-otp', authRateLimiter, verifyLoginOTP);
router.post('/refresh-token', authRateLimiter, refreshToken);
router.post('/forgot-password', otpRateLimiter, forgotPasswordValidation, forgotPassword);
router.post('/verify-reset-otp', authRateLimiter, verifyResetOTP);
router.post('/reset-password', authRateLimiter, resetPasswordValidation, resetPassword);
router.post('/verify-email', authRateLimiter, verifyEmailValidation, verifyEmail);
router.post('/resend-email-verification', otpRateLimiter, resendEmailValidation, resendEmailVerification);
router.post('/logout', authenticate, isVendor, logout);

module.exports = router;

