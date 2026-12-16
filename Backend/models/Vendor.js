const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const assignmentHistoryRecordSchema = require('./schemas/assignmentHistorySchema');

const vendorSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true
  },
  email: {
    type: String,
    required: false,
    unique: true,
    sparse: true,
    lowercase: true,
    trim: true,
    set: v => (v && String(v).trim() !== '' ? String(v).trim().toLowerCase() : undefined),
    validate: {
      validator: function (v) {
        if (v === undefined || v === null || v === '') return true;
        return /^\S+@\S+\.\S+$/.test(v);
      },
      message: 'Please provide a valid email'
    }
  },
  phone: {
    type: String,
    required: [true, 'Phone number is required'],
    trim: true
  },
  profilePicture: {
    type: String,
    default: null
  },
  dob: {
    type: String,
    trim: true,
    default: null
  },
  bloodGroup: {
    type: String,
    enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', null],
    default: null
  },
  gender: {
    type: String,
    enum: ['Male', 'Female', 'Other', null],
    default: null
  },
  designation: {
    type: String,
    default: null
  },
  panNo: {
    type: String,
    trim: true,
    default: null
  },
  isGstRegistered: {
    type: String,
    enum: ['Yes', 'No', null],
    default: null
  },
  gstNumber: {
    type: String,
    trim: true,
    default: null
  },
  education: {
    type: String,
    trim: true,
    default: null
  },
  institution: {
    type: String,
    trim: true,
    default: null
  },
  graduationYear: {
    type: String,
    trim: true,
    default: null
  },
  specialization: {
    type: String,
    trim: true,
    default: null
  },
  surveysCompleted: {
    type: Number,
    min: 0,
    default: 0
  },
  machineType: {
    type: String,
    trim: true,
    default: null
  },
  password: {
    type: String,
    required: false,
    minlength: [6, 'Password must be at least 6 characters'],
    select: false
  },
  role: {
    type: String,
    enum: ['VENDOR', 'vendor'],
    default: 'VENDOR',
    set: v => v ? v.toUpperCase() : v
  },
  expertId: {
    type: String,
    unique: true,
    sparse: true,
    trim: true
  },
  // Bank Details - Now in separate VendorBankDetails collection
  // bankDetails field removed - use VendorBankDetails model instead
  // Educational Qualifications
  educationalQualifications: [{
    degree: {
      type: String,
      required: true,
      trim: true
    },
    institution: {
      type: String,
      required: true,
      trim: true
    },
    year: {
      type: Number,
      required: false
    },
    percentage: {
      type: Number,
      min: 0,
      max: 100
    }
  }],
  // Experience (in years)
  experience: {
    type: Number,
    default: 0,
    min: 0
  },
  experienceDetails: {
    type: String,
    trim: true,
    default: null
  },
  // Documents - Now in separate VendorDocument collection
  // documents field removed - use VendorDocument model instead
  isEmailVerified: {
    type: Boolean,
    default: false
  },
  emailVerificationOTP: {
    type: String,
    select: false
  },
  emailVerificationOTPExpiry: {
    type: Date,
    select: false
  },
  isApproved: {
    type: Boolean,
    default: false
  },
  verificationStatus: {
    type: String,
    enum: ['INCOMPLETE', 'APPLICATION_SUBMITTED', 'PENDING', 'MORE_DOCS_NEEDED', 'VERIFIED_PENDING_AGREEMENT', 'AWAITING_ACTIVATION', 'ACTIVATED', 'APPROVED', 'REJECTED'],
    default: 'APPLICATION_SUBMITTED'
  },
  onboardingCompletedAt: {
    type: Date,
    default: null
  },
  // Automated onboarding emails. `enabled` is set only for new signups.
  onboardingEmails: {
    enabled: { type: Boolean, default: false },
    lastActivityAt: { type: Date, default: null },
    sent: { type: Map, of: Date, default: undefined }
  },
  correctionRequest: {
    type: new mongoose.Schema({ section: String, reason: String, requestedAt: Date }, { _id: false }),
    default: null
  },
  lastOnboardingReminderAt: {
    type: Date,
    default: null
  },
  onboardingReminderCount: {
    type: Number,
    default: 0
  },
  expertAgreementAcceptedVersion: {
    type: String,
    default: null
  },
  expertAgreementAcceptedAt: {
    type: Date,
    default: null
  },
  // Admin assigned for KYC and verification review
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  },
  // Immutable Audit Trail for Expert KYC Verification
  assignmentHistory: [assignmentHistoryRecordSchema],
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  },
  approvedAt: {
    type: Date,
    default: null
  },
  rejectionReason: {
    type: String,
    default: null
  },
  isActive: {
    type: Boolean,
    default: true
  },
  accountStatus: {
    type: String,
    enum: ['ACTIVE', 'ON_HOLD', 'SUSPENDED', 'REMOVED'],
    default: undefined
  },
  // Real-time online availability & smart pause
  isOnline: {
    type: Boolean,
    default: true,
    index: true
  },
  pausedUntil: {
    type: Date,
    default: null
  },
  pauseReason: {
    type: String,
    enum: ['QUICK_BREAK', 'BUSY_TODAY', 'MANUAL', null],
    default: null
  },
  lastOnlineAt: {
    type: Date,
    default: Date.now
  },
  lastOfflineAt: {
    type: Date,
    default: null
  },
  district: {
    type: String,
    trim: true,
    default: null
  },
  state: {
    type: String,
    trim: true,
    default: null
  },
  // Only set when the expert chose more than the admin default, e.g. "300 km"
  serviceRadius: {
    type: String,
    trim: true,
    default: null
  },
  multipleStates: [{
    type: String,
    trim: true
  }],
  willingToTravel: {
    type: String,
    enum: ['Yes', 'No'],
    default: 'Yes'
  },
  modeOfTravel: [{
    type: String,
    enum: ['Bus', 'Car', 'Bike', 'Train']
  }],
  travelChargesPerKm: {
    type: Number,
    min: 0,
    default: 0
  },
  address: {
    street: String,
    city: String,
    district: String,
    state: String,
    pincode: String,
    coordinates: {
      lat: Number,
      lng: Number
    },
    geoPoint: {
      type: {
        type: String,
        enum: ['Point']
      },
      coordinates: {
        type: [Number]
      }
    },
    geoLocation: {
      formattedAddress: String,
      placeId: String,
      geocodedAt: Date
    }
  },
  // Primary geofenced service zone, operating city, and optional additional zones
  cityId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'City',
    default: null,
    index: true
  },
  stateId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'State',
    default: null,
    index: true
  },
  coverAllCityZones: {
    type: Boolean,
    default: true
  },
  coverageStatus: {
    type: String,
    enum: ['ACTIVE_CITY', 'WAITLISTED_CITY', 'UNASSIGNED'],
    default: 'ACTIVE_CITY',
    index: true
  },
  requestedCity: {
    type: String,
    trim: true,
    default: null
  },
  zoneId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone',
    default: null,
    index: true
  },
  additionalZoneIds: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Zone'
  }],
  // Service areas / regions served by vendor
  serviceAreas: [{
    type: String,
    trim: true
  }],
  // New Expert Profile fields
  languages: {
    type: [String],
    default: ['English', 'Hindi', 'Telugu']
  },
  profileViews: {
    type: Number,
    default: 0
  },
  travelChargesPolicy: {
    type: String,
    trim: true,
    default: "Standard transport rates apply"
  },
  availableServices: {
    type: [String],
    enum: ['Agricultural Survey', 'Domestic Survey', 'Industrial Survey', 'Commercial Survey'],
    default: ['Agricultural Survey', 'Domestic Survey']
  },
  workingDays: {
    type: mongoose.Schema.Types.Mixed,
    default: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
  },
  workingHours: {
    type: mongoose.Schema.Types.Mixed,
    default: {
      start: '06:30',
      end: '18:30',
      preset: 'MORNING_TO_EVENING',
      label: '08:00 AM - 07:00 PM'
    }
  },
  aboutExpert: {
    type: String,
    trim: true,
    default: ""
  },
  // Services offered by vendor (legacy - kept for backward compatibility)
  services: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Service'
  }],
  // Geoscientific Instruments / Devices available with the expert
  instruments: [{
    name: {
      type: String,
      required: true,
      trim: true
    },
    category: {
      type: String,
      enum: ['Dowsing Rods', '3D Locator', 'PQWT', 'ADMT', 'Resistivity Meter', 'Other'],
      required: true
    },
    model: {
      type: String,
      trim: true,
      default: null
    },
    description: {
      type: String,
      trim: true,
      default: null
    },
    isActive: {
      type: Boolean,
      default: true
    },
    addedAt: {
      type: Date,
      default: Date.now
    }
  }],
  // Additional quoted rates. servicePrice below is the per-visit charge used for booking.
  serviceCharges: {
    perAcre: { type: Number, min: 0, default: null },
    perPoint: { type: Number, min: 0, default: null }
  },
  // Global service price (expertise fee) - set by vendor
  servicePrice: {
    type: Number,
    min: [0, 'Service price cannot be negative'],
    default: null
  },
  // Payment Collection Status
  paymentCollection: {
    totalEarnings: {
      type: Number,
      default: 0
    },
    pendingAmount: {
      type: Number,
      default: 0
    },
    collectedAmount: {
      type: Number,
      default: 0
    },
    lastPaymentDate: Date,
    // Wallet system
    walletBalance: {
      type: Number,
      default: 0,
      min: [0, 'Wallet balance cannot be negative']
    },
    totalCredited: {
      type: Number,
      default: 0,
      min: [0, 'Total credited cannot be negative']
    },
    withdrawalRequests: [{
      amount: {
        type: Number,
        required: true,
        min: [0, 'Withdrawal amount cannot be negative']
      },
      status: {
        type: String,
        enum: ['PENDING', 'APPROVED', 'REJECTED', 'PROCESSED'],
        default: 'PENDING'
      },
      requestedAt: {
        type: Date,
        default: Date.now
      },
      processedAt: Date,
      processedBy: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Admin'
      },
      razorpayPayoutId: String, // Keep for backward compatibility
      transactionId: String, // New transaction ID field
      paymentMethod: {
        type: String,
        enum: ['UPI', 'BANK_TRANSFER', 'NEFT', 'IMPS', 'RTGS', 'RAZORPAY', 'CASH', 'OTHER'],
        default: null
      },
      paymentDate: Date,
      notes: String,
      rejectionReason: String
    }]
  },
  // Gallery Images
  gallery: [{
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
    },
    caption: String
  }],
  // Rating and Performance
  rating: {
    averageRating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5
    },
    totalRatings: {
      type: Number,
      default: 0
    },
    successCount: {
      type: Number,
      default: 0
    },
    failureCount: {
      type: Number,
      default: 0
    },
    successRatio: {
      type: Number,
      default: 0,
      min: 0,
      max: 100
    },
    totalJobsCompleted: {
      type: Number,
      default: 0
    }
  },
  // All time booking stats (separate from rating based stats)
  bookingStats: {
    total: { type: Number, default: 0 },
    success: { type: Number, default: 0 }, // Based on borewell success
    failed: { type: Number, default: 0 }, // Based on borewell failure
    cancelled: { type: Number, default: 0 } // Cancelled or rejected
  },
  // Expert Reliability & Cancellation Analytics
  cancellationStats: {
    totalCancellations: { type: Number, default: 0 },
    sameDayCancellations: { type: Number, default: 0 },
    advanceCancellations: { type: Number, default: 0 },
    lastCancellationDate: Date,
    warningCount: { type: Number, default: 0 },
    restrictionStatus: {
      isRestricted: { type: Boolean, default: false },
      restrictedUntil: Date,
      reason: String
    }
  }
}, {
  timestamps: true
});

