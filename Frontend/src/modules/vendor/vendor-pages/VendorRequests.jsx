import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation, useSearchParams } from "react-router-dom";
import {
    getVendorBookings,
    acceptBooking,
    rejectBooking,
    verifyStartOTP,
    verifyEndOTP,
    resendSurveyOTP,
    markEnRoute,
} from "../../../services/vendorApi";
import { useVendorAuth } from "../../../contexts/VendorAuthContext";
import { useNotifications } from "../../../contexts/NotificationContext";
import PageContainer from "../../shared/components/PageContainer";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";
import ConfirmModal from "../../shared/components/ConfirmModal";
import InputModal, { VENDOR_REJECTION_REASONS } from "../../shared/components/InputModal";
import OTPInputModal from "../../shared/components/OTPInputModal";
import VendorOngoingBookingCard from "../vendor-components/VendorOngoingBookingCard";
import ErrorBoundary from "../../shared/components/ErrorBoundary";
import { clearCache } from "../../../utils/apiCache";
import { getExpertLiveStatus } from "../../../utils/availabilityUtils";
import {
    IoNotificationsOutline,
    IoTimeOutline,
    IoCheckmarkCircleOutline,
    IoStarOutline,
    IoCloseCircleOutline,
    IoBriefcaseOutline,
    IoCalendarOutline,
    IoLockClosedOutline,
    IoLocationOutline,
    IoChevronForwardOutline,
    IoEyeOutline
} from "react-icons/io5";

