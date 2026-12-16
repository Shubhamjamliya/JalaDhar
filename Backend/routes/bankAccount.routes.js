const express = require('express');
const CompanyBankAccount = require('../models/CompanyBankAccount');
const { authenticate } = require('../middleware/authMiddleware');
const { isSuperAdmin } = require('../middleware/roleMiddleware');
const { logAdminActivity } = require('../services/auditLogger');

const router = express.Router();
router.use(authenticate, isSuperAdmin);

router.get('/', async (req, res) => {
  try {
    res.json({ success: true, data: { account: await CompanyBankAccount.findOne().lean() } });
  } catch (error) {
    console.error('Get bank account error:', error);
    res.status(500).json({ success: false, message: 'Failed to load bank details' });
  }
});

router.put('/', async (req, res) => {
  try {
    const account = (await CompanyBankAccount.findOne()) || new CompanyBankAccount();
    ['accountHolderName', 'bankName', 'accountNumber', 'ifscCode', 'upiId'].forEach((field) => {
      if (req.body[field] !== undefined) account[field] = req.body[field];
    });
    account.updatedBy = req.userId;
    await account.save();
    logAdminActivity({
      req,
      action: 'COMPANY_BANK_ACCOUNT_UPDATED',
      module: 'SECURITY',
      targetEntity: 'CompanyBankAccount',
      targetId: account._id,
      targetLabel: `${account.bankName} ending ${account.accountNumber.slice(-4)}`
    });
    res.json({ success: true, data: { account } });
  } catch (error) {
    const invalid = error.name === 'ValidationError';
    if (!invalid) console.error('Save bank account error:', error);
    res.status(invalid ? 400 : 500).json({ success: false, message: invalid ? error.message : 'Failed to save bank details' });
  }
});

module.exports = router;
