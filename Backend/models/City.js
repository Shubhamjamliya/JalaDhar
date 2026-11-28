const mongoose = require('mongoose');

/**
 * City model — sits under a State; zones are drawn inside cities.
 * We denormalise stateName & country for fast reads without always populating.
 */
const citySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'City name is required'],
      trim: true,
    },
    stateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'State',
      required: [true, 'State is required for a city'],
      index: true,
    },
    // Denormalised for quick display / filtering without populate
    stateName: {
      type: String,
      trim: true,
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

// City names must be unique per state
citySchema.index({ name: 1, stateId: 1 }, { unique: true });

module.exports = mongoose.model('City', citySchema);
