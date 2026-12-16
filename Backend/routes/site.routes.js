const express = require('express');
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

const publicRouter = express.Router();
publicRouter.get('/', c.getSiteContent);
publicRouter.post('/visit', limit(30), c.countVisit);
publicRouter.post('/reviews', limit(5), c.submitReview);

const adminRouter = express.Router();
adminRouter.use(authenticate, requirePermission('rewards-news'));
adminRouter.get('/', c.listAll);
adminRouter.post('/posts', c.savePost);
adminRouter.put('/posts/:id', c.savePost);
adminRouter.delete('/posts/:id', c.deletePost);
adminRouter.patch('/reviews/:id', c.setReviewApproval);
adminRouter.delete('/reviews/:id', c.deleteReview);

module.exports = { publicRouter, adminRouter };