export default function VendorRequests() {
    const navigate = useNavigate();
    const location = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const { vendor, updateOnlineStatus, refreshVendorProfile } = useVendorAuth();
    const { socket } = useNotifications();
    const liveStatus = getExpertLiveStatus(vendor);

    // Determine initial active tab from URL search params or location state or sessionStorage
    const getInitialTab = () => {
        const urlTab = searchParams.get("tab") || location.state?.tab;

        if (urlTab) {
            const normalized = urlTab.toLowerCase().replace(/[_-]/g, " ");
            if (normalized.includes("progress") || normalized.includes("active")) return "In Progress";
            if (normalized.includes("complete")) return "Completed";
            if (normalized.includes("history") || normalized.includes("cancel") || normalized.includes("reject")) return "History";
            if (normalized.includes("new") || normalized.includes("request")) return "New";
        }
        const savedTab = sessionStorage.getItem("vendor_active_tab");
        return savedTab || "New";
    };

    const hasUserManuallySwitchedTabRef = useRef(false);
    const [activeTab, setActiveTabState] = useState(getInitialTab);

    const setActiveTab = (tab, isManual = false) => {
        if (isManual) {
            hasUserManuallySwitchedTabRef.current = true;
        }
        setActiveTabState(tab);
        sessionStorage.setItem("vendor_active_tab", tab);
        setSearchParams({ tab: tab.toLowerCase().replace(/\s+/g, "_") }, { replace: true });
    };

    // Keep active tab in sync if URL search params or location state change
    useEffect(() => {
        const urlTab = searchParams.get("tab") || location.state?.tab;
        if (urlTab) {
            const normalized = urlTab.toLowerCase().replace(/[_-]/g, " ");
            let target = "New";
            if (normalized.includes("progress") || normalized.includes("active")) target = "In Progress";
            else if (normalized.includes("complete")) target = "Completed";
            else if (normalized.includes("history") || normalized.includes("cancel") || normalized.includes("reject")) target = "History";
            else if (normalized.includes("new") || normalized.includes("request")) target = "New";

            if (target !== activeTab) {
                setActiveTabState(target);
                sessionStorage.setItem("vendor_active_tab", target);
            }
        }
    }, [searchParams, location.state]);
    const [newRequests, setNewRequests] = useState([]);
    const [confirmedRequests, setConfirmedRequests] = useState([]);
    const [completedRequests, setCompletedRequests] = useState([]);
    const [historyRequests, setHistoryRequests] = useState([]);
    const [loading, setLoading] = useState(true);
    const [actionLoading, setActionLoading] = useState(null);
    const toast = useToast();
    const [showAcceptScheduler, setShowAcceptScheduler] = useState(false);
    const [showRejectInput, setShowRejectInput] = useState(false);
    const [showRejectConfirm, setShowRejectConfirm] = useState(false);
    const [showStartOTPModal, setShowStartOTPModal] = useState(false);
    const [showEndOTPModal, setShowEndOTPModal] = useState(false);
    const [verifyingOTP, setVerifyingOTP] = useState(false);
    const [resendingOTP, setResendingOTP] = useState(false);

    const handleResendOTP = async (type) => {
        if (!selectedBookingId) return;
        try {
            setResendingOTP(true);
            const response = await resendSurveyOTP(selectedBookingId, type);
            if (response.success) {
                toast.showSuccess(response.message || "Survey OTP resent to customer successfully!");
            } else {
                toast.showError(response.message || "Failed to resend OTP");
            }
        } catch (err) {
            handleApiError(err, "Failed to resend OTP");
        } finally {
            setResendingOTP(false);
        }
    };
    const [selectedBookingId, setSelectedBookingId] = useState(null);
    const [earlyJourneyBooking, setEarlyJourneyBooking] = useState(null);
    const [rejectionReason, setRejectionReason] = useState("");
    const rejectionReasonRef = useRef("");
    const [acceptScheduleDate, setAcceptScheduleDate] = useState("");
    const [acceptScheduleTime, setAcceptScheduleTime] = useState("");
    const loadAllRequestsRef = useRef(null);
    // When accepting a booking, we manually call loadAllRequests after switching tabs.
    // This guard prevents the useEffect([activeTab]) from firing a duplicate (and possibly
    // stale) fetch before the backend has committed the ACCEPTED status.
    const skipTabRefetchRef = useRef(false);

    // Lock body and html scroll when showAcceptScheduler modal is active
    useEffect(() => {
        if (showAcceptScheduler) {
            const origBody = document.body.style.overflow;
            const origHtml = document.documentElement.style.overflow;
            document.body.style.overflow = "hidden";
            document.documentElement.style.overflow = "hidden";
            return () => {
                document.body.style.overflow = origBody;
                document.documentElement.style.overflow = origHtml;
            };
        }
    }, [showAcceptScheduler]);

    const handleVerifyStartOTP = async (otpCode) => {
        if (!selectedBookingId) return;
        const currentTargetId = selectedBookingId;
        try {
            setVerifyingOTP(true);
            const response = await verifyStartOTP(currentTargetId, otpCode);
            if (response.success) {
                toast.showSuccess("Start Survey OTP verified! Starting survey...");
                setShowStartOTPModal(false);
                clearCache('/bookings');
                clearCache('/vendors');
                const updated = response.data?.booking;
                setConfirmedRequests(prev => prev.map(b => (b._id === currentTargetId || b.id === currentTargetId || (updated && (b._id === updated._id || b.id === updated._id))) ? {
                    ...b,
                    ...(updated || {}),
                    status: "VISITED",
                    vendorStatus: "VISITED",
                    userStatus: "VISITED",
                    visitedAt: new Date(),
                    otp: {
                        ...b.otp,
                        ...(updated?.otp || {}),
                        startSurvey: { ...b.otp?.startSurvey, ...(updated?.otp?.startSurvey || {}), verified: true }
                    },
                    startSurveyVerifiedAt: new Date()
                } : b));
                setSelectedBookingId(null);
                await loadAllRequests(false);
                navigate(`/vendor/bookings/${currentTargetId}`);
            } else {
                toast.showError(response.message || "Invalid OTP code");
            }
        } catch (err) {
            handleApiError(err, "Failed to verify OTP");
        } finally {
            setVerifyingOTP(false);
        }
    };

    const handleVerifyEndOTP = async (otpCode) => {
        if (!selectedBookingId) return;
        const currentTargetId = selectedBookingId;
        try {
            setVerifyingOTP(true);
            const response = await verifyEndOTP(currentTargetId, otpCode);
            if (response.success) {
                toast.showSuccess("End Survey OTP verified! Please upload the survey report.");
                setShowEndOTPModal(false);
                clearCache('/bookings');
                clearCache('/vendors');
                const updated = response.data?.booking;
                setConfirmedRequests(prev => prev.map(b => (b._id === currentTargetId || b.id === currentTargetId || (updated && (b._id === updated._id || b.id === updated._id))) ? {
                    ...b,
                    ...(updated || {}),
                    otp: {
                        ...b.otp,
                        ...(updated?.otp || {}),
                        endSurvey: { ...b.otp?.endSurvey, ...(updated?.otp?.endSurvey || {}), verified: true }
                    },
                    endSurveyVerifiedAt: new Date()
                } : b));
                setSelectedBookingId(null);
                await loadAllRequests(false);
                navigate(`/vendor/bookings/${currentTargetId}/upload-report`);
            } else {
                toast.showError(response.message || "Invalid OTP code");
            }
        } catch (err) {
            handleApiError(err, "Failed to verify OTP");
        } finally {
            setVerifyingOTP(false);
        }
    };

    const isFutureSurvey = (dateString) => {
        if (!dateString) return false;
        const surveyDate = new Date(dateString);
        surveyDate.setHours(0, 0, 0, 0);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        return surveyDate > today;
    };

    const handleMarkEnRoute = async (b) => {
        if (isFutureSurvey(b?.scheduledDate)) {
            setEarlyJourneyBooking(b);
            return;
        }
        await executeMarkEnRoute(b);
    };

    const executeMarkEnRoute = async (b) => {
        const targetId = b._id || b.id;
        const loadingToast = toast.showLoading("Updating status to En Route...");
        try {
            // Optimistically update card immediately!
            setConfirmedRequests(prev => prev.map(item => (item._id === targetId || item.id === targetId) ? {
                ...item,
                status: "EN_ROUTE",
                vendorStatus: "EN_ROUTE",
                userStatus: "EN_ROUTE",
                enRouteAt: new Date()
            } : item));

            const response = await markEnRoute(targetId);
            if (response.success) {
                toast.dismissToast(loadingToast);
                toast.showSuccess("Status updated to En Route! Customer notified.");
                const updated = response.data?.booking;
                if (updated) {
                    setConfirmedRequests(prev => prev.map(item => (item._id === targetId || item.id === targetId) ? {
                        ...item,
                        ...updated,
                        status: "EN_ROUTE",
                        vendorStatus: "EN_ROUTE",
                        userStatus: "EN_ROUTE"
                    } : item));
                }
                await loadAllRequests(false);
            } else {
                toast.dismissToast(loadingToast);
                toast.showError(response.message || "Failed to update status");
                await loadAllRequests(false);
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            handleApiError(err, "Failed to update status to En Route");
            await loadAllRequests(false);
        }
    };

    const loadAllRequests = async (showLoading = true) => {
        try {
            if (showLoading) setLoading(true);

            // Fetch both ASSIGNED and PENDING bookings for "New" requests
            const [assignedResponse, confirmedResponse, completedResponse, historyResponse] =
                await Promise.all([
                    getVendorBookings({ status: "ASSIGNED,PENDING", limit: 50, sortBy: "createdAt", sortOrder: "desc" }),
                    getVendorBookings({
                        status: "ACCEPTED,EN_ROUTE,VISITED,REPORT_UPLOADED,AWAITING_PAYMENT,PAYMENT_SUCCESS,PAID_FIRST,BOREWELL_UPLOADED,ADMIN_APPROVED,APPROVED",
                        excludeStatus: "COMPLETED,FINAL_SETTLEMENT_COMPLETE",
                        limit: 50,
                        sortBy: "createdAt",
                        sortOrder: "desc"
                    }),
                    getVendorBookings({ status: "COMPLETED,FINAL_SETTLEMENT_COMPLETE,SUCCESS,FINAL_SETTLEMENT", limit: 50, sortBy: "createdAt", sortOrder: "desc" }),
                    getVendorBookings({
                        status: "CANCELLED,REJECTED,FAILED",
                        limit: 50,
                        sortBy: "createdAt",
                        sortOrder: "desc",
                    }),
                ]);

            if (assignedResponse && assignedResponse.success) {
                setNewRequests(assignedResponse.data.bookings || []);
            }

            const inProgress = [];
            if (confirmedResponse && confirmedResponse.success) {
                inProgress.push(...(confirmedResponse.data.bookings || []));
            }
            setConfirmedRequests(inProgress);

            // If the vendor navigated to Bookings without an explicit tab,
            // and has 0 new requests but has active in-progress bookings,
            // smartly switch to "In Progress" so they immediately see their ongoing job
            const urlTab = searchParams.get("tab") || location.state?.tab;
            if (!urlTab && !hasUserManuallySwitchedTabRef.current) {
                const assignedCount = (assignedResponse?.data?.bookings || []).length;
                if (assignedCount === 0 && inProgress.length > 0 && activeTab === "New") {
                    setActiveTabState("In Progress");
                    sessionStorage.setItem("vendor_active_tab", "In Progress");
                    setSearchParams({ tab: "in_progress" }, { replace: true });
                }
            }

            if (completedResponse && completedResponse.success) {
                setCompletedRequests(completedResponse.data.bookings || []);
            }
            if (historyResponse && historyResponse.success) {
                setHistoryRequests(historyResponse.data.bookings || []);
            }
        } catch (err) {
            handleApiError(err, "Failed to load requests");
        } finally {
            if (showLoading) setLoading(false);
        }
    };

    // Store loadAllRequests function in ref so it can be used in socket listeners
    useEffect(() => {
        loadAllRequestsRef.current = loadAllRequests;
    });

    // Load data on mount and when location changes (navigation back)
    useEffect(() => {
        loadAllRequests();
    }, [location.pathname]);

    // Refresh when tab changes (but skip if we just did an accept/action that switches tab)
    useEffect(() => {
        if (skipTabRefetchRef.current) {
            skipTabRefetchRef.current = false;
            return;
        }
        loadAllRequests();
    }, [activeTab]);

    // Refetch when page becomes visible or window gains focus
    useEffect(() => {
        const handleVisibilityChange = () => {
            if (document.visibilityState === 'visible') {
                loadAllRequests(false);
            }
        };
        window.addEventListener('focus', handleVisibilityChange);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            window.removeEventListener('focus', handleVisibilityChange);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, []);

    // Background auto-polling (every 5 seconds) so new requests appear live without refresh
    useEffect(() => {
        const interval = setInterval(() => {
            if (document.visibilityState === 'visible') {
                loadAllRequestsRef.current?.(false);
            }
        }, 5000);
        return () => clearInterval(interval);
    }, []);

    // Listen to socket notifications for real-time new bookings & status updates
    useEffect(() => {
        if (!socket) return;

        const handleSocketNotification = (data) => {
            console.log('[VendorRequests] Real-time socket event received:', data);
            const targetBookingId = data?.bookingId || data?.booking?._id || data?.id || data?._id;
            if (targetBookingId) {
                setConfirmedRequests(prev => prev.map(b => (b._id === targetBookingId || b.id === targetBookingId) ? {
                    ...b,
                    ...(data.booking || {}),
                    scheduledDate: data.scheduledDate || data.booking?.scheduledDate || b.scheduledDate,
                    scheduledTime: data.scheduledTime || data.booking?.scheduledTime || b.scheduledTime,
                    rescheduleCount: data.rescheduleCount ?? data.booking?.rescheduleCount ?? b.rescheduleCount,
                    rescheduleHistory: data.rescheduleHistory || data.booking?.rescheduleHistory || b.rescheduleHistory,
                    status: data.status || data.booking?.status || b.status
                } : b));
            }
            if (loadAllRequestsRef.current) {
                loadAllRequestsRef.current(false);
            }
        };

        socket.on('new_notification', handleSocketNotification);
        socket.on('newNotification', handleSocketNotification);
        socket.on('booking_assigned', handleSocketNotification);
        socket.on('new_booking', handleSocketNotification);
        socket.on('booking_updated', handleSocketNotification);
        socket.on('booking_status_updated', handleSocketNotification);
        socket.on('BOOKING_RESCHEDULED', handleSocketNotification);
        socket.on('booking_rescheduled', handleSocketNotification);
        socket.on('BOOKING_REASSIGNED_AWAY', handleSocketNotification);
        socket.on('booking_reassigned_away', handleSocketNotification);

        return () => {
            socket.off('new_notification', handleSocketNotification);
            socket.off('newNotification', handleSocketNotification);
            socket.off('booking_assigned', handleSocketNotification);
            socket.off('new_booking', handleSocketNotification);
            socket.off('booking_updated', handleSocketNotification);
            socket.off('booking_status_updated', handleSocketNotification);
            socket.off('BOOKING_RESCHEDULED', handleSocketNotification);
            socket.off('booking_rescheduled', handleSocketNotification);
            socket.off('BOOKING_REASSIGNED_AWAY', handleSocketNotification);
            socket.off('booking_reassigned_away', handleSocketNotification);
        };
    }, [socket]);

    const handleAccept = (bookingId) => {
        setSelectedBookingId(bookingId);
        const req = newRequests.find(r => r._id === bookingId);
        const fixedDate = req?.scheduledDate || req?.scheduleDate
            ? new Date(req.scheduledDate || req.scheduleDate).toISOString().split("T")[0]
            : new Date().toISOString().split("T")[0];
        setAcceptScheduleDate(fixedDate);
        setAcceptScheduleTime(req?.scheduledTime && req?.scheduledTime !== "TBD" ? req.scheduledTime : "09:00 AM - 10:00 AM");
        setShowAcceptScheduler(true);
    };

    const handleAcceptConfirm = async () => {
        if (!selectedBookingId) return;
        if (!acceptScheduleTime) {
            toast.showError("Please select a visit time slot.");
            return;
        }
        const bookingId = selectedBookingId;
        setShowAcceptScheduler(false);

        const loadingToast = toast.showLoading("Accepting booking...");
        try {
            setActionLoading(bookingId);

            const response = await acceptBooking(bookingId, {
                scheduledDate: acceptScheduleDate,
                scheduledTime: acceptScheduleTime,
                scheduleDate: acceptScheduleDate,
                scheduleTime: acceptScheduleTime,
                visitDate: acceptScheduleDate,
                visitTime: acceptScheduleTime,
            });

            if (response.success) {
                toast.dismissToast(loadingToast);
                toast.showSuccess("Booking accepted! Visit scheduled for " + acceptScheduleTime + " on " + new Date(acceptScheduleDate).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }));
                const acceptedBooking = response.data?.booking;
                setNewRequests(prev => prev.filter((req) => req._id !== bookingId));
                if (acceptedBooking) {
                    setConfirmedRequests(prev => {
                        const exists = prev.some(b => (b._id || b.id) === (acceptedBooking._id || acceptedBooking.id));
                        if (exists) {
                            return prev.map(b => (b._id || b.id) === (acceptedBooking._id || acceptedBooking.id) ? { ...b, ...acceptedBooking } : b);
                        }
                        return [acceptedBooking, ...prev];
                    });
                }
                // Immediately switch to the Ongoing / In-Progress tab.
                // Set skipTabRefetchRef so the useEffect([activeTab]) doesn't
                // fire a duplicate fetch before the next manual one.
                skipTabRefetchRef.current = true;
                setActiveTab("In Progress");
                refreshVendorProfile();
                // Small delay so the backend write is fully committed before we re-query
                await new Promise(resolve => setTimeout(resolve, 500));
                await loadAllRequests(false);
            } else {
                toast.dismissToast(loadingToast);
                toast.showError(response.message || "Failed to accept booking");
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            handleApiError(err, "Failed to accept booking");
            if (err.response?.status === 400) {
                await loadAllRequests();
            }
        } finally {
            setActionLoading(null);
            setSelectedBookingId(null);
            setAcceptScheduleDate("");
            setAcceptScheduleTime("");
        }
    };

    const handleReject = (bookingId) => {
        setSelectedBookingId(bookingId);
        setRejectionReason("");
        setShowRejectInput(true);
    };

    const handleRejectionReasonSubmit = (reason) => {
        setRejectionReason(reason);
        rejectionReasonRef.current = reason;
        setShowRejectInput(false);
        setShowRejectConfirm(true);
    };

    const handleRejectConfirm = async () => {
        const currentReason = rejectionReasonRef.current || rejectionReason;
        if (!selectedBookingId || !currentReason) return;

        const bookingId = selectedBookingId;
        setShowRejectConfirm(false);
        console.log(`[VendorRequests] Rejecting booking ${bookingId} with reason: ${currentReason}`);

        const loadingToast = toast.showLoading("Rejecting booking...");
        try {
            setActionLoading(bookingId);

            const response = await rejectBooking(bookingId, currentReason);

            if (response.success) {
                toast.dismissToast(loadingToast);
                toast.showSuccess("Booking rejected successfully.");
                // Immediately update state and reload
                setNewRequests(
                    newRequests.filter((req) => req._id !== bookingId)
                );
                // Reload immediately without delay
                await loadAllRequests();
            } else {
                toast.dismissToast(loadingToast);
                toast.showError(response.message || "Failed to reject booking");
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            handleApiError(err, "Failed to reject booking");
            if (err.response?.status === 400) {
                await loadAllRequests();
            }
        } finally {
            setActionLoading(null);
            setSelectedBookingId(null);
            setRejectionReason("");
            rejectionReasonRef.current = "";
        }
    };

    const formatDate = (dateString, timeString) => {
        if (!dateString) return "N/A";
        const date = new Date(dateString);
        const today = new Date();
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);

        const isToday = date.toDateString() === today.toDateString();
        const isTomorrow = date.toDateString() === tomorrow.toDateString();

        const formattedDate = date.toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
        });

        const timeDisplay = (!timeString || timeString === "TBD") ? "Time TBD" : timeString;

        if (isToday) {
            return `Today, ${timeDisplay}`;
        } else if (isTomorrow) {
            return `Tomorrow, ${timeDisplay}`;
        } else {
            return `${formattedDate}, ${timeDisplay}`;
        }
    };

    const formatAddress = (address) => {
        if (!address) return "N/A";
        const parts = [];
        if (address.street) parts.push(address.street);
        if (address.city) parts.push(address.city);
        if (address.state) parts.push(address.state);
        if (address.pincode) parts.push(address.pincode);
        return parts.join(", ") || "N/A";
    };

    const formatBookingId = (id) => {
        if (!id) return "#JALA0000";
        const shortId = id.toString().slice(-4).toUpperCase();
        return `#JALA${shortId}`;
    };

    const formatAmount = (amount) => {
        if (!amount) return "₹0";
        return `₹${amount.toLocaleString("en-IN")}`;
    };

    const getPaymentMethod = (payment) => {
        if (!payment) return "Pay on Delivery";
        if (payment.advancePaid) {
            return payment.remainingPaid ? "Online Payment" : "Partially Paid";
        }
        return "Pay on Delivery";
    };

    const getCurrentRequests = () => {
        switch (activeTab) {
            case "New":
                return newRequests;
            case "In Progress":
                return confirmedRequests;
            case "Completed":
                return completedRequests;
            case "History":
                return historyRequests;
            default:
                return [];
        }
    };

    if (loading) {
        return (
            <PageContainer>
                <LoadingSpinner message="Loading requests..." />
            </PageContainer>
        );
    }

    const currentRequests = getCurrentRequests();

    return (
        <>
            <PageContainer onRefresh={() => loadAllRequests(false)}>

                {/* Heading */}
                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight pt-3 sm:pt-4 mb-3 sm:mb-4">
                    Your Bookings
                </h1>

                <div className="flex bg-[#F6F7F9] sticky top-[52px] sm:top-[56px] md:top-[64px] z-30 py-3 mb-6 border-b border-gray-200/80 shadow-2xs overflow-x-auto no-scrollbar gap-2 w-full max-w-full">
                    {[
                        { id: "New", label: "Requests", count: newRequests.length, icon: <IoNotificationsOutline /> },
                        { id: "In Progress", label: "In Progress", count: confirmedRequests.length, icon: <IoBriefcaseOutline /> },
                        { id: "Completed", label: "Completed", count: completedRequests.length, icon: <IoStarOutline /> },
                        { id: "History", label: "Cancelled", count: historyRequests.length, icon: <IoCloseCircleOutline /> }
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            onClick={() => {
                                setActiveTab(tab.id, true);
                                if (["In Progress", "Completed", "History"].includes(tab.id)) {
                                    setTimeout(() => loadAllRequests(false), 50);
                                }
                            }}
                            className={`shrink-0 sm:flex-1 flex items-center justify-center gap-1.5 sm:gap-2 px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-xl sm:rounded-2xl transition-all duration-200 ${activeTab === tab.id
                                ? "bg-[#0A84FF] text-white shadow-sm shadow-blue-500/25"
                                : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200/80"
                                }`}
                        >
                            <span className={`text-base sm:text-lg transition-transform ${activeTab === tab.id ? "rotate-6" : ""}`}>
                                {tab.icon}
                            </span>
                            <span className="text-xs sm:text-sm font-bold whitespace-nowrap">
                                {tab.label}
                            </span>
                            {tab.count > 0 && (
                                <span className={`text-[10px] min-w-[18px] sm:min-w-[20px] h-[18px] sm:h-[20px] px-1 flex items-center justify-center rounded-full font-black ${activeTab === tab.id
                                    ? "bg-white text-[#0A84FF]"
                                    : "bg-slate-100 text-slate-700 border border-slate-200"
                                    }`}>
                                    {tab.count}
                                </span>
                            )}
                        </button>
                    ))}
                </div>

                {/* Availability / Approval Alert Banner for New Requests Tab */}
                {activeTab === "New" && !vendor?.isApproved ? (
                    <div className="mb-4 p-4 rounded-2xl border bg-blue-50/70 border-blue-200/80 text-slate-900 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5">
                            <IoTimeOutline className="text-xl text-[#0A84FF] shrink-0 mt-0.5" />
                            <div>
                                <p className="text-xs sm:text-sm font-bold">
                                    {["INCOMPLETE", "MORE_DOCS_NEEDED"].includes(vendor?.verificationStatus)
                                        ? "Complete your profile to receive bookings"
                                        : "Your profile is under verification"}
                                </p>
                                <p className="text-[11px] sm:text-xs text-slate-600 font-medium leading-relaxed">
                                    {["INCOMPLETE", "MORE_DOCS_NEEDED"].includes(vendor?.verificationStatus)
                                        ? "Finish your onboarding steps and submit for review so customer survey requests in your service area appear here."
                                        : "Once your account is approved and activated, incoming survey requests in your service area will appear here."}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={() => navigate(["INCOMPLETE", "MORE_DOCS_NEEDED"].includes(vendor?.verificationStatus) ? "/vendor/complete-profile" : "/vendor/profile")}
                            className="shrink-0 w-full sm:w-auto px-4 py-2 rounded-xl bg-[#0A84FF] hover:bg-blue-600 active:scale-95 text-white font-bold text-xs shadow-xs transition-all cursor-pointer"
                        >
                            {["INCOMPLETE", "MORE_DOCS_NEEDED"].includes(vendor?.verificationStatus) ? "Complete Profile" : "View Profile"}
                        </button>
                    </div>
                ) : activeTab === "New" && liveStatus.status !== "ONLINE" && (
                    <div className={`mb-4 p-4 rounded-2xl border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 transition-all ${
                        liveStatus.status === 'PAUSED'
                            ? 'bg-amber-50/90 border-amber-200/90 text-amber-950 shadow-2xs'
                            : 'bg-slate-50 border-slate-200/90 text-slate-900 shadow-2xs'
                    }`}>
                        <div className="flex items-start gap-2.5">
                            <span className="material-symbols-outlined !text-xl text-amber-600 shrink-0 mt-0.5">
                                {liveStatus.status === 'PAUSED' ? 'bedtime' : 'power_settings_new'}
                            </span>
                            <div>
                                <p className="text-xs sm:text-sm font-bold">
                                    {liveStatus.status === 'PAUSED'
                                        ? 'New bookings are paused for today'
                                        : 'You are currently offline'}
                                </p>
                                <p className="text-[11px] sm:text-xs text-slate-600 font-medium leading-relaxed">
                                    {liveStatus.status === 'PAUSED'
                                        ? `${liveStatus.label}. You won't receive new leads today, but existing active jobs continue normally.`
                                        : 'Switch to online when you are ready to receive new instant survey bookings.'}
                                </p>
                            </div>
                        </div>
                        <button
                            type="button"
                            onClick={async () => {
                                const res = await updateOnlineStatus({ isOnline: true });
                                if (res.success) toast.showSuccess("You are now Online and receiving new booking requests!");
                                else toast.showError(res.message || "Failed to update status");
                            }}
                            className="shrink-0 w-full sm:w-auto px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold text-xs shadow-xs transition-all flex items-center justify-center gap-1 cursor-pointer"
                        >
                            <span className="material-symbols-outlined !text-base">bolt</span>
                            <span>Go Online</span>
                        </button>
                    </div>
                )}

                {/* Booking Cards */}
                <div className="space-y-4">

                    {currentRequests.length === 0 ? (
                        <div className="rounded-2xl bg-white p-6 sm:p-10 text-center border border-slate-100 shadow-sm flex flex-col items-center justify-center space-y-3.5">
                            {/* Icon Pod */}
                            <div className={`w-13 h-13 sm:w-14 sm:h-14 rounded-2xl flex items-center justify-center text-2xl transition-transform duration-300 ${
                                activeTab === "New" 
                                    ? "bg-blue-50 text-[#0A84FF] border border-blue-100/80" 
                                    : activeTab === "In Progress"
                                    ? "bg-indigo-50 text-indigo-600 border border-indigo-100/80"
                                    : activeTab === "Completed"
                                    ? "bg-emerald-50 text-emerald-600 border border-emerald-100/80"
                                    : "bg-slate-50 text-slate-500 border border-slate-200/80"
                            }`}>
                                {activeTab === "New" && <IoNotificationsOutline className="text-2xl" />}
                                {activeTab === "In Progress" && <IoBriefcaseOutline className="text-2xl" />}
                                {activeTab === "Completed" && <IoStarOutline className="text-2xl" />}
                                {activeTab === "History" && <IoCloseCircleOutline className="text-2xl" />}
                            </div>

                            {/* Message Heading & Subtext */}
                            <div className="max-w-md mx-auto space-y-1">
                                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                                    {activeTab === "New" && "No New Requests Available"}
                                    {activeTab === "In Progress" && "No In-Progress Bookings"}
                                    {activeTab === "Completed" && "No Completed Bookings Yet"}
                                    {activeTab === "History" && "No Cancelled Requests"}
                                </h3>
                                <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
                                    {activeTab === "New" && "You're all caught up! When a customer in your service area requests a groundwater survey, it will appear here for you to accept."}
                                    {activeTab === "In Progress" && "Surveys you have accepted that are awaiting your visit, OTP verification, or report submission will appear here."}
                                    {activeTab === "Completed" && "Completed survey records, customer ratings, and finalized hydrogeological reports will be archived here."}
                                    {activeTab === "History" && "Cancelled, rejected, or expired booking requests will be recorded here for your review."}
                                </p>
                            </div>
                        </div>
                    ) : (
                        currentRequests.map((request) => (
                            activeTab === "In Progress" ? (
                                <ErrorBoundary key={request._id} title="Unable to render booking card">
                                    <VendorOngoingBookingCard
                                        booking={request}
                                        onMarkEnRoute={handleMarkEnRoute}
                                        onViewStatus={(id) => navigate(`/vendor/bookings/${id}`)}
                                        onUploadReport={(b) => navigate(`/vendor/bookings/${b._id}/upload-report`)}
                                        onVerifyStartOTP={(b) => {
                                            setSelectedBookingId(b._id);
                                            setShowStartOTPModal(true);
                                        }}
                                        onVerifyEndOTP={(b) => {
                                            setSelectedBookingId(b._id);
                                            setShowEndOTPModal(true);
                                        }}
                                        onUploadPhotos={(b) => navigate(`/vendor/bookings/${b._id}`)}
                                    />
                                </ErrorBoundary>
                            ) : (
                                <div
                                    key={request._id}
                                    onClick={() => navigate(`/vendor/bookings/${request._id}`)}
                                    className="rounded-xl bg-white p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)] cursor-pointer hover:shadow-[0_6px_16px_rgba(0,0,0,0.12)] transition-all"
                                >
                                    {/* Rescheduled / Reassigned Badge */}
                                    {((request.isRescheduled || (request.rescheduleHistory && request.rescheduleHistory.length > 0) || request.rescheduleCount > 0) && (request.vendorStatus === "ASSIGNED" || request.status === "ASSIGNED")) && (
                                        <div className="mb-3 p-2.5 px-3 rounded-xl bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 flex items-center justify-between text-xs font-bold text-[#0A84FF] shadow-2xs">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="text-base">🗓️</span>
                                                <span className="truncate">Customer Rescheduled & Reassigned</span>
                                            </div>
                                            <span className="shrink-0 text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-black border border-emerald-200">
                                                Advance Paid • ₹0 Extra Fee
                                            </span>
                                        </div>
                                    )}

                                {/* Customer Info Header */}
                                <div className="flex items-center gap-4">
                                    {/* Profile Picture */}
                                    {request.user?.profilePicture ||
                                        request.user?.documents?.profilePicture?.url ? (
                                        <img
                                            src={
                                                request.user.profilePicture ||
                                                request.user?.documents
                                                    ?.profilePicture?.url
                                            }
                                            alt="User Avatar"
                                            className="h-14 w-14 rounded-full border-2 border-[#0A84FF] object-cover"
                                        />
                                    ) : (
                                        <div className="h-14 w-14 rounded-full border-2 border-[#0A84FF] bg-gradient-to-br from-blue-100 to-blue-200 flex items-center justify-center">
                                            {request.user?.name ? (
                                                <span className="text-lg font-bold text-[#0A84FF]">
                                                    {request.user.name
                                                        .charAt(0)
                                                        .toUpperCase()}
                                                </span>
                                            ) : (
                                                <span className="text-xl">👤</span>
                                            )}
                                        </div>
                                    )}

                                    {/* Customer Details */}
                                    <div className="flex-1">
                                        <h3 className="font-bold text-[#3A3A3A]">
                                            {request.user?.name || "Customer"}
                                        </h3>
                                        <p className="text-xs text-[#6B7280]">
                                            Booking ID:{" "}
                                            {formatBookingId(request._id)}
                                        </p>
                                        {(request.vendorStatus || request.status) === "PENDING" && (
                                            <span className="inline-block mt-1 text-xs font-semibold text-orange-600 bg-orange-50 px-2 py-1 rounded-full">
                                                Waiting for Payment
                                            </span>
                                        )}
                                        {(request.vendorStatus || request.status) === "CANCELLED" && (
                                            <span className="inline-block mt-1 text-xs font-semibold text-gray-600 bg-gray-50 px-2 py-1 rounded-full">
                                                Cancelled
                                            </span>
                                        )}
                                        {(request.vendorStatus || request.status) === "REJECTED" && (
                                            <span className="inline-block mt-1 text-xs font-semibold text-red-600 bg-red-50 px-2 py-1 rounded-full">
                                                Rejected
                                            </span>
                                        )}
                                    </div>

                                    {/* Payment Amount - Show Total Amount including Service + Travel */}
                                    <div className="text-right">
                                        <p className="text-lg font-bold text-[#00C2A8]">
                                            {formatAmount(
                                                request.payment?.totalAmount ||
                                                ((request.payment?.baseServiceFee || 0) + (request.payment?.travelCharges || 0)) ||
                                                request.payment?.amount ||
                                                0
                                            )}
                                        </p>
                                        <p className="text-xs text-[#6B7280]">
                                            {getPaymentMethod(request.payment)}
                                            {request.payment?.advancePaid && request.payment?.advanceAmount ? ` (₹${Math.round(request.payment.advanceAmount).toLocaleString('en-IN')})` : ''}
                                        </p>
                                        {request.payment?.travelCharges > 0 ? (
                                            <p className="text-[11px] text-[#6B7280] mt-0.5">
                                                Incl. {formatAmount(request.payment.travelCharges)} Travel
                                            </p>
                                        ) : (
                                            <p className="text-[11px] text-[#6B7280] mt-0.5">
                                                Service Fee
                                            </p>
                                        )}
                                    </div>
                                </div>

                                {/* Divider */}
                                <div className="my-4 h-px bg-gray-200"></div>

                                {/* Service Details */}
                                <div>
                                    <h4 className="mb-2 font-semibold text-[#3A3A3A]">
                                        Service Details
                                    </h4>
                                    <div className="space-y-2 text-sm">
                                        {/* Service Name */}
                                        <div className="flex items-center gap-2 text-[#6B7280]">
                                            <span className="material-symbols-outlined !text-xl text-[#00C2A8]">
                                                design_services
                                            </span>
                                            <span className="text-[#3A3A3A]">
                                                {request.service?.name || "Service"}
                                                {request.service?.machineType &&
                                                    ` (${request.service.machineType})`}
                                            </span>
                                        </div>

                                        {/* Date and Time */}
                                        <div className="flex items-center gap-2">
                                            <span className="material-symbols-outlined !text-xl text-[#00C2A8]">
                                                calendar_today
                                            </span>
                                            <span className="text-[#3A3A3A]">
                                                {formatDate(
                                                    request.scheduledDate,
                                                    request.scheduledTime
                                                )}
                                            </span>
                                        </div>

                                        {/* Address */}
                                        <div className="flex items-start gap-2">
                                            <span className="material-symbols-outlined !text-xl text-[#00C2A8]">
                                                location_on
                                            </span>
                                            <span className="text-[#3A3A3A]">
                                                {formatAddress(request.address)}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {/* Action Buttons */}
                                <div className="mt-4 flex gap-2" onClick={(e) => e.stopPropagation()}>
                                    {/* View Details/Status Button - Changes based on tab */}
                                    <button
                                        onClick={() => {
                                            if (activeTab === "New") {
                                                navigate(`/vendor/bookings/${request._id}`);
                                            } else {
                                                navigate(`/vendor/booking/${request._id}/status`);
                                            }
                                        }}
                                        className="relative flex-1 rounded-full bg-gradient-to-b from-[#B3E5FC] via-[#E1F5FE] to-[#81D4FA] text-[#1976D2] py-2 px-3 text-xs font-semibold hover:from-[#90CAF9] hover:via-[#BBDEFB] hover:to-[#64B5F6] transition-all shadow-sm hover:shadow-md active:scale-[0.98] overflow-hidden flex items-center justify-center"
                                    >
                                        {/* Glossy/Highlight Effect */}
                                        <div className="absolute top-0 left-0 right-0 h-1/2 bg-gradient-to-b from-white/40 to-transparent"></div>
                                        <span className="relative z-10">
                                            {activeTab === "New" ? "View Details" : "View Status"}
                                        </span>
                                    </button>

                                    {/* Accept/Reject Buttons - Only for New/ASSIGNED requests (PENDING bookings don't have action buttons) */}
                                    {activeTab === "New" &&
                                        (request.vendorStatus || request.status) === "ASSIGNED" && (
                                            <>
                                                <button
                                                    onClick={() =>
                                                        handleReject(request._id)
                                                    }
                                                    disabled={
                                                        actionLoading === request._id
                                                    }
                                                    className="flex-1 rounded-full bg-red-50 py-2 px-3 text-xs font-bold text-red-600 transition-colors hover:bg-red-100 disabled:opacity-50 disabled:cursor-not-allowed shadow-sm"
                                                >
                                                    {actionLoading === request._id
                                                        ? "Processing..."
                                                        : "Decline"}
                                                </button>
                                                <button
                                                    onClick={() =>
                                                        handleAccept(request._id)
                                                    }
                                                    disabled={
                                                        actionLoading === request._id
                                                    }
                                                    className="flex-1 rounded-full bg-green-500 py-2 px-3 text-xs font-bold text-white shadow-sm hover:bg-green-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                                >
                                                    {actionLoading === request._id
                                                        ? "Processing..."
                                                        : "Accept"}
                                                </button>
                                            </>
                                        )}
                                </div>
                            </div>
                            )
                        ))
                    )}
                </div>
            </PageContainer>

            {/* Accept Booking — Schedule Time Modal */}
            {showAcceptScheduler && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md px-4 touch-none overscroll-contain"
                    onClick={() => setShowAcceptScheduler(false)}
                    onTouchMove={(e) => {
                        if (e.target === e.currentTarget) e.preventDefault();
                    }}
                >
                    <div
                        className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-6 space-y-5 overscroll-contain"
                        onClick={(e) => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="flex items-center gap-3">
                            <div className="p-2.5 bg-green-100 rounded-2xl">
                                <IoCalendarOutline className="text-green-600 text-xl" />
                            </div>
                            <div>
                                <h3 className="text-base font-bold text-gray-900">Set Visit Time Slot</h3>
                                <p className="text-xs text-gray-500 mt-0.5">Select your arrival time slot for the survey</p>
                            </div>
                        </div>

                        {/* Read-Only Locked Date Field */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-gray-600 flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                    <IoCalendarOutline className="text-gray-400" /> Survey Date
                                </span>
                                <span className="text-[11px] font-medium text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 flex items-center gap-1">
                                    <IoLockClosedOutline className="text-[10px]" /> User Selected
                                </span>
                            </label>
                            <div className="w-full px-4 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-sm font-bold text-gray-800 flex items-center justify-between cursor-not-allowed">
                                <span>
                                    {acceptScheduleDate
                                        ? new Date(acceptScheduleDate).toLocaleDateString("en-IN", {
                                            weekday: "short",
                                            day: "numeric",
                                            month: "short",
                                            year: "numeric"
                                        })
                                        : new Date().toLocaleDateString("en-IN", {
                                            weekday: "short",
                                            day: "numeric",
                                            month: "short",
                                            year: "numeric"
                                        })
                                    }
                                </span>
                                <IoLockClosedOutline className="text-gray-400" />
                            </div>
                        </div>

                        {/* Interactive Time Slot Selector Grid */}
                        <div className="space-y-2">
                            <label className="text-xs font-semibold text-gray-700 flex items-center justify-between">
                                <span className="flex items-center gap-1.5">
                                    <IoTimeOutline className="text-emerald-600 text-sm" /> Select Time Slot
                                </span>
                                {acceptScheduleTime && (
                                    <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                                        {acceptScheduleTime}
                                    </span>
                                )}
                            </label>

                            <div className="max-h-52 overflow-y-auto space-y-3 pr-1 custom-scrollbar overscroll-contain">
                                {/* Morning */}
                                <div>
                                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                                        🌅 Morning Slots
                                    </span>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {[
                                            "06:00 AM - 07:00 AM",
                                            "07:00 AM - 08:00 AM",
                                            "08:00 AM - 09:00 AM",
                                            "09:00 AM - 10:00 AM",
                                            "10:00 AM - 11:00 AM",
                                            "11:00 AM - 12:00 PM"
                                        ].map((slot) => {
                                            const isSelected = acceptScheduleTime === slot;
                                            return (
                                                <button
                                                    key={slot}
                                                    type="button"
                                                    onClick={() => setAcceptScheduleTime(slot)}
                                                    className={`px-2.5 py-2 text-[11px] font-bold rounded-xl border transition-all duration-200 text-left flex items-center justify-between ${
                                                        isSelected
                                                            ? "bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.02]"
                                                            : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-emerald-50 hover:border-emerald-300"
                                                    }`}
                                                >
                                                    <span>{slot}</span>
                                                    {isSelected && <span className="text-xs font-black">✓</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Afternoon */}
                                <div>
                                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                                        ☀️ Afternoon Slots
                                    </span>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {[
                                            "12:00 PM - 01:00 PM",
                                            "01:00 PM - 02:00 PM",
                                            "02:00 PM - 03:00 PM",
                                            "03:00 PM - 04:00 PM"
                                        ].map((slot) => {
                                            const isSelected = acceptScheduleTime === slot;
                                            return (
                                                <button
                                                    key={slot}
                                                    type="button"
                                                    onClick={() => setAcceptScheduleTime(slot)}
                                                    className={`px-2.5 py-2 text-[11px] font-bold rounded-xl border transition-all duration-200 text-left flex items-center justify-between ${
                                                        isSelected
                                                            ? "bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.02]"
                                                            : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-emerald-50 hover:border-emerald-300"
                                                    }`}
                                                >
                                                    <span>{slot}</span>
                                                    {isSelected && <span className="text-xs font-black">✓</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Evening */}
                                <div>
                                    <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider block mb-1.5">
                                        🌆 Evening Slots
                                    </span>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        {[
                                            "04:00 PM - 05:00 PM",
                                            "05:00 PM - 06:00 PM",
                                            "06:00 PM - 07:00 PM"
                                        ].map((slot) => {
                                            const isSelected = acceptScheduleTime === slot;
                                            return (
                                                <button
                                                    key={slot}
                                                    type="button"
                                                    onClick={() => setAcceptScheduleTime(slot)}
                                                    className={`px-2.5 py-2 text-[11px] font-bold rounded-xl border transition-all duration-200 text-left flex items-center justify-between ${
                                                        isSelected
                                                            ? "bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-500/20 scale-[1.02]"
                                                            : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-emerald-50 hover:border-emerald-300"
                                                    }`}
                                                >
                                                    <span>{slot}</span>
                                                    {isSelected && <span className="text-xs font-black">✓</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        </div>

                        {/* Confirmation Banner */}
                        {acceptScheduleTime && (
                            <div className="bg-green-50 border border-green-200 rounded-xl px-4 py-2.5 text-xs font-semibold text-green-800 flex items-center gap-2">
                                <span className="text-green-600 text-sm">✓</span>
                                <span>Visit set for <strong>{acceptScheduleTime}</strong></span>
                            </div>
                        )}

                        {/* Actions */}
                        <div className="flex gap-3 pt-1">
                            <button
                                onClick={() => {
                                    setShowAcceptScheduler(false);
                                    setSelectedBookingId(null);
                                    setAcceptScheduleDate("");
                                    setAcceptScheduleTime("");
                                }}
                                className="flex-1 py-2.5 rounded-xl border border-gray-200 text-sm font-semibold text-gray-600 hover:bg-gray-50 transition-colors"
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleAcceptConfirm}
                                disabled={!acceptScheduleTime}
                                className="flex-1 py-2.5 rounded-xl bg-green-600 text-white text-sm font-bold hover:bg-green-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                            >
                                Confirm &amp; Accept
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* Rejection Reason Input Modal */}
            <InputModal
                isOpen={showRejectInput}
                onClose={() => {
                    setShowRejectInput(false);
                    setRejectionReason("");
                }}
                onSubmit={handleRejectionReasonSubmit}
                title="Decline / Reject Booking"
                message="Please select a reason for rejecting this survey booking:"
                options={VENDOR_REJECTION_REASONS}
                submitText="Continue"
                cancelText="Cancel"
            />

            {/* Reject Booking Confirmation Modal */}
            <ConfirmModal
                isOpen={showRejectConfirm}
                onClose={() => {
                    setShowRejectConfirm(false);
                    setSelectedBookingId(null);
                    setRejectionReason("");
                }}
                onConfirm={handleRejectConfirm}
                title="Confirm Rejection"
                message="Are you sure you want to reject this booking?"
                confirmText="Yes, Reject"
                cancelText="Cancel"
                confirmColor="danger"
            />

            {/* Start Survey OTP Modal */}
            <OTPInputModal
                isOpen={showStartOTPModal}
                onClose={() => {
                    setShowStartOTPModal(false);
                    setSelectedBookingId(null);
                }}
                onSubmit={handleVerifyStartOTP}
                onResend={() => handleResendOTP("start")}
                resending={resendingOTP}
                title="Start Survey OTP"
                message="Please ask the customer for the Start Survey OTP to begin the survey."
                submitText="Verify OTP"
                isLoading={verifyingOTP}
            />

            {/* End Survey OTP Modal */}
            <OTPInputModal
                isOpen={showEndOTPModal}
                onClose={() => {
                    setShowEndOTPModal(false);
                    setSelectedBookingId(null);
                }}
                onSubmit={handleVerifyEndOTP}
                onResend={() => handleResendOTP("end")}
                resending={resendingOTP}
                title="End Survey OTP"
                message="Please ask the customer for the End Survey OTP to complete the survey."
                submitText="Verify OTP"
                isLoading={verifyingOTP}
            />

            {/* Early Journey Departure Confirmation Modal */}
            <ConfirmModal
                isOpen={!!earlyJourneyBooking}
                onClose={() => setEarlyJourneyBooking(null)}
                onConfirm={async () => {
                    const b = earlyJourneyBooking;
                    setEarlyJourneyBooking(null);
                    if (b) await executeMarkEnRoute(b);
                }}
                title="Early Departure Confirmation"
                message={`This groundwater survey is scheduled for ${
                    earlyJourneyBooking?.scheduledDate
                        ? new Date(earlyJourneyBooking.scheduledDate).toLocaleDateString("en-IN", {
                            weekday: "short",
                            day: "numeric",
                            month: "short",
                            year: "numeric"
                        })
                        : "a future date"
                }${
                    earlyJourneyBooking?.scheduledTime ? ` (${earlyJourneyBooking.scheduledTime})` : ""
                }.\n\nStarting the journey now will notify the customer that you are on your way and activate live GPS tracking.\n\nAre you sure you want to start traveling now?`}
                confirmText="Yes, Start Journey"
                cancelText="Cancel"
                confirmColor="primary"
            />
        </>
    );
}
