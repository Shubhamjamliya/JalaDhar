const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const multer = require('multer');
const {
  getProfile,
  updateProfile,
  uploadProfilePicture,
  uploadKycDocument,
  deleteKycDocument,
  uploadGalleryImages,
  deleteGalleryImage,
  getPaymentStatus,
  toggleOnlineStatus,
  submitApplication
} = require('../../controllers/vendorControllers/vendorProfileController');
const { authenticate } = require('../../middleware/authMiddleware');
const { isVendor } = require('../../middleware/roleMiddleware');
const { afterSuccess, onProfileSaved, onSubmitted } = require('../../services/expertOnboardingEmailService');

// Configure multer for memory storage (to upload directly to Cloudinary)
const storage = multer.memoryStorage();

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  },
  fileFilter: (req, file, cb) => {
    // Accept images only
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'), false);
    }
  }
});

const uploadDocument = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit for KYC docs/PDFs
  },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/') || file.mimetype === 'application/pdf') {
      cb(null, true);
    } else {
      cb(new Error('Only image or PDF files are allowed'), false);
    }
  }
});

const wrapMulter = (multerMiddleware) => (req, res, next) => {
  multerMiddleware(req, res, (err) => {
    if (err) {
      return res.status(400).json({
        success: false,
        message: err.message || 'Invalid file upload'
      });
    }
    next();
  });
};

// Validation rules
const updateProfileValidation = [
  body('name').optional({ checkFalsy: true }).trim().notEmpty().withMessage('Name cannot be empty'),
  body('phone').optional({ checkFalsy: true }).trim().notEmpty().withMessage('Phone cannot be empty'),
  body('experience').optional({ checkFalsy: true }).isInt({ min: 0 }).withMessage('Experience must be a valid number (years)')
];

// Routes
// Get profile
router.get('/profile', authenticate, isVendor, getProfile);

// Update profile
router.put('/profile', authenticate, isVendor, afterSuccess(onProfileSaved), updateProfileValidation, updateProfile);

// Submit completed onboarding profile for admin verification
router.post('/profile/submit-application', authenticate, isVendor, afterSuccess(onSubmitted), submitApplication);

// Toggle real-time online status / smart pause
router.patch('/online-status', authenticate, isVendor, toggleOnlineStatus);
router.patch('/profile/online-status', authenticate, isVendor, toggleOnlineStatus);

// Upload profile picture
router.post('/profile/picture', authenticate, isVendor, afterSuccess(onProfileSaved), wrapMulter(upload.single('image')), uploadProfilePicture);

// Upload/re-upload KYC document (supports image and PDF)
router.post('/documents', authenticate, isVendor, afterSuccess(onProfileSaved), wrapMulter(uploadDocument.single('document')), uploadKycDocument);
router.delete('/documents/:documentId', authenticate, isVendor, deleteKycDocument);

// Gallery management
router.post('/gallery', authenticate, isVendor, afterSuccess(onProfileSaved), upload.array('images', 10), uploadGalleryImages);
router.delete('/gallery/:imageId', authenticate, isVendor, deleteGalleryImage);

// Payment status
router.get('/payment-status', authenticate, isVendor, getPaymentStatus);

module.exports = router;


