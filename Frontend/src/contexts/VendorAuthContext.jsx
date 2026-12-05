import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { vendorLogin, vendorLogout, vendorRegister, verifyVendorLoginOTP } from '../services/vendorAuthApi';
import { toggleVendorOnlineStatus, getPlatformAvailabilitySettings, getVendorProfile } from '../services/vendorApi';
import { registerFCMToken, unregisterFCMToken } from '../services/pushNotificationService';

const VendorAuthContext = createContext(null);

export const useVendorAuth = () => {
  const context = useContext(VendorAuthContext);
  if (!context) {
    throw new Error('useVendorAuth must be used within a VendorAuthProvider');
  }
  return context;
};

export const VendorAuthProvider = ({ children }) => {
  const [token, setToken] = useState(() => {
    try {
      return localStorage.getItem('vendorAccessToken') || null;
    } catch {
      return null;
    }
  });

  const [vendor, setVendor] = useState(() => {
    try {
      const storedVendor = localStorage.getItem('vendor');
      return storedVendor && storedVendor !== 'undefined' ? JSON.parse(storedVendor) : null;
    } catch {
      return null;
    }
  });

  const [loading, setLoading] = useState(false);
  const [availabilitySettings, setAvailabilitySettings] = useState({
    allowToggle: true,
    allowRestOfToday: true,
    maxPauseHours: 4
  });

  const loadAvailabilityPolicy = async () => {
    try {
      const res = await getPlatformAvailabilitySettings();
      if (res.success && Array.isArray(res.data?.settings)) {
        const toggleSetting = res.data.settings.find(s => s.key === 'ALLOW_EXPERT_AVAILABILITY_TOGGLE');
        const restOfTodaySetting = res.data.settings.find(s => s.key === 'ALLOW_REST_OF_TODAY_PAUSE');
        const maxPauseSetting = res.data.settings.find(s => s.key === 'MAX_PAUSE_DURATION_HOURS');

        setAvailabilitySettings(prev => ({
          ...prev,
          allowToggle: toggleSetting !== undefined ? (toggleSetting.value === true || toggleSetting.value === 'true') : true,
          allowRestOfToday: restOfTodaySetting !== undefined ? (restOfTodaySetting.value === true || restOfTodaySetting.value === 'true') : true,
          maxPauseHours: maxPauseSetting?.value ? Number(maxPauseSetting.value) : 4
        }));
      }
    } catch (e) {
      console.warn('Could not load availability policy:', e);
    }
  };

  // Background registration & policy on mount if authenticated
  useEffect(() => {
    if (token && vendor) {
      try {
        registerFCMToken('vendor');
      } catch (e) {
        console.warn('FCM registration error:', e);
      }
    }
    loadAvailabilityPolicy();

    // Cross-tab and background token sync
    const handleStorageChange = (e) => {
      if (e.key === 'vendorAccessToken' || e.key === 'vendor') {
        const storedToken = localStorage.getItem('vendorAccessToken');
        const storedVendor = localStorage.getItem('vendor');
        setToken(storedToken || null);
        try {
          setVendor(storedVendor && storedVendor !== 'undefined' ? JSON.parse(storedVendor) : null);
        } catch {
          setVendor(null);
        }
      }
    };
    window.addEventListener('storage', handleStorageChange);
    return () => window.removeEventListener('storage', handleStorageChange);
  }, [token, vendor]);


  /**
   * Register new vendor
   */
  const register = async (formData) => {
    try {
      const response = await vendorRegister(formData);

      if (response.success) {
        // Registration successful - vendor needs admin approval
        return {
          success: true,
          message: response.message || 'Registration successful. Your account is pending admin approval.',
          data: response.data
        };
      } else {
        return {
          success: false,
          message: response.message || 'Registration failed',
          errors: response.errors
        };
      }
    } catch (error) {
      return {
        success: false,
        message: error.response?.data?.message || error.message || 'Registration failed',
        errors: error.response?.data?.errors || []
      };
    }
  };

  /**
   * Login vendor
   */
  const login = async (credentials) => {
    try {
      const response = await vendorLogin(credentials);

      if (response.success && response.data?.tokens) {
        const { tokens, vendor: vendorData } = response.data;

        // Store tokens and vendor data
        localStorage.setItem('vendorAccessToken', tokens.accessToken);
        localStorage.setItem('vendorRefreshToken', tokens.refreshToken);
        localStorage.setItem('vendor', JSON.stringify(vendorData));

        // Update state
        setToken(tokens.accessToken);
        setVendor(vendorData);

        // Register for push notifications
        registerFCMToken('vendor');

        return {
          success: true,
          message: response.message || 'Login successful',
          vendor: vendorData
        };
      } else {
        return {
          success: false,
          message: response.message || 'Login failed'
        };
      }
    } catch (error) {
      return {
        success: false,
        message: error.response?.data?.message || error.message || 'Login failed'
      };
    }
  };

  /**
   * Unified OTP Login / Progressive Signup for Experts
   */
  const loginWithOTP = async (payload) => {
    try {
      const response = await verifyVendorLoginOTP(payload);

      if (response.success && response.requiresProfileBasics) {
        return {
          success: true,
          requiresProfileBasics: true,
          isNewVendor: true,
          message: response.message,
          data: response.data
        };
      }

      if (response.success && response.data?.tokens) {
        const { tokens, vendor: vendorData } = response.data;

        localStorage.setItem('vendorAccessToken', tokens.accessToken);
        localStorage.setItem('vendorRefreshToken', tokens.refreshToken);
        localStorage.setItem('vendor', JSON.stringify(vendorData));

        setToken(tokens.accessToken);
        setVendor(vendorData);

        registerFCMToken('vendor');

        return {
          success: true,
          isNewVendor: Boolean(response.isNewVendor),
          message: response.message || 'Login successful',
          vendor: vendorData
        };
      }

      return {
        success: false,
        message: response.message || 'OTP verification failed'
      };
    } catch (error) {
      return {
        success: false,
        message: error.response?.data?.message || error.message || 'OTP verification failed'
      };
    }
  };

  /**
   * Sync vendor status & profileCompletion from backend
   */
  const refreshVendorProfile = useCallback(async () => {
    try {
      const res = await getVendorProfile();
      if (res.success && res.data?.vendor) {
        const freshVendor = res.data.vendor;
        setVendor((prev) => {
          const merged = {
            ...(prev || {}),
            id: freshVendor._id || prev?.id,
            _id: freshVendor._id || prev?._id,
            expertId: freshVendor.expertId || prev?.expertId,
            name: freshVendor.name,
            email: freshVendor.email || null,
            phone: freshVendor.phone,
            state: freshVendor.state || null,
            district: freshVendor.district || null,
            experience: freshVendor.experience,
            zoneId: freshVendor.zoneId || null,
            isEmailVerified: freshVendor.isEmailVerified,
            isApproved: freshVendor.isApproved,
            isOnline: freshVendor.isOnline,
            verificationStatus: freshVendor.verificationStatus,
            rejectionReason: freshVendor.rejectionReason || null,
            correctionRequest: freshVendor.correctionRequest || null,
            hasAcceptedBooking: Boolean(freshVendor.hasAcceptedBooking ?? res.data.hasAcceptedBooking),
            profileCompletion: res.data.profileCompletion || freshVendor.profileCompletion || null
          };
          localStorage.setItem('vendor', JSON.stringify(merged));
          return merged;
        });
        return res.data;
      }
      return null;
    } catch (error) {
      console.warn('Could not refresh vendor profile:', error);
      return null;
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) {
        refreshVendorProfile();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, refreshVendorProfile]);

  /**
   * Toggle vendor online availability status / smart pause
   */
  const updateOnlineStatus = async ({ isOnline, pauseDuration, pauseReason } = {}) => {
    if (!vendor) return { success: false, message: 'Vendor not authenticated' };
    
    // Save previous state for optimistic rollback
    const previousVendor = { ...vendor };
    
    // Optimistically update vendor
    const nextOnline = typeof isOnline === 'boolean' ? isOnline : !vendor.isOnline;
    const optimisticVendor = {
      ...vendor,
      isOnline: nextOnline,
      pauseReason: nextOnline ? null : (pauseReason || (pauseDuration === '2_HOURS' ? 'QUICK_BREAK' : pauseDuration === 'REST_OF_TODAY' ? 'BUSY_TODAY' : 'MANUAL')),
      pausedUntil: nextOnline ? null : (pauseDuration === '2_HOURS' ? new Date(Date.now() + 2 * 3600 * 1000).toISOString() : (pauseDuration === 'REST_OF_TODAY' ? new Date(new Date().setHours(24 + 8, 0, 0, 0)).toISOString() : null))
    };

    setVendor(optimisticVendor);
    localStorage.setItem('vendor', JSON.stringify(optimisticVendor));

    try {
      const response = await toggleVendorOnlineStatus({ isOnline: nextOnline, pauseDuration, pauseReason });
      if (response.success && response.data?.vendor) {
        const updated = {
          ...vendor,
          ...response.data.vendor
        };
        setVendor(updated);
        localStorage.setItem('vendor', JSON.stringify(updated));
        return { success: true, vendor: updated };
      }
      return { success: true, vendor: optimisticVendor };
    } catch (error) {
      console.error('Error toggling vendor online status:', error);
      // Rollback
      setVendor(previousVendor);
      localStorage.setItem('vendor', JSON.stringify(previousVendor));
      return {
        success: false,
        message: error.response?.data?.message || error.message || 'Failed to update online status'
      };
    }
  };

  /**
   * Logout vendor
   */
  const logout = async () => {
    try {
      // Call logout API
      await vendorLogout();
    } catch (error) {
      console.error('Logout API error:', error);
    } finally {
      // Unregister push token before clearing auth
      await unregisterFCMToken('vendor');

      // Clear local storage
      localStorage.removeItem('vendorAccessToken');
      localStorage.removeItem('vendorRefreshToken');
      localStorage.removeItem('vendor');
      localStorage.removeItem('lastActiveRoute');

      // Clear state
      setToken(null);
      setVendor(null);

      // Redirect to login
      window.location.href = '/vendorlogin';
    }
  };

  const value = {
    vendor,
    setVendor,
    token,
    loading,
    isAuthenticated: !!token && !!vendor,
    login,
    loginWithOTP,
    refreshVendorProfile,
    register,
    logout,
    updateOnlineStatus,
    allowAvailabilityToggle: availabilitySettings.allowToggle,
    availabilitySettings,
    refreshAvailabilityPolicy: loadAvailabilityPolicy
  };

  return <VendorAuthContext.Provider value={value}>{children}</VendorAuthContext.Provider>;
};



