const mongoose = require('mongoose');

// Welcome kit and insurance requests submitted by experts
const benefitRequestSchema = new mongoose.Schema({
  vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', required: true },
  type: { type: String, enum: ['KIT', 'INSURANCE'], required: true },
  details: {
    size: { type: String, default: undefined },
    nomineeName: { type: String, default: undefined },
    nomineeRelation: { type: String, default: undefined },
    nomineePhone: { type: String, default: undefined }
  },
  status: { type: String, enum: ['REQUESTED', 'APPROVED', 'COMPLETED', 'REJECTED'], default: 'REQUESTED' },
  adminNote: { type: String, maxlength: 500, default: '' }
}, { timestamps: true });

benefitRequestSchema.index({ vendor: 1, type: 1 }, { unique: true });

module.exports = mongoose.model('BenefitRequest', benefitRequestSchema);
