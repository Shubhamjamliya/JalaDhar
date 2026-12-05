import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
    IoChevronBackOutline,
    IoTimeOutline,
    IoLocationOutline,
    IoCallOutline,
    IoMailOutline,
    IoPersonOutline,
    IoConstructOutline,
    IoDocumentTextOutline,
    IoAlertCircleOutline,
    IoImageOutline,
    IoCheckmarkCircleOutline,
    IoCloseCircleOutline,
    IoWalletOutline,
    IoNavigateOutline,
    IoDownloadOutline
} from "react-icons/io5";
import { getBookingDetails, resolveInfeasibleBooking } from "../../../services/adminApi";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";
import { formatAcresGuntasDisplay } from "../../../utils/landAreaHelper";

const InfoRow = ({ icon: Icon, label, value }) => (
    <div className="flex items-start gap-3 py-2">
        <Icon className="text-xl text-gray-400 mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0">
            <p className="text-xs text-gray-500 mb-1">{label}</p>
            <p className="text-sm font-medium text-gray-800 break-words">{value || "N/A"}</p>
        </div>
    </div>
);

export default function AdminBookingDetails() {
    const navigate = useNavigate();
    const { bookingId } = useParams();
    const [loading, setLoading] = useState(true);
    const [booking, setBooking] = useState(null);
    const [submittingArbitration, setSubmittingArbitration] = useState(false);
    const [arbitrationDecision, setArbitrationDecision] = useState("APPROVE_INCOMPLETE");
    const [payTravelFee, setPayTravelFee] = useState(true);
    const [travelFeeAmount, setTravelFeeAmount] = useState("");
    const [userRefundAmount, setUserRefundAmount] = useState("");
    const [adminNotes, setAdminNotes] = useState("");
    const toast = useToast();

    const loadBookingDetails = async () => {
        try {
            setLoading(true);
            const response = await getBookingDetails(bookingId);
            if (response.success) {
                setBooking(response.data.booking);
            } else {
                toast.showError(response.message || "Failed to load booking details");
            }
        } catch (err) {
            handleApiError(err, "Failed to load booking details");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        if (bookingId) {
            loadBookingDetails();
        }
    }, [bookingId]);

    useEffect(() => {
        if (booking?.payment) {
            const travel = booking.payment.travelCharges || 0;
            const advance = booking.payment.advanceAmount || 0;
            setTravelFeeAmount(travel);
            setUserRefundAmount(Math.max(0, advance - travel));
        }
    }, [booking?._id]);

    const handleResolveInfeasible = async () => {
        try {
            setSubmittingArbitration(true);
            const payload = {
                decision: arbitrationDecision,
                travelFeePayableToVendor: arbitrationDecision === 'APPROVE_INCOMPLETE' ? payTravelFee : false,
                travelFeeAmount: arbitrationDecision === 'APPROVE_INCOMPLETE' && payTravelFee ? parseFloat(travelFeeAmount) || 0 : 0,
                userRefundAmount: parseFloat(userRefundAmount) || 0,
                adminNotes: adminNotes.trim()
            };
            const response = await resolveInfeasibleBooking(bookingId, payload);
            if (response.success) {
                toast.showSuccess("On-site infeasibility case resolved and funds disbursed!");
                loadBookingDetails();
            } else {
                toast.showError(response.message || "Failed to resolve infeasibility case");
            }
        } catch (err) {
            handleApiError(err, "Failed to resolve infeasibility case");
        } finally {
            setSubmittingArbitration(false);
        }
    };

    const formatDate = (dateString, timeString) => {
        if (!dateString) return "N/A";
        const date = new Date(dateString);
        const formattedDate = date.toLocaleDateString("en-IN", {
            day: "numeric",
            month: "short",
            year: "numeric",
        });
        if (timeString) {
            return `${formattedDate}, ${timeString}`;
        }
        return formattedDate;
    };

    const formatAmount = (amount) => {
        if (!amount) return "₹0.00";
        return `₹${amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    };

    const getStatusColor = (status) => {
        const colors = {
            PENDING: "bg-yellow-100 text-yellow-700",
            ASSIGNED: "bg-blue-100 text-blue-700",
            ACCEPTED: "bg-green-100 text-green-700",
            VISITED: "bg-purple-100 text-purple-700",
            REPORT_UPLOADED: "bg-indigo-100 text-indigo-700",
            AWAITING_PAYMENT: "bg-orange-100 text-orange-700",
            BOREWELL_UPLOADED: "bg-pink-100 text-pink-700",
            ADMIN_APPROVED: "bg-teal-100 text-teal-700",
            COMPLETED: "bg-green-100 text-green-700",
            CANCELLED: "bg-red-100 text-red-700",
            EXPERT_CANCELLED: "bg-amber-100 text-amber-800 font-bold border border-amber-300",
            UNABLE_TO_COMPLETE: "bg-orange-100 text-orange-800 font-bold border border-orange-300",
        };
        return colors[status] || "bg-gray-100 text-gray-700";
    };

    if (loading) {
        return <LoadingSpinner message="Loading booking details..." />;
    }

    if (!booking) {
        return (
            <div className="text-center py-12">
                <p className="text-gray-600 mb-4">Booking not found</p>
                <button
                    onClick={() => navigate("/admin/bookings")}
                    className="bg-[#0A84FF] text-white px-6 py-2 rounded-lg font-semibold hover:bg-[#005BBB] transition-colors"
                >
                    Back to Bookings
                </button>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex items-center gap-4">
                <button
                    onClick={() => navigate("/admin/bookings")}
                    className="p-2 hover:bg-gray-100 rounded-lg transition-colors"
                >
                    <IoChevronBackOutline className="text-2xl text-gray-600" />
                </button>
                <div>
                    <h1 className="text-2xl font-bold text-gray-900">Booking Details</h1>
                    <p className="text-sm text-gray-500">ID: #{booking._id.toString().slice(-8).toUpperCase()}</p>
                </div>
            </div>

            {/* Status Card */}
            <div className="bg-white rounded-lg shadow-sm p-6">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-semibold text-gray-900">Booking Status</h2>
                    <span className={`px-3 py-1 rounded-full text-sm font-medium ${getStatusColor(booking.status)}`}>
                        {booking.status}
                    </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                    <div>
                        <span className="text-gray-500">User Status:</span>
                        <span className={`ml-2 px-2 py-1 rounded text-xs font-medium ${getStatusColor(booking.userStatus || booking.status)}`}>
                            {booking.userStatus || booking.status}
                        </span>
                    </div>
                    <div>
                        <span className="text-gray-500">Vendor Status:</span>
                        <span className={`ml-2 px-2 py-1 rounded text-xs font-medium ${getStatusColor(booking.vendorStatus || booking.status)}`}>
                            {booking.vendorStatus || booking.status}
                        </span>
                    </div>
                </div>
            </div>

            {/* Cancellation & Reliability Audit Card */}
            {(booking.status === "EXPERT_CANCELLED" || booking.cancellationDetails?.cancelledBy || booking.status === "CANCELLED") && (
                <div className="bg-white rounded-lg shadow-sm p-6 border-l-4 border-amber-500">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                            <IoAlertCircleOutline className="text-amber-500 text-2xl" />
                            <span>Cancellation & Reliability Audit</span>
                        </h2>
                        {booking.cancellationDetails?.isSameDay && (
                            <span className="px-2.5 py-1 bg-red-100 text-red-800 text-xs font-black rounded-full uppercase tracking-wider">
                                Same-Day Cancellation
                            </span>
                        )}
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm bg-amber-50/50 p-4 rounded-xl border border-amber-100">
                        <div>
                            <span className="text-xs font-semibold text-gray-500 uppercase block">Cancelled By</span>
                            <span className="font-bold text-gray-900 mt-0.5 block">
                                {booking.cancellationDetails?.cancelledBy === "VENDOR" ? "Expert / Service Partner" : "Customer / System"}
                            </span>
                        </div>
                        <div>
                            <span className="text-xs font-semibold text-gray-500 uppercase block">Cancellation Type</span>
                            <span className="font-bold text-gray-900 mt-0.5 block">
                                {booking.cancellationDetails?.cancellationType || "STANDARD"}
                            </span>
                        </div>
                        <div className="md:col-span-2">
                            <span className="text-xs font-semibold text-gray-500 uppercase block">Cancellation Reason</span>
                            <span className="font-semibold text-slate-800 mt-0.5 block bg-white p-2.5 rounded-lg border border-amber-200">
                                {booking.cancellationDetails?.reason || booking.cancellationReason || "No reason specified"}
                            </span>
                        </div>
                        {booking.cancellationDetails?.userResolution && (
                            <div className="md:col-span-2 p-3 bg-white rounded-lg border border-blue-200">
                                <span className="text-xs font-bold text-[#0A84FF] uppercase block">Customer Resolution Status</span>
                                <div className="flex items-center justify-between mt-1 text-xs">
                                    <span className="font-bold text-slate-900">
                                        Resolution: {booking.cancellationDetails.userResolution.status}
                                    </span>
                                    {booking.cancellationDetails.userResolution.refundAmount > 0 && (
                                        <span className="font-bold text-emerald-700">
                                            Refunded: {formatAmount(booking.cancellationDetails.userResolution.refundAmount)}
                                        </span>
                                    )}
                                </div>
                                {booking.cancellationDetails.userResolution.notes && (
                                    <p className="text-[11px] text-gray-500 mt-1">{booking.cancellationDetails.userResolution.notes}</p>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Unable to Complete Survey (On-Site Infeasibility) Review Card */}
            {(booking.status === "UNABLE_TO_COMPLETE" || booking.unableToCompleteDetails?.reported) && (
                <div className="bg-white rounded-lg shadow-sm p-6 border-l-4 border-orange-500">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                            <IoConstructOutline className="text-orange-500 text-2xl" />
                            <span>On-Site Infeasibility Report (Mediation & Settlement)</span>
                        </h2>
                        <span className={`px-2.5 py-1 text-xs font-black rounded-full uppercase ${
                            booking.unableToCompleteDetails?.adminReview?.status === 'RESOLVED'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-orange-100 text-orange-800'
                        }`}>
                            {booking.unableToCompleteDetails?.adminReview?.status === 'RESOLVED' ? 'Settlement Resolved' : 'Admin Review Pending'}
                        </span>
                    </div>

                    <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm bg-orange-50/50 p-4 rounded-xl border border-orange-100">
                            <div>
                                <span className="text-xs font-semibold text-gray-500 uppercase block">Obstruction Category</span>
                                <span className="font-bold text-orange-950 mt-0.5 block">
                                    {booking.unableToCompleteDetails?.reasonCategory || "Physical Constraint"}
                                </span>
                            </div>
                            <div>
                                <span className="text-xs font-semibold text-gray-500 uppercase block">Reported At</span>
                                <span className="font-bold text-gray-900 mt-0.5 block">
                                    {formatDate(booking.unableToCompleteDetails?.reportedAt)}
                                </span>
                            </div>
                            <div className="md:col-span-2">
                                <span className="text-xs font-semibold text-gray-500 uppercase block">Expert Field Explanation</span>
                                <p className="text-xs font-semibold text-slate-800 mt-0.5 bg-white p-3 rounded-lg border border-orange-200">
                                    {booking.unableToCompleteDetails?.reasonDescription || "No detailed remarks provided"}
                                </p>
                            </div>
                        </div>

                        {/* On-Site Geotagged Evidence Photos */}
                        {booking.unableToCompleteDetails?.photos && booking.unableToCompleteDetails.photos.length > 0 && (
                            <div>
                                <h3 className="text-xs font-bold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1">
                                    <IoImageOutline className="text-base" />
                                    <span>On-Site Photographic Evidence ({booking.unableToCompleteDetails.photos.length})</span>
                                </h3>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                    {booking.unableToCompleteDetails.photos.map((photo, idx) => (
                                        <a
                                            key={idx}
                                            href={photo.url || photo}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="block rounded-xl overflow-hidden border border-gray-200 hover:opacity-90 shadow-2xs"
                                        >
                                            <img
                                                src={photo.url || photo}
                                                alt={`Evidence ${idx + 1}`}
                                                className="w-full h-28 object-cover"
                                            />
                                        </a>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Interactive Admin Arbitration & Settlement Panel */}
                        {booking.unableToCompleteDetails?.adminReview?.status === 'RESOLVED' ? (
                            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-xl space-y-2.5">
                                <div className="flex items-center justify-between">
                                    <span className="text-xs font-black text-emerald-900 uppercase tracking-wider flex items-center gap-1.5">
                                        <IoCheckmarkCircleOutline className="text-base text-emerald-600" />
                                        Arbitration & Settlement Finalized
                                    </span>
                                    <span className="text-[11px] font-bold text-emerald-700">
                                        {formatDate(booking.unableToCompleteDetails.adminReview.reviewedAt)}
                                    </span>
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                    <div className="bg-white p-2.5 rounded-lg border border-emerald-100">
                                        <span className="text-gray-500 block font-medium">Decision:</span>
                                        <span className="font-bold text-emerald-950">
                                            {booking.unableToCompleteDetails.adminReview.decision === 'APPROVE_INCOMPLETE'
                                                ? '✅ Infeasibility Accepted (Travel Protected)'
                                                : '❌ Claim Rejected (Full Refund)'}
                                        </span>
                                    </div>
                                    <div className="bg-white p-2.5 rounded-lg border border-emerald-100">
                                        <span className="text-gray-500 block font-medium">Travel Allowance to Expert:</span>
                                        <span className="font-bold text-slate-900">
                                            {formatAmount(booking.unableToCompleteDetails.adminReview.travelFeeAmount || 0)}
                                        </span>
                                    </div>
                                    <div className="bg-white p-2.5 rounded-lg border border-emerald-100">
                                        <span className="text-gray-500 block font-medium">Customer Refund Credited:</span>
                                        <span className="font-bold text-slate-900">
                                            {formatAmount(booking.unableToCompleteDetails.adminReview.userRefundAmount || 0)} ({booking.unableToCompleteDetails.adminReview.userRefundPercentage || 100}%)
                                        </span>
                                    </div>
                                    <div className="bg-white p-2.5 rounded-lg border border-emerald-100">
                                        <span className="text-gray-500 block font-medium">Admin Remarks:</span>
                                        <span className="font-bold text-slate-900">
                                            {booking.unableToCompleteDetails.adminReview.notes || 'Settlement finalized.'}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="p-4 bg-slate-50 border-2 border-orange-200 rounded-2xl space-y-4">
                                <div className="flex items-center justify-between border-b border-gray-200 pb-2">
                                    <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                                        <IoWalletOutline className="text-orange-600 text-base" />
                                        Arbitrate & Settle Funds
                                    </h3>
                                    <span className="text-[11px] font-bold text-orange-700 bg-orange-100 px-2 py-0.5 rounded-full">
                                        Action Required
                                    </span>
                                </div>

                                <div className="space-y-3">
                                    {/* Decision Choice */}
                                    <div>
                                        <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                                            Arbitration Decision
                                        </label>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setArbitrationDecision("APPROVE_INCOMPLETE");
                                                    setPayTravelFee(true);
                                                    const travel = booking.payment?.travelCharges || 0;
                                                    const adv = booking.payment?.advanceAmount || 0;
                                                    setTravelFeeAmount(travel);
                                                    setUserRefundAmount(Math.max(0, adv - travel));
                                                }}
                                                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                                                    arbitrationDecision === "APPROVE_INCOMPLETE"
                                                        ? "border-emerald-500 bg-emerald-50/80 text-emerald-950 ring-2 ring-emerald-500/20"
                                                        : "border-gray-200 bg-white hover:bg-gray-50 text-gray-700"
                                                }`}
                                            >
                                                <div className="font-bold text-xs">Accept Infeasibility Claim</div>
                                                <div className="text-[11px] text-gray-500 mt-0.5">
                                                    Preserve expert's travel allowance & refund remaining balance to customer
                                                </div>
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setArbitrationDecision("REJECT_INCOMPLETE");
                                                    setPayTravelFee(false);
                                                    setTravelFeeAmount(0);
                                                    setUserRefundAmount(booking.payment?.advanceAmount || 0);
                                                }}
                                                className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                                                    arbitrationDecision === "REJECT_INCOMPLETE"
                                                        ? "border-rose-500 bg-rose-50/80 text-rose-950 ring-2 ring-rose-500/20"
                                                        : "border-gray-200 bg-white hover:bg-gray-50 text-gray-700"
                                                }`}
                                            >
                                                <div className="font-bold text-xs">Reject Claim (False Claim)</div>
                                                <div className="text-[11px] text-gray-500 mt-0.5">
                                                    100% full refund to customer & no travel payout to expert
                                                </div>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Financial Breakdown Inputs */}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                        <div>
                                            <label className="block text-xs font-bold text-gray-700 mb-1">
                                                Travel Allowance to Expert (₹)
                                            </label>
                                            <input
                                                type="number"
                                                value={travelFeeAmount}
                                                disabled={arbitrationDecision === "REJECT_INCOMPLETE"}
                                                onChange={(e) => {
                                                    const val = parseFloat(e.target.value) || 0;
                                                    setTravelFeeAmount(e.target.value);
                                                    const adv = booking.payment?.advanceAmount || 0;
                                                    setUserRefundAmount(Math.max(0, adv - val));
                                                }}
                                                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold text-gray-800 focus:ring-2 focus:ring-orange-400 bg-white disabled:bg-gray-100 disabled:text-gray-400"
                                                placeholder="0.00"
                                            />
                                            <span className="text-[10px] text-gray-500 mt-0.5 block">
                                                Calculated Travel Charges: {formatAmount(booking.payment?.travelCharges || 0)}
                                            </span>
                                        </div>

                                        <div>
                                            <label className="block text-xs font-bold text-gray-700 mb-1">
                                                Refund to Customer Wallet (₹)
                                            </label>
                                            <input
                                                type="number"
                                                value={userRefundAmount}
                                                onChange={(e) => setUserRefundAmount(e.target.value)}
                                                className="w-full px-3 py-2 border border-gray-300 rounded-xl text-sm font-bold text-gray-800 focus:ring-2 focus:ring-orange-400 bg-white"
                                                placeholder="0.00"
                                            />
                                            <span className="text-[10px] text-gray-500 mt-0.5 block">
                                                Total Advance Paid: {formatAmount(booking.payment?.advanceAmount || 0)}
                                            </span>
                                        </div>
                                    </div>

                                    {/* Admin Remarks */}
                                    <div>
                                        <label className="block text-xs font-bold text-gray-700 mb-1">
                                            Admin Arbitration Remarks / Justification
                                        </label>
                                        <textarea
                                            value={adminNotes}
                                            onChange={(e) => setAdminNotes(e.target.value)}
                                            rows="2"
                                            placeholder="Enter mediation remarks (shared with customer & expert)..."
                                            className="w-full px-3 py-2 border border-gray-300 rounded-xl text-xs font-medium text-gray-800 focus:ring-2 focus:ring-orange-400 bg-white resize-none"
                                        />
                                    </div>

                                    {/* Submit Action */}
                                    <div className="pt-2">
                                        <button
                                            type="button"
                                            onClick={handleResolveInfeasible}
                                            disabled={submittingArbitration}
                                            className="w-full sm:w-auto px-6 py-3 bg-gradient-to-r from-orange-600 to-amber-600 hover:from-orange-700 hover:to-amber-700 text-white text-xs font-black rounded-xl shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                                        >
                                            <IoCheckmarkCircleOutline className="text-base" />
                                            <span>{submittingArbitration ? "Processing Settlement..." : "Resolve & Disburse Funds"}</span>
                                        </button>
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Customer Details */}
            <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Customer Details</h2>
                <div className="space-y-3">
                    <InfoRow icon={IoPersonOutline} label="Customer Name" value={booking.user?.name || booking.customerName || "Customer"} />
                    {booking.user?.email && !booking.user.email.endsWith('@jaladhar.internal') && (
                        <InfoRow icon={IoMailOutline} label="Email" value={booking.user.email} />
                    )}
                    
                    <div className="flex items-center justify-between py-1 border-b border-gray-50">
                        <div className="flex items-center gap-2 text-sm text-gray-600">
                            <IoCallOutline className="text-gray-400 text-lg" />
                            <span className="w-32 text-gray-500 font-medium">Primary Mobile:</span>
                            <span className="font-bold text-gray-900">{booking.user?.phone || booking.phone || 'N/A'}</span>
                        </div>
                        {(booking.user?.phone || booking.phone) && (
                            <a
                                href={`tel:${booking.user?.phone || booking.phone}`}
                                className="px-3 py-1 bg-blue-50 text-[#0A84FF] text-xs font-bold rounded-lg hover:bg-blue-100 transition-colors flex items-center gap-1"
                            >
                                <IoCallOutline /> Call
                            </a>
                        )}
                    </div>

                    {(booking.alternatePhone || booking.user?.alternatePhone) && (
                        <div className="flex items-center justify-between py-1">
                            <div className="flex items-center gap-2 text-sm text-gray-600">
                                <IoCallOutline className="text-gray-400 text-lg" />
                                <span className="w-32 text-gray-500 font-medium">Alternate Mobile:</span>
                                <span className="font-bold text-gray-900">
                                    {booking.alternatePhone || booking.user?.alternatePhone}
                                </span>
                            </div>
                            <a
                                href={`tel:${booking.alternatePhone || booking.user?.alternatePhone}`}
                                className="px-3 py-1 bg-amber-50 text-amber-700 text-xs font-bold rounded-lg hover:bg-amber-100 transition-colors flex items-center gap-1 border border-amber-200"
                            >
                                <IoCallOutline /> Call Alt
                            </a>
                        </div>
                    )}
                </div>
            </div>

            {/* Expert Details */}
            <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Vendor Details</h2>
                <div className="space-y-1">
                    <InfoRow icon={IoPersonOutline} label="Name" value={booking.vendor?.name} />
                    <InfoRow icon={IoMailOutline} label="Email" value={booking.vendor?.email} />
                    <InfoRow icon={IoCallOutline} label="Phone" value={booking.vendor?.phone} />
                </div>
            </div>

            {/* Survey Information Card */}
            <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center gap-2">
                    <IoDocumentTextOutline className="text-[#0A84FF] text-xl" />
                    <span>Survey Information</span>
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                    <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                        <span className="text-xs font-semibold text-gray-500 uppercase block">Survey Category</span>
                        <span className="font-bold text-gray-900 mt-1 block">
                            {booking.surveyCategory || booking.purpose || booking.service?.category || "Agriculture"}
                        </span>
                    </div>
                    <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                        <span className="text-xs font-semibold text-gray-500 uppercase block">Land Area</span>
                        <span className="font-bold text-gray-900 mt-1 block">
                            {booking.purposeExtent
                                ? (() => {
                                    const unitLower = String(booking.areaUnit || ((booking.surveyCategory === 'Agriculture' || booking.purpose === 'Agriculture') ? 'acres' : 'sqft')).toLowerCase();
                                    if (unitLower === 'acres') return formatAcresGuntasDisplay(booking.purposeExtent);
                                    if (unitLower === 'sqyd') return `${booking.purposeExtent} Sq. Yd.`;
                                    return `${booking.purposeExtent} Sq. Ft.`;
                                })()
                                : (booking.areaExtent ? `${booking.areaExtent} ${booking.areaUnit || 'Acres'}` : "Not specified")
                            }
                        </span>
                    </div>
                    <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                        <span className="text-xs font-semibold text-gray-500 uppercase block">Purpose of Survey</span>
                        <span className="font-bold text-gray-900 mt-1 block">
                            {booking.purpose || "Groundwater Point Identification & Hydrogeological Survey"}
                        </span>
                    </div>
                    <div className="p-3 bg-gray-50 rounded-lg border border-gray-100">
                        <span className="text-xs font-semibold text-gray-500 uppercase block">Existing Borewells</span>
                        <span className="font-bold text-gray-900 mt-1 block">
                            {booking.existingBorewellInfo || "None / No Existing Borewell"}
                        </span>
                    </div>
                    <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-100 md:col-span-2">
                        <span className="text-xs font-semibold text-emerald-700 uppercase block">Preferred Survey Date & Time</span>
                        <span className="font-bold text-emerald-950 mt-1 block">
                            {formatDate(booking.scheduledDate, booking.scheduledTime)}
                        </span>
                    </div>
                </div>
            </div>

            {/* Service Details */}
            <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Service Details</h2>
                <div className="space-y-1">
                    <InfoRow icon={IoConstructOutline} label="Service Name" value={booking.service?.name} />
                    <InfoRow icon={IoDocumentTextOutline} label="Description" value={booking.service?.description} />
                    <InfoRow icon={IoTimeOutline} label="Scheduled Date" value={formatDate(booking.scheduledDate, booking.scheduledTime)} />
                </div>
            </div>

            {/* Survey Location Card */}
            <div className="bg-white rounded-lg shadow-sm p-6">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
                        <IoLocationOutline className="text-[#0A84FF] text-xl" />
                        <span>Survey Location</span>
                    </h2>
                    
                    <a
                        href={(booking.address?.coordinates?.lat || booking.address?.location?.coordinates?.[1]) && (booking.address?.coordinates?.lng || booking.address?.location?.coordinates?.[0])
                            ? `https://www.google.com/maps/dir/?api=1&destination=${booking.address?.coordinates?.lat || booking.address?.location?.coordinates?.[1]},${booking.address?.coordinates?.lng || booking.address?.location?.coordinates?.[0]}`
                            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([booking.address?.street, booking.village || booking.address?.village, booking.district || booking.address?.district, booking.state || booking.address?.state, booking.address?.pincode].filter(Boolean).join(', '))}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3.5 py-1.5 bg-[#0A84FF] hover:bg-blue-600 text-white text-xs font-bold rounded-lg transition-all flex items-center gap-1.5 shadow-sm"
                    >
                        <IoNavigateOutline className="text-sm" />
                        <span>Navigate with Google Maps</span>
                    </a>
                </div>

                <div className="space-y-3">
                    <InfoRow icon={IoLocationOutline} label="Complete Address" value={booking.address?.street || booking.address?.landmark || [booking.address?.city, booking.address?.state].filter(Boolean).join(", ") || "N/A"} />
                    
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
                        <div className="p-2.5 bg-gray-50 rounded-lg border border-gray-100">
                            <p className="text-[11px] text-gray-500 font-medium">Village</p>
                            <p className="text-xs font-bold text-gray-800 mt-0.5 truncate">{booking.village || booking.address?.village || booking.address?.city || "N/A"}</p>
                        </div>
                        <div className="p-2.5 bg-gray-50 rounded-lg border border-gray-100">
                            <p className="text-[11px] text-gray-500 font-medium">Mandal / Taluk</p>
                            <p className="text-xs font-bold text-gray-800 mt-0.5 truncate">{booking.mandal || booking.address?.mandal || "N/A"}</p>
                        </div>
                        <div className="p-2.5 bg-gray-50 rounded-lg border border-gray-100">
                            <p className="text-[11px] text-gray-500 font-medium">District</p>
                            <p className="text-xs font-bold text-gray-800 mt-0.5 truncate">{booking.district || booking.address?.district || "N/A"}</p>
                        </div>
                        <div className="p-2.5 bg-gray-50 rounded-lg border border-gray-100">
                            <p className="text-[11px] text-gray-500 font-medium">State</p>
                            <p className="text-xs font-bold text-gray-800 mt-0.5 truncate">{booking.state || booking.address?.state || "N/A"}</p>
                        </div>
                        <div className="p-2.5 bg-gray-50 rounded-lg border border-gray-100">
                            <p className="text-[11px] text-gray-500 font-medium">PIN Code</p>
                            <p className="text-xs font-bold text-gray-800 mt-0.5">{booking.address?.pincode || "N/A"}</p>
                        </div>
                        <div className="p-2.5 bg-gray-50 rounded-lg border border-gray-100">
                            <p className="text-[11px] text-gray-500 font-medium">GPS Coordinates</p>
                            <p className="text-xs font-bold text-emerald-700 mt-0.5 truncate">
                                {(booking.address?.coordinates?.lat || booking.address?.location?.coordinates?.[1]) && (booking.address?.coordinates?.lng || booking.address?.location?.coordinates?.[0])
                                    ? `${Number(booking.address?.coordinates?.lat || booking.address?.location?.coordinates?.[1]).toFixed(5)}, ${Number(booking.address?.coordinates?.lng || booking.address?.location?.coordinates?.[0]).toFixed(5)}`
                                    : "N/A"
                                }
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Customer Requirements Card */}
            <div className="bg-white rounded-lg shadow-sm p-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4 flex items-center gap-2">
                    <IoDocumentTextOutline className="text-[#0A84FF] text-xl" />
                    <span>Customer Requirements</span>
                </h2>

                <div className="space-y-4 text-sm">
                    {/* Customer Notes */}
                    <div className="p-3.5 bg-amber-50 rounded-lg border border-amber-100">
                        <span className="text-xs font-semibold text-amber-800 uppercase block mb-1">Customer Notes / Specific Instructions</span>
                        <p className="text-gray-900 font-medium whitespace-pre-line leading-relaxed">
                            {booking.customerNotes || booking.notes || "No specific notes provided by customer."}
                        </p>
                    </div>

                    {/* Uploaded Photos */}
                    <div className="p-3.5 bg-gray-50 rounded-lg border border-gray-100 space-y-2">
                        <span className="text-xs font-semibold text-gray-600 uppercase flex items-center gap-1.5">
                            <IoImageOutline className="text-base text-[#0A84FF]" />
                            <span>Uploaded Site Photos</span>
                        </span>
                        {(booking.customerPhotos?.length > 0 || booking.images?.length > 0 || booking.sitePhotos?.length > 0) ? (
                            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 pt-1">
                                {(booking.customerPhotos || booking.images || booking.sitePhotos || []).map((photo, idx) => {
                                    const imgUrl = typeof photo === 'string' ? photo : (photo.url || photo.preview);
                                    if (!imgUrl) return null;
                                    return (
                                        <a
                                            key={idx}
                                            href={imgUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="group relative aspect-square rounded-lg overflow-hidden border border-gray-200 shadow-sm block hover:ring-2 hover:ring-[#0A84FF] transition-all"
                                        >
                                            <img src={imgUrl} alt={`Customer Site Photo ${idx + 1}`} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white text-xs font-bold gap-1">
                                                <IoDownloadOutline className="text-base" /> View
                                            </div>
                                        </a>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="text-xs font-medium text-gray-400 italic">No site photos uploaded by customer.</p>
                        )}
                    </div>

                    {/* Supporting Documents (if any) */}
                    <div className="p-3.5 bg-gray-50 rounded-lg border border-gray-100 space-y-2">
                        <span className="text-xs font-semibold text-gray-600 uppercase flex items-center gap-1.5">
                            <IoDocumentTextOutline className="text-base text-emerald-600" />
                            <span>Supporting Documents (if any)</span>
                        </span>
                        {(booking.supportingDocuments?.length > 0 || booking.userDocuments?.length > 0) ? (
                            <div className="space-y-2 pt-1">
                                {(booking.supportingDocuments || booking.userDocuments || []).map((doc, idx) => {
                                    const docUrl = typeof doc === 'string' ? doc : doc.url;
                                    const docName = typeof doc === 'string' ? `Document ${idx + 1}` : (doc.name || `Supporting Document ${idx + 1}`);
                                    if (!docUrl) return null;
                                    return (
                                        <div key={idx} className="flex items-center justify-between p-2.5 bg-white rounded-lg border border-gray-200 text-xs">
                                            <div className="flex items-center gap-2 truncate pr-2">
                                                <IoDocumentTextOutline className="text-base text-[#0A84FF] shrink-0" />
                                                <span className="font-bold text-gray-800 truncate">{docName}</span>
                                            </div>
                                            <a
                                                href={docUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="px-3 py-1 bg-blue-50 text-[#0A84FF] font-bold rounded-md hover:bg-blue-100 transition-colors flex items-center gap-1 shrink-0"
                                            >
                                                <IoDownloadOutline /> View Document
                                            </a>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <p className="text-xs font-medium text-gray-400 italic">No supporting documents attached.</p>
                        )}
                    </div>
                </div>
            </div>

            {/* Payment Details */}
            {booking.payment && (
                <div className="bg-white rounded-lg shadow-sm p-6">
                    <h2 className="text-lg font-semibold text-gray-900 mb-4">Payment Details</h2>
                    <div className="space-y-2 text-sm">
                        <div className="flex justify-between">
                            <span className="text-gray-600">Total Survey Fee:</span>
                            <span className="font-medium">{formatAmount(booking.payment.baseServiceFee)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-gray-600">Travel Charges:</span>
                            <span className="font-medium">{formatAmount(booking.payment.travelCharges)}</span>
                        </div>
                        {typeof booking.payment.distance === "number" && (
                            <div className="flex justify-between">
                                <span className="text-gray-600">Travel Distance:</span>
                                <span className="font-medium text-right">
                                    {booking.payment.distance.toFixed(1)} km
                                    {booking.payment.travelSlab ? ` (${booking.payment.travelSlab} slab)` : ""}
                                    <span className={`block text-xs ${booking.payment.distanceSource === "ROAD" ? "text-emerald-600" : "text-amber-600"}`}>
                                        {booking.payment.distanceSource === "ROAD"
                                            ? "By road"
                                            : "Straight-line estimate (road distance unavailable)"}
                                    </span>
                                </span>
                            </div>
                        )}
                        {typeof booking.payment.replacementTravel?.allowance === "number" && (
                            <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 space-y-0.5">
                                <p className="font-semibold">Replacement expert travel</p>
                                <p>
                                    {booking.payment.replacementTravel.distance?.toFixed(1)} km
                                    {booking.payment.replacementTravel.distanceSource === "ROAD" ? " by road" : " (straight-line estimate)"}
                                    {" · paid "}{formatAmount(booking.payment.replacementTravel.allowance)}
                                </p>
                                {booking.payment.replacementTravel.platformCover > 0 && (
                                    <p>Covered by platform: {formatAmount(booking.payment.replacementTravel.platformCover)} (customer paid no extra)</p>
                                )}
                            </div>
                        )}
                        <div className="flex justify-between">
                            <span className="text-gray-600">Platform Fee:</span>
                            <span className="font-medium text-red-500">- {formatAmount(booking.vendorWalletPayments?.platformFee || 0)}</span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-gray-600">GST (if applicable):</span>
                            <span className="font-medium">{formatAmount(booking.payment.gst)}</span>
                        </div>
                        <div className="flex justify-between border-t pt-2 mt-2">
                            <span className="text-gray-600">Advance Received:</span>
                            <span className={`font-medium ${booking.payment.advancePaid ? "text-green-600" : "text-yellow-600"}`}>
                                {booking.payment.advancePaid ? formatAmount(booking.payment.advanceAmount) : 'Pending'}
                            </span>
                        </div>
                        <div className="flex justify-between">
                            <span className="text-gray-600">Balance Amount:</span>
                            <span className={`font-medium ${booking.payment.remainingPaid ? "text-green-600" : "text-yellow-600"}`}>
                                {booking.payment.remainingPaid ? `Paid (${formatAmount(booking.payment.remainingAmount)})` : formatAmount(booking.payment.remainingAmount)}
                            </span>
                        </div>
                        <div className="flex justify-between border-t-2 border-gray-200 pt-3 mt-3">
                            <span className="font-bold text-gray-900 text-base">Expert Earnings:</span>
                            <span className="font-bold text-blue-600 text-lg">
                                {formatAmount((booking.vendorWalletPayments?.totalVendorPayment) || ((booking.payment?.baseServiceFee || 0) + (booking.payment?.travelCharges || 0) - (booking.vendorWalletPayments?.platformFee || 0)))}
                            </span>
                        </div>
                        {booking.payment.firstInstallment && (
                            <div className="flex justify-between pt-2 border-t">
                                <span className="text-gray-600">First Installment:</span>
                                <span className={`font-medium ${booking.payment.firstInstallment.paid ? "text-green-600" : "text-yellow-600"}`}>
                                    {booking.payment.firstInstallment.paid ? "✓ Paid" : "⏳ Pending"} - {formatAmount(booking.payment.firstInstallment.amount)}
                                </span>
                            </div>
                        )}
                        {booking.payment.vendorSettlement && (
                            <div className="pt-2 border-t space-y-2">
                                <div className="flex justify-between">
                                    <span className="text-gray-600">Vendor Settlement Status:</span>
                                    <span className={`font-medium ${
                                        booking.payment.vendorSettlement.status === "COMPLETED" ? "text-green-600" :
                                        booking.payment.vendorSettlement.status === "PROCESSING" ? "text-yellow-600" :
                                        booking.payment.vendorSettlement.status === "FAILED" ? "text-red-600" :
                                        "text-gray-600"
                                    }`}>
                                        {booking.payment.vendorSettlement.status}
                                    </span>
                                </div>
                                {booking.payment.vendorSettlement.amount && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-600">Settlement Amount:</span>
                                        <span className="font-medium">{formatAmount(booking.payment.vendorSettlement.amount)}</span>
                                    </div>
                                )}
                                {booking.payment.vendorSettlement.incentive && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-600">Incentive:</span>
                                        <span className="font-medium text-green-600">{formatAmount(booking.payment.vendorSettlement.incentive)}</span>
                                    </div>
                                )}
                                {booking.payment.vendorSettlement.penalty && (
                                    <div className="flex justify-between">
                                        <span className="text-gray-600">Penalty:</span>
                                        <span className="font-medium text-red-600">{formatAmount(booking.payment.vendorSettlement.penalty)}</span>
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Report Section */}
            {booking.report && (
                <div className="bg-white rounded-lg shadow-sm p-6">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-lg font-semibold text-gray-900">Service Report</h2>
                        {booking.report.approvedAt ? (
                            <span className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-xs font-medium">
                                Approved
                            </span>
                        ) : booking.report.rejectedAt ? (
                            <span className="px-3 py-1 bg-red-100 text-red-700 rounded-full text-xs font-medium">
                                Rejected
                            </span>
                        ) : (
                            <span className="px-3 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs font-medium">
                                Pending Approval
                            </span>
                        )}
                    </div>
                    <div className="space-y-3">
                        <div>
                            <span className="text-sm text-gray-600">Water Found: </span>
                            <span className={`font-medium ${booking.report.waterFound ? "text-green-600" : "text-red-600"}`}>
                                {booking.report.waterFound ? "Yes" : "No"}
                            </span>
                        </div>
                        {booking.report.images && booking.report.images.length > 0 && (
                            <div>
                                <p className="text-sm text-gray-600 mb-2">Report Images:</p>
                                <div className="grid grid-cols-3 gap-2">
                                    {booking.report.images.slice(0, 6).map((img, index) => (
                                        <img
                                            key={index}
                                            src={img.url}
                                            alt={`Report ${index + 1}`}
                                            className="w-full h-24 object-cover rounded-lg cursor-pointer hover:opacity-80"
                                            onClick={() => window.open(img.url, '_blank')}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                        {booking.report.reportFile && (
                            <div>
                                <a
                                    href={booking.report.reportFile.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-2 text-[#0A84FF] hover:underline"
                                >
                                    <IoDocumentTextOutline className="text-lg" />
                                    <span>View Report PDF</span>
                                </a>
                            </div>
                        )}
                        
                        {/* Customer Feedback */}
                        {booking.report.feedback && typeof booking.report.feedback.isUseful === 'boolean' && (
                            <div className="pt-3 mt-3 border-t border-gray-100">
                                <span className="text-sm text-gray-600 block mb-2">Customer Feedback:</span>
                                <div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border ${booking.report.feedback.isUseful ? 'bg-emerald-50 border-emerald-100 text-emerald-700' : 'bg-red-50 border-red-100 text-red-700'}`}>
                                    <span className="text-lg">{booking.report.feedback.isUseful ? '👍' : '👎'}</span>
                                    <span className="text-xs font-bold uppercase tracking-wider">{booking.report.feedback.isUseful ? 'Helpful Report' : 'Not Helpful'}</span>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Borewell Result Section */}
            {booking.borewellResult && (
                <div className="bg-white rounded-lg shadow-sm p-6">
                    <div className="flex items-center justify-between mb-4">
                        <h2 className="text-lg font-semibold text-gray-900">Borewell Result</h2>
                        {booking.borewellResult.approvedAt ? (
                            <span className="px-3 py-1 bg-green-100 text-green-700 rounded-full text-xs font-medium">
                                Approved
                            </span>
                        ) : (
                            <span className="px-3 py-1 bg-yellow-100 text-yellow-700 rounded-full text-xs font-medium">
                                Pending Approval
                            </span>
                        )}
                    </div>
                    <div className="space-y-3">
                        <div>
                            <span className="text-sm text-gray-600">Status: </span>
                            <span className={`font-medium ${booking.borewellResult.status === "SUCCESS" ? "text-green-600" : "text-red-600"}`}>
                                {booking.borewellResult.status}
                            </span>
                        </div>
                        {booking.borewellResult.images && booking.borewellResult.images.length > 0 && (
                            <div>
                                <p className="text-sm text-gray-600 mb-2">Result Images:</p>
                                <div className="grid grid-cols-3 gap-2">
                                    {booking.borewellResult.images.map((img, index) => (
                                        <img
                                            key={index}
                                            src={img.url}
                                            alt={`Borewell ${index + 1}`}
                                            className="w-full h-24 object-cover rounded-lg cursor-pointer hover:opacity-80"
                                            onClick={() => window.open(img.url, '_blank')}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}

        </div>
    );
}

