const mongoose = require('mongoose');
const { normalizePolygonPoints, toGeoJsonPolygon } = require('../utils/geoZoneUtils');

const coordinatePointSchema = new mongoose.Schema({
  lat: {
    type: Number,
    required: true,
    min: -90,
    max: 90
  },
  lng: {
    type: Number,
    required: true,
    min: -180,
    max: 180
  }
}, { _id: false });

const zoneSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Zone name is required'],
    unique: true,
    trim: true
  },
  displayName: {
    type: String,
    trim: true,
    default: ''
  },
  country: {
    type: String,
    trim: true,
    default: 'India'
  },
  state: {
    type: String,
    trim: true,
    default: '',
    index: true
  },
  district: {
    type: String,
    trim: true,
    default: '',
    index: true
  },
  city: {
    type: String,
    trim: true,
    default: ''
  },
  // ── Structured references (added with State/City hierarchy) ──────────────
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
  unit: {
    type: String,
    enum: ['km', 'mi'],
    default: 'km'
  },
  coordinates: {
    type: [coordinatePointSchema],
    required: [true, 'Zone polygon coordinates are required'],
    validate: {
      validator: function (pts) {
        return Array.isArray(pts) && pts.length >= 3;
      },
      message: 'A zone must have at least 3 coordinate points'
    }
  },
  geometry: {
    type: {
      type: String,
      enum: ['Polygon'],
      default: 'Polygon'
    },
    coordinates: {
      type: [[[Number]]],
      required: true
    }
  },
  isActive: {
    type: Boolean,
    default: true,
    index: true
  },
  priority: {
    type: Number,
    default: 0
  },
  allowOverlap: {
    type: Boolean,
    default: false
  },
  color: {
    type: String,
    trim: true,
    default: '#2563EB'
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin',
    default: null
  }
}, {
  timestamps: true
});

zoneSchema.index({ geometry: '2dsphere' });
zoneSchema.index({ isActive: 1, priority: -1 });

// Always normalize coordinates and keep GeoJSON Polygon synchronized
zoneSchema.pre('validate', function (next) {
  try {
    if (Array.isArray(this.coordinates) && this.coordinates.length > 0) {
      const normalized = normalizePolygonPoints(this.coordinates);
      this.coordinates = normalized;
      this.geometry = toGeoJsonPolygon(normalized);
    } else if (this.geometry && Array.isArray(this.geometry.coordinates?.[0])) {
      const { fromGeoJsonPolygon } = require('../utils/geoZoneUtils');
      const pts = fromGeoJsonPolygon(this.geometry);
      const normalized = normalizePolygonPoints(pts);
      this.coordinates = normalized;
      this.geometry = toGeoJsonPolygon(normalized);
    }
    if (!this.displayName) {
      this.displayName = this.name;
    }
    next();
  } catch (err) {
    next(err);
  }
});

module.exports = mongoose.model('Zone', zoneSchema);
