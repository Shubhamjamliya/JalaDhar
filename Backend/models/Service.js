const mongoose = require('mongoose');

const serviceSchema = new mongoose.Schema({
  vendor: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Vendor',
    required: [true, 'Vendor is required']
  },
  name: {
    type: String,
    required: [true, 'Service name is required'],
    trim: true
  },
  description: {
    type: String,
    trim: true
  },
  machineType: {
    type: String,
    required: [true, 'Machine type is required'],
    trim: true
  },
  skills: [{
    type: String,
    trim: true
  }],
  price: {
    type: Number,
    required: [true, 'Price is required'],
    min: [0, 'Price cannot be negative']
  },
  duration: {
    type: Number,
    min: [1, 'Duration must be at least 1 minute']
  }, // in minutes (optional)
  status: {
    type: String,
    enum: ['PENDING', 'APPROVED', 'REJECTED', 'INACTIVE'],
    default: 'PENDING'
  },
  images: [{
    url: {
      type: String,
      required: true
    },
    publicId: {
      type: String,
      required: true
    },
    uploadedAt: {
      type: Date,
      default: Date.now
    }
  }],
  category: {
    type: String,
    trim: true
  },
  // Null means global (available in all zones); non-null binds to a specific zone
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null,
    index: true
  },
  isActive: {
    type: Boolean,
    default: true
  },
  // Set when a hold/suspension switched this service off, so reactivation restores only those
  disabledByAccountStatus: {
    type: Boolean,
    default: false
  },
  rejectionReason: {
    type: String,
    default: null
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  },
  approvedAt: {
    type: Date,
    default: null
  }
}, {
  timestamps: true
});

// Index for faster queries
serviceSchema.index({ vendor: 1, status: 1 });
serviceSchema.index({ status: 1, isActive: 1 });

module.exports = mongoose.model('Service', serviceSchema);

