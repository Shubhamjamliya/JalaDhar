import { useState, useEffect, useRef } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import useVirtualKeyboard from "../../../hooks/useVirtualKeyboard";
import {
    IoHome,
    IoHomeOutline,
    IoDocumentText,
    IoDocumentTextOutline,
    IoTime,
    IoTimeOutline,
    IoWallet,
    IoWalletOutline,
    IoPersonCircle,
    IoPersonCircleOutline,
    IoCalendarOutline,
    IoPersonOutline,
    IoMenuOutline,
    IoLogOutOutline,
    IoStarOutline,
    IoChevronBackOutline,
    IoLockClosed
} from "react-icons/io5";
import { useVendorAuth } from "../../../contexts/VendorAuthContext";
import ConfirmModal from "../../shared/components/ConfirmModal";
import NotificationDropdown from "../../../components/NotificationDropdown";
import logo from "@/assets/Header-logoo.png";

import VendorSidebar from "./VendorSidebar";
import ExpertAgreementModal from "./ExpertAgreementModal";
import VendorAvailabilityModal from "./VendorAvailabilityModal";
import LandingNoticeSpotlight from "../../landing/components/LandingNoticeSpotlight";
import { getExpertLiveStatus } from "../../../utils/availabilityUtils";
import { useToast } from "../../../hooks/useToast";
import api from "../../../services/api";

const navItems = [
    {
        id: "dashboard",
        label: "Home",
        to: "/vendor/dashboard",
        Icon: IoHomeOutline,
        ActiveIcon: IoHome,
    },
    {
        id: "bookings",
        label: "Bookings",
        to: "/vendor/bookings",
        Icon: IoDocumentTextOutline,
        ActiveIcon: IoDocumentText,
    },
    {
        id: "status",
        label: "Reports",
        to: "/vendor/status",
        Icon: IoTimeOutline,
        ActiveIcon: IoTime,
    },
    {
        id: "wallet",
        label: "Wallet",
        to: "/vendor/wallet",
        Icon: IoWalletOutline,
        ActiveIcon: IoWallet,
    },
    {
        id: "profile",
        label: "Profile",
        to: "/vendor/profile",
        Icon: IoPersonCircleOutline,
        ActiveIcon: IoPersonCircle,
    },
];

