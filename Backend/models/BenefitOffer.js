const mongoose = require('mongoose');

// Welcome coupon, referral reward and milestone bonus published by the Super Admin
const benefitOfferSchema = new mongoose.Schema({
  type: { type: String, enum: ['WELCOME_COUPON', 'REFERRAL', 'MILESTONE'], required: true },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, trim: true, maxlength: 1000, default: '' },
  code: { type: String, trim: true, uppercase: true, maxlength: 30, default: '' },
  amount: { type: Number, min: 0, default: 0 },
  // Completed surveys needed to unlock (milestone offers)
  milestoneSurveys: { type: Number, min: 0, default: 0 },
  validFrom: { type: Date, default: Date.now },
  validTill: { type: Date, required: true },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('BenefitOffer', benefitOfferSchema);
