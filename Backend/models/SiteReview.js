const mongoose = require('mongoose');

// Reviews left on the website; shown only after an admin approves them
const siteReviewSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  role: { type: String, enum: ['USER', 'EXPERT'], default: 'USER' },
  place: { type: String, trim: true, maxlength: 60, default: '' },
  rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
  text: { type: String, required: true, trim: true, minlength: 10, maxlength: 600 },
  isApproved: { type: Boolean, default: false }
}, { timestamps: true });

module.exports = mongoose.model('SiteReview', siteReviewSchema);
