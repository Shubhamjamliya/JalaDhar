import { pendingSections } from "../../../utils/profileSections";
import { useState, useEffect } from "react";
import { GoogleMap, Marker, Polygon } from '@react-google-maps/api';
import { useGoogleMaps } from '../../../hooks/useGoogleMaps';
import { useParams, useNavigate } from "react-router-dom";
import {
    IoArrowBackOutline,
    IoCheckmarkCircleOutline,
    IoCloseCircleOutline,
    IoBanOutline,
    IoCheckmarkOutline,
    IoLocationOutline,
    IoCallOutline,
    IoMailOutline,
    IoTimeOutline,
    IoDocumentTextOutline,
    IoImageOutline,
    IoLockClosedOutline,
} from "react-icons/io5";
import { getVendorDetails, requestVendorCorrection, approveVendor, rejectVendor, deactivateVendor, activateVendor } from "../../../services/adminApi";
import { adminGetZones, adminGetCities, adminUpdateVendorZones } from "../../../services/zoneApi";
import { useAdminAuth } from "../../../contexts/AdminAuthContext";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";
import { hasAdminPermission } from "../../../utils/permissionUtils";
import { getExpertLiveStatus, formatWorkingDays, formatWorkingHours } from "../../../utils/availabilityUtils";
import ConfirmModal from "../../shared/components/ConfirmModal";
import InputModal from "../../shared/components/InputModal";
import CorrectionRequestModal from "../admin-component/CorrectionRequestModal";
import AccountStatusSelect from "../admin-component/AccountStatusSelect";
import AgreementCard from "../admin-component/AgreementCard";
import { grantVendorActivation } from "../../../services/adminApi";
import { getCorrectionSectionLabel } from "../../../utils/correctionSections";
import CustomDropdown from "../../shared/components/CustomDropdown";
import { CITY_ZONE_MATCHING_ENABLED } from "../../../utils/featureFlags";
import { useDefaultServiceRadius, toRadiusValue } from "../../../hooks/useServiceRadius";


