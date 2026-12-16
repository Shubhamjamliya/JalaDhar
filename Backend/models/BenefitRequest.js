const mongoose = require('mongoose');

// Welcome kit, insurance and offer claims submitted by experts
const benefitRequestSchema = new mongoose.Schema({
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  // One row per expert per type. An offer claim is OFFER_<offer id>, so the unique index covers it too.
  type: { type: String, match: /^(KIT|INSURANCE|OFFER_[a-f0-9]{24})$/, required: true },
  details: {
    size: { type: String, default: undefined },
    nomineeName: { type: String, default: undefined },
    nomineeRelation: { type: String, default: undefined },
    nomineePhone: { type: String, default: undefined },
    // Copied from the offer, so the claim stays readable if the offer is later edited or deleted
    title: { type: String, default: undefined },
    amount: { type: Number, default: undefined }
  },
  status: { type: String, enum: ['REQUESTED', 'APPROVED', 'COMPLETED', 'REJECTED'], default: 'REQUESTED' },
  adminNote: { type: String, maxlength: 500, default: '' }
}, { timestamps: true });

benefitRequestSchema.index({ vendor: 1, type: 1 }, { unique: true });

module.exports = mongoose.model('BenefitRequest', benefitRequestSchema);
