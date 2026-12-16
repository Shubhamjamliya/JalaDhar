const express = require('express');
const router = express.Router();
const { authenticate } = require('../../middleware/authMiddleware');
const { hasPermission } = require('../../middleware/roleMiddleware');
const {
  getAllSettings,
  getSettingByKey,
  updateSetting,
  updateMultipleSettings,
  getWhatsAppStatus,
  testSendWhatsApp,
  uploadWaltaPdfMiddleware,
  uploadWaltaPdf,
  deleteWaltaPdf
} = require('../../controllers/adminControllers/settingsController');

router.use(authenticate);
// 'settings' opens everything here; 'policies' alone opens just what the policy pages use
const POLICY_KEY = /^(terms_|privacy_|data_deletion_)|_policy$|^(general_terms|expert_agreement)$/;

const isPolicyRequest = (req) => {
  if (req.path === '/policy/walta-pdf') return true;
  if (req.method === 'GET') {
    if (req.path === '/') return ['policy', 'billing'].includes(req.query.category);
    return POLICY_KEY.test(req.path.slice(1));
  }
  if (req.method !== 'PUT') return false;
  const items = req.path === '/' ? req.body.settings : [{ ...req.body, key: req.path.slice(1) }];
  return Array.isArray(items) && items.length > 0 && items.every(
    (item) => POLICY_KEY.test(item?.key || '') && (!item.category || item.category === 'policy')
  );
};

router.use((req, res, next) => {
  if (hasPermission(req, 'settings') || (hasPermission(req, 'policies') && isPolicyRequest(req))) return next();
  return res.status(403).json({ success: false, message: "Access denied. You do not have 'settings' clearance to perform this action." });
});

router.get('/whatsapp-status', getWhatsAppStatus);
router.post('/whatsapp-test', testSendWhatsApp);
router.post('/policy/walta-pdf', uploadWaltaPdfMiddleware, uploadWaltaPdf);
router.delete('/policy/walta-pdf', deleteWaltaPdf);
router.get('/', getAllSettings);
router.get('/:key', getSettingByKey);
router.put('/:key', updateSetting);
router.put('/', updateMultipleSettings);

module.exports = router;

