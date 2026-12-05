import { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import {
    IoPersonOutline,
    IoCallOutline,
    IoHomeOutline,
    IoPencilOutline,
    IoLogOutOutline,
    IoChevronForwardOutline,
    IoImageOutline,
    IoConstructOutline,
    IoAddCircleOutline,
    IoTrashOutline,
    IoCloseOutline,
    IoCheckmarkOutline,
    IoArrowBackOutline,
    IoLocationOutline,
    IoCameraOutline,
    IoStar,
    IoStarOutline,
    IoShieldCheckmarkOutline,
    IoBriefcaseOutline,
    IoWalletOutline,
    IoTimeOutline,
    IoCalendarOutline,
    IoNotificationsOutline,
    IoRibbonOutline,
    IoAlertCircleOutline,
    IoWaterOutline,
    IoSchoolOutline,
    IoDocumentTextOutline,
    IoHardwareChipOutline,
    IoCardOutline,
    IoCloudUploadOutline,
    IoCheckmarkCircle,
    IoEyeOutline,
    IoEyeOffOutline,
    IoSwapHorizontalOutline,
    IoWarningOutline,
    IoOpenOutline,
    IoDownloadOutline,
    IoLanguageOutline
} from "react-icons/io5";
import { useVendorAuth } from "../../../contexts/VendorAuthContext";
import { getPublicSettings } from "../../../services/settingsApi";
import { extractWaltaPdf, formatPdfFileSize } from "../../../utils/waltaDefault";
import {
    getVendorProfile,
    updateVendorProfile,
    uploadProfilePicture,
    uploadVendorDocument,
    getMyServices,
    addService,
    updateService,
    deleteService,
    uploadServiceImages,
    getDashboardStats,
} from "../../../services/vendorApi";
import PageContainer from "../../shared/components/PageContainer";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import ErrorMessage from "../../shared/components/ErrorMessage";
import PlaceAutocompleteInput from "../../../components/PlaceAutocompleteInput";
import CustomDropdown from "../../shared/components/CustomDropdown";
import MultipleStatesDropdown from "../../shared/components/MultipleStatesDropdown";
import { getStatesList, getDistrictsList, findStateForDistrict } from "../../../utils/indianStatesDistricts";
import { getActiveZones, getActiveCities } from "../../../services/zoneApi";
import { findMatchingZone, isPointInPolygon } from "../../../utils/geoZoneUtils";
import { useToast } from "../../../hooks/useToast";
import ConfirmModal from "../../shared/components/ConfirmModal";

// Get API key at module level
const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "";

const MACHINE_OPTIONS = [
    'Dowsing Rods',
    '3D Locator',
    'PQWT',
    'ADMT',
    'Resistivity Meter'
];

import {
    ALL_WEEKDAYS,
    WORKING_DAYS_PRESETS,
    WORKING_HOURS_PRESETS,
    detectDaysPreset,
    getDaysFromPreset,
    detectHoursPreset,
    normalizeWorkingDays,
    normalizeWorkingHours,
    formatWorkingDays,
    formatWorkingHours,
    formatTimeToAMPM
} from "../../../utils/availabilityUtils";

import GroundwaterSurveyFAQSection from "../vendor-components/GroundwaterSurveyFAQSection";

export default function VendorProfile() {
    const navigate = useNavigate();
    const { logout, vendor: authVendor } = useVendorAuth();
    const toast = useToast();
    const [isEditing, setIsEditing] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [vendor, setVendor] = useState(null);
    const [services, setServices] = useState([]);
    const [stats, setStats] = useState({
        completedBookings: 0,
        totalEarnings: 0,
        averageRating: 0,
        totalRatings: 0
    });
    const [isAddingService, setIsAddingService] = useState(false);
    const [editingServiceId, setEditingServiceId] = useState(null);
    const [previewingService, setPreviewingService] = useState(null);
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [serviceToDelete, setServiceToDelete] = useState(null);
    const [isDeleting, setIsDeleting] = useState(false);
    const [serviceFormData, setServiceFormData] = useState({
        name: "",
        description: "",
        machineType: "",
        skills: "",
        price: "",
        duration: "",
        category: "",
    });
    const [serviceImagePreviews, setServiceImagePreviews] = useState([]);

    // Machine Multi-select State
    const machineDropdownRef = useRef(null);
    const [isMachineDropdownOpen, setIsMachineDropdownOpen] = useState(false);
    const [selectedMachines, setSelectedMachines] = useState([]);
    const [customMachine, setCustomMachine] = useState("");
    const [profileCustomMachine, setProfileCustomMachine] = useState("");

    // Bank Accounts State & Document Preview
    const [bankAccounts, setBankAccounts] = useState([
        {
            id: "primary",
            accountHolderName: "",
            accountNumber: "",
            ifscCode: "",
            bankName: "",
            branchName: "",
            isPrimary: true,
            isVerified: false
        }
    ]);
    const [editingBankIndex, setEditingBankIndex] = useState(0);
    const [showMaskedAccount, setShowMaskedAccount] = useState({});
    const [previewDocModal, setPreviewDocModal] = useState(null);
    const [previewDocIndex, setPreviewDocIndex] = useState(0);
    const [deleteGuardModal, setDeleteGuardModal] = useState(false);
    const [docUploadState, setDocUploadState] = useState({ loading: false, docType: null });
    const [extraDocType, setExtraDocType] = useState("CERTIFICATE");

    const [fullAddress, setFullAddress] = useState("");
    const [gettingLocation, setGettingLocation] = useState(false);
    const [profileData, setProfileData] = useState({
        name: "",
        email: "",
        phone: "",
        dob: "",
        bloodGroup: "",
        gender: "",
        designation: "",
        experience: "",
        panNo: "",
        isGstRegistered: "",
        gstNumber: "",
        surveysCompleted: "",
        languages: ['English', 'Hindi'],
        education: "",
        specialization: "",
        institution: "",
        graduationYear: "",
        experienceDetails: "",
        servicePrice: "",
        instruments: [],
        cityId: "",
        stateId: "",
        coverAllCityZones: true,
        zoneId: "",
        additionalZoneIds: [],
        district: "",
        state: "",
        serviceRadius: "50 km",
        multipleStates: [],
        willingToTravel: "Yes",
        modeOfTravel: ['Car', 'Bike'],
        travelChargesPerKm: "",
        bankDetails: {
            accountHolderName: "",
            accountNumber: "",
            ifscCode: "",
            bankName: "",
            branchName: "",
            isVerified: false
        },
        address: {
            coordinates: null,
            geoLocation: null
        },
        profilePicture: null,
        workingDays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        workingHours: { start: '08:00', end: '19:00' },
        aboutExpert: "",
    });

    const [activeZones, setActiveZones] = useState([]);
    const [activeCities, setActiveCities] = useState([]);
    const [waltaPdf, setWaltaPdf] = useState(null);

    const findMatchingCity = (cities, { matchedZone, cityOrDistrict, state }) => {
        if (!Array.isArray(cities) || cities.length === 0) return null;
        if (matchedZone?.cityId) {
            const zCityId = String(matchedZone.cityId?._id || matchedZone.cityId);
            const byZone = cities.find(c => String(c._id) === zCityId);
            if (byZone) return byZone;
        }
        const targetCity = String(cityOrDistrict || '').trim().toLowerCase();
        const targetState = String(state || '').trim().toLowerCase();
        if (!targetCity) return null;
        return cities.find(c => {
            const cName = String(c.name || '').trim().toLowerCase();
            const cState = String(c.stateName || '').trim().toLowerCase();
            const nameMatch = cName === targetCity || targetCity.includes(cName) || cName.includes(targetCity);
            if (!nameMatch) return false;
            return !targetState || !cState || cState === targetState;
        }) || null;
    };

    useEffect(() => {
        loadProfile();
        Promise.all([
            getActiveZones().catch(() => null),
            getActiveCities().catch(() => null),
            getPublicSettings("policy").catch(() => null),
        ]).then(([zonesRes, citiesRes, policyRes]) => {
            if (zonesRes?.success) setActiveZones(zonesRes.data?.zones || []);
            if (citiesRes?.success) setActiveCities(citiesRes.data?.cities || []);
            if (policyRes?.success && policyRes.data?.settings) {
                setWaltaPdf(extractWaltaPdf(policyRes.data.settings));
            }
        });
    }, []);

    const handleLogout = async () => {
        try {
            await logout();
            navigate("/vendorlogin");
        } catch (err) {
            console.error("Logout failed:", err);
        }
    };


    const loadProfile = async () => {
        try {
            setLoading(true);
            setError("");
            const response = await getVendorProfile();

            if (response.success && response.data.vendor) {
                const vendorData = response.data.vendor;
                setVendor(vendorData);

                // Load services if vendor is approved
                if (vendorData.isApproved) {
                    try {
                        const servicesResponse = await getMyServices();
                        if (servicesResponse.success) {
                            setServices(servicesResponse.data.services || []);
                        }
                    } catch (err) {
                    }
                }

                // Map backend data to frontend form structure
                const address = vendorData.address || {
                    coordinates: null,
                    geoLocation: null
                };

                // Get full address string from geoLocation for display
                const fullAddressStr = address?.geoLocation?.formattedAddress || "";

                const rawInstruments = vendorData.instruments || [];
                let instrumentsList = [];
                if (Array.isArray(rawInstruments)) {
                    instrumentsList = rawInstruments.map(i => typeof i === 'object' ? (i.name || i.category) : i).filter(Boolean);
                } else if (typeof rawInstruments === 'string' && rawInstruments.trim()) {
                    instrumentsList = rawInstruments.split(',').map(i => i.trim()).filter(Boolean);
                }
                if (instrumentsList.length === 0 && vendorData.machineType) {
                    instrumentsList.push(...vendorData.machineType.split(',').map(m => m.trim()).filter(Boolean));
                }

                const primaryEdu = (vendorData.educationalQualifications && vendorData.educationalQualifications[0]) || {};

                // Parse Bank details + additionalAccounts into bankAccounts array
                const primaryBankObj = {
                    id: "primary",
                    accountHolderName: vendorData.bankDetails?.accountHolderName || vendorData.name || "",
                    accountNumber: vendorData.bankDetails?.accountNumber || "",
                    ifscCode: vendorData.bankDetails?.ifscCode || "",
                    bankName: vendorData.bankDetails?.bankName || "",
                    branchName: vendorData.bankDetails?.branchName || "",
                    isPrimary: true,
                    isVerified: vendorData.bankDetails?.isVerified || false
                };
                const extraAccounts = Array.isArray(vendorData.bankDetails?.additionalAccounts)
                    ? vendorData.bankDetails.additionalAccounts.map((acc, idx) => ({
                        id: acc.id || `extra-${idx}`,
                        accountHolderName: acc.accountHolderName || "",
                        accountNumber: acc.accountNumber || "",
                        ifscCode: acc.ifscCode || "",
                        bankName: acc.bankName || "",
                        branchName: acc.branchName || "",
                        isPrimary: false,
                        isVerified: Boolean(acc.isVerified)
                    }))
                    : [];
                setBankAccounts([primaryBankObj, ...extraAccounts]);
                setEditingBankIndex(0);

                setProfileData({
                    name: vendorData.name || "",
                    email: vendorData.email || "",
                    phone: vendorData.phone || "",
                    dob: vendorData.dob || "",
                    bloodGroup: vendorData.bloodGroup || "",
                    gender: vendorData.gender || "",
                    designation: vendorData.designation || "",
                    experience: vendorData.experience !== undefined && vendorData.experience !== null ? vendorData.experience.toString() : "",
                    panNo: vendorData.panNo || "",
                    isGstRegistered: vendorData.isGstRegistered || "",
                    gstNumber: vendorData.gstNumber || "",
                    surveysCompleted: vendorData.surveysCompleted !== undefined && vendorData.surveysCompleted !== null ? vendorData.surveysCompleted.toString() : "",
                    languages: Array.isArray(vendorData.languages) && vendorData.languages.length > 0 ? vendorData.languages : ['English', 'Hindi'],
                    education: vendorData.education || primaryEdu.degree || "",
                    specialization: vendorData.specialization || primaryEdu.specialization || "",
                    institution: vendorData.institution || primaryEdu.institution || "",
                    graduationYear: vendorData.graduationYear || (primaryEdu.year ? primaryEdu.year.toString() : ""),
                    experienceDetails: vendorData.experienceDetails || "",
                    servicePrice: vendorData.servicePrice !== undefined && vendorData.servicePrice !== null ? vendorData.servicePrice.toString() : "",
                    instruments: Array.from(new Set(instrumentsList)),
                    cityId: vendorData.cityId?._id || vendorData.cityId || "",
                    stateId: vendorData.stateId?._id || vendorData.stateId || "",
                    coverAllCityZones: vendorData.coverAllCityZones !== undefined ? vendorData.coverAllCityZones : true,
                    zoneId: vendorData.zoneId?._id || vendorData.zoneId || "",
                    additionalZoneIds: Array.isArray(vendorData.additionalZoneIds)
                        ? vendorData.additionalZoneIds.map(z => z?._id || z).filter(Boolean)
                        : [],
                    district: vendorData.district || vendorData.address?.district || "",
                    state: vendorData.state || vendorData.address?.state || "",
                    serviceRadius: vendorData.serviceRadius || "50 km",
                    multipleStates: Array.isArray(vendorData.multipleStates)
                        ? vendorData.multipleStates
                        : (typeof vendorData.multipleStates === 'string' && vendorData.multipleStates
                            ? vendorData.multipleStates.split(',').map(s => s.trim()).filter(Boolean)
                            : []),
                    willingToTravel: vendorData.willingToTravel || "Yes",
                    modeOfTravel: Array.isArray(vendorData.modeOfTravel)
                        ? vendorData.modeOfTravel
                        : (typeof vendorData.modeOfTravel === 'string' && vendorData.modeOfTravel
                            ? vendorData.modeOfTravel.split(',').map(s => s.trim()).filter(Boolean)
                            : ['Car', 'Bike']),
                    travelChargesPerKm: vendorData.travelChargesPerKm !== undefined && vendorData.travelChargesPerKm !== null
                        ? vendorData.travelChargesPerKm.toString()
                        : "",
                    bankDetails: {
                        accountHolderName: vendorData.bankDetails?.accountHolderName || "",
                        accountNumber: vendorData.bankDetails?.accountNumber || "",
                        ifscCode: vendorData.bankDetails?.ifscCode || "",
                        bankName: vendorData.bankDetails?.bankName || "",
                        branchName: vendorData.bankDetails?.branchName || "",
                        isVerified: vendorData.bankDetails?.isVerified || false
                    },
                    address: address,
                    profilePicture:
                        vendorData.documents?.profilePicture?.url || vendorData.profilePicture || null,
                    workingDays: normalizeWorkingDays(vendorData.workingDays),
                    workingHours: normalizeWorkingHours(vendorData.workingHours),
                    aboutExpert: vendorData.aboutExpert || vendorData.experienceDetails || "",
                });

                setFullAddress(fullAddressStr);

                // Load Stats for Professional View
                try {
                    const statsResponse = await getDashboardStats();
                    if (statsResponse.success) {
                        setStats({
                            completedBookings: statsResponse.data.stats.completedBookings || 0,
                            totalEarnings: statsResponse.data.stats.totalEarnings || 0,
                            averageRating: vendorData.rating?.averageRating || 0,
                            totalRatings: vendorData.rating?.totalRatings || 0,
                        });
                    }
                } catch (err) {
                    console.error("Failed to load stats", err);
                }
            } else {
                setError("Failed to load profile");
            }
        } catch (err) {
            setError("Failed to load profile");
        } finally {
            setLoading(false);
        }
    };


    // Sync machine selection to form data
    useEffect(() => {
        setServiceFormData(prev => ({
            ...prev,
            machineType: selectedMachines.join(', ')
        }));
    }, [selectedMachines]);

    // Handle click outside machine dropdown
    useEffect(() => {
        const handleClickOutside = (event) => {
            if (machineDropdownRef.current && !machineDropdownRef.current.contains(event.target)) {
                setIsMachineDropdownOpen(false);
            }
        };

        document.addEventListener("mousedown", handleClickOutside);
        return () => {
            document.removeEventListener("mousedown", handleClickOutside);
        };
    }, []);

    // Lock body scroll when document preview or delete guard modal is open
    useEffect(() => {
        if (previewDocModal || deleteGuardModal) {
            const originalOverflow = document.body.style.overflow;
            const originalTouchAction = document.body.style.touchAction;
            document.body.style.overflow = "hidden";
            document.body.style.touchAction = "none";
            return () => {
                document.body.style.overflow = originalOverflow;
                document.body.style.touchAction = originalTouchAction;
            };
        }
    }, [previewDocModal, deleteGuardModal]);

    // Until Step 5 is saved, radius and travel are only defaults, not the expert's choice
    const areaNotSet = vendor?.verificationStatus === "INCOMPLETE" && !vendor?.profileCompletion?.steps?.address;

    const handleMachineToggle = (machine) => {
        if (selectedMachines.includes(machine)) {
            setSelectedMachines(prev => prev.filter(m => m !== machine));
        } else {
            setSelectedMachines(prev => [...prev, machine]);
        }
    };

    const handleAddCustomMachine = () => {
        if (customMachine.trim()) {
            const newMachine = customMachine.trim();
            if (!selectedMachines.includes(newMachine)) {
                setSelectedMachines(prev => [...prev, newMachine]);
            }
            setCustomMachine("");
        }
    };



    const handleEdit = () => {
        setIsEditing(true);
    };

    // Handle place selection from Google Places Autocomplete
    const handleAddressSelect = (placeData) => {
        const selectedFormattedAddress = placeData.formattedAddress || "";
        const selectedPlaceId = placeData.placeId || "";
        const selectedLat = placeData.lat;
        const selectedLng = placeData.lng;

        // Auto-extract state and district from Google address components
        let autoState = "";
        let autoDistrict = "";
        const components = placeData.addressComponents || placeData.place?.address_components || [];
        for (const comp of components) {
            if (comp.types?.includes('administrative_area_level_1')) {
                autoState = comp.long_name || comp.short_name || "";
            }
            if (comp.types?.includes('administrative_area_level_2')) {
                autoDistrict = comp.long_name || comp.short_name || "";
            }
            if (!autoDistrict && comp.types?.includes('locality')) {
                autoDistrict = comp.long_name || comp.short_name || "";
            }
        }
        if (autoDistrict && !autoState) {
            const matched = findStateForDistrict(autoDistrict);
            if (matched) autoState = matched;
        }

        const matchedZone = (selectedLat && selectedLng)
            ? findMatchingZone(selectedLat, selectedLng, activeZones)
            : null;
        const matchedCity = findMatchingCity(activeCities, {
            matchedZone,
            cityOrDistrict: autoDistrict,
            state: autoState
        });

        // Store in registration format
        setProfileData(prev => ({
            ...prev,
            cityId: matchedCity ? matchedCity._id : prev.cityId,
            stateId: matchedCity?.stateId || prev.stateId,
            zoneId: matchedZone ? matchedZone._id : prev.zoneId,
            district: autoDistrict || matchedCity?.name || prev.district,
            state: autoState || matchedCity?.stateName || prev.state,
            address: {
                coordinates: (selectedLat && selectedLng) ? {
                    lat: selectedLat,
                    lng: selectedLng
                } : prev.address.coordinates,
                geoLocation: (selectedPlaceId && selectedFormattedAddress) ? {
                    formattedAddress: selectedFormattedAddress,
                    placeId: selectedPlaceId,
                    geocodedAt: new Date()
                } : prev.address.geoLocation
            }
        }));

        setFullAddress(selectedFormattedAddress);
        toast.showSuccess("Address auto-filled from selected location");
    };

    // Get current location using browser geolocation API
    const getCurrentLocation = () => {
        if (!navigator.geolocation) {
            setError("Geolocation is not supported by your browser");
            return;
        }

        setGettingLocation(true);
        setError("");

        navigator.geolocation.getCurrentPosition(
            async (position) => {
                const lat = position.coords.latitude;
                const lng = position.coords.longitude;

                const apiKey = GOOGLE_MAPS_API_KEY || import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "";

                let formattedAddress = `Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)}`;
                let placeId = null;
                let autoDistrict = "";
                let autoState = "";

                // Try to reverse geocode if API key is available
                if (apiKey && apiKey.trim() !== "") {
                    try {
                        const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`;
                        const response = await fetch(geocodeUrl);
                        if (response.ok) {
                            const data = await response.json();
                            if (data.status === 'OK' && data.results && data.results.length > 0) {
                                const result = data.results[0];
                                formattedAddress = result.formatted_address || formattedAddress;
                                placeId = result.place_id || null;
                                const components = result.address_components || [];
                                for (const comp of components) {
                                    if (comp.types?.includes('administrative_area_level_1')) {
                                        autoState = comp.long_name || comp.short_name || "";
                                    }
                                    if (comp.types?.includes('administrative_area_level_2')) {
                                        autoDistrict = comp.long_name || comp.short_name || "";
                                    }
                                    if (!autoDistrict && comp.types?.includes('locality')) {
                                        autoDistrict = comp.long_name || comp.short_name || "";
                                    }
                                }
                            }
                        }
                    } catch {
                        // Fall through cleanly and preserve captured coordinates
                    }
                }

                if (autoDistrict && !autoState) {
                    const matched = findStateForDistrict(autoDistrict);
                    if (matched) autoState = matched;
                }

                const matchedZone = findMatchingZone(lat, lng, activeZones);
                const matchedCity = findMatchingCity(activeCities, {
                    matchedZone,
                    cityOrDistrict: autoDistrict,
                    state: autoState
                });

                const hasReverseAddress = formattedAddress && formattedAddress !== `Lat: ${lat.toFixed(4)}, Lng: ${lng.toFixed(4)}`;

                // Always store coordinates + preserve existing address fields, and update city/zone metadata
                setProfileData(prev => ({
                    ...prev,
                    cityId: matchedCity ? matchedCity._id : prev.cityId,
                    stateId: matchedCity?.stateId || prev.stateId,
                    zoneId: matchedZone ? matchedZone._id : prev.zoneId,
                    district: autoDistrict || matchedCity?.name || prev.district,
                    state: autoState || matchedCity?.stateName || prev.state,
                    address: {
                        ...(prev.address || {}),
                        coordinates: { lat, lng },
                        geoLocation: hasReverseAddress
                            ? {
                                formattedAddress,
                                placeId,
                                geocodedAt: new Date()
                            }
                            : prev.address?.geoLocation
                    }
                }));

                setFullAddress(formattedAddress);
                toast.showSuccess(hasReverseAddress ? "Location found! Address auto-filled." : "Coordinates captured!");
                setGettingLocation(false);
            },
            (error) => {
                let errorMessage = "Unable to get your location";
                if (error.code === error.PERMISSION_DENIED) {
                    errorMessage = "Location permission denied. Please allow location access in your browser settings.";
                } else if (error.code === error.POSITION_UNAVAILABLE) {
                    errorMessage = "Location information unavailable.";
                } else if (error.code === error.TIMEOUT) {
                    errorMessage = "Location request timed out.";
                }
                setError(errorMessage);
                setGettingLocation(false);
            }
        );
    };

    // Bank Account Management Handlers
    const handleToggleMask = (bankId) => {
        setShowMaskedAccount(prev => ({
            ...prev,
            [bankId]: !prev[bankId]
        }));
    };

    const handleAddBankAccount = () => {
        const newAccount = {
            id: Date.now().toString(),
            accountHolderName: profileData.name || "",
            accountNumber: "",
            ifscCode: "",
            bankName: "",
            branchName: "",
            isPrimary: false,
            isVerified: false
        };
        const updatedAccounts = [...bankAccounts, newAccount];
        setBankAccounts(updatedAccounts);
        setEditingBankIndex(updatedAccounts.length - 1);
        toast.showInfo("New bank account slot added. Enter details below.");
    };

    const handleDeleteBankAccount = (index) => {
        // Enforce rule: AT LEAST ONE bank account MUST remain
        if (bankAccounts.length <= 1) {
            setDeleteGuardModal(true);
            return;
        }

        const accountToDelete = bankAccounts[index];
        const remaining = bankAccounts.filter((_, i) => i !== index);

        // If deleted account was primary, make the first remaining one primary
        if (accountToDelete.isPrimary && remaining.length > 0) {
            remaining[0].isPrimary = true;
            setProfileData(prev => ({
                ...prev,
                bankDetails: {
                    accountHolderName: remaining[0].accountHolderName || "",
                    accountNumber: remaining[0].accountNumber || "",
                    ifscCode: remaining[0].ifscCode || "",
                    bankName: remaining[0].bankName || "",
                    branchName: remaining[0].branchName || "",
                    isVerified: remaining[0].isVerified || false
                }
            }));
        }

        setBankAccounts(remaining);
        setEditingBankIndex(0);
        toast.showSuccess("Bank account removed successfully.");
    };

    const handleSetPrimaryBank = (index) => {
        const updated = bankAccounts.map((acc, i) => ({
            ...acc,
            isPrimary: i === index
        }));
        setBankAccounts(updated);
        setProfileData(prev => ({
            ...prev,
            bankDetails: {
                accountHolderName: updated[index].accountHolderName || "",
                accountNumber: updated[index].accountNumber || "",
                ifscCode: updated[index].ifscCode || "",
                bankName: updated[index].bankName || "",
                branchName: updated[index].branchName || "",
                isVerified: updated[index].isVerified || false
            }
        }));
        toast.showSuccess(`${updated[index].bankName || 'Selected account'} set as primary payout account.`);
    };

    const handleUpdateBankField = (index, field, value) => {
        const updated = [...bankAccounts];
        const formattedVal = field === 'ifscCode' ? value.toUpperCase() : value;
        updated[index] = {
            ...updated[index],
            [field]: formattedVal
        };
        setBankAccounts(updated);

        // If this is the primary bank account, sync with profileData.bankDetails
        if (updated[index].isPrimary) {
            setProfileData(prev => ({
                ...prev,
                bankDetails: {
                    accountHolderName: updated[index].accountHolderName || "",
                    accountNumber: updated[index].accountNumber || "",
                    ifscCode: updated[index].ifscCode || "",
                    bankName: updated[index].bankName || "",
                    branchName: updated[index].branchName || "",
                    isVerified: updated[index].isVerified || false
                }
            }));
        }
    };

    const handleSave = async () => {
        try {
            setSaving(true);
            setError("");

            // If user manually typed address but didn't select from autocomplete,
            // store fullAddress in geoLocation as fallback
            let addressToSave = { ...profileData.address };
            if (fullAddress && (!addressToSave.geoLocation?.formattedAddress)) {
                addressToSave = {
                    ...addressToSave,
                    geoLocation: {
                        formattedAddress: fullAddress,
                        placeId: null,
                        geocodedAt: new Date()
                    }
                };
            }

            const cleanPhone = (profileData.phone || vendor?.phone || '').replace(/\D/g, '');
            if (cleanPhone && cleanPhone.length !== 10) {
                toast.showError("Phone number must be exactly 10 digits");
                return;
            }

            if (profileData.cityId && profileData.coverAllCityZones === false) {
                const zonesInCity = activeZones.filter(z => String(z.cityId?._id || z.cityId) === String(profileData.cityId));
                if (zonesInCity.length > 1 && !profileData.zoneId) {
                    toast.showError("Please select a Primary Service Zone or enable 'Serve all active zones in this city'");
                    return;
                }
            }
            const coords = addressToSave?.coordinates;
            if (profileData.coverAllCityZones === false && profileData.zoneId && coords?.lat && coords?.lng) {
                const chosenZone = activeZones.find(z => String(z._id) === String(profileData.zoneId));
                if (chosenZone && !isPointInPolygon(coords.lat, coords.lng, chosenZone.coordinates)) {
                    toast.showError(`Selected location lies outside the "${chosenZone.displayName || chosenZone.name}" zone`);
                    return;
                }
            }

            const updateData = {
                name: profileData.name || vendor?.name,
                phone: cleanPhone || profileData.phone || vendor?.phone,
                dob: profileData.dob || null,
                bloodGroup: profileData.bloodGroup || null,
                gender: profileData.gender || null,
                designation: profileData.designation || null,
                experience: parseInt(profileData.experience, 10) || 0,
                panNo: profileData.panNo || null,
                isGstRegistered: profileData.isGstRegistered || null,
                gstNumber: profileData.gstNumber || null,
                surveysCompleted: profileData.surveysCompleted ? parseInt(profileData.surveysCompleted, 10) : 0,
                languages: profileData.languages || [],
                education: profileData.education || null,
                specialization: profileData.specialization || null,
                institution: profileData.institution || null,
                graduationYear: profileData.graduationYear || null,
                experienceDetails: profileData.experienceDetails || null,
                servicePrice: profileData.servicePrice ? parseFloat(profileData.servicePrice) : null,
                machineType: (selectedMachines && selectedMachines.length > 0)
                    ? selectedMachines.join(', ')
                    : (profileData.machineType || null),
                instruments: profileData.instruments?.length > 0
                    ? profileData.instruments.map(inst => typeof inst === 'object' ? inst : { name: inst, category: MACHINE_OPTIONS.includes(inst) ? inst : 'Other' })
                    : [],
                educationalQualifications: profileData.education ? [{
                    degree: profileData.education,
                    institution: profileData.institution || 'Verified on File',
                    ...(profileData.graduationYear ? { year: parseInt(profileData.graduationYear, 10) } : {}),
                    specialization: profileData.specialization || ''
                }] : (vendor?.educationalQualifications || []),
                cityId: profileData.cityId || null,
                stateId: profileData.stateId || null,
                coverAllCityZones: profileData.coverAllCityZones !== false,
                zoneId: profileData.zoneId || null,
                additionalZoneIds: (profileData.additionalZoneIds || []).filter(id => id !== profileData.zoneId),
                district: profileData.district || null,
                state: profileData.state || null,
                serviceRadius: profileData.serviceRadius || "50 km",
                multipleStates: profileData.multipleStates || [],
                serviceAreas: (profileData.serviceAreas && profileData.serviceAreas.length > 0)
                    ? profileData.serviceAreas
                    : (profileData.multipleStates?.length > 0
                        ? profileData.multipleStates
                        : [profileData.district, profileData.state].filter(Boolean)),
                willingToTravel: profileData.willingToTravel || "Yes",
                modeOfTravel: profileData.modeOfTravel || [],
                bankDetails: (() => {
                    const activeBank = bankAccounts.find(b => b.isPrimary) || bankAccounts[0] || profileData.bankDetails;
                    return (activeBank?.accountNumber || profileData.bankDetails?.accountNumber) ? {
                        accountHolderName: activeBank?.accountHolderName || profileData.bankDetails?.accountHolderName || "",
                        accountNumber: activeBank?.accountNumber || profileData.bankDetails?.accountNumber || "",
                        ifscCode: (activeBank?.ifscCode || profileData.bankDetails?.ifscCode || "").toUpperCase(),
                        bankName: activeBank?.bankName || profileData.bankDetails?.bankName || "",
                        branchName: activeBank?.branchName || profileData.bankDetails?.branchName || ""
                    } : undefined;
                })(),
                additionalAccounts: bankAccounts
                    .filter(b => !b.isPrimary && b.accountNumber)
                    .map(b => ({
                        id: b.id,
                        accountHolderName: b.accountHolderName || "",
                        accountNumber: b.accountNumber,
                        ifscCode: (b.ifscCode || "").toUpperCase(),
                        bankName: b.bankName || "",
                        branchName: b.branchName || ""
                    })),
                address: addressToSave, // Send as object, not stringified
                workingDays: normalizeWorkingDays(profileData.workingDays),
                workingHours: normalizeWorkingHours(profileData.workingHours),
                aboutExpert: profileData.aboutExpert || "",
            };

            if (updateData.bankDetails && updateData.bankDetails.accountNumber) {
                const cleanAcc = String(updateData.bankDetails.accountNumber).replace(/[\s-]/g, '').trim();
                if (!/^\d{9,18}$/.test(cleanAcc)) {
                    toast.showError("Bank Account Number must be between 9 and 18 digits (numbers only)");
                    return;
                }
                if (/^0+$/.test(cleanAcc)) {
                    toast.showError("Bank Account Number cannot be all zeros");
                    return;
                }
                const cleanIfsc = String(updateData.bankDetails.ifscCode || '').replace(/[\s-]/g, '').trim().toUpperCase();
                if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
                    toast.showError("Invalid IFSC format. Must be 4 letters, 0, followed by 6 letters/digits (e.g. SBIN0001234)");
                    return;
                }
                updateData.bankDetails.accountNumber = cleanAcc;
                updateData.bankDetails.ifscCode = cleanIfsc;
            }

            const response = await updateVendorProfile(updateData);

            if (response.success) {
                // Upload profile picture if changed
                if (
                    profileData.profilePicture &&
                    typeof profileData.profilePicture === "object"
                ) {
                    try {
                        await uploadProfilePicture(profileData.profilePicture);
                    } catch (err) {
                    }
                }

                toast.showSuccess("Profile updated successfully!");
                setIsEditing(false);
                await loadProfile();
            } else {
                const errMsg = response.message || response.errors?.[0]?.msg || "Failed to update profile";
                setError(errMsg);
                toast.showError(errMsg);
            }
        } catch (err) {
            const errMsg = err.response?.data?.message || err.response?.data?.errors?.[0]?.msg || "Failed to update profile. Please try again.";
            setError(errMsg);
            toast.showError(errMsg);
        } finally {
            setSaving(false);
        }
    };

    const handleImageUpload = async (e) => {
        const file = e.target.files[0];
        if (!file) return;

        try {
            setSaving(true);
            setError("");
            const response = await uploadProfilePicture(file);
            if (response.success) {
                setProfileData({
                    ...profileData,
                    profilePicture:
                        response.data.profilePicture?.url ||
                        response.data.profilePicture,
                });
                toast.showSuccess("Profile picture updated successfully!");
            } else {
                setError(
                    response.message || "Failed to upload profile picture"
                );
            }
        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Failed to upload profile picture"
            );
        } finally {
            setSaving(false);
        }
    };

    // Service Management Functions
    const handleServiceImageChange = (e) => {
        const files = Array.from(e.target.files);
        if (files.length === 0) return;

        const newPreviews = [];
        files.forEach((file) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                newPreviews.push({ file, preview: reader.result });
                if (newPreviews.length === files.length) {
                    setServiceImagePreviews([
                        ...serviceImagePreviews,
                        ...newPreviews,
                    ]);
                }
            };
            reader.readAsDataURL(file);
        });
    };

    const handleRemoveServiceImage = (index) => {
        const newPreviews = serviceImagePreviews.filter((_, i) => i !== index);
        setServiceImagePreviews(newPreviews);
    };

    const handleAddService = async () => {
        try {
            setError("");

            if (
                !serviceFormData.name ||
                !serviceFormData.machineType ||
                !serviceFormData.price
            ) {
                setError("Please fill in all required service fields");
                return;
            }

            const formData = new FormData();
            formData.append("name", "Groundwater Survey"); // Force fixed name
            formData.append("description", serviceFormData.description || "");
            formData.append("machineType", serviceFormData.machineType);
            formData.append(
                "skills",
                JSON.stringify(
                    serviceFormData.skills
                        ? serviceFormData.skills.split(",").map((s) => s.trim())
                        : []
                )
            );
            formData.append("price", serviceFormData.price);
            formData.append("duration", serviceFormData.duration || "60"); // Default to 60 if empty
            formData.append("category", serviceFormData.category || "");

            // Add images
            serviceImagePreviews.forEach((item) => {
                formData.append("images", item.file);
            });

            const response = await addService(formData);

            if (response.success) {
                toast.showSuccess("Service added successfully!");
                setIsAddingService(false);
                setServiceFormData({
                    name: "Groundwater Survey",
                    description: "",
                    machineType: "",
                    skills: "",
                    price: "",
                    duration: "60",
                    category: "",
                });
                setServiceImagePreviews([]);
                setSelectedMachines([]);
                setCustomMachine("");
                // Reload services
                const servicesResponse = await getMyServices();
                if (servicesResponse.success) {
                    setServices(servicesResponse.data.services || []);
                }
            } else {
                setError(response.message || "Failed to add service");
            }
        } catch (err) {
            setError("Failed to add service. Please try again.");
        }
    };

    const handleEditService = (service) => {
        setEditingServiceId(service._id);

        // Parse existing machine types
        if (service.machineType) {
            const types = service.machineType.split(',').map(t => t.trim()).filter(Boolean);
            setSelectedMachines(types);
        } else {
            setSelectedMachines([]);
        }
        setCustomMachine("");

        setServiceFormData({
            name: "Groundwater Survey", // Force fixed name on edit
            description: service.description || "",
            machineType: service.machineType || "",
            skills: Array.isArray(service.skills)
                ? service.skills.join(", ")
                : "",
            price: service.price?.toString() || "",
            duration: service.duration?.toString() || "60", // Default to 60 if missing
            category: service.category || "",
        });
        setServiceImagePreviews(
            service.images?.map((img) => ({ preview: img.url, file: null })) ||
            []
        );
        setIsAddingService(true);
    };

    const handleUpdateService = async () => {
        try {
            setError("");

            if (
                !serviceFormData.name ||
                !serviceFormData.machineType ||
                !serviceFormData.price
            ) {
                setError("Please fill in all required service fields");
                return;
            }

            const updateData = {
                name: "Groundwater Survey", // Force fixed name
                description: serviceFormData.description || "",
                machineType: serviceFormData.machineType,
                skills: JSON.stringify(
                    serviceFormData.skills
                        ? serviceFormData.skills.split(",").map((s) => s.trim())
                        : []
                ),
                price: parseFloat(serviceFormData.price),
                duration: parseInt(serviceFormData.duration || "60"), // Default to 60
                category: serviceFormData.category || "",
            };

            const response = await updateService(editingServiceId, updateData);

            if (response.success) {
                // Upload new images if any
                const newImages = serviceImagePreviews.filter(
                    (item) => item.file
                );
                if (newImages.length > 0) {
                    const imageFiles = newImages.map((item) => item.file);
                    await uploadServiceImages(editingServiceId, imageFiles);
                }

                toast.showSuccess("Service updated successfully!");
                setIsAddingService(false);
                setEditingServiceId(null);
                setServiceFormData({
                    name: "Groundwater Survey",
                    description: "",
                    machineType: "",
                    skills: "",
                    price: "",
                    duration: "60",
                    category: "",
                });
                setServiceImagePreviews([]);
                setSelectedMachines([]);
                setCustomMachine("");
                // Reload services
                const servicesResponse = await getMyServices();
                if (servicesResponse.success) {
                    setServices(servicesResponse.data.services || []);
                }
            } else {
                setError(response.message || "Failed to update service");
            }
        } catch (err) {
            setError("Failed to update service. Please try again.");
        }
    };

    const handleDeleteService = (serviceId) => {
        setServiceToDelete(serviceId);
        setShowDeleteConfirm(true);
    };

    const handleDeleteConfirm = async () => {
        if (!serviceToDelete) return;

        try {
            setIsDeleting(true);
            const response = await deleteService(serviceToDelete);
            if (response.success) {
                toast.showSuccess("Service deleted successfully!");
                setShowDeleteConfirm(false);
                setServiceToDelete(null);
                // Reload services
                const servicesResponse = await getMyServices();
                if (servicesResponse.success) {
                    setServices(servicesResponse.data.services || []);
                }
                // Close preview modal if it was open
                if (previewingService && previewingService._id === serviceToDelete) {
                    setPreviewingService(null);
                }
            } else {
                setError(response.message || "Failed to delete service");
            }
        } catch (err) {
            setError("Failed to delete service. Please try again.");
        } finally {
            setIsDeleting(false);
        }
    };

    const cancelServiceForm = () => {
        setIsAddingService(false);
        setEditingServiceId(null);
        setServiceFormData({
            name: "Groundwater Survey",
            description: "",
            machineType: "",
            skills: "",
            price: "",
            duration: "",
            category: "",
        });
        setServiceImagePreviews([]);
        setSelectedMachines([]);
        setCustomMachine("");
    };

    if (loading) {
        return (
            <div className="flex h-screen items-center justify-center bg-[#F6F7F9]">
                <LoadingSpinner message="Loading your professional profile..." />
            </div>
        );
    }

    return (
        <PageContainer>
            {/* Profile Header - Premium Compact Professional Look */}
            <section
                className="relative my-3 overflow-hidden rounded-2xl p-4 sm:p-5 text-white shadow-lg border border-white/10"
                style={{
                    background: "linear-gradient(135deg, #0A84FF 0%, #00C2A8 100%)",
                }}
            >
                {/* Decorative Elements */}
                <div className="absolute -top-8 -right-8 z-0 h-32 w-32 rounded-full bg-white/10 blur-2xl pointer-events-none"></div>
                <div className="absolute -bottom-8 -left-8 z-0 h-32 w-32 rounded-full bg-white/10 blur-2xl pointer-events-none"></div>

                <div className="relative z-10 space-y-3.5">
                    {/* Top Header Row: Verified Badge & Action Button */}
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            {vendor?.isApproved && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-white/20 backdrop-blur-md border border-white/30 text-white shadow-xs">
                                    <IoCheckmarkCircle className="text-white text-xs" /> Verified Expert
                                </span>
                            )}
                        </div>

                        {!isEditing && (
                            <button
                                onClick={handleEdit}
                                className="inline-flex items-center gap-1 px-3 py-1 bg-white text-[#0A84FF] hover:bg-white/95 rounded-lg text-[11px] font-extrabold shadow-sm transition-all active:scale-95 cursor-pointer"
                            >
                                <IoPencilOutline className="text-xs" />
                                <span>Edit Profile</span>
                            </button>
                        )}
                    </div>

                    {/* Core Profile Row: Image + Main Details */}
                    <div className="flex items-center gap-3.5 sm:gap-4 text-left">
                        {/* Profile Avatar */}
                        <div className="relative group shrink-0">
                            <label htmlFor="profileImage" className="cursor-pointer block relative">
                                <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-xl border-2 border-white/40 shadow-lg overflow-hidden bg-white/10 backdrop-blur-md flex items-center justify-center transition-transform hover:scale-[1.02]">
                                    {profileData.profilePicture ? (
                                        <img
                                            src={profileData.profilePicture}
                                            alt="Profile"
                                            className="w-full h-full object-cover"
                                        />
                                    ) : (
                                        <div className="w-full h-full bg-gradient-to-br from-blue-400 to-teal-400 flex items-center justify-center">
                                            <span className="text-2xl sm:text-3xl text-white">👤</span>
                                        </div>
                                    )}
                                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                        <IoCameraOutline className="text-white text-lg" />
                                    </div>
                                </div>
                                {/* Active Status Dot */}
                                <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-emerald-400 border-2 border-white shadow-sm" title="Active & Available" />
                            </label>
                            <input
                                type="file"
                                id="profileImage"
                                accept="image/*"
                                onChange={handleImageUpload}
                                className="hidden"
                                disabled={saving}
                            />
                        </div>

                        {/* Name, ID & Badges */}
                        <div className="flex-1 min-w-0 space-y-1 sm:space-y-1.5 text-left">
                            <div>
                                {isEditing ? (
                                    <input
                                        type="text"
                                        value={profileData.name}
                                        onChange={(e) => setProfileData({ ...profileData, name: e.target.value })}
                                        className="bg-white/20 border border-white/50 rounded-lg px-2.5 py-1 text-base sm:text-lg font-bold text-white focus:outline-none focus:bg-white/30 max-w-full"
                                    />
                                ) : (
                                    <h1 className="text-base sm:text-xl font-extrabold text-white tracking-tight leading-snug truncate">
                                        {profileData.name || "Professional"}
                                    </h1>
                                )}
                            </div>

                            {/* Single Sleek Metadata Row */}
                            <div className="flex flex-wrap items-center justify-start gap-1.5 text-[10px] sm:text-[11px] font-medium text-white/90">
                                {(() => {
                                    const expertIdStr = vendor?.expertId || (vendor?._id ? `EXP-${vendor._id.toString().slice(-6).toUpperCase()}` : null);
                                    return expertIdStr ? (
                                        <span className="px-2 py-0.5 rounded-md bg-white/15 border border-white/20 font-bold">
                                            Expert ID: {expertIdStr}
                                        </span>
                                    ) : null;
                                })()}

                                <span className="px-2 py-0.5 rounded-md bg-white/15 border border-white/20 flex items-center gap-1">
                                    <IoBriefcaseOutline className="text-xs" />
                                    <span>{profileData.designation || "Hydrogeologist"}</span>
                                </span>

                                <span className="px-2 py-0.5 rounded-md bg-white/15 border border-white/20 flex items-center gap-1">
                                    <IoLocationOutline className="text-xs" />
                                    <span>{fullAddress ? fullAddress.split(',').pop() : 'India'}</span>
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Integrated Clean Stats Bar Footer */}
                    <div className="pt-1">
                        <div className="grid grid-cols-4 gap-1.5 bg-white/15 backdrop-blur-md rounded-xl p-2 border border-white/20 text-center divide-x divide-white/15">
                            <div className="px-1">
                                <p className="text-sm sm:text-base font-black text-white">{stats.averageRating.toFixed(1)}</p>
                                <p className="text-[9px] uppercase font-bold tracking-wider text-white/80">Rating</p>
                            </div>
                            <div className="px-1">
                                <p className="text-sm sm:text-base font-black text-white">{stats.completedBookings}</p>
                                <p className="text-[9px] uppercase font-bold tracking-wider text-white/80">Surveys</p>
                            </div>
                            <div className="px-1">
                                <p className="text-sm sm:text-base font-black text-white">{profileData.experience || 0}+</p>
                                <p className="text-[9px] uppercase font-bold tracking-wider text-white/80">Experience</p>
                            </div>
                            <div className="px-1">
                                <p className="text-sm sm:text-base font-black text-white">{new Date(vendor?.createdAt || Date.now()).getFullYear()}</p>
                                <p className="text-[9px] uppercase font-bold tracking-wider text-white/80">Joined</p>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Performance Stats Bar */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-6">
                <StatItem
                    icon={IoStar}
                    label="Customer Rating"
                    value={stats.averageRating ? stats.averageRating.toFixed(1) : "0.0"}
                    subValue={stats.totalRatings > 0 ? `${stats.totalRatings} Reviews` : "0 Reviews"}
                    color="text-yellow-500"
                    bgColor="bg-yellow-50"
                />
                <StatItem
                    icon={IoCalendarOutline}
                    label="Total Bookings"
                    value={stats.completedBookings || 0}
                    subValue="Completed"
                    color="text-blue-500"
                    bgColor="bg-blue-50"
                />
                <StatItem
                    icon={IoWalletOutline}
                    label="Total Earnings"
                    value={`₹${(stats.totalEarnings || 0).toLocaleString()}`}
                    subValue="Life-time"
                    color="text-green-500"
                    bgColor="bg-green-50"
                />
                <StatItem
                    icon={IoCheckmarkOutline}
                    label="Success Rate"
                    value={`${vendor?.rating?.successRatio || 0}%`}
                    subValue="Overall"
                    color="text-teal-500"
                    bgColor="bg-teal-50"
                />
            </div>

            {/* Main Profile Grid (Visible in both View and Edit modes) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mt-8">
                {/* Left Column: Account & Profile Info */}
                <div className="lg:col-span-2 space-y-6">
                    {/* Section: Account Information */}
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-50 bg-gray-50/50 flex items-center justify-between">
                            <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                                <IoPersonOutline className="text-blue-500" />
                                Account Details
                            </h3>
                        </div>
                        <div className="p-6 space-y-6">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                <InfoField
                                    label="Full Name"
                                    value={profileData.name}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, name: val })}
                                    icon={IoPersonOutline}
                                />
                                <InfoField
                                    label="Email Address"
                                    value={profileData.email}
                                    isEditing={false} // Email typically not editable directly
                                    icon={IoCallOutline}
                                />
                                <InfoField
                                    label="Phone Number"
                                    value={profileData.phone}
                                    isEditing={isEditing}
                                    maxLength={10}
                                    onChange={(val) => setProfileData({ ...profileData, phone: val.replace(/\D/g, '').slice(0, 10) })}
                                    icon={IoCallOutline}
                                />
                                <InfoField
                                    label="Experience (Years)"
                                    value={profileData.experience}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, experience: val })}
                                    icon={IoConstructOutline}
                                    type="number"
                                />
                                <InfoField
                                    label="Designation"
                                    value={profileData.designation}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, designation: val })}
                                    icon={IoBriefcaseOutline}
                                    type="select"
                                    options={['Hydrogeologist', 'Geophysicist', 'Earth Scientist', 'Surveyor']}
                                />
                                <InfoField
                                    label="Gender"
                                    value={profileData.gender}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, gender: val })}
                                    icon={IoPersonOutline}
                                    type="select"
                                    options={['Male', 'Female', 'Other']}
                                />
                                <InfoField
                                    label="Blood Group"
                                    value={profileData.bloodGroup}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, bloodGroup: val })}
                                    icon={IoWaterOutline}
                                    type="select"
                                    options={['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']}
                                />
                                <InfoField
                                    label="Date of Birth"
                                    value={profileData.dob}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, dob: val })}
                                    icon={IoCalendarOutline}
                                    type="text"
                                    placeholder="DD/MM/YYYY"
                                />
                                <InfoField
                                    label="PAN Number"
                                    value={profileData.panNo}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, panNo: val.toUpperCase() })}
                                    icon={IoCardOutline}
                                    type="text"
                                />
                                <InfoField
                                    label="Surveys Completed"
                                    value={profileData.surveysCompleted}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, surveysCompleted: val })}
                                    icon={IoConstructOutline}
                                    type="number"
                                />
                                <InfoField
                                    label="GST Registered"
                                    value={profileData.isGstRegistered || "No"}
                                    isEditing={isEditing}
                                    onChange={(val) => setProfileData({ ...profileData, isGstRegistered: val })}
                                    icon={IoDocumentTextOutline}
                                    type="select"
                                    options={['Yes', 'No']}
                                />
                                {profileData.isGstRegistered === "Yes" && (
                                    <InfoField
                                        label="GST Number"
                                        value={profileData.gstNumber}
                                        isEditing={isEditing}
                                        onChange={(val) => setProfileData({ ...profileData, gstNumber: val.toUpperCase() })}
                                        icon={IoDocumentTextOutline}
                                        type="text"
                                        placeholder="e.g. 22AAAAA0000A1Z5"
                                    />
                                )}
                            </div>

                            {/* Languages Spoken */}
                            <div className="pt-4 border-t border-slate-100 space-y-2">
                                <label className="text-[11px] sm:text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                                    <IoLanguageOutline className="text-sm text-blue-500" />
                                    Languages Spoken
                                </label>
                                {isEditing ? (
                                    <div className="space-y-2">
                                        <div className="flex flex-wrap gap-2">
                                            {["English", "Hindi", "Telugu", "Tamil", "Kannada", "Malayalam", "Marathi", "Gujarati", "Bengali", "Punjabi"].map((lang) => {
                                                const isSelected = (profileData.languages || []).includes(lang);
                                                return (
                                                    <button
                                                        key={lang}
                                                        type="button"
                                                        onClick={() => {
                                                            const currentLangs = profileData.languages || [];
                                                            if (isSelected) {
                                                                setProfileData({ ...profileData, languages: currentLangs.filter(l => l !== lang) });
                                                            } else {
                                                                setProfileData({ ...profileData, languages: [...currentLangs, lang] });
                                                            }
                                                        }}
                                                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                                                            isSelected
                                                                ? 'bg-[#0A84FF] text-white border-[#0A84FF] shadow-xs scale-100'
                                                                : 'bg-slate-50 text-slate-600 border-slate-200 hover:border-slate-300'
                                                        }`}
                                                    >
                                                        {isSelected ? `✓ ${lang}` : `+ ${lang}`}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap gap-1.5">
                                        {(profileData.languages?.length ? profileData.languages : ["English", "Hindi"]).map((lang, idx) => (
                                            <span key={idx} className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 font-extrabold text-xs border border-blue-100/80">
                                                {lang}
                                            </span>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Section: Location and Service Area */}
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-50 bg-gray-50/50 flex items-center justify-between">
                            <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                                <IoLocationOutline className="text-blue-500 text-xl" />
                                Service Area &amp; Coverage
                            </h3>
                            {isEditing && (
                                <span className="text-xs font-bold text-[#0A84FF] bg-blue-50 px-2.5 py-1 rounded-full">
                                    Editing Service Area
                                </span>
                            )}
                        </div>
                        <div className="p-6">
                            {isEditing ? (
                                <div className="space-y-4">
                                    {/* Primary Service Location Search */}
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                                            Primary Service Location *
                                        </label>
                                        <div className="relative">
                                            <PlaceAutocompleteInput
                                                onPlaceSelect={handleAddressSelect}
                                                placeholder="Enter colony, street, area or landmark..."
                                                value={fullAddress}
                                                onChange={(e) => setFullAddress(e.target.value)}
                                                disabled={saving || gettingLocation}
                                                className="w-full rounded-xl border-gray-200 bg-gray-50 p-4 pl-12 focus:border-blue-500 focus:ring-blue-500 text-sm font-medium"
                                                countryRestriction="in"
                                            />
                                            <IoLocationOutline className="absolute top-1/2 left-4 -translate-y-1/2 text-gray-400 text-xl" />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={getCurrentLocation}
                                            disabled={saving || gettingLocation}
                                            className="mt-2 w-full md:w-auto flex items-center justify-center gap-2 bg-blue-50 text-blue-600 px-5 py-2.5 rounded-xl text-xs font-extrabold hover:bg-blue-100 transition-colors cursor-pointer"
                                        >
                                            <IoLocationOutline className="text-base" />
                                            {gettingLocation ? "Detecting location..." : "GPS Pin (Use My Current Location)"}
                                        </button>
                                    </div>

                                    {(activeCities.length > 0 || activeZones.length > 0) && (() => {
                                        const selectedCity = activeCities.find(c => String(c._id) === String(profileData.cityId));
                                        const zonesForCity = profileData.cityId
                                            ? activeZones.filter(z => String(z.cityId?._id || z.cityId) === String(profileData.cityId))
                                            : activeZones;
                                        const showZonePickers = !profileData.cityId || (zonesForCity.length > 1 && profileData.coverAllCityZones === false);

                                        return (
                                            <div className="space-y-3">
                                                {activeCities.length > 0 && (
                                                    <div>
                                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                                            Operating City
                                                        </label>
                                                        <CustomDropdown
                                                            label=""
                                                            name="cityId"
                                                            options={[
                                                                { value: "", label: "Select Operating City" },
                                                                ...activeCities.map(c => ({
                                                                    value: c._id,
                                                                    label: `${c.name}${c.stateName ? ` (${c.stateName})` : ""}`
                                                                }))
                                                            ]}
                                                            value={profileData.cityId}
                                                            onChange={(e) => {
                                                                const nextCityId = e.target.value;
                                                                const cityObj = activeCities.find(c => String(c._id) === String(nextCityId));
                                                                const cityZones = nextCityId
                                                                    ? activeZones.filter(z => String(z.cityId?._id || z.cityId) === String(nextCityId))
                                                                    : [];
                                                                const autoZoneId = cityZones.length === 1 ? cityZones[0]._id : "";
                                                                setProfileData(prev => ({
                                                                    ...prev,
                                                                    cityId: nextCityId,
                                                                    stateId: cityObj?.stateId || "",
                                                                    state: cityObj?.stateName || prev.state,
                                                                    district: cityObj?.name || prev.district,
                                                                    coverAllCityZones: true,
                                                                    zoneId: autoZoneId || (cityZones.some(z => z._id === prev.zoneId) ? prev.zoneId : ""),
                                                                    additionalZoneIds: []
                                                                }));
                                                            }}
                                                            disabled={saving}
                                                        />
                                                    </div>
                                                )}

                                                {profileData.cityId && zonesForCity.length > 1 && (
                                                    <label className="flex items-start gap-2.5 p-3 rounded-xl bg-blue-50/70 border border-blue-100 cursor-pointer">
                                                        <input
                                                            type="checkbox"
                                                            checked={profileData.coverAllCityZones !== false}
                                                            onChange={(e) => setProfileData(prev => ({
                                                                ...prev,
                                                                coverAllCityZones: e.target.checked
                                                            }))}
                                                            disabled={saving}
                                                            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                                        />
                                                        <div className="text-xs">
                                                            <p className="font-bold text-slate-800">
                                                                Serve all active zones in {selectedCity?.name || "this city"} (Recommended)
                                                            </p>
                                                            <p className="text-[11px] text-slate-500">
                                                                Receive bookings from every zone in {selectedCity?.name || "your city"}. Uncheck to limit to specific zones.
                                                            </p>
                                                        </div>
                                                    </label>
                                                )}

                                                {showZonePickers && zonesForCity.length > 0 && (
                                                    <>
                                                        <div>
                                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                                                Primary Service Zone
                                                            </label>
                                                            <CustomDropdown
                                                                label=""
                                                                name="zoneId"
                                                                options={[
                                                                    { value: "", label: "Select Service Zone" },
                                                                    ...zonesForCity.map(z => ({
                                                                        value: z._id,
                                                                        label: `${z.displayName || z.name}${z.state ? ` (${z.state})` : ""}`
                                                                    }))
                                                                ]}
                                                                value={profileData.zoneId}
                                                                onChange={(e) => {
                                                                    const nextPrimary = e.target.value;
                                                                    setProfileData(prev => ({
                                                                        ...prev,
                                                                        zoneId: nextPrimary,
                                                                        additionalZoneIds: (prev.additionalZoneIds || []).filter(id => id !== nextPrimary)
                                                                    }));
                                                                }}
                                                                disabled={saving}
                                                            />
                                                        </div>

                                                        {zonesForCity.some(z => z._id !== profileData.zoneId) && (
                                                            <div>
                                                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                                                    Additional Service Zones (Neighboring Areas You Travel To)
                                                                </label>
                                                                <div className="flex flex-wrap gap-2">
                                                                    {zonesForCity
                                                                        .filter(z => z._id !== profileData.zoneId)
                                                                        .map(z => {
                                                                            const selected = (profileData.additionalZoneIds || []).includes(z._id);
                                                                            return (
                                                                                <button
                                                                                    key={z._id}
                                                                                    type="button"
                                                                                    disabled={saving}
                                                                                    onClick={() => {
                                                                                        setProfileData(prev => {
                                                                                            const curr = prev.additionalZoneIds || [];
                                                                                            const next = curr.includes(z._id)
                                                                                                ? curr.filter(id => id !== z._id)
                                                                                                : [...curr, z._id];
                                                                                            return { ...prev, additionalZoneIds: next };
                                                                                        });
                                                                                    }}
                                                                                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                                                                                        selected
                                                                                            ? "bg-blue-600 text-white border-blue-600"
                                                                                            : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
                                                                                    }`}
                                                                                >
                                                                                    {selected ? "✓ " : "+ "}
                                                                                    {z.displayName || z.name}
                                                                                    {z.city ? ` · ${z.city}` : ""}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        );
                                    })()}

                                    {/* State & District Grid */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                        <div>
                                            <CustomDropdown
                                                label="State *"
                                                name="state"
                                                options={[
                                                    { value: "", label: "Select State / UT" },
                                                    ...getStatesList().map(st => ({ value: st, label: st }))
                                                ]}
                                                value={profileData.state}
                                                onChange={(e) => {
                                                    const newState = e.target.value;
                                                    setProfileData(prev => ({
                                                        ...prev,
                                                        state: newState,
                                                        district: getDistrictsList(newState).includes(prev.district) ? prev.district : ""
                                                    }));
                                                }}
                                                disabled={saving}
                                            />
                                        </div>
                                        <div>
                                            <CustomDropdown
                                                label="District *"
                                                name="district"
                                                options={[
                                                    { value: "", label: profileData.state ? `Select District in ${profileData.state}` : "Select District" },
                                                    ...getDistrictsList(profileData.state).map(d => ({ value: d, label: d }))
                                                ]}
                                                value={profileData.district}
                                                onChange={(e) => setProfileData(prev => ({ ...prev, district: e.target.value }))}
                                                disabled={saving}
                                            />
                                        </div>
                                    </div>

                                    {/* Service Radius */}
                                    <div>
                                        <CustomDropdown
                                            label="Service Radius *"
                                            name="serviceRadius"
                                            options={[
                                                { value: "", label: "Select Service Radius" },
                                                { value: "10 km", label: "10 km" },
                                                { value: "20 km", label: "20 km" },
                                                { value: "30 km", label: "30 km" },
                                                { value: "50 km", label: "50 km" },
                                                { value: "100 km", label: "100 km" },
                                                { value: "200 km", label: "200 km" },
                                                { value: "Entire District", label: "Entire District" },
                                                { value: "Entire State", label: "Entire State" },
                                                { value: "Multiple states", label: "Multiple states" }
                                            ]}
                                            value={profileData.serviceRadius}
                                            onChange={(e) => setProfileData(prev => ({ ...prev, serviceRadius: e.target.value }))}
                                            disabled={saving}
                                        />
                                    </div>

                                    {/* Multiple States Multi-select (Shown when "Multiple states" is selected) */}
                                    {profileData.serviceRadius === "Multiple states" && (
                                        <div>
                                            <MultipleStatesDropdown
                                                label="Multiple states drop down menu *"
                                                value={profileData.multipleStates}
                                                onChange={(selected) => setProfileData(prev => ({ ...prev, multipleStates: selected }))}
                                                disabled={saving}
                                            />
                                        </div>
                                    )}

                                    {/* Willing to Travel Toggle */}
                                    <div>
                                        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                                            Willing to Travel? *
                                        </label>
                                        <div className="grid grid-cols-2 gap-3 max-w-xs">
                                            {['Yes', 'No'].map((opt) => (
                                                <button
                                                    key={opt}
                                                    type="button"
                                                    onClick={() => setProfileData(prev => ({ ...prev, willingToTravel: opt }))}
                                                    disabled={saving}
                                                    className={`py-2.5 px-4 rounded-xl font-bold text-xs flex items-center justify-center gap-2 border transition-all cursor-pointer ${
                                                        profileData.willingToTravel === opt
                                                            ? 'bg-[#0A84FF] text-white border-[#0A84FF] shadow-xs'
                                                            : 'bg-gray-50 text-slate-700 border-gray-200 hover:border-gray-300'
                                                    }`}
                                                >
                                                    {profileData.willingToTravel === opt && <IoCheckmarkOutline className="text-sm" />}
                                                    {opt}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    {/* Mode of travel & Travel charges */}
                                    {profileData.willingToTravel === "Yes" && (
                                        <div className="space-y-4 pt-3 border-t border-gray-100">
                                            <div>
                                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                                                    Mode of travel *
                                                </label>
                                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                                                    {[
                                                        { mode: 'Bus', icon: '🚌' },
                                                        { mode: 'Car', icon: '🚗' },
                                                        { mode: 'Bike', icon: '🏍️' },
                                                        { mode: 'Train', icon: '🚆' }
                                                    ].map(({ mode, icon }) => {
                                                        const isChecked = profileData.modeOfTravel?.includes(mode);
                                                        return (
                                                            <button
                                                                key={mode}
                                                                type="button"
                                                                onClick={() => {
                                                                    setProfileData(prev => ({
                                                                        ...prev,
                                                                        modeOfTravel: isChecked
                                                                            ? prev.modeOfTravel.filter(m => m !== mode)
                                                                            : [...(prev.modeOfTravel || []), mode]
                                                                    }));
                                                                }}
                                                                disabled={saving}
                                                                className={`p-3 rounded-xl border text-left transition-all flex items-center justify-between cursor-pointer ${
                                                                    isChecked
                                                                        ? 'bg-blue-50 border-[#0A84FF] text-[#0A84FF]'
                                                                        : 'bg-gray-50 border-gray-200 text-slate-700 hover:border-gray-300'
                                                                }`}
                                                            >
                                                                <div className="flex items-center gap-2">
                                                                    <span className="text-base">{icon}</span>
                                                                    <span className="text-xs font-bold">{mode}</span>
                                                                </div>
                                                                <div className={`w-4 h-4 rounded-md border flex items-center justify-center ${
                                                                    isChecked ? 'bg-[#0A84FF] border-[#0A84FF] text-white' : 'border-slate-300 bg-white'
                                                                }`}>
                                                                    {isChecked && <IoCheckmarkOutline className="text-xs stroke-[3]" />}
                                                                </div>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="space-y-3">
                                    <div className="flex items-start gap-3.5 p-4 bg-gray-50 rounded-2xl border border-gray-100">
                                        <div className="h-10 w-10 rounded-xl bg-blue-100 flex items-center justify-center shrink-0 text-blue-600">
                                            <IoHomeOutline className="text-lg" />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mb-0.5">Primary Operations Base</p>
                                            <p className="text-sm font-bold text-gray-800 break-words">{fullAddress || "Address details not provided"}</p>
                                            {(profileData.district || profileData.state) && (
                                                <p className="text-xs font-semibold text-[#0A84FF] mt-0.5">
                                                    {[profileData.district, profileData.state].filter(Boolean).join(', ')}
                                                </p>
                                            )}
                                        </div>
                                    </div>

                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                        <div className="p-3.5 bg-gray-50 rounded-2xl border border-gray-100">
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Service Radius</p>
                                            <p className="text-sm font-extrabold text-slate-800">
                                                {areaNotSet ? "Not set yet" : profileData.serviceRadius || "50 km"}
                                            </p>
                                        </div>
                                        <div className="p-3.5 bg-gray-50 rounded-2xl border border-gray-100">
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">Willing to Travel</p>
                                            <p className="text-sm font-extrabold text-slate-800">
                                                {areaNotSet
                                                    ? 'Not set yet'
                                                    : profileData.willingToTravel === 'Yes'
                                                    ? `Yes (${profileData.modeOfTravel?.length > 0 ? profileData.modeOfTravel.join(', ') : 'All Modes'})`
                                                    : 'No'}
                                            </p>
                                        </div>
                                    </div>

                                    {profileData.serviceRadius === "Multiple states" && profileData.multipleStates?.length > 0 && (
                                        <div className="p-3.5 bg-blue-50/60 rounded-2xl border border-blue-100/80">
                                            <p className="text-[10px] font-bold text-blue-600 uppercase tracking-wider mb-1.5">Covered States</p>
                                            <div className="flex flex-wrap gap-1.5">
                                                {profileData.multipleStates.map((st) => (
                                                    <span key={st} className="px-2.5 py-0.5 bg-white border border-blue-200 text-blue-700 text-xs font-bold rounded-lg shadow-2xs">
                                                        {st}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Section: Professional Details */}
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-50 bg-gray-50/50 flex items-center justify-between">
                            <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                                <IoBriefcaseOutline className="text-purple-600 text-xl" />
                                Professional Details &amp; Qualifications
                            </h3>
                            {isEditing && (
                                <span className="text-xs font-bold text-purple-700 bg-purple-50 px-2.5 py-1 rounded-full border border-purple-100">
                                    Edit Professional Info
                                </span>
                            )}
                        </div>
                        <div className="p-6 space-y-6">
                            {/* Academic Qualifications */}
                            <div className="space-y-4">
                                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                    <IoSchoolOutline className="text-purple-600 text-base" /> Academic Background &amp; Education
                                </h4>
                                {isEditing ? (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-purple-50/30 rounded-2xl border border-purple-100/70">
                                        <InfoField
                                            label="Highest Qualification / Degree *"
                                            value={profileData.education}
                                            isEditing={true}
                                            onChange={(val) => setProfileData({ ...profileData, education: val })}
                                            icon={IoSchoolOutline}
                                            placeholder="e.g. MSc in Geophysics"
                                        />
                                        <InfoField
                                            label="Specialization *"
                                            value={profileData.specialization}
                                            isEditing={true}
                                            onChange={(val) => setProfileData({ ...profileData, specialization: val })}
                                            icon={IoSchoolOutline}
                                            type="select"
                                            options={['Geology', 'Geophysics', 'Earth Science', 'Diploma', 'Hydrogeology']}
                                        />
                                        <InfoField
                                            label="College / University / Institution *"
                                            value={profileData.institution}
                                            isEditing={true}
                                            onChange={(val) => setProfileData({ ...profileData, institution: val })}
                                            icon={IoSchoolOutline}
                                            placeholder="Enter college, university or institution name"
                                        />
                                        <InfoField
                                            label="Graduation Year (Optional)"
                                            value={profileData.graduationYear}
                                            isEditing={true}
                                            onChange={(val) => setProfileData({ ...profileData, graduationYear: val })}
                                            icon={IoCalendarOutline}
                                            type="number"
                                            placeholder="e.g. 2018"
                                        />
                                    </div>
                                ) : (
                                    <div className="p-4 bg-purple-50/30 rounded-2xl border border-purple-100/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                                        <div className="flex items-center gap-3.5">
                                            <div className="w-11 h-11 rounded-2xl bg-purple-100 text-purple-600 flex items-center justify-center text-xl font-bold shrink-0 shadow-2xs">
                                                <IoSchoolOutline />
                                            </div>
                                            <div>
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <p className="text-base font-extrabold text-slate-800">
                                                        {profileData.education || vendor?.educationalQualifications?.[0]?.degree || "Hydrogeology & Geosciences"}
                                                    </p>
                                                    {(profileData.specialization || vendor?.educationalQualifications?.[0]?.specialization) && (
                                                        <span className="text-[11px] font-bold text-purple-700 bg-purple-100/70 px-2 py-0.5 rounded-lg">
                                                            {profileData.specialization || vendor?.educationalQualifications?.[0]?.specialization}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-slate-500 font-medium mt-0.5">
                                                    {profileData.institution || vendor?.educationalQualifications?.[0]?.institution || "Verified Educational Record on File"}
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            {(profileData.graduationYear || vendor?.educationalQualifications?.[0]?.year) && (
                                                <span className="text-xs font-bold text-slate-700 bg-white border border-purple-200/80 px-2.5 py-1 rounded-xl shadow-2xs">
                                                    Class of {profileData.graduationYear || vendor?.educationalQualifications?.[0]?.year}
                                                </span>
                                            )}
                                            <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-xl flex items-center gap-1">
                                                <IoShieldCheckmarkOutline className="text-sm" /> Verified
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Experience & Track Record */}
                            <div className="space-y-4">
                                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                    <IoConstructOutline className="text-blue-600 text-base" /> Professional Experience &amp; Field Track Record
                                </h4>
                                {isEditing ? (
                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-200/80">
                                        <InfoField
                                            label="Years of Experience *"
                                            value={profileData.experience}
                                            isEditing={true}
                                            onChange={(val) => setProfileData({ ...profileData, experience: val })}
                                            icon={IoConstructOutline}
                                            type="number"
                                            placeholder="e.g. 5"
                                        />
                                        <InfoField
                                            label="Surveys Completed *"
                                            value={profileData.surveysCompleted}
                                            isEditing={true}
                                            onChange={(val) => setProfileData({ ...profileData, surveysCompleted: val })}
                                            icon={IoCheckmarkCircle}
                                            type="number"
                                            placeholder="e.g. 150"
                                        />
                                        <InfoField
                                            label="Primary Area of Expertise *"
                                            value={profileData.experienceDetails}
                                            isEditing={true}
                                            onChange={(val) => setProfileData({ ...profileData, experienceDetails: val })}
                                            icon={IoBriefcaseOutline}
                                            type="select"
                                            options={[
                                                'Agricultural Surveys',
                                                'Industrial Surveys',
                                                'Residential Surveys',
                                                'Commercial Surveys',
                                                'Comprehensive Groundwater Surveys'
                                            ]}
                                        />
                                        <InfoField
                                            label="Survey Base Fee (₹) *"
                                            value={profileData.servicePrice}
                                            isEditing={true}
                                            onChange={(val) => setProfileData({ ...profileData, servicePrice: val })}
                                            icon={IoWalletOutline}
                                            type="number"
                                            placeholder="e.g. 4500"
                                        />
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                        <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Experience</p>
                                            <p className="text-base font-extrabold text-slate-800">
                                                {profileData.experience || 0} Years
                                            </p>
                                        </div>
                                        <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Surveys Done</p>
                                            <p className="text-base font-extrabold text-blue-600">
                                                {profileData.surveysCompleted || "50+"} Surveys
                                            </p>
                                        </div>
                                        <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Expertise</p>
                                            <p className="text-xs font-extrabold text-slate-800 truncate" title={profileData.experienceDetails || "Groundwater Surveys"}>
                                                {profileData.experienceDetails || "Groundwater Surveys"}
                                            </p>
                                        </div>
                                        <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-100">
                                            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Base Survey Fee</p>
                                            <p className="text-base font-extrabold text-emerald-600">
                                                {profileData.servicePrice ? `₹${profileData.servicePrice}` : "₹4,500"}
                                            </p>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Survey Equipment Used */}
                            <div className="space-y-4">
                                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-2">
                                    <IoHardwareChipOutline className="text-blue-600 text-base" /> Survey Equipment &amp; Instruments
                                </h4>
                                {isEditing ? (
                                    <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200/80 space-y-3">
                                        <p className="text-xs text-slate-600 font-medium">
                                            Type your equipment name and tap Add:
                                        </p>
                                        <div className="flex flex-wrap gap-2">
                                            {/* Custom machines added by vendor */}
                                            {profileData.instruments?.map((cust) => (
                                                <span
                                                    key={cust}
                                                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-[#0A84FF] text-white border border-[#0A84FF] flex items-center gap-2 shadow-sm"
                                                >
                                                    <IoConstructOutline className="text-white" />
                                                    <span>{cust}</span>
                                                    <IoCloseOutline
                                                        className="cursor-pointer hover:text-rose-200 text-base"
                                                        onClick={() => {
                                                            const updated = (profileData.instruments || []).filter(m => m !== cust);
                                                            setProfileData({ ...profileData, instruments: updated });
                                                        }}
                                                    />
                                                </span>
                                            ))}
                                        </div>

                                        {/* Add Custom Machine */}
                                        <div className="flex gap-2 pt-2">
                                            <input
                                                type="text"
                                                value={profileCustomMachine}
                                                onChange={(e) => setProfileCustomMachine(e.target.value)}
                                                placeholder="Equipment/machine name..."
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        if (profileCustomMachine.trim()) {
                                                            const trimmed = profileCustomMachine.trim();
                                                            if (!profileData.instruments?.includes(trimmed)) {
                                                                setProfileData({
                                                                    ...profileData,
                                                                    instruments: [...(profileData.instruments || []), trimmed]
                                                                });
                                                            }
                                                            setProfileCustomMachine("");
                                                        }
                                                    }
                                                }}
                                                className="flex-1 rounded-xl border border-slate-200 bg-white p-2.5 text-xs sm:text-sm font-medium text-slate-800 focus:border-[#0A84FF] outline-none"
                                            />
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (profileCustomMachine.trim()) {
                                                        const trimmed = profileCustomMachine.trim();
                                                        if (!profileData.instruments?.includes(trimmed)) {
                                                            setProfileData({
                                                                ...profileData,
                                                                instruments: [...(profileData.instruments || []), trimmed]
                                                            });
                                                        }
                                                        setProfileCustomMachine("");
                                                    }
                                                }}
                                                className="bg-[#0A84FF] hover:bg-blue-600 text-white px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                                            >
                                                + Add
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap gap-2">
                                        {profileData.instruments && profileData.instruments.length > 0 ? (
                                            profileData.instruments.map((inst, index) => (
                                                <span key={index} className="px-3.5 py-2 bg-blue-50/80 text-blue-700 text-xs font-bold rounded-xl border border-blue-200/80 flex items-center gap-2 shadow-2xs">
                                                    <IoConstructOutline className="text-blue-500 text-sm" />
                                                    <span>{typeof inst === 'object' ? (inst.name || inst.category) : inst}</span>
                                                </span>
                                            ))
                                        ) : (
                                            <div className="p-3.5 bg-slate-50/70 rounded-xl border border-slate-200/70 flex items-center justify-between w-full">
                                                <div className="flex items-center gap-2.5">
                                                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center text-sm font-bold shrink-0">
                                                        <IoHardwareChipOutline />
                                                    </div>
                                                    <div>
                                                        <p className="text-xs font-bold text-slate-800">Groundwater Survey Kit</p>
                                                        <p className="text-[11px] text-slate-500">Resistivity Meter, PQWT &amp; Dowsing Rods</p>
                                                    </div>
                                                </div>
                                                <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-md border border-blue-200/60">
                                                    Standard Field Kit
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* About the Expert */}
                            <div>
                                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-2 flex items-center gap-2">
                                    <IoDocumentTextOutline className="text-slate-600" /> About the Expert &amp; Summary
                                </h4>
                                {isEditing ? (
                                    <textarea
                                        value={profileData.aboutExpert}
                                        onChange={(e) => setProfileData({ ...profileData, aboutExpert: e.target.value })}
                                        className="w-full rounded-2xl border border-slate-200 bg-slate-50 p-4 focus:border-blue-500 focus:bg-white text-sm font-medium text-slate-800 min-h-[100px] outline-none transition-all"
                                        placeholder="Describe your expertise, background, geological certifications, and specializations..."
                                    />
                                ) : (
                                    <p className="text-slate-700 text-sm leading-relaxed bg-slate-50 p-4 rounded-2xl border border-slate-100">
                                        {profileData.aboutExpert || profileData.experienceDetails || vendor?.experienceDetails || "Verified Groundwater Survey Professional with expertise in resistivity imaging and underground water detection."}
                                    </p>
                                )}
                            </div>

                            {/* Availability Section */}
                            <div>
                                <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                                    <IoTimeOutline className="text-[#0A84FF] text-base" /> Availability &amp; Schedule
                                </h4>
                                {isEditing ? (
                                    <div className="space-y-4 bg-slate-50/70 p-4 sm:p-5 rounded-2xl border border-slate-200/80">
                                        {/* Working Days Dropdown */}
                                        <div className="space-y-2">
                                            <CustomDropdown
                                                label="Working Days Schedule"
                                                name="workingDaysPreset"
                                                options={WORKING_DAYS_PRESETS.map(preset => ({
                                                    value: preset.key,
                                                    label: preset.label
                                                }))}
                                                value={detectDaysPreset(profileData.workingDays)}
                                                onChange={(e) => {
                                                    const presetKey = e.target.value;
                                                    if (presetKey !== 'CUSTOM') {
                                                        const newDays = getDaysFromPreset(presetKey);
                                                        setProfileData({ ...profileData, workingDays: newDays });
                                                    }
                                                }}
                                                disabled={saving}
                                            />

                                            {/* Interactive Day Pills */}
                                            <div className="pt-2">
                                                <div className="flex items-center justify-between mb-1.5">
                                                    <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider">
                                                        Select / Customize Days:
                                                    </span>
                                                    <span className="text-[11px] text-gray-400">
                                                        Click any day to toggle
                                                    </span>
                                                </div>
                                                <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
                                                    {ALL_WEEKDAYS.map((day) => {
                                                        const isSelected = profileData.workingDays?.some(
                                                            d => d.toLowerCase() === day.toLowerCase()
                                                        );
                                                        return (
                                                            <button
                                                                key={day}
                                                                type="button"
                                                                onClick={() => {
                                                                    const currentDays = normalizeWorkingDays(profileData.workingDays);
                                                                    const newDays = isSelected
                                                                        ? currentDays.filter(d => d.toLowerCase() !== day.toLowerCase())
                                                                        : [...currentDays, day];
                                                                    setProfileData({ ...profileData, workingDays: newDays });
                                                                }}
                                                                className={`py-2 px-1 rounded-xl text-xs font-bold transition-all text-center flex flex-col items-center justify-center gap-0.5 cursor-pointer select-none ${
                                                                    isSelected
                                                                        ? 'bg-blue-600 text-white shadow-sm ring-2 ring-blue-600/30'
                                                                        : 'bg-white text-gray-500 border border-gray-200 hover:bg-gray-100 hover:text-gray-700'
                                                                }`}
                                                            >
                                                                <span>{day.substring(0, 3)}</span>
                                                                <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-white' : 'bg-transparent'}`} />
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </div>

                                        {/* Working Hours Dropdown & Custom Times */}
                                        <div className="space-y-3 pt-2 border-t border-slate-200/80">
                                            <CustomDropdown
                                                label="Working Hours Window *"
                                                name="workingHoursPreset"
                                                options={WORKING_HOURS_PRESETS.map(preset => ({
                                                    value: preset.key,
                                                    label: preset.label
                                                }))}
                                                value={detectHoursPreset(profileData.workingHours)}
                                                onChange={(e) => {
                                                    const presetKey = e.target.value;
                                                    const matchedPreset = WORKING_HOURS_PRESETS.find(p => p.key === presetKey);
                                                    if (matchedPreset && presetKey !== 'CUSTOM') {
                                                        setProfileData({
                                                            ...profileData,
                                                            workingHours: {
                                                                start: matchedPreset.start,
                                                                end: matchedPreset.end,
                                                                preset: matchedPreset.key,
                                                                label: matchedPreset.label
                                                            }
                                                        });
                                                    } else if (presetKey === 'CUSTOM') {
                                                        setProfileData({
                                                            ...profileData,
                                                            workingHours: {
                                                                ...(profileData.workingHours || {}),
                                                                start: profileData.workingHours?.start || '08:00',
                                                                end: profileData.workingHours?.end || '19:00',
                                                                preset: 'CUSTOM'
                                                            }
                                                        });
                                                    }
                                                }}
                                                disabled={saving}
                                            />

                                            {/* Time Inputs for Custom Hours or fine adjustment */}
                                            <div className="grid grid-cols-2 gap-3 pt-1">
                                                <div className="bg-white p-2.5 rounded-xl border border-gray-200 space-y-1">
                                                    <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">
                                                        Start Time
                                                    </label>
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="time"
                                                            value={profileData.workingHours?.start || "08:00"}
                                                            onChange={(e) => {
                                                                const newStart = e.target.value;
                                                                const currentHours = normalizeWorkingHours(profileData.workingHours);
                                                                setProfileData({
                                                                    ...profileData,
                                                                    workingHours: {
                                                                        ...currentHours,
                                                                        start: newStart,
                                                                        preset: 'CUSTOM'
                                                                    }
                                                                });
                                                            }}
                                                            className="w-full rounded-lg border-gray-200 bg-gray-50 p-2 text-sm font-bold text-gray-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                                                        />
                                                    </div>
                                                    <span className="text-[11px] font-semibold text-blue-600 block">
                                                        {formatTimeToAMPM(profileData.workingHours?.start || "08:00")}
                                                    </span>
                                                </div>

                                                <div className="bg-white p-2.5 rounded-xl border border-gray-200 space-y-1">
                                                    <label className="text-[10px] font-bold text-gray-500 uppercase tracking-wider block">
                                                        End Time
                                                    </label>
                                                    <div className="flex items-center gap-2">
                                                        <input
                                                            type="time"
                                                            value={profileData.workingHours?.end || "19:00"}
                                                            onChange={(e) => {
                                                                const newEnd = e.target.value;
                                                                const currentHours = normalizeWorkingHours(profileData.workingHours);
                                                                setProfileData({
                                                                    ...profileData,
                                                                    workingHours: {
                                                                        ...currentHours,
                                                                        end: newEnd,
                                                                        preset: 'CUSTOM'
                                                                    }
                                                                });
                                                            }}
                                                            className="w-full rounded-lg border-gray-200 bg-gray-50 p-2 text-sm font-bold text-gray-800 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 outline-none"
                                                        />
                                                    </div>
                                                    <span className="text-[11px] font-semibold text-blue-600 block">
                                                        {formatTimeToAMPM(profileData.workingHours?.end || "19:00")}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Live Summary Preview */}
                                        <div className="p-3 bg-blue-50/80 rounded-xl border border-blue-200/80 flex items-start gap-2.5 text-xs text-blue-900">
                                            <IoShieldCheckmarkOutline className="text-base text-blue-600 shrink-0 mt-0.5" />
                                            <div>
                                                <p className="font-bold">
                                                    Schedule: {formatWorkingDays(profileData.workingDays)}
                                                </p>
                                                <p className="text-blue-700 font-medium text-[11px] mt-0.5">
                                                    Operating Hours: {formatWorkingHours(profileData.workingHours)} • Customers can book field visits on these days.
                                                </p>
                                            </div>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50/80 rounded-2xl border border-slate-200/80">
                                        <div className="bg-white p-3.5 rounded-xl border border-slate-100 shadow-2xs space-y-1">
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest flex items-center gap-1">
                                                <IoCalendarOutline className="text-blue-600 text-sm" /> Working Days
                                            </p>
                                            <p className="font-extrabold text-sm text-gray-900">
                                                {formatWorkingDays(profileData.workingDays)}
                                            </p>
                                            <div className="flex flex-wrap gap-1 pt-1.5">
                                                {ALL_WEEKDAYS.map(day => {
                                                    const isSelected = profileData.workingDays?.some(
                                                        d => d.toLowerCase() === day.toLowerCase()
                                                    );
                                                    return (
                                                        <span
                                                            key={day}
                                                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded ${
                                                                isSelected
                                                                    ? 'bg-blue-100 text-blue-800'
                                                                    : 'bg-gray-100 text-gray-400 opacity-60'
                                                            }`}
                                                        >
                                                            {day.substring(0, 3)}
                                                        </span>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                        <div className="bg-white p-3.5 rounded-xl border border-slate-100 shadow-2xs space-y-1">
                                            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-widest flex items-center gap-1">
                                                <IoTimeOutline className="text-emerald-600 text-sm" /> Working Hours
                                            </p>
                                            <p className="font-extrabold text-sm text-emerald-700">
                                                {formatWorkingHours(profileData.workingHours)}
                                            </p>
                                            <span className="inline-block text-[10px] font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/60 mt-1">
                                                ⚡ Available for Field Appointments
                                            </span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Section: Bank & Documents */}
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        <div className="px-6 py-4 border-b border-gray-50 bg-gray-50/50 flex items-center justify-between">
                            <h3 className="text-lg font-bold text-gray-800 flex items-center gap-2">
                                <IoCardOutline className="text-emerald-600 text-xl" />
                                Bank Information &amp; Documents
                            </h3>
                            <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200/80 flex items-center gap-1">
                                <IoShieldCheckmarkOutline /> Verified Payouts
                            </span>
                        </div>
                        <div className="p-6 space-y-8">
                            {/* Bank Details Section */}
                            <div>
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4 pb-2 border-b border-slate-100">
                                    <div>
                                        <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5">
                                            <IoCardOutline className="text-emerald-600" /> Bank Payout Accounts
                                        </h4>
                                        <p className="text-[11px] text-slate-500 mt-0.5">
                                            Payouts &amp; earnings are directly transferred to your primary bank account.
                                        </p>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button
                                            type="button"
                                            onClick={handleAddBankAccount}
                                            className="px-3 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border border-emerald-200/80 cursor-pointer"
                                        >
                                            <IoAddCircleOutline className="text-base" /> + Add Another Account
                                        </button>
                                        {!isEditing && (
                                            <button
                                                type="button"
                                                onClick={() => setIsEditing(true)}
                                                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                                            >
                                                <IoPencilOutline /> Edit Details
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {isEditing ? (
                                    <div className="space-y-4">
                                        {/* Multi-Account Selector Tabs in Edit Mode */}
                                        {bankAccounts.length > 1 && (
                                            <div className="flex flex-wrap gap-2 p-1.5 bg-slate-100/80 rounded-2xl">
                                                {bankAccounts.map((acc, idx) => (
                                                    <button
                                                        key={acc.id || idx}
                                                        type="button"
                                                        onClick={() => setEditingBankIndex(idx)}
                                                        className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                                                            editingBankIndex === idx
                                                                ? 'bg-white text-emerald-800 shadow-xs border border-emerald-200'
                                                                : 'text-slate-600 hover:text-slate-900'
                                                        }`}
                                                    >
                                                        <span>{acc.bankName || `Account #${idx + 1}`}</span>
                                                        {acc.isPrimary && (
                                                            <span className="text-[9px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-md font-extrabold">
                                                                PRIMARY
                                                            </span>
                                                        )}
                                                    </button>
                                                ))}
                                            </div>
                                        )}

                                        {/* Bank Account Edit Form */}
                                        {(() => {
                                            const currentAcc = bankAccounts[editingBankIndex] || bankAccounts[0] || {};
                                            return (
                                                <div className="p-5 bg-slate-50/90 rounded-2xl border border-slate-200/80 space-y-4">
                                                    <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-xs font-extrabold text-slate-800 uppercase tracking-wider">
                                                                {currentAcc.isPrimary ? "Primary Payout Account" : `Secondary Bank Account #${editingBankIndex + 1}`}
                                                            </span>
                                                            {currentAcc.isPrimary ? (
                                                                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                                                                    Active for Settlements
                                                                </span>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleSetPrimaryBank(editingBankIndex)}
                                                                    className="text-[10px] font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded-md border border-blue-200 transition cursor-pointer"
                                                                >
                                                                    Set as Primary
                                                                </button>
                                                            )}
                                                        </div>
                                                        <button
                                                            type="button"
                                                            onClick={() => handleDeleteBankAccount(editingBankIndex)}
                                                            className="text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2.5 py-1 rounded-lg transition flex items-center gap-1 cursor-pointer"
                                                            title={bankAccounts.length <= 1 ? "At least one bank account is required" : "Delete this account"}
                                                        >
                                                            <IoTrashOutline /> Delete Account
                                                        </button>
                                                    </div>

                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                        <div>
                                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                                                Account Holder Name *
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={currentAcc.accountHolderName || ""}
                                                                onChange={(e) => handleUpdateBankField(editingBankIndex, 'accountHolderName', e.target.value)}
                                                                placeholder="Name as per bank passbook"
                                                                disabled={saving}
                                                                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                                                Bank Name *
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={currentAcc.bankName || ""}
                                                                onChange={(e) => handleUpdateBankField(editingBankIndex, 'bankName', e.target.value)}
                                                                placeholder="e.g. State Bank of India, HDFC Bank, ICICI Bank"
                                                                disabled={saving}
                                                                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                                                Account Number *
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={currentAcc.accountNumber || ""}
                                                                onChange={(e) => handleUpdateBankField(editingBankIndex, 'accountNumber', e.target.value.replace(/\s+/g, ''))}
                                                                placeholder="Enter 9-18 digit account number"
                                                                disabled={saving}
                                                                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800 tracking-wider focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                                                IFSC Code *
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={currentAcc.ifscCode || ""}
                                                                onChange={(e) => handleUpdateBankField(editingBankIndex, 'ifscCode', e.target.value.toUpperCase())}
                                                                placeholder="e.g. SBIN0001234"
                                                                maxLength={11}
                                                                disabled={saving}
                                                                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800 uppercase tracking-wider focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                                                            />
                                                        </div>
                                                        <div className="md:col-span-2">
                                                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                                                                Branch Name (Optional)
                                                            </label>
                                                            <input
                                                                type="text"
                                                                value={currentAcc.branchName || ""}
                                                                onChange={(e) => handleUpdateBankField(editingBankIndex, 'branchName', e.target.value)}
                                                                placeholder="e.g. Indiranagar Branch, Bengaluru"
                                                                disabled={saving}
                                                                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-sm font-semibold text-slate-800 focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 outline-none transition"
                                                            />
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                ) : (
                                    /* View Mode: Modern Card Rendering */
                                    <div className="space-y-4">
                                        {bankAccounts.map((acc, index) => {
                                            const isMasked = !showMaskedAccount[acc.id || index];
                                            const rawNum = acc.accountNumber || profileData.bankDetails?.accountNumber || "";
                                            const displayNum = rawNum
                                                ? isMasked
                                                    ? rawNum.length > 4
                                                        ? `•••• •••• •••• ${rawNum.slice(-4)}`
                                                        : rawNum
                                                    : rawNum
                                                : "No Account Number on File";

                                            return (
                                                <div
                                                    key={acc.id || index}
                                                    className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 p-5 sm:p-6 text-white shadow-md border border-slate-700/60"
                                                >
                                                    {/* Background decorative glow */}
                                                    <div className="absolute -right-12 -top-12 h-36 w-36 rounded-full bg-emerald-500/10 blur-2xl pointer-events-none" />
                                                    <div className="absolute -left-12 -bottom-12 h-36 w-36 rounded-full bg-blue-500/10 blur-2xl pointer-events-none" />

                                                    <div className="relative z-10 flex flex-col justify-between gap-5 sm:gap-6">
                                                        {/* Top row: Bank Name + Badges */}
                                                        <div className="flex items-start justify-between gap-2.5">
                                                            <div className="min-w-0 flex-1">
                                                                <p className="text-base sm:text-lg font-black tracking-wide text-white leading-tight">
                                                                    {acc.bankName || profileData.bankDetails?.bankName || "State Bank of India"}
                                                                </p>
                                                                {(acc.branchName || profileData.bankDetails?.branchName) && (
                                                                    <p className="text-[11px] text-slate-300 font-medium truncate mt-0.5">
                                                                        {acc.branchName || profileData.bankDetails?.branchName}
                                                                    </p>
                                                                )}
                                                            </div>
                                                            <div className="flex items-center gap-1.5 shrink-0">
                                                                {acc.isPrimary ? (
                                                                    <span className="text-[10px] font-extrabold text-emerald-300 bg-emerald-950/80 border border-emerald-500/40 px-2 py-0.5 rounded-lg whitespace-nowrap">
                                                                        PRIMARY PAYOUT
                                                                    </span>
                                                                ) : (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleSetPrimaryBank(index)}
                                                                        className="text-[10px] font-bold text-slate-300 bg-slate-800 hover:bg-slate-700 border border-slate-600 px-2 py-0.5 rounded-lg transition cursor-pointer whitespace-nowrap"
                                                                    >
                                                                        Make Primary
                                                                    </button>
                                                                )}
                                                                <span className="text-[10px] font-bold text-emerald-300 bg-emerald-900/60 border border-emerald-500/30 px-2 py-0.5 rounded-lg flex items-center gap-1 whitespace-nowrap">
                                                                    <IoShieldCheckmarkOutline /> Verified
                                                                </span>
                                                            </div>
                                                        </div>

                                                        {/* Middle row: EMV Chip + Formatted Account Number with Mask Toggle */}
                                                        <div className="space-y-3">
                                                            <div className="flex items-center gap-2">
                                                                <div className="h-7 w-10 rounded-md bg-amber-400/25 border border-amber-300/40 flex items-center justify-center text-amber-300 font-black text-[9px] tracking-widest shadow-2xs">
                                                                    CHIP
                                                                </div>
                                                            </div>

                                                            <div>
                                                                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
                                                                    Account Number
                                                                </p>
                                                                <div className="flex items-center gap-3">
                                                                    <p className={`font-bold ${
                                                                        rawNum
                                                                            ? "text-lg sm:text-xl font-mono tracking-widest text-emerald-400"
                                                                            : "text-sm text-slate-400 font-medium italic"
                                                                    }`}>
                                                                        {displayNum}
                                                                    </p>
                                                                    {rawNum && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleToggleMask(acc.id || index)}
                                                                            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 transition cursor-pointer"
                                                                            title={isMasked ? "Reveal Account Number" : "Hide Account Number"}
                                                                        >
                                                                            {isMasked ? <IoEyeOutline className="text-base" /> : <IoEyeOffOutline className="text-base" />}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Bottom row: Account Holder + IFSC + Actions */}
                                                        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-3 border-t border-slate-700/60">
                                                            <div className="grid grid-cols-2 gap-4 flex-1 min-w-0">
                                                                <div className="min-w-0">
                                                                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Account Holder</p>
                                                                    <p className="text-xs font-bold text-slate-100 truncate" title={acc.accountHolderName || profileData.bankDetails?.accountHolderName || profileData.name}>
                                                                        {acc.accountHolderName || profileData.bankDetails?.accountHolderName || profileData.name || "Vendor"}
                                                                    </p>
                                                                </div>
                                                                <div className="min-w-0">
                                                                    <p className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">IFSC Code</p>
                                                                    <p className="text-xs font-mono font-bold text-slate-100">
                                                                        {acc.ifscCode || profileData.bankDetails?.ifscCode || "SBIN0001234"}
                                                                    </p>
                                                                </div>
                                                            </div>
                                                            <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setEditingBankIndex(index);
                                                                        setIsEditing(true);
                                                                    }}
                                                                    className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                                                                >
                                                                    <IoPencilOutline /> Edit
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteBankAccount(index)}
                                                                    className="px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                                                                    title={bankAccounts.length <= 1 ? "At least one bank account is required" : "Delete Account"}
                                                                >
                                                                    <IoTrashOutline /> Delete
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* Documents Section */}
                            <div className="space-y-4 pt-2 border-t border-slate-100">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h4 className="text-xs font-black text-gray-400 uppercase tracking-widest flex items-center gap-1.5">
                                            <IoDocumentTextOutline className="text-blue-600" /> Uploaded KYC &amp; Verification Documents
                                        </h4>
                                        <p className="text-[11px] text-slate-500 mt-0.5">
                                            Identity proofs, bank verification, and certification documents on file.
                                        </p>
                                    </div>
                                    <span className="text-xs font-bold text-slate-700 bg-slate-100 px-2.5 py-1 rounded-xl">
                                        {(() => {
                                            const activeList = (vendor?.documentsList || []).filter(d => d && d.isActive !== false && d.url);
                                            if (activeList.length > 0) return activeList.length;
                                            const profilePhotoDoc = vendor?.documents?.profilePicture || null;
                                            const aadharDoc = vendor?.documents?.aadharCard || vendor?.documents?.aadharCards?.[0] || null;
                                            const panDoc = vendor?.documents?.panCard || null;
                                            const chequeDoc = vendor?.documents?.cancelledCheque || null;
                                            const gwDoc = vendor?.documents?.groundwaterRegDetails || null;
                                            const certs = vendor?.documents?.certificates || [];
                                            const trainings = vendor?.documents?.trainingCertificates || [];
                                            const hasPhoto = profilePhotoDoc || vendor?.profilePicture;
                                            return [hasPhoto ? (profilePhotoDoc || { url: vendor.profilePicture }) : null, aadharDoc, panDoc, chequeDoc, gwDoc, ...certs, ...trainings].filter(Boolean).length;
                                        })()} {"File(s) Attached"}
                                    </span>
                                </div>

                                {(() => {
                                    const aadharDocList = [
                                        ...(Array.isArray(vendor?.documents?.aadharCards) ? vendor.documents.aadharCards : []),
                                        ...(Array.isArray(vendor?.aadharCards) ? vendor.aadharCards : []),
                                        ...(vendor?.documentsList || []).filter(d => d.documentType === 'AADHAR')
                                    ];
                                    const aadharDoc = vendor?.documents?.aadharCard || aadharDocList[0] || null;

                                    const resolveDocUrl = (doc, ...fallbacks) => {
                                        if (doc?.url && typeof doc.url === 'string' && doc.url.trim().length > 0) return doc.url;
                                        if (typeof doc === 'string' && (doc.startsWith('http') || doc.startsWith('blob:') || doc.startsWith('data:'))) return doc;
                                        for (const fb of fallbacks) {
                                            if (typeof fb === 'string' && (fb.startsWith('http') || fb.startsWith('blob:') || fb.startsWith('data:'))) return fb;
                                            if (fb?.url && typeof fb.url === 'string' && fb.url.trim().length > 0) return fb.url;
                                        }
                                        return null;
                                    };

                                    const rawAadharUrls = [
                                        ...aadharDocList.map(d => resolveDocUrl(d)),
                                        resolveDocUrl(vendor?.documents?.aadharCard),
                                        resolveDocUrl(vendor?.aadharCard),
                                        resolveDocUrl(vendor?.aadharFront),
                                        resolveDocUrl(vendor?.aadharBack)
                                    ].filter(Boolean);
                                    const uniqueAadharUrls = [...new Set(rawAadharUrls)];
                                    const aadharUrl = uniqueAadharUrls[0] || null;

                                    const profilePhotoDoc = vendor?.documents?.profilePicture || (vendor?.documentsList || []).find(d => d.documentType === 'PROFILE_PICTURE') || null;
                                    const profilePhotoUrl = resolveDocUrl(profilePhotoDoc, vendor?.profilePicture, vendor?.documents?.profilePicture);

                                    const panDoc = vendor?.documents?.panCard || (vendor?.documentsList || []).find(d => d.documentType === 'PAN') || null;
                                    const panDocsList = [
                                        ...(Array.isArray(vendor?.documents?.panCards) ? vendor.documents.panCards : []),
                                        ...(vendor?.documentsList || []).filter(d => d.documentType === 'PAN')
                                    ];
                                    const uniquePanDocs = panDocsList.filter((d, idx, arr) => d?.url && arr.findIndex(x => x?.url === d.url) === idx);
                                    const panUrl = resolveDocUrl(panDoc, vendor?.panCard, vendor?.documents?.panCard);

                                    const chequeDoc = vendor?.documents?.cancelledCheque || (vendor?.documentsList || []).find(d => d.documentType === 'CHEQUE') || null;
                                    const chequeUrl = resolveDocUrl(chequeDoc, vendor?.cancelledCheque, vendor?.documents?.cancelledCheque);

                                    const gwDoc = vendor?.documents?.groundwaterRegDetails || (vendor?.documentsList || []).find(d => d.documentType === 'GROUNDWATER_REG') || null;
                                    const gwDocsList = [
                                        ...(Array.isArray(vendor?.documents?.groundwaterRegDocs) ? vendor.documents.groundwaterRegDocs : []),
                                        ...(vendor?.documentsList || []).filter(d => d.documentType === 'GROUNDWATER_REG')
                                    ];
                                    const uniqueGwDocs = gwDocsList.filter((d, idx, arr) => d?.url && arr.findIndex(x => x?.url === d.url) === idx);
                                    const gwUrl = resolveDocUrl(gwDoc, vendor?.groundwaterRegDetails, vendor?.documents?.groundwaterRegDetails);

                                    const certs = vendor?.documents?.certificates || (vendor?.documentsList || []).filter(d => d.documentType === 'CERTIFICATE') || [];
                                    const trainings = vendor?.documents?.trainingCertificates || (vendor?.documentsList || []).filter(d => d.documentType === 'TRAINING_CERTIFICATE') || [];
                                    const equipDocsList = [
                                        ...(Array.isArray(vendor?.documents?.equipmentPhotos) ? vendor.documents.equipmentPhotos : []),
                                        ...(vendor?.documentsList || []).filter(d => d.documentType === 'EQUIPMENT_PHOTO')
                                    ];
                                    const uniqueEquipDocs = equipDocsList.filter((d, idx, arr) => d?.url && arr.findIndex(x => x?.url === d.url) === idx);
                                    const pickTypeDocs = (arrayKey, docType, singleFallback) => {
                                        const combined = [
                                            ...(Array.isArray(vendor?.documents?.[arrayKey]) ? vendor.documents[arrayKey] : []),
                                            ...(vendor?.documentsList || []).filter(d => d.documentType === docType),
                                            ...(singleFallback ? [singleFallback] : [])
                                        ];
                                        return combined.filter((d, idx, arr) => {
                                            const u = resolveDocUrl(d);
                                            return Boolean(u) && arr.findIndex(x => resolveDocUrl(x) === u) === idx;
                                        });
                                    };
                                    const complianceDocs = [
                                        { key: 'EQUIPMENT_PHOTO', label: 'Equipment Photo', category: 'Equipment Verification', docObj: vendor?.documents?.equipmentPhoto || (vendor?.documentsList || []).find(d => d.documentType === 'EQUIPMENT_PHOTO'), list: uniqueEquipDocs },
                                        { key: 'SAMPLE_REPORT', label: 'Sample Survey Report', category: 'Technical Sample', docObj: vendor?.documents?.sampleReport || (vendor?.documentsList || []).find(d => d.documentType === 'SAMPLE_REPORT'), list: pickTypeDocs('sampleReports', 'SAMPLE_REPORT', vendor?.documents?.sampleReport) },
                                        { key: 'PROFESSIONAL_MEMBERSHIP', label: 'Professional Membership', category: 'Accreditation', docObj: vendor?.documents?.professionalMembership || (vendor?.documentsList || []).find(d => d.documentType === 'PROFESSIONAL_MEMBERSHIP'), list: pickTypeDocs('professionalMemberships', 'PROFESSIONAL_MEMBERSHIP', vendor?.documents?.professionalMembership) },
                                        { key: 'REGISTRATION_CERTIFICATE', label: 'Registration Certificate', category: 'Compliance Certificate', docObj: vendor?.documents?.registrationCertificate || (vendor?.documentsList || []).find(d => d.documentType === 'REGISTRATION_CERTIFICATE'), list: pickTypeDocs('registrationCertificates', 'REGISTRATION_CERTIFICATE', vendor?.documents?.registrationCertificate) }
                                    ].map(item => ({ ...item, url: resolveDocUrl(item.docObj) })).filter(item => item.url || item.list.length > 0 || vendor?.verificationStatus === 'MORE_DOCS_NEEDED');

                                    const handleReuploadKycDoc = async (docType, file, replaceDocId = null) => {
                                        if (!file) return;
                                        try {
                                            setDocUploadState({ loading: true, docType });
                                            const res = docType === "PROFILE_PICTURE"
                                                ? await uploadProfilePicture(file)
                                                : await uploadVendorDocument(docType, file, file.name, replaceDocId);
                                            if (res.success) {
                                                toast.showSuccess(docType === "PROFILE_PICTURE" ? "Passport photo / selfie updated!" : (vendor?.verificationStatus === "MORE_DOCS_NEEDED" ? "Document uploaded. Tap Fix & Resubmit to send it for review" : "Document uploaded"));
                                                await loadProfile();
                                            }
                                        } catch (err) {
                                            toast.showError(err?.response?.data?.message || "Failed to upload document");
                                        } finally {
                                            setDocUploadState({ loading: false, docType: null });
                                        }
                                    };
                                    const handleAddMoreKycFiles = async (docType, files) => {
                                        const list = Array.from(files || []);
                                        if (list.length === 0) return;
                                        for (const f of list) {
                                            const isImageOrPdf = f.type.startsWith("image/") || f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf");
                                            if (!isImageOrPdf) {
                                                toast.showError(`${f.name}: Only JPG, PNG, or PDF files are allowed.`);
                                                return;
                                            }
                                            if (f.size > 10 * 1024 * 1024) {
                                                toast.showError(`${f.name}: File must be 10 MB or smaller.`);
                                                return;
                                            }
                                        }
                                        try {
                                            setDocUploadState({ loading: true, docType: "ADD_MORE" });
                                            let ok = 0;
                                            for (const f of list) {
                                                const res = await uploadVendorDocument(docType, f, f.name);
                                                if (res.success) ok += 1;
                                            }
                                            if (ok > 0) {
                                                toast.showSuccess(ok > 1 ? `${ok} documents added!` : "Document added!");
                                                await loadProfile();
                                            }
                                        } catch (err) {
                                            toast.showError(err?.response?.data?.message || "Failed to upload document(s)");
                                        } finally {
                                            setDocUploadState({ loading: false, docType: null });
                                        }
                                    };
                                    const canReuploadDoc = (docObj) =>
                                        vendor?.verificationStatus === "MORE_DOCS_NEEDED" ||
                                        docObj?.status === "REJECTED" ||
                                        !docObj?.url;

                                    return (
                                        <div className="space-y-4">
                                            {/* Add More Documents Bar */}
                                            <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5">
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-xs font-extrabold text-slate-800">Add More Documents</p>
                                                    <p className="text-[11px] text-slate-500">Attach additional certificates, Aadhaar back side, equipment photos, or compliance docs.</p>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2 shrink-0">
                                                    <div className="min-w-[220px]">
                                                        <CustomDropdown
                                                            size="sm"
                                                            value={extraDocType}
                                                            onChange={(val) => setExtraDocType(val)}
                                                            options={[
                                                                { value: "CERTIFICATE", label: "Degree / Academic Certificate" },
                                                                { value: "TRAINING_CERTIFICATE", label: "Training Certificate" },
                                                                { value: "AADHAR", label: "Aadhaar Card (Additional Side)" },
                                                                { value: "PAN", label: "PAN Card" },
                                                                { value: "EQUIPMENT_PHOTO", label: "Equipment Photo" },
                                                                { value: "GROUNDWATER_REG", label: "Groundwater Registration" },
                                                                { value: "SAMPLE_REPORT", label: "Sample Survey Report" },
                                                                { value: "PROFESSIONAL_MEMBERSHIP", label: "Professional Membership" },
                                                                { value: "REGISTRATION_CERTIFICATE", label: "Registration Certificate" },
                                                            ]}
                                                            triggerClassName="border-slate-200 font-bold text-slate-700"
                                                        />
                                                    </div>
                                                    <label className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0A84FF] hover:bg-blue-600 text-white text-xs font-extrabold cursor-pointer shadow-2xs transition-colors">
                                                        <IoCloudUploadOutline className="text-sm" />
                                                        <span>{docUploadState.loading && docUploadState.docType === "ADD_MORE" ? "Uploading..." : "+ Add More"}</span>
                                                        <input
                                                            type="file"
                                                            accept="image/*,.pdf"
                                                            multiple
                                                            className="hidden"
                                                            disabled={docUploadState.loading}
                                                            onChange={(e) => {
                                                                if (e.target.files?.length) handleAddMoreKycFiles(extraDocType, e.target.files);
                                                                e.target.value = "";
                                                            }}
                                                        />
                                                    </label>
                                                </div>
                                            </div>

                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            <DocumentCard
                                                verified={Boolean(vendor?.isApproved)}
                                                title="Passport Photo / Selfie"
                                                category="Identity Photo (Prefer Latest Passport Photo)"
                                                doc={{ ...(profilePhotoDoc || {}), url: profilePhotoUrl }}
                                                uploading={docUploadState.loading && docUploadState.docType === "PROFILE_PICTURE"}
                                                onReupload={canReuploadDoc({ ...(profilePhotoDoc || {}), url: profilePhotoUrl }) ? (file) => handleReuploadKycDoc("PROFILE_PICTURE", file) : undefined}
                                                onPreview={() => {
                                                    setPreviewDocIndex(0);
                                                    setPreviewDocModal({
                                                        title: "Latest Passport Size Photo / Selfie",
                                                        url: profilePhotoUrl,
                                                        urls: profilePhotoUrl ? [profilePhotoUrl] : [],
                                                        uploadedAt: profilePhotoDoc?.uploadedAt,
                                                        category: "Identity Verification Photo"
                                                    });
                                                }}
                                            />
                                            <DocumentCard
                                                verified={Boolean(vendor?.isApproved)}
                                                title={uniqueAadharUrls.length > 1 ? `Aadhar Card (${uniqueAadharUrls.length} files)` : "Aadhar Card"}
                                                category="Mandatory KYC"
                                                doc={{ ...(aadharDoc || {}), url: aadharUrl }}
                                                uploading={docUploadState.loading && docUploadState.docType === "AADHAR"}
                                                onReupload={canReuploadDoc({ ...(aadharDoc || {}), url: aadharUrl }) ? (file) => handleReuploadKycDoc("AADHAR", file) : undefined}
                                                onPreview={() => {
                                                    setPreviewDocIndex(0);
                                                    setPreviewDocModal({
                                                        title: "Aadhar Card (Identity Proof)",
                                                        url: aadharUrl,
                                                        urls: uniqueAadharUrls,
                                                        uploadedAt: aadharDoc?.uploadedAt,
                                                        category: "Mandatory Government ID"
                                                    });
                                                }}
                                            />
                                            <DocumentCard
                                                verified={Boolean(vendor?.isApproved)}
                                                title={uniquePanDocs.length > 1 ? `PAN Card (${uniquePanDocs.length} files)` : "PAN Card"}
                                                category="Mandatory KYC"
                                                doc={{ ...(panDoc || {}), url: panUrl }}
                                                uploading={docUploadState.loading && docUploadState.docType === "PAN"}
                                                onReupload={canReuploadDoc({ ...(panDoc || {}), url: panUrl }) ? (file) => handleReuploadKycDoc("PAN", file, panDoc?._id) : undefined}
                                                onPreview={() => {
                                                    setPreviewDocIndex(0);
                                                    setPreviewDocModal({
                                                        title: "PAN Card (Tax & Identity Proof)",
                                                        url: panUrl,
                                                        urls: uniquePanDocs.length > 0 ? uniquePanDocs.map(d => d.url) : (panUrl ? [panUrl] : []),
                                                        uploadedAt: panDoc?.uploadedAt,
                                                        category: "Mandatory Tax ID"
                                                    });
                                                }}
                                            />
                                            {(chequeDoc || chequeUrl) && (
                                                <DocumentCard
                                                    verified={Boolean(vendor?.isApproved)}
                                                    title="Cancelled Cheque / Passbook"
                                                    category="Financial Proof"
                                                    doc={{ ...(chequeDoc || {}), url: chequeUrl }}
                                                    onPreview={() => {
                                                        setPreviewDocIndex(0);
                                                        setPreviewDocModal({
                                                            title: "Cancelled Cheque / Passbook Copy",
                                                            url: chequeUrl,
                                                            urls: chequeUrl ? [chequeUrl] : [],
                                                            uploadedAt: chequeDoc?.uploadedAt,
                                                            category: "Bank Account Verification"
                                                        });
                                                    }}
                                                />
                                            )}
                                            {(gwDoc || gwUrl) && (
                                                <DocumentCard
                                                verified={Boolean(vendor?.isApproved)}
                                                    title={uniqueGwDocs.length > 1 ? `Groundwater Reg. Certificate (${uniqueGwDocs.length} files)` : "Groundwater Reg. Certificate"}
                                                    category="Official License"
                                                    doc={{ ...(gwDoc || {}), url: gwUrl }}
                                                    uploading={docUploadState.loading && docUploadState.docType === "GROUNDWATER_REG"}
                                                    onReupload={canReuploadDoc({ ...(gwDoc || {}), url: gwUrl }) ? (file) => handleReuploadKycDoc("GROUNDWATER_REG", file, gwDoc?._id) : undefined}
                                                    onPreview={() => {
                                                        setPreviewDocIndex(0);
                                                        setPreviewDocModal({
                                                            title: "Groundwater Dept. Registration",
                                                            url: gwUrl,
                                                            urls: uniqueGwDocs.length > 0 ? uniqueGwDocs.map(d => d.url) : (gwUrl ? [gwUrl] : []),
                                                            uploadedAt: gwDoc?.uploadedAt,
                                                            category: "Government Department License"
                                                        });
                                                    }}
                                                />
                                            )}
                                            {certs.map((cert, idx) => {
                                                const certUrl = resolveDocUrl(cert, cert?.url);
                                                return (
                                                    <DocumentCard
                                                verified={Boolean(vendor?.isApproved)}
                                                        key={`cert-${idx}`}
                                                        title={cert.name || `Academic Degree Certificate`}
                                                        category="Academic Credential"
                                                        doc={{ ...(cert || {}), url: certUrl }}
                                                        onPreview={() => {
                                                            setPreviewDocIndex(0);
                                                            setPreviewDocModal({
                                                                title: cert.name || "Academic Degree Certificate",
                                                                url: certUrl,
                                                                urls: certUrl ? [certUrl] : [],
                                                                uploadedAt: cert?.uploadedAt,
                                                                category: "Academic Qualification"
                                                            });
                                                        }}
                                                    />
                                                );
                                            })}
                                            {trainings.map((cert, idx) => {
                                                const trainUrl = resolveDocUrl(cert, cert?.url);
                                                return (
                                                    <DocumentCard
                                                verified={Boolean(vendor?.isApproved)}
                                                        key={`train-${idx}`}
                                                        title={cert.name || `Training Certificate #${idx + 1}`}
                                                        category="Specialized Training"
                                                        doc={{ ...(cert || {}), url: trainUrl }}
                                                        onPreview={() => {
                                                            setPreviewDocIndex(0);
                                                            setPreviewDocModal({
                                                                title: cert.name || "Survey Training Certificate",
                                                                url: trainUrl,
                                                                urls: trainUrl ? [trainUrl] : [],
                                                                uploadedAt: cert?.uploadedAt,
                                                                category: "Field Training Certification"
                                                            });
                                                        }}
                                                    />
                                                );
                                            })}
                                            {uniqueEquipDocs.slice(1).map((eqDoc, idx) => (
                                                <DocumentCard
                                                    verified={Boolean(vendor?.isApproved)}
                                                    key={`equip-extra-${eqDoc._id || idx}`}
                                                    title={eqDoc.name || `Equipment Photo #${idx + 2}`}
                                                    category="Equipment Verification"
                                                    doc={eqDoc}
                                                    onPreview={() => {
                                                        setPreviewDocIndex(0);
                                                        setPreviewDocModal({
                                                            title: eqDoc.name || `Equipment Photo #${idx + 2}`,
                                                            url: eqDoc.url,
                                                            urls: [eqDoc.url],
                                                            uploadedAt: eqDoc.uploadedAt,
                                                            category: "Equipment Verification"
                                                        });
                                                    }}
                                                />
                                            ))}
                                            {complianceDocs.map((item) => {
                                                const itemUrls = item.list.length > 0 ? item.list.map(d => resolveDocUrl(d)).filter(Boolean) : (item.url ? [item.url] : []);
                                                return (
                                                <DocumentCard
                                                verified={Boolean(vendor?.isApproved)}
                                                    key={item.key}
                                                    title={itemUrls.length > 1 ? `${item.label} (${itemUrls.length} files)` : item.label}
                                                    category={item.category}
                                                    doc={{ ...(item.docObj || {}), url: item.url }}
                                                    uploading={docUploadState.loading && docUploadState.docType === item.key}
                                                    onReupload={canReuploadDoc({ ...(item.docObj || {}), url: item.url }) ? (file) => handleReuploadKycDoc(item.key, file, item.docObj?._id) : undefined}
                                                    onPreview={() => {
                                                        setPreviewDocIndex(0);
                                                        setPreviewDocModal({
                                                            title: item.label,
                                                            url: item.url,
                                                            urls: itemUrls,
                                                            uploadedAt: item.docObj?.uploadedAt,
                                                            category: item.category
                                                        });
                                                    }}
                                                />
                                                );
                                            })}
                                            </div>
                                        </div>
                                    );
                                })()}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right Column: Mini Dashboard Actions */}
                <div className="space-y-6">
                    {/* Verification Status Card */}
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 overflow-hidden relative">
                        {vendor?.isApproved && (
                            <div className="absolute top-0 right-0 w-24 h-24 -mr-8 -mt-8 bg-green-500/10 rounded-full"></div>
                        )}
                        <h4 className="text-sm font-bold text-gray-400 uppercase tracking-widest mb-4">Account Status</h4>
                        <div className="flex items-center gap-4">
                            <div className={`h-12 w-12 rounded-xl flex items-center justify-center ${vendor?.isApproved ? 'bg-green-100 text-green-600' : 'bg-orange-100 text-orange-600'}`}>
                                <IoShieldCheckmarkOutline className="text-2xl" />
                            </div>
                            <div>
                                <p className="font-extrabold text-gray-800">
                                    {vendor?.isApproved
                                        ? 'Verified Partner'
                                        : vendor?.verificationStatus === 'INCOMPLETE'
                                        ? 'Profile Incomplete'
                                        : vendor?.verificationStatus === 'MORE_DOCS_NEEDED'
                                        ? 'Correction Required'
                                        : 'Verification Pending'}
                                </p>
                                <p className="text-xs text-gray-500">
                                    {vendor?.isApproved
                                        ? 'You have full access to all features'
                                        : vendor?.verificationStatus === 'INCOMPLETE'
                                        ? 'Complete your onboarding steps to submit for verification'
                                        : vendor?.verificationStatus === 'MORE_DOCS_NEEDED'
                                        ? vendor?.correctionRequest?.reason || 'Update your details and resubmit'
                                        : 'Your account is under review'}
                                </p>
                            </div>
                        </div>
                        {vendor?.verificationStatus === 'MORE_DOCS_NEEDED' && (
                            <button
                                type="button"
                                onClick={() => navigate(`/vendor/complete-profile?step=${vendor?.correctionRequest?.section || 'kyc'}`)}
                                className="mt-4 w-full py-2.5 rounded-xl bg-amber-500 text-white text-xs font-extrabold hover:bg-amber-600 transition-colors cursor-pointer"
                            >
                                Fix &amp; Resubmit →
                            </button>
                        )}
                        {vendor?.verificationStatus === 'INCOMPLETE' && (
                            <button
                                type="button"
                                onClick={() => navigate("/vendor/complete-profile")}
                                className="mt-4 w-full py-2.5 rounded-xl bg-[#0A84FF] text-white text-xs font-extrabold hover:bg-blue-600 transition-colors cursor-pointer"
                            >
                                Complete Profile →
                            </button>
                        )}
                    </div>



                    {/* WALTA Act Official PDF Card */}
                    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 space-y-3.5">
                        <div className="flex items-center justify-between gap-2">
                            <h4 className="text-xs font-bold text-gray-400 uppercase tracking-widest flex items-center gap-1.5">
                                <IoDocumentTextOutline className="text-teal-600 text-sm" /> Statutory Compliance
                            </h4>
                            <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full border ${waltaPdf ? "bg-teal-50 text-teal-700 border-teal-200" : "bg-slate-100 text-slate-600 border-slate-200"}`}>
                                {waltaPdf ? "PDF Available" : "Pending Upload"}
                            </span>
                        </div>
                        <div className="flex items-start gap-3">
                            <div className="h-11 w-11 rounded-xl bg-teal-50 border border-teal-100 text-teal-600 flex items-center justify-center shrink-0 text-xl">
                                <IoDocumentTextOutline />
                            </div>
                            <div className="min-w-0 flex-1">
                                <p className="text-sm font-extrabold text-gray-800 leading-snug">
                                    WALTA Act Official Document (PDF)
                                </p>
                                {waltaPdf ? (
                                    <p className="text-[11px] text-gray-500 mt-0.5 truncate">
                                        {[waltaPdf.fileName, formatPdfFileSize(waltaPdf.fileSize)].filter(Boolean).join(" • ")}
                                    </p>
                                ) : (
                                    <p className="text-[11px] text-gray-500 mt-0.5 leading-relaxed">
                                        Official WALTA Act PDF will appear here once uploaded by Jaladhaara Admin.
                                    </p>
                                )}
                            </div>
                        </div>
                        {waltaPdf ? (
                            <div className="flex flex-wrap gap-2 pt-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setPreviewDocIndex(0);
                                        setPreviewDocModal({
                                            title: "WALTA Act & Groundwater Regulations (PDF)",
                                            url: waltaPdf.url,
                                            urls: [waltaPdf.url],
                                            uploadedAt: waltaPdf.uploadedAt,
                                            category: "Statutory Groundwater Act",
                                            isPdf: true
                                        });
                                    }}
                                    className="flex-1 min-w-[110px] py-2.5 px-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-extrabold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                                >
                                    <IoEyeOutline className="text-sm" /> View PDF
                                </button>
                                <a
                                    href={waltaPdf.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={waltaPdf.fileName}
                                    className="py-2.5 px-3.5 rounded-xl bg-teal-50 hover:bg-teal-100 text-teal-700 border border-teal-200 text-xs font-extrabold transition-colors flex items-center justify-center gap-1.5"
                                >
                                    <IoDownloadOutline className="text-sm" /> Download
                                </a>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => navigate("/vendor/walta-act")}
                                className="w-full py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                                <IoOpenOutline className="text-sm" /> Read WALTA Act Disclaimer
                            </button>
                        )}
                    </div>

                    {/* Help and Support Actions */}
                    <div className="space-y-3">
                        <ActionRow
                            icon={IoAlertCircleOutline}
                            label="Help & Disputes"
                            onClick={() => navigate("/vendor/disputes")}
                        />
                    </div>
                </div>
            </div>

            {/* Reorganized Button Layout for Editing */}
            {isEditing && (
                <div className="fixed bottom-0 inset-x-0 bg-white shadow-[0_-8px_30px_rgba(0,0,0,0.1)] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] z-50 flex gap-4 max-w-lg mx-auto md:rounded-t-3xl border-t border-gray-100">
                    <button
                        onClick={handleSave}
                        disabled={saving}
                        className="flex-1 h-14 bg-blue-600 text-white font-bold rounded-2xl shadow-lg shadow-blue-200 active:scale-95 transition-all flex items-center justify-center gap-2"
                    >
                        {saving ? <span className="animate-spin h-5 w-5 border-2 border-white border-t-transparent rounded-full" /> : "Save Profile"}
                    </button>
                    <button
                        onClick={() => { setIsEditing(false); loadProfile(); }}
                        className="flex-1 h-14 bg-gray-100 text-gray-600 font-bold rounded-2xl active:scale-95 transition-all"
                    >
                        Cancel
                    </button>
                </div>
            )}

            {/* My Services Section - Distinct and Professional */}
            {vendor?.isApproved && (
                <div className="mt-8 mb-4 px-1">
                    <div className="flex flex-col mb-4">
                        <div className="flex items-center justify-between mb-2">
                            <h2 className="text-2xl font-black text-gray-800 tracking-tight">Professional Services</h2>
                            {services.length === 0 && !isAddingService && (
                                <button
                                    onClick={() => {
                                        setServiceFormData({
                                            name: "Groundwater Survey",
                                            description: "",
                                            machineType: "",
                                            skills: "",
                                            price: "",
                                            duration: "60",
                                            category: "",
                                        });
                                        setIsAddingService(true);
                                    }}
                                    className="bg-blue-600 text-white px-5 py-2.5 rounded-xl font-bold text-sm flex items-center gap-2 shadow-lg shadow-blue-100"
                                >
                                    <IoAddCircleOutline className="text-lg" /> Add New Service
                                </button>
                            )}
                        </div>
                        <p className="text-sm text-gray-500 mt-2 flex items-center gap-1.5"><span className="material-symbols-outlined text-sm">info</span> <span><strong>Note:</strong> Service charge is the base fee excluding traveling to the site.</span></p>
                    </div>

                    {/* Add/Edit Service Form */}
                    {isAddingService && (
                        <div className="bg-white rounded-xl p-6 shadow-[0_4px_12px_rgba(0,0,0,0.08)] mb-4">
                            <h3 className="text-lg font-bold text-[#3A3A3A] mb-4">
                                {editingServiceId
                                    ? "Edit Service"
                                    : "Add New Service"}
                            </h3>
                            <div className="space-y-4">

                                {/* Service Name - Fixed Display */}
                                <div className="bg-blue-50 p-4 rounded-lg border border-blue-100 flex items-center gap-3">
                                    <span className="material-symbols-outlined text-[#0A84FF]">water_drop</span>
                                    <div>
                                        <label className="block text-xs font-bold text-blue-600 uppercase tracking-wider">
                                            Service Name
                                        </label>
                                        <p className="text-lg font-bold text-[#3A3A3A]">
                                            Groundwater Survey
                                        </p>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                    {/* Machine Type Multi-Select */}
                                    <div className="relative" ref={machineDropdownRef}>
                                        <label className="mb-2 block text-sm font-medium text-[#6B7280]">
                                            Machine Type *
                                        </label>

                                        {/* Dropdown Trigger */}
                                        <div className="flex flex-wrap gap-2">
                                            {selectedMachines.map(machine => (
                                                <span key={machine} className="bg-white border border-gray-200 text-[#0A84FF] px-2 py-1 rounded-md text-xs flex items-center gap-1">
                                                    {machine}
                                                    <IoCloseOutline
                                                        className="cursor-pointer hover:text-red-500"
                                                        onClick={() => { if (!loading) handleMachineToggle(machine); }}
                                                    />
                                                </span>
                                            ))}
                                        </div>

                                        {/* Add Custom Machine Input */}
                                        <div className="mt-3 flex gap-2">
                                            <input
                                                type="text"
                                                value={customMachine}
                                                onChange={(e) => setCustomMachine(e.target.value)}
                                                placeholder="Type machine name and tap Add"
                                                onKeyDown={(e) => {
                                                    if (e.key === 'Enter') {
                                                        e.preventDefault();
                                                        handleAddCustomMachine();
                                                    }
                                                }}
                                                disabled={loading}
                                                className="flex-1 rounded-xl border-gray-200 bg-[#F3F7FA] p-3 text-sm font-medium text-[#3A3A3A] transition focus:border-[#0A84FF] focus:outline-none focus:ring-0 focus:shadow-[0_0_0_3px_rgba(10,132,255,0.25)]"
                                            />
                                            <button
                                                type="button"
                                                onClick={handleAddCustomMachine}
                                                disabled={loading || !customMachine.trim()}
                                                className="bg-[#0A84FF] text-white px-4 py-2 rounded-xl font-medium hover:bg-[#005BBB] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                                            >
                                                Add
                                            </button>
                                        </div>
                                    </div>

                                    {/* Price */}
                                    <div>
                                        <label className="mb-2 block text-sm font-medium text-[#6B7280]">
                                            Price (₹) *
                                        </label>
                                        <div className="relative">
                                            <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-gray-500 font-bold">₹</span>
                                            <input
                                                type="number"
                                                value={serviceFormData.price}
                                                onChange={(e) =>
                                                    setServiceFormData({
                                                        ...serviceFormData,
                                                        price: e.target.value,
                                                    })
                                                }
                                                onWheel={(e) => e.target.blur()}
                                                placeholder="0.00"
                                                min="0"
                                                step="0.01"
                                                className="w-full rounded-xl border-gray-200 bg-[#F3F7FA] p-3 pl-8 text-sm font-bold text-[#3A3A3A] transition focus:border-[#0A84FF] focus:outline-none focus:ring-0 focus:shadow-[0_0_0_3px_rgba(10,132,255,0.25)]"
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* Images */}
                                <div>
                                    <label className="text-sm font-semibold text-[#4A4A4A] mb-3 block">
                                        Service Images
                                    </label>

                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-4">
                                        {serviceImagePreviews.map((item, index) => (
                                            <div key={index} className="relative group rounded-xl overflow-hidden aspect-square shadow-sm border border-gray-100">
                                                <img
                                                    src={item.preview}
                                                    alt={`Preview ${index + 1}`}
                                                    className="w-full h-full object-cover"
                                                />
                                                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                                    <button
                                                        onClick={() => handleRemoveServiceImage(index)}
                                                        className="bg-white/20 hover:bg-red-500 text-white p-2 rounded-full backdrop-blur-sm transition-colors"
                                                    >
                                                        <IoTrashOutline className="text-lg" />
                                                    </button>
                                                </div>
                                            </div>
                                        ))}

                                        <label className="flex flex-col items-center justify-center w-full aspect-square border-2 border-dashed border-[#D9DDE4] rounded-xl cursor-pointer hover:border-[#0A84FF] hover:bg-blue-50/50 transition-all group">
                                            <div className="h-10 w-10 rounded-full bg-blue-100 flex items-center justify-center mb-2 group-hover:bg-[#0A84FF] transition-colors">
                                                <IoImageOutline className="text-lg text-[#0A84FF] group-hover:text-white transition-colors" />
                                            </div>
                                            <p className="text-xs font-medium text-gray-500 group-hover:text-[#0A84FF]">Add Image</p>
                                            <input
                                                type="file"
                                                className="hidden"
                                                accept="image/*"
                                                multiple
                                                onChange={handleServiceImageChange}
                                            />
                                        </label>
                                    </div>
                                </div>

                                <div className="flex gap-3 justify-end pt-4 border-t border-gray-100">
                                    <button
                                        onClick={cancelServiceForm}
                                        className="px-6 py-2.5 rounded-lg text-sm font-semibold text-gray-600 hover:bg-gray-100 transition-colors"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        onClick={
                                            editingServiceId
                                                ? handleUpdateService
                                                : handleAddService
                                        }
                                        className="px-6 py-2.5 rounded-lg text-sm font-semibold bg-[#0A84FF] text-white hover:bg-[#005BBB] shadow-md hover:shadow-lg transition-all"
                                    >
                                        {editingServiceId
                                            ? "Save Changes"
                                            : "Add Service"}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Services List */}
                    {!isAddingService && services.length > 0 && (
                        <div className="flex flex-col gap-4">
                            {services.map((service) => (
                                <div
                                    key={service._id}
                                    className="group relative flex flex-col sm:flex-row gap-4.5 rounded-2xl bg-white p-3.5 sm:p-4 shadow-xs hover:shadow-md transition-all duration-300 border border-slate-100/90 overflow-hidden"
                                >
                                    {/* Service Image */}
                                    <div className="w-full sm:w-44 aspect-[16/10] sm:aspect-[4/3] shrink-0 rounded-xl bg-slate-50 overflow-hidden relative">
                                        {service.images && service.images.length > 0 ? (
                                            <img
                                                src={service.images[0].url}
                                                alt={service.name}
                                                className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                                            />
                                        ) : (
                                            <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 bg-slate-50">
                                                <IoImageOutline className="text-3xl mb-1 opacity-50" />
                                                <span className="text-[11px] font-medium text-slate-400">No Image</span>
                                            </div>
                                        )}
                                        {/* Image Count Badge */}
                                        {service.images && service.images.length > 1 && (
                                            <div className="absolute bottom-2 right-2 bg-black/60 text-white text-[10px] font-semibold px-2 py-0.5 rounded-md backdrop-blur-md">
                                                +{service.images.length - 1} photos
                                            </div>
                                        )}

                                        {/* Status Badge Overlay */}
                                        <div className="absolute top-2 left-2">
                                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider backdrop-blur-md shadow-xs ${
                                                service.isActive
                                                    ? "bg-emerald-500/90 text-white"
                                                    : "bg-slate-500/90 text-white"
                                            }`}>
                                                {service.isActive ? "Active" : "Inactive"}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="flex-1 flex flex-col min-w-0">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="space-y-1 min-w-0">
                                                <h3 className="text-base sm:text-lg font-black text-slate-900 leading-snug truncate">
                                                    {service.name}
                                                </h3>
                                                {service.machineType && (
                                                    <div className="inline-flex items-center gap-1 text-[#0A84FF] bg-blue-50 px-2 py-0.5 rounded-md text-[11px] font-bold">
                                                        <IoConstructOutline className="text-xs" />
                                                        <span>{service.machineType}</span>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Actions */}
                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    onClick={() => setPreviewingService(service)}
                                                    className="p-1.5 text-slate-400 hover:text-teal-600 hover:bg-teal-50 rounded-lg transition-all"
                                                    title="View Details"
                                                >
                                                    <span className="material-symbols-outlined text-lg">visibility</span>
                                                </button>
                                                <button
                                                    onClick={() => handleEditService(service)}
                                                    className="p-1.5 text-slate-400 hover:text-[#0A84FF] hover:bg-blue-50 rounded-lg transition-all"
                                                    title="Edit Service"
                                                >
                                                    <IoPencilOutline className="text-base" />
                                                </button>
                                            </div>
                                        </div>

                                        <div className="my-2.5">
                                            <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed font-medium">
                                                {service.description || "Complete 2D/3D aquifer mapping and borewell point identification."}
                                            </p>
                                        </div>

                                        <div className="mt-auto pt-2.5 border-t border-slate-100 flex items-center justify-between gap-3">
                                            <div>
                                                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                                                    Service Charge <span className="text-[9px] font-normal text-slate-400">(Excluding traveling)</span>
                                                </p>
                                                <div className="flex items-baseline gap-1">
                                                    <span className="text-lg sm:text-xl font-black text-slate-900">
                                                        ₹{service.price?.toLocaleString("en-IN") || "3,500"}
                                                    </span>
                                                    <span className="text-xs text-slate-500 font-semibold">/ visit</span>
                                                </div>
                                            </div>

                                            {/* Status Toggle - Pixel Perfect */}
                                            <div className="flex items-center gap-2">
                                                <span className={`text-xs font-bold transition-colors ${service.isActive ? "text-slate-900" : "text-slate-400"}`}>
                                                    {service.isActive ? "Online" : "Offline"}
                                                </span>
                                                <button
                                                    type="button"
                                                    role="switch"
                                                    aria-checked={service.isActive || false}
                                                    onClick={async () => {
                                                        try {
                                                            const newActiveStatus = !service.isActive;
                                                            const response = await updateService(service._id, {
                                                                isActive: newActiveStatus
                                                            });
                                                            if (response.success) {
                                                                toast.showSuccess(
                                                                    newActiveStatus
                                                                        ? "Service activated"
                                                                        : "Service deactivated"
                                                                );
                                                                const servicesResponse = await getMyServices();
                                                                if (servicesResponse.success) {
                                                                    setServices(servicesResponse.data.services || []);
                                                                }
                                                            } else {
                                                                setError(response.message || "Failed to update status");
                                                            }
                                                        } catch (err) {
                                                            setError("Failed to update status");
                                                        }
                                                    }}
                                                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                                                        service.isActive ? "bg-[#0A84FF]" : "bg-slate-300"
                                                    }`}
                                                >
                                                    <span
                                                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                                                            service.isActive ? "translate-x-5" : "translate-x-0"
                                                        }`}
                                                    />
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}

                    {/* Empty State */}
                    {!isAddingService && services.length === 0 && (
                        <div className="bg-white rounded-xl p-8 text-center shadow-[0_6px_16px_rgba(10,132,255,0.1)]">
                            <IoConstructOutline className="text-4xl text-gray-400 mx-auto mb-4" />
                            <p className="text-gray-600 mb-4 font-medium">
                                You haven't added your service yet.
                            </p>
                            <button
                                onClick={() => {
                                    setServiceFormData({
                                        name: "Groundwater Survey",
                                        description: "",
                                        machineType: "",
                                        skills: "",
                                        price: "",
                                        duration: "60",
                                        category: "",
                                    });
                                    setIsAddingService(true);
                                }}
                                className="bg-[#0A84FF] text-white font-semibold py-3 px-8 rounded-xl hover:bg-[#005BBB] transition-colors shadow-lg hover:shadow-xl hover:scale-105 transform duration-200"
                            >
                                Setup Service
                            </button>
                        </div>
                    )}
                </div>
            )}


            {/* Preview Service Modal */}
            {
                previewingService && (
                    <div
                        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4 overflow-y-auto"
                        onClick={(e) => {
                            if (e.target === e.currentTarget) {
                                setPreviewingService(null);
                            }
                        }}
                    >
                        <div className="bg-white rounded-xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                            {/* Header with Gradient */}
                            <div
                                className="flex-shrink-0 rounded-t-xl p-5 flex items-center justify-between"
                                style={{
                                    background:
                                        "linear-gradient(135deg, #0A84FF 0%, #00C2A8 100%)",
                                }}
                            >
                                <h2 className="text-xl font-bold text-white">
                                    Service Details
                                </h2>
                                <button
                                    onClick={() => setPreviewingService(null)}
                                    className="p-2 hover:bg-white/20 rounded-full transition-colors"
                                >
                                    <IoCloseOutline className="text-2xl text-white" />
                                </button>
                            </div>

                            {/* Scrollable Content */}
                            <div className="flex-1 overflow-y-auto p-6 bg-[#F3F7FA]">
                                <div className="space-y-5">
                                    {/* Service Images */}
                                    {previewingService.images &&
                                        previewingService.images.length > 0 && (
                                            <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                                <div className="flex items-center gap-2 mb-3">
                                                    <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                        image
                                                    </span>
                                                    <h3 className="text-sm font-semibold text-[#3A3A3A]">
                                                        Service Images
                                                    </h3>
                                                </div>
                                                <div className="grid grid-cols-1 gap-4">
                                                    {previewingService.images.map(
                                                        (image, index) => (
                                                            <div
                                                                key={index}
                                                                className="relative w-full rounded-lg overflow-hidden"
                                                            >
                                                                <img
                                                                    src={image.url}
                                                                    alt={`Service ${index + 1}`}
                                                                    className="w-full h-auto object-cover rounded-lg"
                                                                />
                                                            </div>
                                                        )
                                                    )}
                                                </div>
                                            </div>
                                        )}

                                    {/* Service Name */}
                                    <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                        <div className="flex items-center gap-2 mb-2">
                                            <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                design_services
                                            </span>
                                            <label className="block text-sm font-semibold text-[#3A3A3A]">
                                                Service Name
                                            </label>
                                        </div>
                                        <p className="text-base font-bold text-[#3A3A3A]">
                                            {previewingService.name}
                                        </p>
                                    </div>

                                    {/* Description */}
                                    {previewingService.description && (
                                        <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                            <div className="flex items-center gap-2 mb-2">
                                                <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                    description
                                                </span>
                                                <label className="block text-sm font-semibold text-[#3A3A3A]">
                                                    Description
                                                </label>
                                            </div>
                                            <p className="text-sm text-[#6B7280] leading-relaxed">
                                                {previewingService.description}
                                            </p>
                                        </div>
                                    )}

                                    {/* Machine Type */}
                                    {previewingService.machineType && (
                                        <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                            <div className="flex items-center gap-2 mb-2">
                                                <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                    precision_manufacturing
                                                </span>
                                                <label className="block text-sm font-semibold text-[#3A3A3A]">
                                                    Machine Type
                                                </label>
                                            </div>
                                            <p className="text-sm text-[#3A3A3A]">
                                                {previewingService.machineType}
                                            </p>
                                        </div>
                                    )}

                                    {/* Price */}
                                    <div className="grid grid-cols-1 gap-4">
                                        <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                            <div className="flex items-center gap-2 mb-2">
                                                <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                    payments
                                                </span>
                                                <label className="block text-sm font-semibold text-[#3A3A3A]">
                                                    Price <span className="text-xs font-normal text-gray-500">(Excluding traveling)</span>
                                                </label>
                                            </div>
                                            <p className="text-base font-semibold text-[#0A84FF]">
                                                ₹
                                                {previewingService.price?.toLocaleString(
                                                    "en-IN",
                                                    {
                                                        minimumFractionDigits: 2,
                                                        maximumFractionDigits: 2,
                                                    }
                                                )}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Category and Status in Grid */}
                                    <div className="grid grid-cols-2 gap-4">
                                        {previewingService.category && (
                                            <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                                <div className="flex items-center gap-2 mb-2">
                                                    <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                        category
                                                    </span>
                                                    <label className="block text-sm font-semibold text-[#3A3A3A]">
                                                        Category
                                                    </label>
                                                </div>
                                                <p className="text-sm text-[#3A3A3A]">
                                                    {previewingService.category}
                                                </p>
                                            </div>
                                        )}

                                        {/* Status */}
                                        <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                            <div className="flex items-center gap-2 mb-2">
                                                <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                    info
                                                </span>
                                                <label className="block text-sm font-semibold text-[#3A3A3A]">
                                                    Status
                                                </label>
                                            </div>
                                            <span
                                                className={`inline-block px-3 py-1 rounded-full text-xs font-semibold ${previewingService.status ===
                                                    "APPROVED"
                                                    ? "bg-green-100 text-green-700"
                                                    : previewingService.status ===
                                                        "PENDING"
                                                        ? "bg-yellow-100 text-yellow-700"
                                                        : previewingService.status ===
                                                            "REJECTED"
                                                            ? "bg-red-100 text-red-700"
                                                            : "bg-gray-100 text-gray-700"
                                                    }`}
                                            >
                                                {previewingService.status}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Skills */}
                                    {previewingService.skills &&
                                        previewingService.skills.length > 0 && (
                                            <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                                <div className="flex items-center gap-2 mb-3">
                                                    <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                        star
                                                    </span>
                                                    <label className="block text-sm font-semibold text-[#3A3A3A]">
                                                        Skills
                                                    </label>
                                                </div>
                                                <div className="flex flex-wrap gap-2">
                                                    {previewingService.skills.map(
                                                        (skill, idx) => (
                                                            <span
                                                                key={idx}
                                                                className="px-3 py-1.5 bg-[#0A84FF]/10 text-[#0A84FF] rounded-full text-xs font-medium"
                                                            >
                                                                {skill}
                                                            </span>
                                                        )
                                                    )}
                                                </div>
                                            </div>
                                        )}

                                    {/* Active Status */}
                                    <div className="bg-white rounded-xl p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
                                        <div className="flex items-center gap-2 mb-2">
                                            <span className="material-symbols-outlined text-[#00C2A8] text-lg">
                                                toggle_on
                                            </span>
                                            <label className="block text-sm font-semibold text-[#3A3A3A]">
                                                Active Status
                                            </label>
                                        </div>
                                        <span
                                            className={`inline-block px-3 py-1 rounded-full text-xs font-semibold ${previewingService.isActive
                                                ? "bg-green-100 text-green-700"
                                                : "bg-gray-100 text-gray-700"
                                                }`}
                                        >
                                            {previewingService.isActive
                                                ? "Active"
                                                : "Inactive"}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Footer with Actions */}
                            <form className="flex-shrink-0 border-t border-gray-100 bg-white p-5 flex gap-3 justify-start rounded-b-xl">
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleEditService(previewingService);
                                        setPreviewingService(null);
                                    }}
                                    className="bg-[#0A84FF] text-white py-3.5 px-6 rounded-lg hover:bg-[#005BBB] transition-colors flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.08)]"
                                    disabled={
                                        isAddingService || editingServiceId !== null
                                    }
                                >
                                    <span className="material-symbols-outlined text-base">
                                        edit
                                    </span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => {
                                        handleDeleteService(previewingService._id);
                                        setPreviewingService(null);
                                    }}
                                    className="bg-red-500 text-white py-3.5 px-6 rounded-lg hover:bg-red-600 transition-colors flex items-center justify-center shadow-[0_4px_12px_rgba(0,0,0,0.08)]"
                                    disabled={
                                        isAddingService || editingServiceId !== null
                                    }
                                >
                                    <span className="material-symbols-outlined text-base">
                                        delete
                                    </span>
                                </button>
                            </form>
                        </div>
                    </div>
                )
            }

            {/* Delete Service Confirmation Modal */}
            <ConfirmModal
                isOpen={showDeleteConfirm}
                onClose={() => {
                    setShowDeleteConfirm(false);
                    setServiceToDelete(null);
                }}
                onConfirm={handleDeleteConfirm}
                title="Delete Service"
                message="Are you sure you want to delete this service? This action cannot be undone and the service will be permanently removed from the database."
                confirmText="Yes, Delete"
                cancelText="Cancel"
                confirmColor="danger"
                isLoading={isDeleting}
            />

            {/* Document Preview Modal */}
            {previewDocModal && (
                <div 
                    onClick={(e) => {
                        if (e.target === e.currentTarget) setPreviewDocModal(null);
                    }}
                    className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/80 backdrop-blur-sm animate-fade-in overscroll-contain"
                >
                    <div className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-slate-100 flex flex-col max-h-[90vh] overscroll-contain">
                        <div className="p-4 sm:p-5 bg-gradient-to-r from-slate-900 to-indigo-950 text-white flex items-center justify-between">
                            <div className="flex items-center gap-3">
                                <div className="h-10 w-10 rounded-xl bg-white/10 flex items-center justify-center text-lg">
                                    <IoDocumentTextOutline />
                                </div>
                                <div>
                                    <h3 className="text-base font-bold">{previewDocModal.title}</h3>
                                    <p className="text-xs text-slate-300 font-medium">{previewDocModal.category || "Verified Document"}</p>
                                </div>
                            </div>
                            <button
                                type="button"
                                onClick={() => setPreviewDocModal(null)}
                                className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                            >
                                <IoCloseOutline className="text-2xl" />
                            </button>
                        </div>

                        {/* Page / Multi-side switcher if multiple images (e.g. Aadhaar Front & Back) */}
                        {previewDocModal.urls && previewDocModal.urls.length > 1 && (
                            <div className="bg-slate-100/90 border-b border-slate-200 px-4 py-2 flex items-center gap-2">
                                <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">Pages:</span>
                                {previewDocModal.urls.map((u, i) => (
                                    <button
                                        key={i}
                                        type="button"
                                        onClick={() => setPreviewDocIndex(i)}
                                        className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                                            previewDocIndex === i
                                                ? 'bg-blue-600 text-white shadow-xs'
                                                : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                                        }`}
                                    >
                                        {i === 0 ? "Side 1 (Front)" : i === 1 ? "Side 2 (Back)" : `Page ${i + 1}`}
                                    </button>
                                ))}
                            </div>
                        )}

                        <div className="flex-1 overflow-auto p-4 sm:p-6 bg-slate-50 flex items-center justify-center min-h-[300px]">
                            {(() => {
                                const currentUrl = (previewDocModal.urls && previewDocModal.urls.length > 0)
                                    ? (previewDocModal.urls[previewDocIndex] || previewDocModal.url)
                                    : previewDocModal.url;

                                if (currentUrl) {
                                    const isPdf = Boolean(previewDocModal.isPdf) || currentUrl.toLowerCase().includes('.pdf');
                                    return (
                                        <div className="w-full flex flex-col items-center justify-center">
                                            {isPdf ? (
                                                <div className="w-full flex flex-col items-center space-y-3">
                                                    <iframe
                                                        src={currentUrl}
                                                        title={previewDocModal.title}
                                                        className="w-full h-[450px] rounded-xl border border-slate-200 bg-white"
                                                    />
                                                    <a
                                                        href={currentUrl}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="text-xs text-blue-600 hover:underline font-semibold flex items-center gap-1"
                                                    >
                                                        <IoOpenOutline /> Click here if PDF does not load in your mobile browser
                                                    </a>
                                                </div>
                                            ) : (
                                                <div className="relative max-h-[55vh] flex items-center justify-center overflow-hidden rounded-xl border border-slate-200/80 bg-white shadow-sm p-1.5 w-full">
                                                    <img
                                                        src={currentUrl}
                                                        alt={previewDocModal.title}
                                                        className="max-h-[50vh] max-w-full object-contain rounded-lg"
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    );
                                }

                                return (
                                    <div className="max-w-md w-full bg-white rounded-2xl p-6 border border-slate-200 shadow-sm text-center space-y-3.5">
                                        <div className="w-16 h-16 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-3xl mx-auto shadow-2xs">
                                            <IoDocumentTextOutline />
                                        </div>
                                        <div>
                                            <span className="text-[10px] font-black uppercase tracking-wider text-amber-700 bg-amber-50 px-2.5 py-1 rounded-full border border-amber-200">
                                                Digital Copy Not Uploaded
                                            </span>
                                            <h4 className="text-base font-extrabold text-slate-900 mt-2">{previewDocModal.title}</h4>
                                            <p className="text-xs text-slate-500 font-medium mt-1">{previewDocModal.category || "Government Identification Proof"}</p>
                                        </div>
                                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-100 text-left text-xs space-y-1.5">
                                            <div className="flex justify-between">
                                                <span className="text-slate-400 font-medium">Expert Name:</span>
                                                <span className="font-bold text-slate-800">{vendor?.name || profileData.name || "Verified Professional"}</span>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-slate-400 font-medium">Expert ID:</span>
                                                <span className="font-mono font-bold text-blue-600">{vendor?.expertId || "EXP-ACTIVE"}</span>
                                            </div>
                                            <div className="flex justify-between">
                                                <span className="text-slate-400 font-medium">Verification Status:</span>
                                                <span className="font-bold text-emerald-600">Verified on Record</span>
                                            </div>
                                        </div>
                                        <p className="text-[11px] text-slate-400 leading-normal">
                                            This document was verified for your account, but no digital scan file is currently stored on your cloud profile.
                                        </p>
                                    </div>
                                );
                            })()}
                        </div>

                        <div className="p-4 bg-white border-t border-slate-100 flex items-center justify-between">
                            <span className="text-xs text-slate-500 font-medium">
                                {previewDocModal.uploadedAt ? `Uploaded on ${new Date(previewDocModal.uploadedAt).toLocaleDateString()}` : "Document on Record"}
                            </span>
                            <div className="flex items-center gap-2">
                                {(() => {
                                    const currentUrl = (previewDocModal.urls && previewDocModal.urls.length > 0)
                                        ? (previewDocModal.urls[previewDocIndex] || previewDocModal.url)
                                        : previewDocModal.url;
                                    return currentUrl ? (
                                        <a
                                            href={currentUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="px-4 py-2 bg-[#0A84FF] hover:bg-blue-600 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs"
                                        >
                                            <IoOpenOutline className="text-sm" /> Open in New Tab
                                        </a>
                                    ) : null;
                                })()}
                                <button
                                    type="button"
                                    onClick={() => setPreviewDocModal(null)}
                                    className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Delete Bank Account Guard Modal ("One Should Be There") */}
            {deleteGuardModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/80 backdrop-blur-sm animate-fade-in">
                    <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-slate-100 text-center space-y-4">
                        <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center text-3xl mx-auto shadow-xs">
                            <IoWarningOutline />
                        </div>
                        <div>
                            <h3 className="text-lg font-black text-slate-900">
                                At Least One Bank Account Required
                            </h3>
                            <p className="text-xs text-slate-600 mt-2 leading-relaxed">
                                To receive survey bookings and payouts, your profile must always have at least one active bank account. You cannot delete your only registered account.
                            </p>
                        </div>
                        <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200/80 text-left text-xs text-amber-900 space-y-1">
                            <p className="font-bold flex items-center gap-1">
                                <IoShieldCheckmarkOutline className="text-amber-600 text-sm" /> What you can do:
                            </p>
                            <p className="text-[11px] text-amber-800">
                                1. Click <strong>Edit Details</strong> to update account holder, number, or IFSC.
                            </p>
                            <p className="text-[11px] text-amber-800">
                                2. Click <strong>+ Add Another Account</strong> to add a replacement account before deleting.
                            </p>
                        </div>
                        <div className="flex gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => {
                                    setDeleteGuardModal(false);
                                    handleAddBankAccount();
                                }}
                                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                            >
                                + Add Another Account
                            </button>
                            <button
                                type="button"
                                onClick={() => setDeleteGuardModal(false)}
                                className="px-4 py-3 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
                            >
                                Got it
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Groundwater Survey FAQs & Disclaimer (at the very bottom of profile) */}
            <div className="mb-6">
                <GroundwaterSurveyFAQSection />
            </div>
        </PageContainer>
    );
}

/* -------------------- REUSABLE COMPONENTS -------------------- */

function StatItem({ icon, label, value, subValue, color, bgColor }) {
    const Icon = icon;
    return (
        <div className="bg-white p-3.5 sm:p-4 rounded-2xl shadow-sm border border-gray-100 flex items-center gap-3 sm:gap-4 min-w-0">
            <div className={`h-11 w-11 sm:h-12 sm:w-12 rounded-xl flex items-center justify-center shrink-0 ${bgColor}`}>
                <Icon className={`text-lg sm:text-xl ${color}`} />
            </div>
            <div className="min-w-0 flex-1">
                <p className="text-[10px] sm:text-[11px] font-bold text-gray-400 uppercase tracking-wider leading-tight truncate">{label}</p>
                <p className="text-xl sm:text-2xl font-black text-gray-900 leading-tight mt-0.5 truncate">{value}</p>
                <p className="text-[10px] sm:text-[11px] font-medium text-gray-500 mt-0.5 truncate">{subValue}</p>
            </div>
        </div>
    );
}

function InfoField({ icon, label, value, isEditing, onChange, type = "text", options, placeholder = "Select Value", maxLength }) {
    const Icon = icon;
    const formattedOptions = options ? options.map(opt => (typeof opt === 'object' ? opt : { value: opt, label: opt })) : [];

    return (
        <div className="space-y-1.5">
            <label className="text-[11px] sm:text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                <Icon className="text-xs sm:text-sm text-gray-400" />
                {label}
            </label>
            {isEditing ? (
                type === "select" ? (
                    <CustomDropdown
                        options={formattedOptions}
                        value={value || ""}
                        onChange={(val) => {
                            const selectedVal = typeof val === 'object' && val?.target ? val.target.value : val;
                            onChange(selectedVal);
                        }}
                        placeholder={placeholder}
                    />
                ) : (
                    <input
                        type={type}
                        value={value || ""}
                        maxLength={maxLength}
                        onChange={(e) => onChange(e.target.value)}
                        onWheel={(e) => type === "number" && e.target.blur()}
                        className="w-full bg-gray-50 border border-gray-200 rounded-xl px-4 py-3 text-sm font-semibold text-gray-800 focus:outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100 transition-all"
                    />
                )
            ) : (
                <div className="px-0.5">
                    <p className="text-sm sm:text-base font-bold text-gray-800 break-all">{value || "Not specified"}</p>
                </div>
            )}
        </div>
    );
}

function InfoRow({
    icon,
    label,
    value,
    isEditing,
    onChange,
    disabled,
    type = "text",
}) {
    const IconComponent = icon;
    return (
        <div className="flex items-start gap-3 sm:gap-4 p-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gray-50 shrink-0">
                <IconComponent className="text-lg text-gray-400" />
            </div>
            <div className="flex flex-col flex-1 min-w-0">
                <span className="text-[11px] text-gray-400 font-bold uppercase tracking-wider">
                    {label}
                </span>
                {isEditing ? (
                    <input
                        type={type}
                        value={value || ""}
                        onChange={onChange}
                        onWheel={(e) => type === "number" && e.target.blur()}
                        disabled={disabled}
                        className="w-full mt-1 text-sm font-semibold text-gray-800 bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 outline-none focus:border-blue-500"
                    />
                ) : (
                    <span className="text-sm sm:text-base font-bold text-gray-800 mt-0.5 break-all">
                        {value || "Not provided"}
                    </span>
                )}
            </div>
        </div>
    );
}

function ActionRow({ icon, label, isLogout, onClick }) {
    const IconComponent = icon;
    return (
        <div
            onClick={onClick}
            className="flex h-14 w-full cursor-pointer items-center justify-between gap-4 rounded-2xl bg-white p-4 shadow-sm border border-gray-100 hover:shadow-md hover:-translate-y-0.5 transition-all group"
        >
            <div className="flex items-center gap-4">
                <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl shrink-0 ${isLogout ? "bg-red-50" : "bg-gray-50"
                        }`}
                >
                    <IconComponent
                        className={`text-xl ${isLogout ? "text-red-500" : "text-gray-600 group-hover:text-blue-500 transition-colors"
                            }`}
                    />
                </div>
                <p
                    className={`text-sm font-black ${isLogout ? "text-red-600" : "text-gray-800"
                        }`}
                >
                    {label}
                </p>
            </div>
            <IoChevronForwardOutline className="text-xl text-gray-300 group-hover:text-gray-500" />
        </div>
    );
}

function InfoBlock({ label, value }) {
    return (
        <div className="bg-gray-50/50 p-3 rounded-xl border border-gray-100">
            <p className="text-[10px] uppercase font-bold text-gray-400 mb-1">{label}</p>
            <p className="text-sm font-bold text-gray-800">{value || "Not provided"}</p>
        </div>
    );
}

function DocumentCard({ title, category, doc, onPreview, onReupload, uploading, verified }) {
    const fileInputRef = useRef(null);
    const hasFile = Boolean(doc?.url);
    const status = doc?.status === 'REJECTED'
        ? { label: 'Re-upload Needed', style: 'text-rose-700 bg-rose-50 border-rose-200/60' }
        : !hasFile
        ? { label: 'Not Uploaded', style: 'text-slate-600 bg-slate-100 border-slate-200' }
        : verified
        ? { label: 'Verified', style: 'text-emerald-700 bg-emerald-50 border-emerald-200/60' }
        : { label: 'Uploaded', style: 'text-blue-700 bg-blue-50 border-blue-200/60' };
    const uploadLabel = hasFile ? 'Re-upload' : 'Upload';
    const dateStr = doc?.uploadedAt
        ? `Uploaded ${new Date(doc.uploadedAt).toLocaleDateString()}`
        : (hasFile ? "Document on file" : "No file yet");

    return (
        <div
            onClick={hasFile ? onPreview : undefined}
            className="flex flex-wrap items-center p-3.5 bg-slate-50/90 hover:bg-blue-50/30 hover:border-blue-300 rounded-2xl border border-slate-200/80 gap-3 group transition-all shadow-2xs hover:shadow-xs cursor-pointer"
        >
            <div className="h-11 w-11 rounded-xl bg-blue-100 text-blue-600 group-hover:bg-blue-600 group-hover:text-white flex items-center justify-center shrink-0 text-xl transition-colors shadow-2xs">
                <IoDocumentTextOutline />
            </div>
            <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                    <p className="text-xs font-extrabold text-slate-800 group-hover:text-blue-600 transition-colors break-words">
                        {title}
                    </p>
                    {category && (
                        <span className="text-[9px] font-bold text-slate-500 bg-slate-200/70 px-1.5 py-0.5 rounded">
                            {category}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                    <span className="text-[10px] text-slate-400 truncate">
                        {dateStr}
                    </span>
                    <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded border flex items-center gap-0.5 shrink-0 ${status.style}`}>
                        {hasFile && <IoCheckmarkCircle className="text-[10px]" />} {status.label}
                    </span>
                </div>
            </div>
            <div className="flex items-center justify-end gap-1.5 w-full">
                {onReupload && (
                    <>
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*,.pdf"
                            className="hidden"
                            onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) onReupload(file);
                                e.target.value = "";
                            }}
                        />
                        <button
                            type="button"
                            disabled={uploading}
                            onClick={(e) => {
                                e.stopPropagation();
                                fileInputRef.current?.click();
                            }}
                            className="px-2.5 py-1 text-xs font-bold text-amber-700 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-xl transition flex items-center gap-1 shadow-2xs cursor-pointer disabled:opacity-50"
                            title={`${uploadLabel} Document`}
                        >
                            <IoCloudUploadOutline className="text-sm" /> {uploading ? "..." : uploadLabel}
                        </button>
                    </>
                )}
                {hasFile && (
                    <button
                    type="button"
                    onClick={(e) => {
                        e.stopPropagation();
                        onPreview();
                    }}
                    className="px-3 py-1 text-xs font-bold text-blue-600 bg-white border border-blue-200/80 group-hover:bg-blue-600 group-hover:text-white group-hover:border-blue-600 rounded-xl transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
                    title="View Document"
                >
                    <IoEyeOutline className="text-sm" /> View
                </button>
                )}
            </div>
        </div>
    );
}