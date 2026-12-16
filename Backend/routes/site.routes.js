const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../middleware/authMiddleware');
const { requirePermission } = require('../middleware/roleMiddleware');
const c = require('../controllers/siteController');

const limit = (max) => rateLimit({
  windowMs: 60 * 60 * 1000,
  max,
  skip: () => process.env.NODE_ENV === 'test',
  message: { success: false, message: 'Too many requests. Please try again later.' }
});

// A file that is not an image, or is too large, reaches the controller as no file at all
const image = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp)$/.test(file.mimetype))
}).single('image');

const publicRouter = express.Router();
publicRouter.get('/', c.getSiteContent);
publicRouter.post('/visit', limit(30), c.countVisit);
publicRouter.post('/reviews', limit(5), c.submitReview);

const adminRouter = express.Router();
adminRouter.use(authenticate, requirePermission('rewards-news'));
adminRouter.get('/', c.listAll);
adminRouter.get('/experts', c.listExperts);
adminRouter.post('/upload', (req, res) => image(req, res, () => c.uploadImage(req, res)));
adminRouter.post('/posts', c.savePost);
adminRouter.put('/posts/:id', c.savePost);
adminRouter.delete('/posts/:id', c.deletePost);
adminRouter.patch('/reviews/:id', c.setReviewApproval);
adminRouter.delete('/reviews/:id', c.deleteReview);

module.exports = { publicRouter, adminRouter };