export default function VendorNavbar() {
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
    const isKeyboardOpen = useVirtualKeyboard();
    const toggleRef = useRef(null);
    const headerRef = useRef(null);
    const { logout, vendor, updateOnlineStatus, allowAvailabilityToggle } = useVendorAuth();
    const isIncomplete = Boolean(vendor && vendor.verificationStatus === 'INCOMPLETE');
    const isPendingVerification = Boolean(vendor && ['APPLICATION_SUBMITTED', 'PENDING'].includes(vendor.verificationStatus));
    const isMoreDocsNeeded = Boolean(vendor && vendor.verificationStatus === 'MORE_DOCS_NEEDED');
    const isPendingAgreement = Boolean(vendor && (vendor.verificationStatus === 'VERIFIED_PENDING_AGREEMENT'));
    const isWalletLocked = !vendor?.hasAcceptedBooking;
    const location = useLocation();
    // No "Complete Now" bar while already on the registration page
    const showIncompleteBanner = isIncomplete && location.pathname !== '/vendor/complete-profile';
    const hasTopStatusBanner = showIncompleteBanner || isPendingVerification || isMoreDocsNeeded || isPendingAgreement;
    const completionPct = vendor?.profileCompletion?.percentage ?? 0;
    const navigate = useNavigate();
    const toast = useToast();

    // Dynamically track header height to adjust layout padding smoothly across notice states
    useEffect(() => {
        const el = headerRef.current;
        if (!el) return;

        const updateHeight = () => {
            if (el) {
                const totalH = el.offsetHeight + (hasTopStatusBanner ? 36 : 0);
                document.documentElement.style.setProperty('--vendor-header-height', `${totalH}px`);
            }
        };

        updateHeight();
        const ro = new ResizeObserver(updateHeight);
        ro.observe(el);
        window.addEventListener('resize', updateHeight);

        return () => {
            ro.disconnect();
            window.removeEventListener('resize', updateHeight);
        };
    }, [hasTopStatusBanner]);

    // Availability State
    const [showPauseModal, setShowPauseModal] = useState(false);
    const [pauseLoading, setPauseLoading] = useState(false);
    const liveStatus = getExpertLiveStatus(vendor);



    const handleToggleClick = () => {
        // If currently Online, open the modal to choose pause duration
        if (liveStatus.status === 'ONLINE') {
            setShowPauseModal(true);
        } else {
            // If currently offline or paused, immediately turn back Online
            handleResumeOnline();
        }
    };

    const handleResumeOnline = async () => {
        setPauseLoading(true);
        try {
            const res = await updateOnlineStatus({ isOnline: true });
            if (res.success) {
                toast.showSuccess("You are now Online and receiving new booking requests!");
            } else {
                toast.showError(res.message || "Failed to update status");
            }
        } catch (err) {
            toast.showError("Failed to update status");
        } finally {
            setPauseLoading(false);
            setShowPauseModal(false);
        }
    };

    const handleConfirmPause = async (pauseDuration) => {
        setPauseLoading(true);
        try {
            const res = await updateOnlineStatus({
                isOnline: false,
                pauseDuration,
                pauseReason: pauseDuration === 'REST_OF_TODAY' ? 'BUSY_TODAY' : (pauseDuration === '2_HOURS' ? 'QUICK_BREAK' : 'MANUAL')
            });
            if (res.success) {
                toast.showSuccess(
                    pauseDuration === 'REST_OF_TODAY'
                        ? "Paused for today. Auto-resuming tomorrow morning!"
                        : pauseDuration === '2_HOURS'
                        ? "Paused for 2 hours."
                        : "You are now offline."
                );
            } else {
                toast.showError(res.message || "Failed to update status");
            }
        } catch (err) {
            toast.showError("Failed to update status");
        } finally {
            setPauseLoading(false);
            setShowPauseModal(false);
        }
    };



    // Expert Agreement State
    const [showAgreementModal, setShowAgreementModal] = useState(false);
    const [agreementText, setAgreementText] = useState('');
    const [agreementVersion, setAgreementVersion] = useState('v1.0');

    useEffect(() => {
        const checkExpertAgreement = async () => {
            if (!vendor) return;
            if (vendor.verificationStatus === 'INCOMPLETE' || ['APPLICATION_SUBMITTED', 'PENDING', 'MORE_DOCS_NEEDED', 'REJECTED'].includes(vendor.verificationStatus)) {
                setShowAgreementModal(false);
                return;
            }
            try {
                const response = await api.get('/vendors/agreement/status');
                if (response.data?.success && response.data?.data) {
                    const { activeVersion, agreementText, requiresAcceptance, verificationStatus } = response.data.data;
                    setAgreementVersion(activeVersion || 'v1.0');
                    setAgreementText(agreementText || '');

                    if (
                        verificationStatus === 'VERIFIED_PENDING_AGREEMENT' ||
                        (requiresAcceptance && ['ACTIVATED', 'APPROVED'].includes(verificationStatus))
                    ) {
                        setShowAgreementModal(true);
                    }
                }
            } catch (err) {
                console.error('Error checking expert agreement status:', err);
            }
        };

        checkExpertAgreement();
    }, [vendor]);

    const handleLogoutClick = () => {
        setShowLogoutConfirm(true);
    };

    const handleLogoutConfirm = async () => {
        setShowLogoutConfirm(false);
        await logout();
    };

    const mobileLinkBase =
        "flex flex-1 items-center justify-center rounded-full px-1 py-1 transition-all duration-200";

    if (location.pathname === "/vendor/support-chat") {
        return null;
    }

    return (
        <>
            {/* Top Status Banners (Incomplete / Review / More Docs / Agreement) */}
            {showIncompleteBanner && (
                <div className="fixed inset-x-0 top-0 z-[60] bg-gradient-to-r from-amber-500 to-orange-500 text-white px-4 py-2 text-xs font-bold flex items-center justify-between shadow-md">
                    <span className="truncate">
                        Profile {completionPct}% complete
                    </span>
                    <button
                        onClick={() => navigate('/vendor/complete-profile')}
                        className="ml-2 px-3 py-1 bg-white text-amber-800 rounded-lg font-black hover:bg-amber-50 shrink-0 cursor-pointer shadow-2xs"
                    >
                        Complete Now
                    </button>
                </div>
            )}

            {!isIncomplete && isMoreDocsNeeded && (
                <div className="fixed inset-x-0 top-0 z-[60] bg-gradient-to-r from-rose-600 to-red-600 text-white px-4 py-2 text-xs font-bold flex items-center justify-between shadow-md">
                    <span className="truncate">
                        Action Needed: Please update requested KYC documents for verification.
                    </span>
                    <button
                        onClick={() => navigate('/vendor/complete-profile?step=kyc')}
                        className="ml-2 px-3 py-1 bg-white text-rose-700 rounded-lg font-black hover:bg-rose-50 shrink-0 cursor-pointer shadow-2xs"
                    >
                        Update Docs
                    </button>
                </div>
            )}

            {!isIncomplete && !isMoreDocsNeeded && isPendingVerification && (
                <div className="fixed inset-x-0 top-0 z-[60] bg-gradient-to-r from-blue-600 to-indigo-600 text-white px-4 py-2 text-xs font-bold flex items-center justify-between shadow-md">
                    <span className="truncate">
                        Application submitted — Your documents are under review by Jaladhaara team.
                    </span>
                    <button
                        onClick={() => navigate('/vendor/profile')}
                        className="ml-2 px-3 py-1 bg-white/95 text-blue-800 rounded-lg font-black hover:bg-white shrink-0 cursor-pointer shadow-2xs"
                    >
                        View Status
                    </button>
                </div>
            )}

            {!isIncomplete && !isMoreDocsNeeded && !isPendingVerification && isPendingAgreement && (
                <div className="fixed inset-x-0 top-0 z-[60] bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-4 py-2 text-xs font-bold flex items-center justify-between shadow-md">
                    <span>🎉 Verification Approved! Review and accept the Expert Agreement to activate your account.</span>
                    <button
                        onClick={() => navigate('/vendor/agreement')}
                        className="ml-2 px-3 py-1 bg-white text-emerald-800 rounded-lg font-black hover:bg-emerald-50 shrink-0 cursor-pointer shadow-2xs"
                    >
                        Accept & Activate Now
                    </button>
                </div>
            )}

            {/* Top Navbar - Mobile & Desktop */}
            <header ref={headerRef} className={`fixed inset-x-0 z-50 bg-[#F6F7F9] border-b border-gray-200/60 shadow-xs ${hasTopStatusBanner ? 'top-9' : 'top-0'}`}>
                <div className="flex items-center justify-between px-4 py-2.5 md:px-6 md:py-3.5">
                    {/* Left Section: Back Button + Logo */}
                    <div className="flex items-center gap-2 sm:gap-3">
                        {/* Back Button - Only for sub-pages */}
                        {!navItems.some(item => item.to === location.pathname) && (
                            <button
                                onClick={() => navigate(-1)}
                                className="flex items-center justify-center w-8 h-8 rounded-full bg-white text-gray-700 hover:text-[#0A84FF] shadow-sm border border-gray-200 transition-all active:scale-95 shrink-0"
                                aria-label="Go Back"
                            >
                                <IoChevronBackOutline className="text-lg" />
                            </button>
                        )}

                        {/* Logo */}
                        <div className="flex items-center">
                            <img
                                src={logo}
                                alt="Jaladhaara Logo"
                                className="h-9 sm:h-10 md:h-12 w-auto max-w-[140px] sm:max-w-[170px] md:max-w-[200px] object-contain"
                            />
                        </div>
                    </div>

                    {/* Desktop Navigation Links - Hidden on Mobile */}
                    <nav className="hidden md:flex items-center gap-6 flex-1 justify-center">
                        {navItems.map(({ id, label, to, Icon }) => {
                            const locked = id === "wallet" && isWalletLocked;
                            return (
                                <NavLink
                                    key={id}
                                    to={to}
                                    title={locked ? "Accept a booking to activate Wallet" : undefined}
                                    className={({ isActive }) =>
                                        `flex items-center gap-2 px-4 py-2 rounded-lg transition-all duration-200 ${
                                            locked
                                                ? "text-slate-400 bg-slate-100/70 opacity-75"
                                                : isActive
                                                ? "text-[#0A84FF] bg-[#E7F0FB] font-semibold"
                                                : "text-gray-700 hover:text-[#0A84FF] hover:bg-[#E7F0FB]"
                                        }`
                                    }
                                    end={id === "dashboard"}
                                >
                                    <span className="relative inline-flex">
                                        <Icon className="text-xl" />
                                        {locked && (
                                            <IoLockClosed className="text-[10px] text-slate-500 bg-white rounded-full p-[1px] absolute -top-1 -right-1.5" />
                                        )}
                                    </span>
                                    <span className="text-sm font-medium">{label}</span>
                                </NavLink>
                            );
                        })}
                    </nav>

                    {/* Right Icons */}
                    <div className="flex items-center gap-2 sm:gap-3.5">
                        {/* Real-time Online / Offline Availability Toggle Pill (only for approved experts) */}
                        {vendor && (
                            !vendor.isApproved || vendor.verificationStatus === 'INCOMPLETE' ? (
                                <button
                                    type="button"
                                    onClick={() => navigate(vendor.verificationStatus === 'INCOMPLETE' ? '/vendor/complete-profile' : '/vendor/profile')}
                                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-xs font-bold border bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100 shadow-2xs cursor-pointer"
                                    title="Complete registration & verification to go online"
                                >
                                    <span className="w-2 h-2 rounded-full shrink-0 bg-amber-500" />
                                    <span className="hidden xs:inline sm:inline">
                                        {vendor.verificationStatus === 'INCOMPLETE' ? 'Profile Incomplete' : 'Under Review'}
                                    </span>
                                </button>
                            ) : allowAvailabilityToggle !== false ? (
                                <button
                                    onClick={handleToggleClick}
                                    disabled={pauseLoading}
                                    className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-xs font-bold transition-all shadow-2xs border cursor-pointer ${
                                        liveStatus.status === 'ONLINE'
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                            : liveStatus.status === 'PAUSED'
                                            ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                                            : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                                    }`}
                                    title={liveStatus.label}
                                >
                                    <span
                                        className={`w-2 h-2 rounded-full shrink-0 ${
                                            liveStatus.status === 'ONLINE'
                                                ? 'bg-emerald-500 animate-pulse'
                                                : liveStatus.status === 'PAUSED'
                                                ? 'bg-amber-500'
                                                : 'bg-slate-400'
                                        }`}
                                    />
                                    <span className="hidden xs:inline sm:inline">
                                        {liveStatus.status === 'ONLINE'
                                            ? 'Online'
                                            : liveStatus.status === 'PAUSED'
                                            ? 'Paused'
                                            : 'Offline'}
                                    </span>
                                    {pauseLoading ? (
                                        <span className="w-3 h-3 border-2 border-current border-t-transparent rounded-full animate-spin shrink-0" />
                                    ) : (
                                        <span
                                            className={`inline-block w-6 h-3.5 rounded-full transition-colors relative shrink-0 ${
                                                liveStatus.status === 'ONLINE' ? 'bg-emerald-500' : 'bg-slate-300'
                                            }`}
                                        >
                                            <span
                                                className={`absolute top-0.5 left-0.5 bg-white w-2.5 h-2.5 rounded-full transition-transform ${
                                                    liveStatus.status === 'ONLINE' ? 'translate-x-2.5' : 'translate-x-0'
                                                }`}
                                            />
                                        </span>
                                    )}
                                </button>
                            ) : (
                                <div
                                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 sm:py-1.5 rounded-full text-xs font-bold border bg-emerald-50/90 text-emerald-800 border-emerald-200 shadow-2xs"
                                    title="Operating shift active (Centrally scheduled by Platform Policy)"
                                >
                                    <span className="w-2 h-2 rounded-full shrink-0 bg-emerald-500 animate-pulse" />
                                    <span className="hidden xs:inline sm:inline">On-Duty</span>
                                </div>
                            )
                        )}

                        {/* Expert Name - Desktop Only */}
                        {vendor && (
                            <span className="hidden lg:block text-sm font-medium text-gray-700">
                                {vendor.name}
                            </span>
                        )}

                        <NotificationDropdown disablePopup={true} />

                        {/* Logout Button - Desktop Only */}
                        <button
                            onClick={handleLogoutClick}
                            className="hidden md:flex items-center gap-2 px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Logout"
                        >
                            <IoLogOutOutline className="text-xl" />
                            <span>Logout</span>
                        </button>

                        {/* Menu Button - Opens Side Navigation Bar */}
                        <button
                            onClick={() => setIsSidebarOpen(true)}
                            className="flex items-center justify-center p-1 rounded-full hover:bg-blue-50 transition-all cursor-pointer"
                            aria-label="Open Menu"
                            title="Open Menu"
                        >
                            <IoMenuOutline className="text-3xl text-[#0A84FF]" />
                        </button>
                    </div>
                </div>

                {/* Sub-Navbar Announcement Bar */}
                <LandingNoticeSpotlight portal="vendor" />
            </header>

            {/* Side Navigation Bar */}
            <VendorSidebar
                isOpen={isSidebarOpen}
                onClose={() => setIsSidebarOpen(false)}
                navItems={navItems}
            />

            {/* Bottom Navigation — Mobile Only (Redesigned Senior UI) */}
            <nav 
                data-bottom-nav="true"
                data-role="bottom-nav"
                className={`fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-lg border-t border-gray-100/90 px-2 pt-2 shadow-[0_-8px_30px_rgba(0,0,0,0.06)] md:hidden bottom-nav-container ${isKeyboardOpen ? 'hidden pointer-events-none' : ''}`}
            >
                <div className="flex items-center justify-around gap-1 max-w-md mx-auto">
                    {navItems.map(({ id, label, to, Icon, ActiveIcon }) => {
                        const locked = id === "wallet" && isWalletLocked;
                        return (
                            <NavLink
                                key={id}
                                to={to}
                                title={locked ? "Accept a booking to activate Wallet" : undefined}
                                className={({ isActive }) =>
                                    `flex flex-col items-center justify-center flex-1 py-1 px-1 rounded-2xl transition-all duration-200 group active:scale-95 ${
                                        locked
                                            ? "text-gray-400 opacity-70"
                                            : isActive
                                            ? "text-[#0A84FF]"
                                            : "text-gray-400 hover:text-gray-600"
                                    }`
                                }
                                end={id === "dashboard"}
                            >
                                {({ isActive }) => {
                                    const IconComponent = isActive ? ActiveIcon : Icon;
                                    return (
                                        <>
                                            <div
                                                className={`relative flex items-center justify-center w-8 h-8 rounded-xl transition-all duration-200 ${
                                                    locked
                                                        ? "bg-slate-100 text-slate-400"
                                                        : isActive
                                                        ? "bg-blue-50 text-[#0A84FF] shadow-xs"
                                                        : "text-gray-400 group-hover:text-gray-600"
                                                }`}
                                            >
                                                <IconComponent className="text-xl transition-transform group-hover:scale-110" />
                                                {locked && (
                                                    <IoLockClosed className="text-[10px] text-slate-500 bg-white rounded-full p-[1px] absolute -top-0.5 -right-0.5 shadow-2xs" />
                                                )}
                                            </div>
                                            <span
                                                className={`text-[10px] font-bold mt-0.5 tracking-tight transition-colors ${
                                                    locked
                                                        ? "text-slate-400"
                                                        : isActive
                                                        ? "text-[#0A84FF]"
                                                        : "text-gray-400"
                                                }`}
                                            >
                                                {label}
                                            </span>
                                        </>
                                    );
                                }}
                            </NavLink>
                        );
                    })}
                </div>
            </nav>

            {/* Availability Smart Pause Modal */}
            <VendorAvailabilityModal
                isOpen={showPauseModal}
                onClose={() => setShowPauseModal(false)}
                onConfirm={handleConfirmPause}
                loading={pauseLoading}
            />

            {/* Logout Confirmation Modal */}
            <ConfirmModal
                isOpen={showLogoutConfirm}
                onClose={() => setShowLogoutConfirm(false)}
                onConfirm={handleLogoutConfirm}
                title="Confirm Logout"
                message="Are you sure you want to logout?"
                confirmText="Logout"
                cancelText="Cancel"
                confirmColor="danger"
            />

            {/* Mandatory Expert Onboarding Agreement Modal Overlay */}
            <ExpertAgreementModal
                isOpen={showAgreementModal}
                agreementText={agreementText}
                agreementVersion={agreementVersion}
                onAccepted={() => {
                    setShowAgreementModal(false);
                    window.location.reload();
                }}
            />
        </>
    );
}
