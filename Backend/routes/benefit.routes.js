const express = require('express');
const { authenticate } = require('../middleware/authMiddleware');
const { isVendor, requirePermission } = require('../middleware/roleMiddleware');
const c = require('../controllers/benefitController');

const vendorRouter = express.Router();
vendorRouter.use(authenticate, isVendor);
vendorRouter.get('/', c.getMyBenefits);
vendorRouter.post('/requests', c.submitRequest);

const adminRouter = express.Router();
adminRouter.use(authenticate, requirePermission('rewards-news'));
adminRouter.get('/offers', c.listOffers);
adminRouter.post('/offers', c.saveOffer);
adminRouter.put('/offers/:id', c.saveOffer);
adminRouter.delete('/offers/:id', c.deleteOffer);
adminRouter.get('/requests', c.listRequests);
adminRouter.patch('/requests/:id', c.updateRequest);

module.exports = { vendorRouter, adminRouter };
