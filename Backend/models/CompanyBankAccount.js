const mongoose = require('mongoose');

// The company's own bank account. Kept out of Settings, some of which are publicly readable.
module.exports = mongoose.model('CompanyBankAccount', new mongoose.Schema({
  accountHolderName: { type: String, required: true, trim: true, maxlength: 120 },
  bankName: { type: String, required: true, trim: true, maxlength: 120 },
  accountNumber: { type: String, required: true, trim: true, match: [/^\d{6,20}$/, 'Account number must be 6 to 20 digits'] },
  ifscCode: { type: String, required: true, trim: true, uppercase: true, match: [/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Enter a valid IFSC code'] },
  upiId: { type: String, trim: true, maxlength: 80, default: '' },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin' }
}, { timestamps: true }));
