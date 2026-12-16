import { useState, useEffect } from "react";
import { useNavigate, Link } from "react-router-dom";
import {
    IoSettingsOutline,
    IoPersonOutline,
    IoLockClosedOutline,
    IoNotificationsOutline,
    IoShieldCheckmarkOutline,
    IoChevronForwardOutline,
    IoKeyOutline,
    IoGlobeOutline
} from "react-icons/io5";
import { useAuth } from "../../../contexts/AuthContext";
import { useLanguage } from "../../../contexts/LanguageContext";
import PageContainer from "../../shared/components/PageContainer";
import PolicyModal from "../../shared/components/PolicyModal";
import ChangePasswordModal from "../components/ChangePasswordModal";
import { updateUserNotificationPreferences } from "../../../services/userApi";
import { useToast } from "../../../hooks/useToast";

export default function UserSettingsPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { language, setLanguage, supportedLanguages, isLanguageEnabled, t } = useLanguage();
    const toast = useToast();
    const [activePolicy, setActivePolicy] = useState(null);
    const [showChangePasswordModal, setShowChangePasswordModal] = useState(false);
    const [emailAlerts, setEmailAlerts] = useState(user?.notificationPreferences?.emailAlerts ?? true);
    const [smsAlerts, setSmsAlerts] = useState(user?.notificationPreferences?.smsAlerts ?? true);
    const [savingPreference, setSavingPreference] = useState(false);

    useEffect(() => {
        if (user?.notificationPreferences) {
            setEmailAlerts(user.notificationPreferences.emailAlerts ?? true);
            setSmsAlerts(user.notificationPreferences.smsAlerts ?? true);
        }
    }, [user]);

    const handleToggleEmailAlerts = async () => {
        if (savingPreference) return;
        const newValue = !emailAlerts;
        setEmailAlerts(newValue);
        try {
            setSavingPreference(true);
            await updateUserNotificationPreferences({ emailAlerts: newValue, smsAlerts });
            toast.showSuccess(`Email alerts ${newValue ? "enabled" : "disabled"}`);
        } catch (err) {
            setEmailAlerts(!newValue);
            toast.showError("Failed to save preference");
        } finally {
            setSavingPreference(false);
        }
    };

    const handleToggleSmsAlerts = async () => {
        if (savingPreference) return;
        const newValue = !smsAlerts;
        setSmsAlerts(newValue);
        try {
            setSavingPreference(true);
            await updateUserNotificationPreferences({ emailAlerts, smsAlerts: newValue });
            toast.showSuccess(`SMS & WhatsApp alerts ${newValue ? "enabled" : "disabled"}`);
        } catch (err) {
            setSmsAlerts(!newValue);
            toast.showError("Failed to save preference");
        } finally {
            setSavingPreference(false);
        }
    };

    return (
        <PageContainer title="Settings">
            <div className="max-w-4xl mx-auto space-y-3">
                <h1 className="text-lg font-bold text-gray-900 flex items-center gap-2">
                    <IoSettingsOutline className="text-xl text-gray-700" />
                    Settings
                </h1>

                {/* Section 1: Account Profile */}
                <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm space-y-2">
                    <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                        <IoPersonOutline className="text-blue-600 text-xl" />
                        Account & Profile
                    </h3>

                    <div className="flex items-center justify-between px-3 py-2.5 bg-gray-50/80 rounded-2xl border border-gray-100">
                        <div>
                            <span className="text-sm font-bold text-gray-900 block">{user?.name || "User Account"}</span>
                            <span className="text-xs text-gray-500">{[user?.email, user?.phone].filter(Boolean).join(" • ")}</span>
                        </div>
                        <button
                            onClick={() => navigate("/user/profile/edit")}
                            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-sm transition-all"
                        >
                            Edit Profile
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate("/user/addresses")}
                        className="w-full flex items-center justify-between px-3 py-2.5 bg-gray-50/80 rounded-2xl border border-gray-100 text-sm font-bold text-gray-900"
                    >
                        My Addresses <span className="text-blue-600">›</span>
                    </button>
                </div>

                {/* Section 2: Language Preferences */}
                {isLanguageEnabled && (
                    <label className="bg-white rounded-2xl px-4 py-3 border border-gray-100 shadow-sm flex items-center justify-between gap-3">
                        <span className="text-sm font-bold text-gray-900 flex items-center gap-2">
                            <IoGlobeOutline className="text-[#0A84FF] text-xl" />
                            {t("language", "Language")}
                        </span>
                        <select
                            value={language}
                            onChange={(e) => {
                                const lang = supportedLanguages.find((l) => l.code === e.target.value);
                                setLanguage(lang.code);
                                toast.showSuccess(`Language changed to ${lang.nativeName}`);
                            }}
                            className="min-w-0 max-w-[60%] rounded-xl border border-gray-200 bg-gray-50 px-3 py-1.5 text-sm font-semibold text-gray-800 outline-none focus:border-blue-500 cursor-pointer"
                        >
                            {supportedLanguages.map((lang) => (
                                <option key={lang.code} value={lang.code}>
                                    {lang.nativeName}{lang.nativeName === lang.name ? "" : ` (${lang.name})`}
                                </option>
                            ))}
                        </select>
                    </label>
                )}

                {/* Section 3: Notification Preferences */}
                <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm space-y-2">
                    <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                        <IoNotificationsOutline className="text-amber-500 text-xl" />
                        Notification Preferences
                    </h3>

                    <div className="space-y-3">
                        {/* Email Alerts Card */}
                        <div
                            onClick={handleToggleEmailAlerts}
                            className="flex items-center justify-between px-3 py-2.5 bg-gray-50/80 hover:bg-gray-100/80 rounded-2xl border border-gray-100 cursor-pointer transition-all select-none"
                        >
                            <div className="pr-4 min-w-0 flex-1">
                                <span className="text-sm font-bold text-gray-900 block">Email Alerts</span>
                                <span className="text-xs text-gray-500 block leading-relaxed mt-0.5">
                                    Receive booking confirmations and survey report PDFs via email
                                </span>
                            </div>
                            <div className="shrink-0 flex items-center">
                                <div className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${emailAlerts ? 'bg-blue-600' : 'bg-gray-300'}`}>
                                    <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${emailAlerts ? 'translate-x-6' : 'translate-x-1'}`} />
                                </div>
                            </div>
                        </div>

                        {/* SMS & WhatsApp Alerts Card */}
                        <div
                            onClick={handleToggleSmsAlerts}
                            className="flex items-center justify-between px-3 py-2.5 bg-gray-50/80 hover:bg-gray-100/80 rounded-2xl border border-gray-100 cursor-pointer transition-all select-none"
                        >
                            <div className="pr-4 min-w-0 flex-1">
                                <span className="text-sm font-bold text-gray-900 block">SMS & WhatsApp Alerts</span>
                                <span className="text-xs text-gray-500 block leading-relaxed mt-0.5">
                                    Receive instant updates when an expert is assigned or reaches your location
                                </span>
                            </div>
                            <div className="shrink-0 flex items-center">
                                <div className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${smsAlerts ? 'bg-blue-600' : 'bg-gray-300'}`}>
                                    <span className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${smsAlerts ? 'translate-x-6' : 'translate-x-1'}`} />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Section 4: Privacy & Legal */}
                <div className="bg-white rounded-2xl p-4 border border-gray-100 shadow-sm space-y-2">
                    <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                        <IoShieldCheckmarkOutline className="text-emerald-600 text-xl" />
                        Privacy & Legal Documents
                    </h3>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-1.5">
                        <div
                            onClick={() => setActivePolicy("user_agreement")}
                            className="px-3 py-2.5 bg-blue-50/60 hover:bg-blue-100/80 rounded-xl border border-blue-100 flex items-center justify-between cursor-pointer transition-colors"
                        >
                            <span className="text-xs font-black text-blue-900">Jaladhaara User Agreement</span>
                            <IoChevronForwardOutline className="text-blue-500" />
                        </div>
                        <Link
                            to="/user/terms-and-conditions"
                            className="px-3 py-2.5 bg-gray-50/80 hover:bg-gray-100 rounded-xl border border-gray-100 flex items-center justify-between cursor-pointer transition-colors"
                        >
                            <span className="text-xs font-bold text-gray-800">Terms & Conditions</span>
                            <IoChevronForwardOutline className="text-gray-400" />
                        </Link>
                        <Link
                            to="/walta-act"
                            className="px-3 py-2.5 bg-gray-50/80 hover:bg-gray-100 rounded-xl border border-gray-100 flex items-center justify-between cursor-pointer transition-colors"
                        >
                            <span className="text-xs font-bold text-gray-800">WALTA Act Disclaimer</span>
                            <IoChevronForwardOutline className="text-gray-400" />
                        </Link>
                        <Link
                            to="/user/privacy-policy"
                            className="px-3 py-2.5 bg-gray-50/80 hover:bg-gray-100 rounded-xl border border-gray-100 flex items-center justify-between cursor-pointer transition-colors"
                        >
                            <span className="text-xs font-bold text-gray-800">Privacy Policy</span>
                            <IoChevronForwardOutline className="text-gray-400" />
                        </Link>
                        <div
                            onClick={() => setActivePolicy("cancellation")}
                            className="px-3 py-2.5 bg-gray-50/80 hover:bg-gray-100 rounded-xl border border-gray-100 flex items-center justify-between cursor-pointer transition-colors"
                        >
                            <span className="text-xs font-bold text-gray-800">Cancellation &amp; Refund Policy</span>
                            <IoChevronForwardOutline className="text-gray-400" />
                        </div>
                        <Link
                            to="/data-deletion"
                            className="px-3 py-2.5 bg-gray-50/80 hover:bg-gray-100 rounded-xl border border-gray-100 flex items-center justify-between cursor-pointer transition-colors"
                        >
                            <span className="text-xs font-bold text-gray-800">User Data Deletion</span>
                            <IoChevronForwardOutline className="text-gray-400" />
                        </Link>
                    </div>
                </div>
            </div>

            {activePolicy && (
                <PolicyModal type={activePolicy} onClose={() => setActivePolicy(null)} />
            )}

            <ChangePasswordModal
                isOpen={showChangePasswordModal}
                onClose={() => setShowChangePasswordModal(false)}
            />
        </PageContainer>
    );
}
