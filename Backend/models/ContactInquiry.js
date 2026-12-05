const mongoose = require('mongoose');

const contactInquirySchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Name is required'],
    trim: true,
    maxlength: [100, 'Name cannot exceed 100 characters']
  },
  mobile: {
    type: String,
    required: [true, 'Mobile number is required'],
    trim: true,
    maxlength: [15, 'Mobile number cannot exceed 15 characters']
  },
  email: {
    type: String,
    required: [true, 'Email address is required'],
    trim: true,
    lowercase: true,
    maxlength: [120, 'Email cannot exceed 120 characters']
  },
  userType: {
    type: String,
    enum: ['Customer / User', 'Groundwater Expert', 'Business / Organization', 'Other'],
    default: 'Customer / User'
  },
  inquiryCategory: {
    type: String,
    enum: ['GENERAL', 'EXPANSION_REQUEST', 'NO_EXPERT_NEARBY'],
    default: 'GENERAL',
    index: true
  },
  locationContext: {
    city: { type: String, trim: true, default: null },
    state: { type: String, trim: true, default: null },
    address: { type: String, trim: true, default: null },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null }
  },
  // Customer account, when the request was sent while logged in
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true
  },
  // Expert that admin arranged for a "No Expert Nearby" request. While it is
  // valid, this customer can see and book this expert near the requested spot,
  // even beyond the expert's service radius.
  expertOffer: {
    vendor: { type: mongoose.Schema.Types.ObjectId, ref: 'Vendor', default: null },
    distanceKm: { type: Number, default: null },
    distanceSource: { type: String, enum: ['ROAD', 'ESTIMATE', null], default: null },
    status: { type: String, enum: ['OFFERED', 'BOOKED', 'CANCELLED', null], default: null },
    offeredAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    offeredBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null }
  },
  message: {
    type: String,
    required: [true, 'Message is required'],
    trim: true,
    maxlength: [2000, 'Message cannot exceed 2000 characters']
  },
  status: {
    type: String,
    enum: ['NEW', 'CONTACTED', 'RESOLVED'],
    default: 'NEW'
  },
  adminNotes: {
    type: String,
    default: '',
    maxlength: [1000, 'Admin notes cannot exceed 1000 characters']
  },
  respondedAt: {
    type: Date,
    default: null
  },
  respondedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  },
  ipAddress: {
    type: String,
    default: ''
  }
}, {
  timestamps: true
});

// Indexes for fast searching & filtering
contactInquirySchema.index({ status: 1, createdAt: -1 });
contactInquirySchema.index({ email: 1 });
contactInquirySchema.index({ mobile: 1 });
contactInquirySchema.index({ createdAt: -1 });

module.exports = mongoose.model('ContactInquiry', contactInquirySchema);
