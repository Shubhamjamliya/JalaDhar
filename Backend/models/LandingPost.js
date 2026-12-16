const mongoose = require('mongoose');

// "Latest News" entries on the landing page, added by the admin from time to time
const landingPostSchema = new mongoose.Schema({
  category: { type: String, enum: ['PRESS', 'PHOTO', 'WELCOME'], required: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  body: { type: String, trim: true, maxlength: 1500, default: '' },
  imageUrl: { type: String, trim: true, default: '', match: [/^(https?:\/\/.*)?$/, 'Image must be a web link'] },
  linkUrl: { type: String, trim: true, default: '', match: [/^(https?:\/\/.*)?$/, 'Link must start with http:// or https://'] },
  isActive: { type: Boolean, default: true }
}, { timestamps: true });

module.exports = mongoose.model('LandingPost', landingPostSchema);
