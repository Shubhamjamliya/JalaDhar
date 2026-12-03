import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import {
  IoTimeOutline,
  IoLocationOutline,
  IoDocumentTextOutline,
  IoCalendarOutline,
  IoEyeOutline,
  IoDownloadOutline,
} from "react-icons/io5";
import { PDFDownloadLink } from "@react-pdf/renderer";
import { getVendorBookings } from "../../../services/vendorApi";
import { useVendorAuth } from "../../../contexts/VendorAuthContext";
import { useNotifications } from "../../../contexts/NotificationContext";
import PageContainer from "../../shared/components/PageContainer";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import ErrorMessage from "../../shared/components/ErrorMessage";
import SurveyReportPDF from "../../user/components/SurveyReportPDF";
import SampleSurveyReportModal from "../vendor-components/SampleSurveyReportModal";
import { SAMPLE_REPORT_BOOKING } from "../../../utils/sampleSurveyReport";

export default function VendorAllBookingsStatus() {
  const navigate = useNavigate();
  const { vendor } = useVendorAuth();
  const { socket } = useNotifications();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showSampleReport, setShowSampleReport] = useState(false);

  const loadConfirmedBookings = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setLoading(true);
      setError("");

      // Get all bookings - confirmed bookings are those where user has paid (ASSIGNED or beyond)
      const response = await getVendorBookings({
        limit: 100,
        sortBy: "createdAt",
        sortOrder: "desc",
      });

      if (response.success) {
        const allBookings = response.data.bookings || [];
        // Filter bookings where a report has been submitted
        // Include: REPORT_UPLOADED, AWAITING_PAYMENT, PAYMENT_SUCCESS, PAID_FIRST, BOREWELL_UPLOADED, ADMIN_APPROVED, APPROVED, FINAL_SETTLEMENT, FINAL_SETTLEMENT_COMPLETE, COMPLETED
        const submittedReports = allBookings.filter(
          (booking) => {
            const status = booking.vendorStatus || booking.status;
            return ["REPORT_UPLOADED", "AWAITING_PAYMENT", "PAYMENT_SUCCESS", "PAID_FIRST", "BOREWELL_UPLOADED", "ADMIN_APPROVED", "APPROVED", "FINAL_SETTLEMENT", "FINAL_SETTLEMENT_COMPLETE", "COMPLETED"].includes(status);
          }
        );
        setBookings(submittedReports);
      } else {
        setError(response.message || "Failed to load bookings");
      }
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load bookings");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    getVendorBookings({
      limit: 100,
      sortBy: "createdAt",
      sortOrder: "desc",
    })
      .then((response) => {
        if (!active) return;
        if (response.success) {
          const allBookings = response.data.bookings || [];
          const submittedReports = allBookings.filter((booking) => {
            const status = booking.vendorStatus || booking.status;
            return ["REPORT_UPLOADED", "AWAITING_PAYMENT", "PAYMENT_SUCCESS", "PAID_FIRST", "BOREWELL_UPLOADED", "ADMIN_APPROVED", "APPROVED", "FINAL_SETTLEMENT", "FINAL_SETTLEMENT_COMPLETE", "COMPLETED"].includes(status);
          });
          setBookings(submittedReports);
        } else {
          setError(response.message || "Failed to load bookings");
        }
      })
      .catch((err) => {
        if (active) setError(err.response?.data?.message || "Failed to load bookings");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Listen for real-time notifications via Socket.IO
  useEffect(() => {
    if (!socket) return;

    const handleNewNotification = (notification) => {
      console.log('[VendorAllBookingsStatus] New notification received:', notification);

      // Auto-refresh for any booking-related notification
      if (notification.type === 'BOOKING_CREATED' ||
        notification.type === 'BOOKING_ASSIGNED' ||
        notification.type === 'BOOKING_STATUS_UPDATED' ||
        notification.type === 'PAYMENT_RECEIVED' ||
        notification.type === 'NEW_BOOKING' ||
        notification.type === 'BOOKING_ACCEPTED' ||
        notification.type === 'BOOKING_REJECTED' ||
        notification.type === 'BOOKING_CANCELLED') {
        console.log('[VendorAllBookingsStatus] Refreshing confirmed bookings list...');
        loadConfirmedBookings();
      }
    };

    socket.on('new_notification', handleNewNotification);

    return () => {
      socket.off('new_notification', handleNewNotification);
    };
  }, [socket, loadConfirmedBookings]);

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

  const getStatusBadge = (status) => {
    const statusConfig = {
      ACCEPTED: { color: "bg-blue-100 text-blue-700", label: "Accepted" },
      VISITED: { color: "bg-purple-100 text-purple-700", label: "Visited" },
      REPORT_UPLOADED: {
        color: "bg-indigo-100 text-indigo-700",
        label: "Report Uploaded",
      },
      AWAITING_PAYMENT: {
        color: "bg-orange-100 text-orange-700",
        label: "Awaiting Payment",
      },
      COMPLETED: { color: "bg-green-100 text-green-700", label: "Completed" },
      SUCCESS: { color: "bg-green-100 text-green-700", label: "Success" },
      FAILED: { color: "bg-red-100 text-red-700", label: "Failed" },
      CANCELLED: { color: "bg-gray-100 text-gray-700", label: "Cancelled" },
      REJECTED: { color: "bg-red-100 text-red-700", label: "Rejected" },
    };
    const config =
      statusConfig[status] || { color: "bg-gray-100 text-gray-700", label: status };
    return (
      <span
        className={`px-3 py-1 rounded-full text-xs font-semibold ${config.color}`}
      >
        {config.label}
      </span>
    );
  };

  if (loading) {
    return (
      <PageContainer>
        <LoadingSpinner message="Loading submitted reports..." />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      <ErrorMessage message={error} />

      {/* Heading */}
      <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight pt-3 sm:pt-4 mb-3 sm:mb-4">
        Survey Reports
      </h1>

      {/* Sample Reference Report Card */}
      <div className="mb-5 rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/90 via-white to-teal-50/40 p-4 sm:p-5 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#0A84FF] text-white">
                Sample Reference
              </span>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                Sample Jaladhaara Survey Report
              </h2>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
              Preview or download an official sample report to see the expected geological profile, bore depth recommendations, fracture zones, and drilling instructions format.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowSampleReport(true)}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0A84FF] hover:bg-blue-600 text-white text-xs font-extrabold shadow-xs transition-colors cursor-pointer"
            >
              <IoEyeOutline className="text-base" />
              <span>View Sample</span>
            </button>
            <PDFDownloadLink
              document={<SurveyReportPDF booking={SAMPLE_REPORT_BOOKING} />}
              fileName="Jaladhaara_Sample_Survey_Report.pdf"
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-extrabold shadow-2xs transition-colors"
            >
              {({ loading: pdfLoading }) => (
                <>
                  <IoDownloadOutline className="text-base text-[#0A84FF]" />
                  <span>{pdfLoading ? "Preparing..." : "Download PDF"}</span>
                </>
              )}
            </PDFDownloadLink>
          </div>
        </div>
      </div>

      {/* Bookings List */}
      <div className="space-y-4">
        {bookings.length === 0 ? (
          <div className="rounded-xl bg-white p-8 text-center shadow-[0_4px_12px_rgba(0,0,0,0.08)]">
            <div className="mb-4 w-16 h-16 rounded-full bg-gradient-to-br from-blue-100 to-blue-200 flex items-center justify-center mx-auto">
              <IoCalendarOutline className="text-3xl text-blue-500" />
            </div>
            <p className="text-[#3A3A3A] font-semibold mb-2">
              No Submitted Reports
            </p>
            <p className="text-[#6B7280] text-sm">
              {!vendor?.isApproved
                ? "Once your account is verified and you complete your first survey booking, your submitted reports will appear here. Use the sample report above as a reference."
                : "You haven't submitted any reports yet. Complete site visits and upload survey reports to see them here."}
            </p>
          </div>
        ) : (
          bookings.map((booking) => (
            <div
              key={booking._id}
              onClick={() => navigate(`/vendor/booking/${booking._id}/report`)}
              className="rounded-xl bg-white p-4 shadow-[0_4px_12px_rgba(0,0,0,0.08)] cursor-pointer hover:shadow-[0px_6px_15px_rgba(0,0,0,0.1)] transition-all"
            >
              {/* Customer Info Header */}
              <div className="mb-4">
                <div className="flex items-start gap-4 mb-3">
                  {/* Profile Picture */}
                  {booking.user?.profilePicture ||
                    booking.user?.documents?.profilePicture?.url ? (
                    <img
                      src={
                        booking.user.profilePicture ||
                        booking.user?.documents?.profilePicture?.url
                      }
                      alt="User Avatar"
                      className="h-14 w-14 rounded-full border-2 border-[#0A84FF] object-cover flex-shrink-0"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-full border-2 border-[#0A84FF] bg-gradient-to-br from-blue-100 to-blue-200 flex items-center justify-center flex-shrink-0">
                      {booking.user?.name ? (
                        <span className="text-lg font-bold text-[#0A84FF]">
                          {booking.user.name.charAt(0).toUpperCase()}
                        </span>
                      ) : (
                        <span className="text-xl">👤</span>
                      )}
                    </div>
                  )}

                  {/* Customer Details */}
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-[#3A3A3A] mb-1 truncate">
                      {booking.user?.name || "Customer"}
                    </h3>
                    <p className="text-xs text-[#6B7280] mb-2">
                      Booking ID: {formatBookingId(booking._id)}
                    </p>
                    {/* Status Badge - Separate line */}
                    <div className="flex items-center gap-2">
                      {getStatusBadge(booking.vendorStatus || booking.status)}
                    </div>
                  </div>

                  {/* Payment Amount */}
                  <div className="text-right flex-shrink-0">
                    <p className="text-lg font-bold text-[#00C2A8]">
                      {formatAmount(
                        booking.payment?.totalAmount ||
                        booking.payment?.amount ||
                        0
                      )}
                    </p>
                  </div>
                </div>
              </div>

              {/* Divider */}
              <div className="my-4 h-px bg-gray-200"></div>

              {/* Service Details */}
              <div className="mb-4">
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
                      {booking.service?.name || "Service"}
                      {booking.service?.machineType &&
                        ` (${booking.service.machineType})`}
                    </span>
                  </div>

                  {/* Date and Time */}
                  <div className="flex items-center gap-2">
                    <IoTimeOutline className="text-[#00C2A8] text-xl" />
                    <span className="text-[#3A3A3A]">
                      {formatDate(
                        booking.scheduledDate,
                        booking.scheduledTime
                      )}
                    </span>
                  </div>

                  {/* Address */}
                  <div className="flex items-start gap-2">
                    <IoLocationOutline className="text-[#00C2A8] text-xl mt-0.5" />
                    <span className="text-[#3A3A3A]">
                      {formatAddress(booking.address)}
                    </span>
                  </div>
                </div>
              </div>

              {/* View Status Button */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/vendor/booking/${booking._id}/report`);
                }}
                className="w-full rounded-lg bg-[#0A84FF] py-3 text-sm font-semibold text-white shadow-[0_4px_12px_rgba(0,0,0,0.08)] transition-colors hover:bg-[#005BBB] flex items-center justify-center gap-2"
              >
                <IoDocumentTextOutline className="text-xl" />
                View Submitted Report
              </button>
            </div>
          ))
        )}
      </div>

      <SampleSurveyReportModal
        isOpen={showSampleReport}
        onClose={() => setShowSampleReport(false)}
      />
    </PageContainer>
  );
}