// Hash password before saving
vendorSchema.pre('save', async function (next) {
  if (!this.expertId && this._id) {
    this.expertId = `EXP-${this._id.toString().slice(-6).toUpperCase()}`;
  }
  if (!this.isModified('password') || !this.password) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Compare password method
vendorSchema.methods.comparePassword = async function (candidatePassword) {
  if (!this.password || !candidatePassword) return false;
  return await bcrypt.compare(candidatePassword, this.password);
};

// Calculate success ratio and sync GeoJSON point before saving
vendorSchema.pre('save', function (next) {
  if (this.rating.successCount + this.rating.failureCount > 0) {
    const total = this.rating.successCount + this.rating.failureCount;
    this.rating.successRatio = Math.round(
      (this.rating.successCount / total) * 100
    );
  }
  const { extractLatLng, toGeoJsonPoint } = require('../utils/geoZoneUtils');
  const coords = extractLatLng(this.address?.coordinates);
  if (coords) {
    this.address.geoPoint = toGeoJsonPoint(coords.lat, coords.lng);
  } else if (this.address?.geoPoint) {
    this.address.geoPoint = undefined;
  }
  next();
});

vendorSchema.index({ 'address.geoPoint': '2dsphere' }, { sparse: true });

// Remove sensitive data before sending JSON
vendorSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.emailVerificationOTP;
  delete obj.emailVerificationOTPExpiry;
  return obj;
};

module.exports = mongoose.model('Vendor', vendorSchema);

