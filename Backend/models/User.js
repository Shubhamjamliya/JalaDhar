const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true
  },
  email: {
    type: String,
    required: false,
    default: null,
    lowercase: true,
    trim: true,
    validate: {
      validator: function (v) {
        if (v === null || v === undefined || v === '') return true;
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
  alternatePhone: {
    type: String,
    trim: true,
    default: null
  },
  password: {
    type: String,
    required: [true, 'Password is required'],
    minlength: [6, 'Password must be at least 6 characters'],
    select: false
  },
  role: {
    type: String,
    enum: ['USER'],
    default: 'USER'
  },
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
  isActive: {
    type: Boolean,
    default: true
  },
  accountStatus: {
    type: String,
    enum: ['ACTIVE', 'ON_HOLD', 'SUSPENDED', 'REMOVED'],
    default: undefined
  },
  profilePicture: {
    type: String,
    default: null
  },
  preferredLanguage: {
    type: String,
    enum: ['en', 'hi', 'te', 'ta', 'kn', 'mr', 'or'],
    default: 'en'
  },
  // User Agreement Tracking
  agreementAcceptedVersion: {
    type: String,
    default: null
  },
  agreementAcceptedAt: {
    type: Date,
    default: null
  },
  // Addresses the user saves to fill the booking form quickly
  savedAddresses: [{
    label: { type: String, trim: true, maxlength: 30, default: 'Home' },
    village: { type: String, trim: true, required: true },
    mandal: { type: String, trim: true },
    district: { type: String, trim: true, required: true },
    state: { type: String, trim: true, required: true },
    pincode: { type: String, trim: true, match: /^(\d{6})?$/ },
    // Map pin, present only when saved from a booking; lets the address be picked on the location step
    lat: Number,
    lng: Number,
    isDefault: { type: Boolean, default: false }
  }],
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
    zoneId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Zone',
      default: null
    }
  },
  notificationPreferences: {
    emailAlerts: {
      type: Boolean,
      default: true
    },
    smsAlerts: {
      type: Boolean,
      default: true
    }
  },
  // Wallet system for refunds and withdrawals
  wallet: {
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
    savedPayoutDetails: {
      payoutType: {
        type: String,
        enum: ['UPI', 'BANK_TRANSFER'],
        default: 'UPI'
      },
      upiId: {
        type: String,
        trim: true,
        default: null
      },
      accountDetails: {
        accountHolderName: { type: String, trim: true, default: null },
        accountNumber: { type: String, trim: true, default: null },
        ifscCode: { type: String, trim: true, default: null },
        bankName: { type: String, trim: true, default: null }
      },
      updatedAt: {
        type: Date,
        default: null
      }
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
  }
}, {
  timestamps: true
});

// Partial unique index so users without email do not cause duplicate key collisions
userSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } }
);

// Hash password before saving
userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

// Compare password method
userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

// Remove sensitive data before sending JSON
userSchema.methods.toJSON = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.emailVerificationOTP;
  delete obj.emailVerificationOTPExpiry;
  return obj;
};

module.exports = mongoose.model('User', userSchema);

