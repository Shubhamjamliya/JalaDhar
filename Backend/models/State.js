const mongoose = require('mongoose');

/**
 * State model — top-level geography node.
 * Admin creates states; cities are created under states; zones are drawn inside cities.
 */
const stateSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'State name is required'],
      unique: true,
      trim: true,
    },
    code: {
      // e.g. "TS", "KA", "MH" — optional short code
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    country: {
      type: String,
      trim: true,
      default: 'India',
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    unavailableMessage: {
      type: String,
      trim: true,
      maxlength: [300, 'Unavailable message cannot exceed 300 characters'],
      default: '',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
    },
  },
  { timestamps: true }
);

stateSchema.index({ name: 1, country: 1 });

module.exports = mongoose.model('State', stateSchema);