export default function AdminVendorDetails() {
    const defaultRadiusKm = useDefaultServiceRadius();
    const { vendorId } = useParams();
    const navigate = useNavigate();
    const { admin: currentAdmin } = useAdminAuth();
    const canApproveVendors = hasAdminPermission(currentAdmin, "can_approve_vendors");
    const [vendor, setVendor] = useState(null);
    const [statistics, setStatistics] = useState(null);
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(false);
    const toast = useToast();
    const [showApproveConfirm, setShowApproveConfirm] = useState(false);
    const [showRejectInput, setShowRejectInput] = useState(false);
    const [showCorrection, setShowCorrection] = useState(false);
    const [showRejectConfirm, setShowRejectConfirm] = useState(false);
    const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false);
    const [showActivateConfirm, setShowActivateConfirm] = useState(false);
    const [rejectionReason, setRejectionReason] = useState("");
    const [allZones, setAllZones] = useState([]);
    const [allCities, setAllCities] = useState([]);
    const [selectedCityId, setSelectedCityId] = useState("");
    const [coverAllCityZones, setCoverAllCityZones] = useState(true);
    const [selectedPrimaryZone, setSelectedPrimaryZone] = useState("");
    const [selectedAdditionalZones, setSelectedAdditionalZones] = useState([]);
    const [savingZones, setSavingZones] = useState(false);

    const { isLoaded } = useGoogleMaps();

    useEffect(() => {
        loadVendorDetails();
        Promise.all([
            adminGetZones().catch(() => null),
            adminGetCities().catch(() => null),
        ]).then(([zonesRes, citiesRes]) => {
            if (zonesRes?.success) setAllZones(zonesRes.data?.zones || []);
            if (citiesRes?.success) setAllCities(citiesRes.data?.cities || []);
        });
    }, [vendorId]);

    const loadVendorDetails = async () => {
        try {
            setLoading(true);
            const response = await getVendorDetails(vendorId);

            if (response.success) {
                const v = response.data.vendor;
                setVendor(v);
                setSelectedCityId(v?.cityId?._id || v?.cityId || "");
                setCoverAllCityZones(v?.coverAllCityZones !== undefined ? v.coverAllCityZones : true);
                setSelectedPrimaryZone(v?.zoneId?._id || v?.zoneId || "");
                setSelectedAdditionalZones((v?.additionalZoneIds || []).map(z => z?._id || z));
                setStatistics(response.data.statistics);
            } else {
                toast.showError(response.message || "Failed to load expert details");
            }
        } catch (err) {
            console.error("Load vendor details error:", err);
            handleApiError(err, "Failed to load expert details");
        } finally {
            setLoading(false);
        }
    };

    const handleApprove = () => {
        setShowApproveConfirm(true);
    };

    const handleApproveConfirm = async () => {
        setShowApproveConfirm(false);
        const loadingToast = toast.showLoading("Approving expert...");
        try {
            setActionLoading(true);
            const response = await approveVendor(vendorId);

            if (response.success) {
                toast.dismissToast(loadingToast);
                toast.showSuccess("Expert approved successfully!");
                await loadVendorDetails();
            } else {
                toast.dismissToast(loadingToast);
                toast.showError(response.message || "Failed to approve expert");
            }
        } catch (err) {
            console.error("Approve vendor error:", err);
            toast.dismissToast(loadingToast);
            handleApiError(err, "Failed to approve expert. Please try again.");
        } finally {
            setActionLoading(false);
        }
    };

    const handleCorrectionSubmit = async (data) => {
        const loadingToast = toast.showLoading("Requesting correction...");
        try {
            const response = await requestVendorCorrection(vendorId, data);
            toast.dismissToast(loadingToast);
            toast.showSuccess(response.message || "Correction requested");
            setShowCorrection(false);
            await loadVendorDetails();
        } catch (err) {
            toast.dismissToast(loadingToast);
            toast.showError(err.response?.data?.message || "Could not request correction");
        }
    };

    const handleReject = () => {
        setRejectionReason("");
        setShowRejectInput(true);
    };

    const handleRejectionReasonSubmit = (reason) => {
        setRejectionReason(reason);
        setShowRejectInput(false);
        setShowRejectConfirm(true);
    };

    const handleRejectConfirm = async () => {
        setShowRejectConfirm(false);
        const loadingToast = toast.showLoading("Rejecting expert...");
        try {
            setActionLoading(true);
            const response = await rejectVendor(vendorId, rejectionReason);

            if (response.success) {
                toast.dismissToast(loadingToast);
                toast.showSuccess("Expert rejected successfully!");
                setRejectionReason("");
                await loadVendorDetails();
            } else {
                toast.dismissToast(loadingToast);
                toast.showError(response.message || "Failed to reject expert");
            }
        } catch (err) {
            console.error("Reject vendor error:", err);
            toast.dismissToast(loadingToast);
            handleApiError(err, "Failed to reject expert. Please try again.");
        } finally {
            setActionLoading(false);
        }
    };

    const handleDeactivate = () => {
        setShowDeactivateConfirm(true);
    };

    const handleDeactivateConfirm = async () => {
        setShowDeactivateConfirm(false);
        const loadingToast = toast.showLoading("Deactivating expert...");
        try {
            setActionLoading(true);
            const response = await deactivateVendor(vendorId);

            if (response.success) {
                toast.dismissToast(loadingToast);
                toast.showSuccess("Expert deactivated successfully!");
                await loadVendorDetails();
            } else {
                toast.dismissToast(loadingToast);
                toast.showError(response.message || "Failed to deactivate expert");
            }
        } catch (err) {
            console.error("Deactivate vendor error:", err);
            toast.dismissToast(loadingToast);
            handleApiError(err, "Failed to deactivate expert. Please try again.");
        } finally {
            setActionLoading(false);
        }
    };

    const handleActivate = () => {
        setShowActivateConfirm(true);
    };

    const handleActivateConfirm = async () => {
        setShowActivateConfirm(false);
        const loadingToast = toast.showLoading("Activating expert...");
        try {
            setActionLoading(true);
            const response = await activateVendor(vendorId);

            if (response.success) {
                toast.dismissToast(loadingToast);
                toast.showSuccess("Expert activated successfully!");
                await loadVendorDetails();
            } else {
                toast.dismissToast(loadingToast);
                toast.showError(response.message || "Failed to activate expert");
            }
        } catch (err) {
            console.error("Activate vendor error:", err);
            toast.dismissToast(loadingToast);
            handleApiError(err, "Failed to activate expert. Please try again.");
        } finally {
            setActionLoading(false);
        }
    };

    const formatDate = (dateString) => {
        if (!dateString) return "N/A";
        const date = new Date(dateString);
        return date.toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
    };

    const formatAddress = (address) => {
        if (!address) return "N/A";
        const parts = [];
        if (address.street) parts.push(address.street);
        if (address.city) parts.push(address.city);
        if (address.state) parts.push(address.state);
        if (address.pincode) parts.push(address.pincode);

        const structuredAddress = parts.join(", ");
        if (structuredAddress) return structuredAddress;

        if (address.geoLocation && address.geoLocation.formattedAddress) {
            return address.geoLocation.formattedAddress;
        }

        return "N/A";
    };

    if (loading) {
        return (
            <div className="w-full min-h-[50vh] flex items-center justify-center py-12">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#0A84FF] mx-auto mb-4"></div>
                    <p className="text-gray-600">Loading expert details...</p>
                </div>
            </div>
        );
    }

    if (!vendor) {
        return (
            <div className="w-full min-h-[50vh] flex items-center justify-center py-12">
                <div className="text-center">
                    <p className="text-red-600 mb-4">Expert not found</p>
                    <button
                        onClick={() => navigate("/admin/vendors")}
                        className="px-4 py-2 bg-[#0A84FF] text-white rounded-lg hover:bg-[#005BBB] transition-colors"
                    >
                        Back to Experts
                    </button>
                </div>
            </div>
        );
    }

    const liveStatus = getExpertLiveStatus(vendor);

    return (
        <>
            <div className="min-h-[calc(100vh-5rem)]">
                {/* Back Button */}
                <button
                    onClick={() => navigate("/admin/vendors")}
                    className="mb-4 flex items-center gap-2 text-[#0A84FF] hover:text-[#005BBB] transition-colors"
                >
                    <IoArrowBackOutline className="text-xl" />
                    <span>Back to Experts</span>
                </button>

                {/* Header */}
                <div className="bg-white rounded-[12px] p-6 mb-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                    <div className="flex items-start justify-between gap-4 mb-4">
                        <div className="flex items-center gap-4">
                            {(vendor.documents?.profilePicture?.url || vendor.profilePicture) && (
                                <a
                                    href={vendor.documents?.profilePicture?.url || vendor.profilePicture}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title="View Expert Passport Photo / Selfie"
                                    className="shrink-0"
                                >
                                    <img
                                        src={vendor.documents?.profilePicture?.url || vendor.profilePicture}
                                        alt={vendor.name}
                                        className="w-16 h-16 rounded-xl object-cover border border-gray-200 shadow-xs hover:opacity-90 transition-opacity"
                                    />
                                </a>
                            )}
                            <div>
                                <h1 className="text-2xl md:text-3xl font-bold text-gray-800 mb-2">
                                    {vendor.name}
                                </h1>
                        <div className="flex items-center gap-2 flex-wrap">
                                {(() => {
                                    const expertId = vendor.expertId || (vendor._id ? `EXP-${vendor._id.toString().slice(-6).toUpperCase()}` : null);
                                    return expertId ? (
                                        <span className="px-3 py-1 rounded-[6px] text-sm font-bold bg-indigo-100 text-indigo-800">
                                            Expert ID: {expertId}
                                        </span>
                                    ) : null;
                                })()}
                                <span
                                    className={`px-3 py-1 rounded-[6px] text-sm font-semibold ${vendor.isApproved
                                        ? "bg-green-100 text-green-700"
                                        : vendor.verificationStatus === 'INCOMPLETE'
                                        ? "bg-amber-100 text-amber-800"
                                        : "bg-yellow-100 text-yellow-700"
                                        }`}
                                >
                                    {vendor.isApproved
                                        ? "Approved"
                                        : vendor.verificationStatus === 'INCOMPLETE'
                                        ? "Profile Incomplete"
                                        : vendor.verificationStatus === 'AWAITING_ACTIVATION'
                                        ? "Signed, Awaiting Activation"
                                        : vendor.verificationStatus === 'VERIFIED_PENDING_AGREEMENT'
                                        ? "Awaiting Expert Agreement"
                                        : vendor.verificationStatus === 'MORE_DOCS_NEEDED'
                                        ? "Correction Requested"
                                        : vendor.verificationStatus === 'REJECTED'
                                        ? "Rejected"
                                        : "Pending Approval"}
                                </span>
                                <span
                                    className={`px-3 py-1 rounded-[6px] text-sm font-semibold ${vendor.isActive
                                        ? "bg-blue-100 text-blue-700"
                                        : "bg-red-100 text-red-700"
                                        }`}
                                >
                                    {vendor.isActive ? "Active" : "Inactive"}
                                </span>
                                <span
                                    className={`px-3 py-1 rounded-[6px] text-sm font-bold flex items-center gap-1.5 border ${
                                        liveStatus.status === 'ONLINE'
                                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                            : liveStatus.status === 'PAUSED'
                                            ? "bg-amber-50 text-amber-800 border-amber-200"
                                            : "bg-slate-100 text-slate-700 border-slate-200"
                                    }`}
                                >
                                    <span
                                        className={`w-2 h-2 rounded-full ${
                                            liveStatus.status === 'ONLINE'
                                                ? "bg-emerald-500 animate-pulse"
                                                : liveStatus.status === 'PAUSED'
                                                ? "bg-amber-500"
                                                : "bg-slate-400"
                                        }`}
                                    />
                                    <span>Live: {liveStatus.label}</span>
                                </span>
                                {vendor.isEmailVerified && (
                                    <span className="px-3 py-1 rounded-[6px] text-sm font-semibold bg-blue-100 text-blue-700">
                                        Email Verified
                                    </span>
                                )}
                                </div>
                        </div>
                        </div>
                    </div>


                    {/* Contact Info */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        <div className="flex items-center gap-2 text-sm text-[#4A4A4A]">
                            <IoMailOutline className="text-base" />
                            <span>{vendor.email || "Email not added yet"}</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-[#4A4A4A]">
                            <IoCallOutline className="text-base" />
                            <span>{vendor.phone}</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-[#4A4A4A]">
                            <IoLocationOutline className="text-base" />
                            <span>{formatAddress(vendor.address)}</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-[#4A4A4A]">
                            <IoTimeOutline className="text-base" />
                            <span>Registered: {formatDate(vendor.createdAt)}</span>
                        </div>
                    </div>

                    {/* Actions */}
                    <div className="flex flex-wrap gap-2 pt-4 border-t border-gray-100">
                        <AccountStatusSelect type="vendors" account={vendor} onChanged={loadVendorDetails} />
                        {vendor.verificationStatus === 'AWAITING_ACTIVATION' && canApproveVendors && (
                            <button
                                type="button"
                                onClick={async () => {
                                    try {
                                        await grantVendorActivation(vendor._id);
                                        toast.showSuccess("Expert activated");
                                        await loadVendorDetails();
                                    } catch (err) {
                                        handleApiError(err, "Failed to activate expert");
                                    }
                                }}
                                className="px-4 py-2 bg-green-600 text-white text-sm font-semibold rounded-[8px] hover:bg-green-700 cursor-pointer"
                            >
                                Grant Activation
                            </button>
                        )}
                        {vendor.verificationStatus === 'INCOMPLETE' ? (
                            <button
                                onClick={() => navigate(`/admin/notifications/broadcast?vendorId=${vendor._id}&vendorName=${encodeURIComponent(vendor.name || '')}&missing=${encodeURIComponent(pendingSections(vendor.profileCompletion))}`)}
                                className="px-4 py-2 bg-amber-500 text-white text-sm font-semibold rounded-[8px] hover:bg-amber-600 transition-colors flex items-center gap-2 cursor-pointer"
                            >
                                Send Completion Reminder
                            </button>
                        ) : !vendor.isApproved && !['VERIFIED_PENDING_AGREEMENT', 'AWAITING_ACTIVATION'].includes(vendor.verificationStatus) && (
                            canApproveVendors ? (
                                <>
                                    <button
                                        onClick={handleApprove}
                                        disabled={actionLoading}
                                        className="px-4 py-2 bg-green-600 text-white text-sm font-semibold rounded-[8px] hover:bg-green-700 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        <IoCheckmarkCircleOutline className="text-base" />
                                        {actionLoading ? "Processing..." : "Approve Expert"}
                                    </button>
                                    <button
                                        onClick={() => setShowCorrection(true)}
                                        disabled={actionLoading}
                                        className="px-4 py-2 bg-amber-500 text-white text-sm font-semibold rounded-[8px] hover:bg-amber-600 transition-colors cursor-pointer disabled:opacity-50"
                                    >
                                        Request Correction
                                    </button>
                                    <button
                                        onClick={handleReject}
                                        disabled={actionLoading}
                                        className="px-4 py-2 bg-red-600 text-white text-sm font-semibold rounded-[8px] hover:bg-red-700 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        <IoCloseCircleOutline className="text-base" />
                                        {actionLoading ? "Processing..." : "Reject Expert"}
                                    </button>
                                </>
                            ) : (
                                <span className="px-3 py-2 bg-amber-50 text-amber-800 border border-amber-200/80 rounded-xl font-bold text-xs flex items-center gap-1.5" title="Requires Expert / Vendor KYC Approval permission">
                                    <IoLockClosedOutline className="text-sm text-amber-600" />
                                    Review Only (Approval Restricted)
                                </span>
                            )
                        )}

                        {vendor.isActive ? (
                            <button
                                onClick={handleDeactivate}
                                disabled={actionLoading}
                                className="px-4 py-2 bg-orange-600 text-white text-sm font-semibold rounded-[8px] hover:bg-orange-700 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <IoBanOutline className="text-base" />
                                {actionLoading ? "Processing..." : "Deactivate"}
                            </button>
                        ) : (
                            <button
                                onClick={handleActivate}
                                disabled={actionLoading}
                                className="px-4 py-2 bg-green-600 text-white text-sm font-semibold rounded-[8px] hover:bg-green-700 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                <IoCheckmarkOutline className="text-base" />
                                {actionLoading ? "Processing..." : "Activate"}
                            </button>
                        )}
                    </div>
                </div>

                <AgreementCard vendor={vendor} />

                {/* Statistics */}
                {statistics && (
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                        <div className="bg-white rounded-[12px] p-4 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                            <p className="text-xs text-[#4A4A4A] mb-1">Total Services</p>
                            <p className="text-2xl font-bold text-gray-800">{statistics.totalServices || 0}</p>
                        </div>
                        <div className="bg-white rounded-[12px] p-4 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                            <p className="text-xs text-[#4A4A4A] mb-1">Active Services</p>
                            <p className="text-2xl font-bold text-gray-800">{statistics.activeServices || 0}</p>
                        </div>
                        <div className="bg-white rounded-[12px] p-4 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                            <p className="text-xs text-[#4A4A4A] mb-1">Total Bookings</p>
                            <p className="text-2xl font-bold text-gray-800">{statistics.totalBookings || 0}</p>
                        </div>
                        <div className="bg-white rounded-[12px] p-4 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                            <p className="text-xs text-[#4A4A4A] mb-1">Completed</p>
                            <p className="text-2xl font-bold text-gray-800">{statistics.completedBookings || 0}</p>
                        </div>
                    </div>
                )}

                {/* Availability & Operating Shift Section */}
                <div className="bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)] mb-6 border border-gray-100">
                    <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                        <IoTimeOutline className="text-teal-600 text-xl" />
                        <span>Live Availability & Shift Schedule</span>
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        {/* Live Status Overview */}
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">Current Dispatch Status</p>
                            <div className="flex items-center gap-2">
                                <span className={`w-3 h-3 rounded-full ${
                                    liveStatus.status === 'ONLINE'
                                        ? 'bg-emerald-500 animate-pulse'
                                        : liveStatus.status === 'PAUSED'
                                        ? 'bg-amber-500'
                                        : 'bg-slate-400'
                                }`} />
                                <span className="text-base font-extrabold text-gray-900">
                                    {liveStatus.label}
                                </span>
                            </div>
                            <p className="text-xs text-gray-600 font-medium leading-relaxed">
                                {liveStatus.status === 'ONLINE'
                                    ? 'Expert is on-duty and actively receiving instant survey bookings.'
                                    : liveStatus.status === 'PAUSED'
                                    ? `Expert has paused new bookings (${vendor.pauseReason || 'Break'}). Auto-resumes tomorrow.`
                                    : 'Expert is currently offline or outside active shift hours.'}
                            </p>
                        </div>

                        {/* Working Days */}
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">Working Days</p>
                            <p className="text-sm font-extrabold text-gray-900">
                                {formatWorkingDays(vendor.workingDays)}
                            </p>
                            <div className="flex flex-wrap gap-1 mt-1">
                                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day => {
                                    const isActive = (vendor.workingDays || ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]).includes(day);
                                    return (
                                        <span
                                            key={day}
                                            className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                                                isActive
                                                    ? "bg-teal-100 text-teal-800"
                                                    : "bg-gray-200 text-gray-400"
                                            }`}
                                        >
                                            {day}
                                        </span>
                                    );
                                })}
                            </div>
                        </div>

                        {/* Working Hours & Last Online Activity */}
                        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2">
                            <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">Shift Working Hours</p>
                            <p className="text-sm font-extrabold text-gray-900 flex items-center gap-1.5">
                                <IoTimeOutline className="text-teal-600" />
                                <span>{formatWorkingHours(vendor.workingHours)}</span>
                            </p>
                            <div className="pt-1 text-xs text-gray-500 space-y-0.5 border-t border-gray-200">
                                {vendor.lastOnlineAt && (
                                    <p>Last Online: <span className="font-semibold text-gray-700">{formatDate(vendor.lastOnlineAt)}</span></p>
                                )}
                                {vendor.lastOfflineAt && (
                                    <p>Last Offline: <span className="font-semibold text-gray-700">{formatDate(vendor.lastOfflineAt)}</span></p>
                                )}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Location Section */}
                <div className="bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)] mb-6">
                    <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                        <IoLocationOutline className="text-red-500" />
                        Location Details
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <div className="md:col-span-1 space-y-4">
                            <div>
                                <p className="text-xs font-bold text-gray-500 uppercase mb-1">Registered Address</p>
                                <p className="text-gray-800 text-sm">{formatAddress(vendor.address)}</p>
                            </div>

                            {vendor.address?.geoLocation?.formattedAddress && (
                                <div>
                                    <p className="text-xs font-bold text-gray-500 uppercase mb-1">Google Maps Address</p>
                                    <p className="text-gray-800 text-sm">{vendor.address.geoLocation.formattedAddress}</p>
                                </div>
                            )}

                            {vendor.address?.coordinates && (
                                <div className="pt-2">
                                    <a
                                        href={`https://www.google.com/maps/search/?api=1&query=${vendor.address.coordinates.lat},${vendor.address.coordinates.lng}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 text-sm text-blue-600 hover:text-blue-700 font-medium hover:underline"
                                    >
                                        View on Google Maps
                                        <IoArrowBackOutline className="rotate-180" />
                                    </a>
                                </div>
                            )}
                        </div>

                        <div className="md:col-span-2 h-64 rounded-xl overflow-hidden border border-gray-200 bg-gray-50">
                            {isLoaded && vendor.address?.coordinates ? (
                                <GoogleMap
                                    mapContainerStyle={{ width: '100%', height: '100%' }}
                                    center={{ lat: vendor.address.coordinates.lat, lng: vendor.address.coordinates.lng }}
                                    zoom={15}
                                    options={{
                                        disableDefaultUI: false,
                                        zoomControl: true,
                                        streetViewControl: false,
                                        mapTypeControl: false,
                                        fullscreenControl: true
                                    }}
                                >
                                    {vendor.zoneId?.coordinates?.length >= 3 && (
                                        <Polygon
                                            paths={vendor.zoneId.coordinates}
                                            options={{
                                                fillColor: '#2563EB',
                                                fillOpacity: 0.16,
                                                strokeColor: '#2563EB',
                                                strokeWeight: 2
                                            }}
                                        />
                                    )}
                                    <Marker position={{ lat: vendor.address.coordinates.lat, lng: vendor.address.coordinates.lng }} />
                                </GoogleMap>
                            ) : (
                                <div className="flex flex-col items-center justify-center h-full text-gray-400">
                                    <IoLocationOutline className="text-4xl mb-2 opacity-20" />
                                    <p className="text-sm">{!isLoaded ? "Loading Map..." : "No coordinates available"}</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>

                {/* Details Sections */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Bank Details */}
                    <div className="bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                        <h3 className="text-lg font-bold text-gray-800 mb-4">Bank Details</h3>
                        <div className="space-y-2 text-sm">
                            <p><span className="font-semibold">Account Holder:</span> {vendor.bankDetails?.accountHolderName || "N/A"}</p>
                            <p><span className="font-semibold">Account Number:</span> ****{vendor.bankDetails?.accountNumber?.slice(-4) || "N/A"}</p>
                            <p><span className="font-semibold">IFSC Code:</span> {vendor.bankDetails?.ifscCode || "N/A"}</p>
                            <p><span className="font-semibold">Bank Name:</span> {vendor.bankDetails?.bankName || "N/A"}</p>
                            {vendor.bankDetails?.branchName && (
                                <p><span className="font-semibold">Branch:</span> {vendor.bankDetails.branchName}</p>
                            )}
                        </div>
                    </div>

                    {/* Education & Experience */}
                    <div className="bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                        <h3 className="text-lg font-bold text-gray-800 mb-4">Education & Experience</h3>
                        <div className="space-y-4">
                            {vendor.educationalQualifications && vendor.educationalQualifications.length > 0 ? (
                                vendor.educationalQualifications.map((qual, index) => (
                                    <div key={index} className="text-sm p-3 bg-gray-50 rounded-lg">
                                        <p className="font-bold text-[#3A3A3A] mb-1">{qual.degree}</p>
                                        <p className="text-gray-600">{qual.institution}</p>
                                        <div className="flex gap-4 mt-1 text-xs text-gray-500">
                                            {qual.year && <span>Year: {qual.year}</span>}
                                            {qual.percentage && <span>Score: {qual.percentage}%</span>}
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <p className="text-sm text-gray-500">No qualifications provided</p>
                            )}

                            <div className="pt-2 border-t border-gray-100">
                                <p className="text-sm"><span className="font-semibold">Experience:</span> {vendor.experience || 0} years</p>
                                {vendor.experienceDetails && (
                                    <p className="text-sm mt-1 text-gray-600"><span className="font-semibold">Details:</span> {vendor.experienceDetails}</p>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Operational & Survey Capabilities */}
                    <div className="bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)] col-span-1 md:col-span-2">
                        <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                            <IoCheckmarkCircleOutline className="text-indigo-600" />
                            Survey Capabilities & Operational Details
                        </h3>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
                            {/* Equipment & Instruments */}
                            <div className="space-y-2">
                                <p className="text-xs font-bold text-gray-500 uppercase">Survey Equipment &amp; Instruments</p>
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                    {(() => {
                                        const rawInst = vendor.instruments || [];
                                        const list = Array.isArray(rawInst)
                                            ? rawInst.map(i => typeof i === 'object' ? (i.name || i.category) : i).filter(Boolean)
                                            : (typeof rawInst === 'string' && rawInst.trim() ? rawInst.split(',').map(s => s.trim()) : []);
                                        return list.length > 0 ? (
                                            list.map((item, idx) => (
                                                <span key={idx} className="px-2.5 py-1 bg-indigo-50 text-indigo-700 font-bold text-xs rounded-lg border border-indigo-100">
                                                    {item}
                                                </span>
                                            ))
                                        ) : (
                                            <span className="text-gray-400 italic text-xs">No equipment specified</span>
                                        );
                                    })()}
                                </div>
                            </div>

                            {/* Languages & GST */}
                            <div className="space-y-3">
                                <div>
                                    <p className="text-xs font-bold text-gray-500 uppercase mb-1">Languages Spoken</p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {Array.isArray(vendor.languages) && vendor.languages.length > 0 ? (
                                            vendor.languages.map((lang, idx) => (
                                                <span key={idx} className="px-2 py-0.5 bg-blue-50 text-blue-700 font-semibold text-xs rounded-md">
                                                    {lang}
                                                </span>
                                            ))
                                        ) : (
                                            <span className="text-gray-500 text-xs">English, Hindi</span>
                                        )}
                                    </div>
                                </div>
                                <div className="pt-2 border-t border-gray-100">
                                    <p className="text-xs font-bold text-gray-500 uppercase mb-1">Tax / GST Status</p>
                                    <p className="text-xs font-semibold text-gray-800">
                                        GST Registered: <span className="font-bold text-indigo-600">{vendor.isGstRegistered || (vendor.gstNumber ? "Yes" : "No")}</span>
                                    </p>
                                    {vendor.gstNumber && (
                                        <p className="text-xs font-mono font-bold text-gray-700 mt-0.5">GSTIN: {vendor.gstNumber}</p>
                                    )}
                                </div>
                            </div>

                            {/* Service Radius & Travel */}
                            <div className="space-y-2">
                                <p className="text-xs font-bold text-gray-500 uppercase">Coverage, City, Zone &amp; Travel</p>
                                <div className="space-y-1 text-xs text-gray-700">
                                    <p>
                                        <span className="font-semibold text-gray-500">Operating City:</span>{' '}
                                        <span className="font-bold text-slate-800">
                                            {vendor.cityId?.name
                                                ? `${vendor.cityId.name}${vendor.cityId.stateName ? ` (${vendor.cityId.stateName})` : ""}`
                                                : "Not set"}
                                        </span>
                                    </p>
                                    {vendor.cityId && (
                                        <p>
                                            <span className="font-semibold text-gray-500">City Coverage Mode:</span>{' '}
                                            <span className={`font-bold ${vendor.coverAllCityZones !== false ? "text-emerald-700" : "text-amber-700"}`}>
                                                {vendor.coverAllCityZones !== false
                                                    ? `All active zones in ${vendor.cityId.name || "city"}`
                                                    : "Specific zones only"}
                                            </span>
                                        </p>
                                    )}
                                    <p>
                                        <span className="font-semibold text-gray-500">Primary Zone:</span>{' '}
                                        <span className="font-bold text-blue-700">
                                            {vendor.zoneId?.displayName || vendor.zoneId?.name || "Unassigned"}
                                        </span>
                                    </p>
                                    {vendor.additionalZoneIds?.length > 0 && (
                                        <p>
                                            <span className="font-semibold text-gray-500">Additional Zones:</span>{' '}
                                            <span className="font-semibold">
                                                {vendor.additionalZoneIds.map(z => z.displayName || z.name || z).join(', ')}
                                            </span>
                                        </p>
                                    )}
                                    <p><span className="font-semibold text-gray-500">Service Radius:</span> <span className="font-bold">{toRadiusValue(vendor.serviceRadius, defaultRadiusKm)}</span></p>
                                    <p><span className="font-semibold text-gray-500">Map Location:</span> <span className="font-bold">{vendor.address?.coordinates?.lat ? "Set" : "Missing (not shown to customers)"}</span></p>
                                    <p><span className="font-semibold text-gray-500">Travel Rate:</span> <span className="font-bold text-gray-700">Platform Standard</span></p>
                                </div>

                                {CITY_ZONE_MATCHING_ENABLED && (allCities.length > 0 || allZones.length > 0) && (() => {
                                    const filteredCityZones = selectedCityId
                                        ? allZones.filter((z) => (z.cityId?._id || z.cityId) === selectedCityId)
                                        : [];
                                    return (
                                    <div className="pt-2 border-t border-gray-100 space-y-2.5">
                                        {allCities.length > 0 && (
                                            <div>
                                                <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                                                    Operating City
                                                </label>
                                                <CustomDropdown
                                                    size="xs"
                                                    searchable={allCities.length > 6}
                                                    searchPlaceholder="Search city..."
                                                    value={selectedCityId}
                                                    onChange={(nextCityId) => {
                                                        setSelectedCityId(nextCityId);
                                                        const validIds = new Set(
                                                            allZones
                                                                .filter((z) => (z.cityId?._id || z.cityId) === nextCityId)
                                                                .map((z) => z._id)
                                                        );
                                                        setSelectedPrimaryZone((prev) => (validIds.has(prev) ? prev : ""));
                                                        setSelectedAdditionalZones((prev) => prev.filter((id) => validIds.has(id)));
                                                    }}
                                                    options={[
                                                        { value: "", label: "-- No City Assigned --" },
                                                        ...allCities.map((c) => ({
                                                            value: c._id,
                                                            label: `${c.name}${c.stateName ? ` (${c.stateName})` : ""}${!c.isActive ? " [Inactive]" : ""}`,
                                                        })),
                                                    ]}
                                                    triggerClassName="rounded-lg border-gray-200"
                                                />
                                            </div>
                                        )}

                                        {selectedCityId && (
                                            <label className="flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={coverAllCityZones !== false}
                                                    onChange={(e) => setCoverAllCityZones(e.target.checked)}
                                                    className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                                />
                                                Cover all active zones in selected City
                                            </label>
                                        )}

                                        {filteredCityZones.length > 0 && (
                                            <div>
                                                <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                                                    Primary Zone
                                                </label>
                                                <CustomDropdown
                                                    size="xs"
                                                    searchable={filteredCityZones.length > 6}
                                                    searchPlaceholder="Search zone..."
                                                    value={selectedPrimaryZone}
                                                    onChange={(nextPrimary) => {
                                                        setSelectedPrimaryZone(nextPrimary);
                                                        setSelectedAdditionalZones((prev) => prev.filter((id) => id !== nextPrimary));
                                                    }}
                                                    options={[
                                                        { value: "", label: "-- Select Primary Zone --" },
                                                        ...filteredCityZones.map((z) => ({
                                                            value: z._id,
                                                            label: `${z.displayName || z.name}${!z.isActive ? ' (Inactive)' : z.pausedReason ? ` (Paused: ${z.pausedReason})` : ''}`,
                                                        })),
                                                    ]}
                                                    triggerClassName="rounded-lg border-gray-200"
                                                />
                                            </div>
                                        )}

                                        {filteredCityZones.some(z => z._id !== selectedPrimaryZone) && (
                                            <div>
                                                <label className="block text-[11px] font-bold text-gray-500 uppercase mb-1">
                                                    Additional Zones (Neighboring Coverage)
                                                </label>
                                                <div className="max-h-32 overflow-y-auto rounded-lg border border-gray-200 p-2 space-y-1 bg-gray-50/50">
                                                    {filteredCityZones
                                                        .filter(z => z._id !== selectedPrimaryZone)
                                                        .map(z => {
                                                            const checked = selectedAdditionalZones.includes(z._id);
                                                            return (
                                                                <label key={z._id} className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer hover:text-gray-900">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={checked}
                                                                        onChange={(e) => {
                                                                            const isChecked = e.target.checked;
                                                                            setSelectedAdditionalZones((prev) =>
                                                                                isChecked
                                                                                    ? [...new Set([...prev, z._id])]
                                                                                    : prev.filter((id) => id !== z._id)
                                                                            );
                                                                        }}
                                                                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                                                    />
                                                                    <span className="truncate">
                                                                        {z.displayName || z.name}
                                                                        {z.state ? ` (${z.state})` : ""}
                                                                        {!z.isActive ? " [Inactive]" : ""}
                                                                    </span>
                                                                </label>
                                                            );
                                                        })}
                                                </div>
                                            </div>
                                        )}

                                        <button
                                            type="button"
                                            disabled={savingZones}
                                            onClick={async () => {
                                                try {
                                                    setSavingZones(true);
                                                    const res = await adminUpdateVendorZones(vendorId, {
                                                        cityId: selectedCityId || null,
                                                        coverAllCityZones: coverAllCityZones !== false,
                                                        zoneId: selectedPrimaryZone || null,
                                                        additionalZoneIds: selectedAdditionalZones
                                                    });
                                                    if (res.success) {
                                                        toast.showSuccess("Expert coverage updated");
                                                        await loadVendorDetails();
                                                    }
                                                } catch (err) {
                                                    handleApiError(err, "Failed to update expert coverage");
                                                } finally {
                                                    setSavingZones(false);
                                                }
                                            }}
                                            className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50"
                                        >
                                            {savingZones ? "Saving..." : "Save Coverage Assignment"}
                                        </button>
                                    </div>
                                    );
                                })()}
                            </div>
                        </div>
                    </div>

                    {/* Service Setup */}
                    <div className="bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)] col-span-1 md:col-span-2">
                        <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                            <IoCheckmarkCircleOutline className="text-blue-500" />
                            Service Setup
                        </h3>
                        {vendor.services && vendor.services.length > 0 ? (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                {vendor.services.map((service) => (
                                    <div key={service._id} className="border border-gray-200 rounded-xl overflow-hidden">
                                        <div className="bg-gray-50 p-4 border-b border-gray-100">
                                            <div className="flex justify-between items-start mb-2">
                                                <h4 className="font-bold text-[#3A3A3A]">{service.name}</h4>
                                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase ${service.status === 'APPROVED' ? 'bg-green-100 text-green-700' :
                                                    service.status === 'PENDING' ? 'bg-yellow-100 text-yellow-700' :
                                                        'bg-red-100 text-red-700'
                                                    }`}>
                                                    {service.status}
                                                </span>
                                            </div>
                                            <p className="text-sm text-gray-600 mb-1"><span className="font-semibold">Machines:</span> {service.machineType}</p>
                                            <p className="text-sm font-bold text-green-600">₹{service.price?.toLocaleString()} <span className="text-gray-400 font-normal text-xs">/ service</span></p>
                                        </div>

                                        {/* Service Images */}
                                        <div className="p-4">
                                            <p className="text-xs font-semibold text-gray-500 mb-2 uppercase">Service Images</p>
                                            {service.images && service.images.length > 0 ? (
                                                <div className="flex gap-2 overflow-x-auto pb-2">
                                                    {service.images.map((img, idx) => (
                                                        <a key={idx} href={img.url} target="_blank" rel="noopener noreferrer" className="shrink-0">
                                                            <img
                                                                src={img.url}
                                                                alt={`Service ${idx + 1}`}
                                                                className="w-20 h-20 object-cover rounded-lg border border-gray-100 hover:border-blue-500 transition-colors"
                                                            />
                                                        </a>
                                                    ))}
                                                </div>
                                            ) : (
                                                <p className="text-xs text-gray-400 italic">No images uploaded</p>
                                            )}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-sm text-gray-500 italic">No services added yet</p>
                        )}
                    </div>

                    {/* Documents - Identity & Finance */}
                    <div className="bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                        <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                            <IoDocumentTextOutline className="text-purple-500" />
                            Identity & Bank Documents
                        </h3>
                        <div className="space-y-6">
                            {/* Latest Passport Photo / Selfie */}
                            <div>
                                <p className="text-sm font-semibold mb-2 flex items-center gap-2">
                                    Latest Passport Photo / Selfie
                                    {(vendor.documents?.profilePicture?.url || vendor.profilePicture) ? <IoCheckmarkCircleOutline className="text-green-500" /> : <IoCloseCircleOutline className="text-red-500" />}
                                </p>
                                {(vendor.documents?.profilePicture?.url || vendor.profilePicture) ? (
                                    <a href={vendor.documents?.profilePicture?.url || vendor.profilePicture} target="_blank" rel="noopener noreferrer" className="block">
                                        <img
                                            src={vendor.documents?.profilePicture?.url || vendor.profilePicture}
                                            alt="Expert Passport Photo / Selfie"
                                            className="w-full h-40 object-contain bg-gray-50 rounded-lg border border-gray-200 hover:opacity-90 transition-opacity"
                                        />
                                    </a>
                                ) : <p className="text-xs text-red-500 italic">Not uploaded</p>}
                            </div>

                            {/* Aadhaar */}
                            <div>
                                <p className="text-sm font-semibold mb-2 flex items-center gap-2">
                                    Aadhaar Card
                                    {(vendor.documents?.aadharCards?.length || vendor.documents?.aadharCard) ? <IoCheckmarkCircleOutline className="text-green-500" /> : <IoCloseCircleOutline className="text-red-500" />}
                                </p>
                                {(() => {
                                    const aadharList = vendor.documents?.aadharCards?.length ? vendor.documents.aadharCards : (vendor.documents?.aadharCard ? [vendor.documents.aadharCard] : []);
                                    return aadharList.length > 0 ? (
                                        <div className={aadharList.length > 1 ? "grid grid-cols-2 gap-3" : ""}>
                                            {aadharList.map((doc, idx) => (
                                                <a key={doc._id || idx} href={doc.url} target="_blank" rel="noopener noreferrer" className="block">
                                                    <img
                                                        src={doc.url}
                                                        alt={doc.name || `Aadhaar ${idx + 1}`}
                                                        className="w-full h-40 object-contain bg-gray-50 rounded-lg border border-gray-200 hover:opacity-90 transition-opacity"
                                                    />
                                                </a>
                                            ))}
                                        </div>
                                    ) : <p className="text-xs text-red-500 italic">Not uploaded</p>;
                                })()}
                            </div>

                            {/* PAN */}
                            <div>
                                <p className="text-sm font-semibold mb-2 flex items-center gap-2">
                                    PAN Card
                                    {(vendor.documents?.panCards?.length || vendor.documents?.panCard) ? <IoCheckmarkCircleOutline className="text-green-500" /> : <IoCloseCircleOutline className="text-red-500" />}
                                </p>
                                {(() => {
                                    const panList = vendor.documents?.panCards?.length ? vendor.documents.panCards : (vendor.documents?.panCard ? [vendor.documents.panCard] : []);
                                    return panList.length > 0 ? (
                                        <div className={panList.length > 1 ? "grid grid-cols-2 gap-3" : ""}>
                                            {panList.map((doc, idx) => (
                                                <a key={doc._id || idx} href={doc.url} target="_blank" rel="noopener noreferrer" className="block">
                                                    <img
                                                        src={doc.url}
                                                        alt={doc.name || `PAN ${idx + 1}`}
                                                        className="w-full h-40 object-contain bg-gray-50 rounded-lg border border-gray-200 hover:opacity-90 transition-opacity"
                                                    />
                                                </a>
                                            ))}
                                        </div>
                                    ) : <p className="text-xs text-red-500 italic">Not uploaded</p>;
                                })()}
                            </div>

                            {/* Legacy Cheque (shown only if previously uploaded) */}
                            {vendor.documents?.cancelledCheque && (
                                <div>
                                    <p className="text-sm font-semibold mb-2 flex items-center gap-2">
                                        Cancelled Cheque
                                        <IoCheckmarkCircleOutline className="text-green-500" />
                                    </p>
                                    <a href={vendor.documents.cancelledCheque.url} target="_blank" rel="noopener noreferrer" className="block">
                                        <img
                                            src={vendor.documents.cancelledCheque.url}
                                            alt="Cheque"
                                            className="w-full h-40 object-contain bg-gray-50 rounded-lg border border-gray-200 hover:opacity-90 transition-opacity"
                                        />
                                    </a>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Documents - Professional & Regulatory */}
                    <div className="bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                        <h3 className="text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                            <IoDocumentTextOutline className="text-orange-500" />
                            Professional Documents
                        </h3>
                        <div className="space-y-6">
                            {/* Groundwater Reg */}
                            <div className="bg-blue-50 p-4 rounded-xl border border-blue-100">
                                <p className="text-sm font-bold text-blue-800 mb-2 flex items-center gap-2">
                                    Groundwater Registration
                                    {(vendor.documents?.groundwaterRegDocs?.length || vendor.documents?.groundwaterRegDetails) ? <IoCheckmarkCircleOutline className="text-green-600" /> : <IoCloseCircleOutline className="text-red-500" />}
                                </p>
                                {(() => {
                                    const gwList = vendor.documents?.groundwaterRegDocs?.length ? vendor.documents.groundwaterRegDocs : (vendor.documents?.groundwaterRegDetails ? [vendor.documents.groundwaterRegDetails] : []);
                                    return gwList.length > 0 ? (
                                        <div className={gwList.length > 1 ? "grid grid-cols-2 gap-3" : ""}>
                                            {gwList.map((doc, idx) => {
                                                const isPdf = doc.url?.toLowerCase().includes('.pdf');
                                                return (
                                                    <a key={doc._id || idx} href={doc.url} target="_blank" rel="noopener noreferrer" className="block">
                                                        {isPdf ? (
                                                            <div className="w-full h-32 flex flex-col items-center justify-center bg-white rounded-lg border border-blue-200 text-xs font-semibold text-blue-700 p-2">
                                                                <IoDocumentTextOutline className="text-2xl mb-1" />
                                                                {doc.name || `Open PDF ${idx + 1}`}
                                                            </div>
                                                        ) : (
                                                            <img
                                                                src={doc.url}
                                                                alt={doc.name || `Groundwater Reg ${idx + 1}`}
                                                                className="w-full h-40 object-contain bg-white rounded-lg border border-blue-200 hover:opacity-90 transition-opacity"
                                                            />
                                                        )}
                                                    </a>
                                                );
                                            })}
                                        </div>
                                    ) : <p className="text-xs text-red-500 italic">Not uploaded</p>;
                                })()}
                            </div>

                            {/* Certificates */}
                            <div>
                                <p className="text-sm font-semibold mb-2">Degree Certificates</p>
                                {vendor.documents?.certificates && vendor.documents.certificates.length > 0 ? (
                                    <div className="grid grid-cols-2 gap-3">
                                        {vendor.documents.certificates.map((cert, index) => (
                                            <a key={index} href={cert.url} target="_blank" rel="noopener noreferrer" className="block group">
                                                <div className="relative rounded-lg overflow-hidden border border-gray-200">
                                                    <img
                                                        src={cert.url}
                                                        alt={`Certificate ${index + 1}`}
                                                        className="w-full h-24 object-cover"
                                                    />
                                                    <div className="absolute inset-x-0 bottom-0 bg-black/60 p-1">
                                                        <p className="text-[10px] text-white truncate text-center">{cert.name}</p>
                                                    </div>
                                                </div>
                                            </a>
                                        ))}
                                    </div>
                                ) : <p className="text-xs text-gray-500 italic">No certificates uploaded</p>}
                            </div>

                            {vendor.documents?.pgCertificates?.length > 0 && (
                                <div>
                                    <p className="text-sm font-semibold mb-2">Post-Graduation Certificates</p>
                                    <div className="flex flex-wrap gap-3">
                                        {vendor.documents.pgCertificates.map((cert, index) => (
                                            <a key={index} href={cert.url} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-blue-600 underline">
                                                Certificate {index + 1}
                                            </a>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Training Certificates */}
                            <div>
                                <p className="text-sm font-semibold mb-2">Training Certificates</p>
                                {vendor.documents?.trainingCertificates && vendor.documents.trainingCertificates.length > 0 ? (
                                    <div className="grid grid-cols-2 gap-3">
                                        {vendor.documents.trainingCertificates.map((cert, index) => (
                                            <a key={index} href={cert.url} target="_blank" rel="noopener noreferrer" className="block group">
                                                <div className="relative rounded-lg overflow-hidden border border-gray-200">
                                                    <img
                                                        src={cert.url}
                                                        alt={`Training ${index + 1}`}
                                                        className="w-full h-24 object-cover"
                                                    />
                                                    <div className="absolute inset-x-0 bottom-0 bg-black/60 p-1">
                                                        <p className="text-[10px] text-white truncate text-center">{cert.name}</p>
                                                    </div>
                                                </div>
                                            </a>
                                        ))}
                                    </div>
                                ) : <p className="text-xs text-gray-500 italic">No training certificates</p>}
                            </div>

                            {/* Additional Uploaded Equipment & Compliance Documents */}
                            {(() => {
                                const pickList = (arrKey, singleKey, label) => {
                                    const arr = Array.isArray(vendor.documents?.[arrKey]) && vendor.documents[arrKey].length > 0
                                        ? vendor.documents[arrKey]
                                        : (vendor.documents?.[singleKey]?.url ? [vendor.documents[singleKey]] : []);
                                    return arr.map((doc, idx) => ({
                                        key: `${arrKey}-${doc._id || idx}`,
                                        label: arr.length > 1 ? `${label} #${idx + 1}` : label,
                                        doc
                                    }));
                                };
                                const extraComplianceItems = [
                                    ...pickList("equipmentPhotos", "equipmentPhoto", "Equipment Photo"),
                                    ...pickList("sampleReports", "sampleReport", "Sample Report"),
                                    ...pickList("professionalMemberships", "professionalMembership", "Professional Membership"),
                                    ...pickList("registrationCertificates", "registrationCertificate", "Registration Certificate")
                                ].filter((item) => item.doc?.url);

                                if (extraComplianceItems.length === 0) return null;
                                return (
                                    <div className="pt-3 border-t border-gray-100 space-y-3">
                                        <p className="text-sm font-semibold">Additional Compliance &amp; Equipment Docs</p>
                                        <div className="grid grid-cols-2 gap-3">
                                            {extraComplianceItems.map((item) => {
                                                const isPdf = item.doc.url.toLowerCase().includes('.pdf');
                                                return (
                                                    <a key={item.key} href={item.doc.url} target="_blank" rel="noopener noreferrer" className="block group">
                                                        <div className="relative rounded-lg overflow-hidden border border-gray-200 bg-gray-50">
                                                            {isPdf ? (
                                                                <div className="w-full h-24 flex flex-col items-center justify-center text-xs font-semibold text-blue-700 p-2 text-center">
                                                                    <IoDocumentTextOutline className="text-2xl mb-1" />
                                                                    Open PDF
                                                                </div>
                                                            ) : (
                                                                <img
                                                                    src={item.doc.url}
                                                                    alt={item.label}
                                                                    className="w-full h-24 object-cover"
                                                                />
                                                            )}
                                                            <div className="bg-black/65 px-2 py-1">
                                                                <p className="text-[10px] text-white truncate text-center">{item.doc.name || item.label}</p>
                                                            </div>
                                                        </div>
                                                    </a>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                </div>

                {/* Approval Info */}
                {vendor.approvedBy && (
                    <div className="mt-6 bg-white rounded-[12px] p-6 shadow-[0px_4px_10px_rgba(0,0,0,0.05)]">
                        <h3 className="text-lg font-bold text-gray-800 mb-4">Approval Information</h3>
                        <div className="text-sm space-y-1">
                            <p><span className="font-semibold">Approved by:</span> {vendor.approvedBy.name} ({vendor.approvedBy.email})</p>
                            <p><span className="font-semibold">Approved on:</span> {formatDate(vendor.approvedAt)}</p>
                        </div>
                    </div>
                )}

                {/* Rejection Info */}
                {vendor.verificationStatus === 'MORE_DOCS_NEEDED' && vendor.correctionRequest && (
                    <div className="mt-6 bg-amber-50 border border-amber-200 rounded-[12px] p-6">
                        <h3 className="text-lg font-bold text-amber-800 mb-2">Correction Requested: {getCorrectionSectionLabel(vendor.correctionRequest.section)}</h3>
                        <p className="text-sm text-amber-800">{vendor.correctionRequest.reason}</p>
                        <p className="text-xs text-amber-700 mt-2">Sent on {formatDate(vendor.correctionRequest.requestedAt)}. Waiting for the expert to resubmit.</p>
                    </div>
                )}

                {vendor.verificationStatus === 'REJECTED' && vendor.rejectionReason && (
                    <div className="mt-6 bg-red-50 border border-red-200 rounded-[12px] p-6">
                        <h3 className="text-lg font-bold text-red-800 mb-2">Rejection Reason</h3>
                        <p className="text-sm text-red-700">{vendor.rejectionReason}</p>
                    </div>
                )}
            </div>

            {/* Approve Expert Confirmation Modal */}
            <ConfirmModal
                isOpen={showApproveConfirm}
                onClose={() => setShowApproveConfirm(false)}
                onConfirm={handleApproveConfirm}
                title="Approve Expert"
                message="Are you sure you want to approve this vendor?"
                confirmText="Yes, Approve"
                cancelText="Cancel"
                confirmColor="primary"
            />

            <CorrectionRequestModal
                isOpen={showCorrection}
                onClose={() => setShowCorrection(false)}
                onSubmit={handleCorrectionSubmit}
            />

            {/* Rejection Reason Input Modal */}
            <InputModal
                isOpen={showRejectInput}
                onClose={() => {
                    setShowRejectInput(false);
                    setRejectionReason("");
                }}
                onSubmit={handleRejectionReasonSubmit}
                title="Reject Expert"
                message="Please provide a reason for rejection (minimum 10 characters):"
                placeholder="Enter rejection reason..."
                submitText="Continue"
                cancelText="Cancel"
                minLength={10}
                isTextarea={true}
                textareaRows={4}
            />

            {/* Reject Expert Confirmation Modal */}
            <ConfirmModal
                isOpen={showRejectConfirm}
                onClose={() => {
                    setShowRejectConfirm(false);
                    setRejectionReason("");
                }}
                onConfirm={handleRejectConfirm}
                title="Confirm Rejection"
                message="Are you sure you want to reject this vendor?"
                confirmText="Yes, Reject"
                cancelText="Cancel"
                confirmColor="danger"
            />

            {/* Deactivate Expert Confirmation Modal */}
            <ConfirmModal
                isOpen={showDeactivateConfirm}
                onClose={() => setShowDeactivateConfirm(false)}
                onConfirm={handleDeactivateConfirm}
                title="Deactivate Expert"
                message="Are you sure you want to deactivate this vendor?"
                confirmText="Yes, Deactivate"
                cancelText="Cancel"
                confirmColor="warning"
            />

            {/* Activate Expert Confirmation Modal */}
            <ConfirmModal
                isOpen={showActivateConfirm}
                onClose={() => setShowActivateConfirm(false)}
                onConfirm={handleActivateConfirm}
                title="Activate Expert"
                message="Are you sure you want to activate this vendor?"
                confirmText="Yes, Activate"
                cancelText="Cancel"
                confirmColor="primary"
            />
        </>);
}

