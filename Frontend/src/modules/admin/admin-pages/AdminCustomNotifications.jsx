import { useState, useEffect, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import {
    IoNotificationsOutline,
    IoSendOutline,
    IoPeopleOutline,
    IoBookmarkOutline,
    IoTrashOutline,
    IoEyeOutline,
    IoTimeOutline,
    IoCheckmarkCircleOutline,
    IoSparklesOutline,
    IoMailOutline
} from "react-icons/io5";
import {
    previewAdminNotification,
    sendAdminNotification,
    getNotificationCampaigns,
    getNotificationTemplates,
    deleteNotificationTemplate
} from "../../../services/adminNotificationApi";
import { getStatesList, getDistrictsList } from "../../../utils/indianStatesDistricts";
import { useToast } from "../../../hooks/useToast";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import CustomDropdown from "../../shared/components/CustomDropdown";
import ConfirmModal from "../../shared/components/ConfirmModal";

const VENDOR_SEGMENTS = [
    { value: "INCOMPLETE", label: "Incomplete Profile (Leads)" },
    { value: "PENDING_REVIEW", label: "Pending KYC / More Docs Needed" },
    { value: "VERIFIED_PENDING_AGREEMENT", label: "Verified • Pending Agreement" },
    { value: "ACTIVE", label: "Complete & Active Experts" },
    { value: "ALL", label: "All Experts" }
];

const USER_SEGMENTS = [
    { value: "ALL", label: "All Farmers / Users" },
    { value: "NO_BOOKINGS", label: "Signed Up • Never Booked" },
    { value: "HAS_BOOKINGS", label: "Existing Customers (Has Bookings)" },
    { value: "INCOMPLETE_PROFILE", label: "Incomplete Profile (Missing Email/Location)" }
];

const ACTION_URL_PRESETS = {
    VENDOR: [
        { value: "/vendor/complete-profile", label: "Expert: Complete Profile Wizard" },
        { value: "/vendor/dashboard", label: "Expert: Home Dashboard" },
        { value: "/vendor/agreement", label: "Expert: Agreement Screen" },
        { value: "/vendor/profile", label: "Expert: Profile View" }
    ],
    USER: [
        { value: "/user/dashboard", label: "Farmer: Home Dashboard" },
        { value: "/user/request-service", label: "Farmer: Book a Groundwater Survey" },
        { value: "/user/my-bookings", label: "Farmer: My Bookings" },
        { value: "/user/profile", label: "Farmer: Profile" }
    ],
    BOTH: [
        { value: "/", label: "App Home / Dashboard" }
    ]
};

const BUILTIN_STARTERS = [
    {
        label: "Finish Expert Profile",
        targetRole: "VENDOR",
        vendorStatus: "INCOMPLETE",
        type: "ONBOARDING_REMINDER",
        actionUrl: "/vendor/complete-profile",
        title: "Complete your Jaladhaara Expert profile",
        body: "Hi {{name}}, finish your KYC and service area details to start receiving groundwater survey bookings in {{city}}."
    },
    {
        label: "Expert Agreement Reminder",
        targetRole: "VENDOR",
        vendorStatus: "VERIFIED_PENDING_AGREEMENT",
        type: "ADMIN_ANNOUNCEMENT",
        actionUrl: "/vendor/agreement",
        title: "Your verification is approved!",
        body: "Hi {{name}}, accept your Expert Agreement in the app now to go online and receive survey leads."
    },
    {
        label: "Farmer Survey Offer",
        targetRole: "USER",
        userSegment: "NO_BOOKINGS",
        type: "CUSTOM_BROADCAST",
        actionUrl: "/user/request-service",
        title: "Book a verified Groundwater Survey",
        body: "Hi {{name}}, connect with certified hydrogeologists near {{city}} for accurate borewell point detection."
    }
];

const HISTORY_PAGE_SIZE = 10;

export default function AdminCustomNotifications() {
    const [searchParams, setSearchParams] = useSearchParams();
    const toast = useToast();

    const preTargetVendorId = searchParams.get("vendorId") || "";
    const preTargetVendorName = searchParams.get("vendorName") || "";
    const preMissing = searchParams.get("missing") || "";

    const [targetRole, setTargetRole] = useState("VENDOR");
    const [vendorStatus, setVendorStatus] = useState(preTargetVendorId ? "INCOMPLETE" : "INCOMPLETE");
    const [userSegment, setUserSegment] = useState("ALL");
    const [stateFilter, setStateFilter] = useState("");
    const [cityFilter, setCityFilter] = useState("");
    const [specificIds, setSpecificIds] = useState(preTargetVendorId ? [preTargetVendorId] : []);
    const [specificLabel, setSpecificLabel] = useState(preTargetVendorName || "");

    const [type, setType] = useState("ONBOARDING_REMINDER");
    const [title, setTitle] = useState(
        preTargetVendorId ? "Complete your Jaladhaara Expert profile" : ""
    );
    const [body, setBody] = useState(
        preTargetVendorId
            ? preMissing
                ? `Hi {{name}}, please add these to complete your profile: ${preMissing}.`
                : "Hi {{name}}, please complete your remaining profile & KYC steps in the app so we can verify your account and start sending survey bookings."
            : ""
    );
    const [actionUrl, setActionUrl] = useState("/vendor/complete-profile");

    const [saveAsTemplate, setSaveAsTemplate] = useState(false);
    const [templateName, setTemplateName] = useState("");
    const [sendEmail, setSendEmail] = useState(false);

    const [preview, setPreview] = useState(null);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [sending, setSending] = useState(false);
    const [confirmCount, setConfirmCount] = useState(null);
    const [checking, setChecking] = useState(false);

    const [campaigns, setCampaigns] = useState([]);
    const [templates, setTemplates] = useState([]);
    const [loadingHistory, setLoadingHistory] = useState(true);
    const [historyPagination, setHistoryPagination] = useState(null);
    const [pageLoading, setPageLoading] = useState(false);

    const stateOptions = useMemo(() => getStatesList(), []);
    const cityOptions = useMemo(() => getDistrictsList(stateFilter), [stateFilter]);

    const goToHistoryPage = async (page) => {
        try {
            setPageLoading(true);
            const res = await getNotificationCampaigns({ page, limit: HISTORY_PAGE_SIZE });
            if (res.success) {
                setCampaigns(res.data?.campaigns || []);
                setHistoryPagination(res.data?.pagination || null);
            }
        } catch (err) {
            console.error("Failed to load campaign history:", err);
            toast.showError("Could not load that page");
        } finally {
            setPageLoading(false);
        }
    };

    const loadHistoryAndTemplates = async () => {
        try {
            setLoadingHistory(true);
            const [campRes, tplRes] = await Promise.all([
                getNotificationCampaigns({ page: 1, limit: HISTORY_PAGE_SIZE }),
                getNotificationTemplates()
            ]);
            if (campRes.success) {
                setCampaigns(campRes.data?.campaigns || []);
                setHistoryPagination(campRes.data?.pagination || null);
            }
            if (tplRes.success) setTemplates(tplRes.data?.templates || []);
        } catch (err) {
            console.error("Failed to load campaigns/templates:", err);
        } finally {
            setLoadingHistory(false);
        }
    };

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const [campRes, tplRes] = await Promise.all([
                    getNotificationCampaigns({ page: 1, limit: HISTORY_PAGE_SIZE }),
                    getNotificationTemplates()
                ]);
                if (!active) return;
                if (campRes.success) {
                    setCampaigns(campRes.data?.campaigns || []);
                    setHistoryPagination(campRes.data?.pagination || null);
                }
                if (tplRes.success) setTemplates(tplRes.data?.templates || []);
            } catch (err) {
                console.error("Failed to load campaigns/templates:", err);
            } finally {
                if (active) setLoadingHistory(false);
            }
        })();
        return () => { active = false; };
    }, []);

    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const res = await previewAdminNotification({
                    targetRole,
                    vendorStatus,
                    userSegment,
                    state: stateFilter || null,
                    city: cityFilter || null,
                    specificRecipientIds: specificIds
                });
                if (active && res.success) {
                    setPreview(res.data);
                }
            } catch {
                // Keep previous preview on transient error
            } finally {
                if (active) setPreviewLoading(false);
            }
        })();
        return () => { active = false; };
    }, [targetRole, vendorStatus, userSegment, stateFilter, cityFilter, specificIds]);

    const applyStarter = (starter) => {
        setSpecificIds([]);
        setSpecificLabel("");
        setTargetRole(starter.targetRole);
        if (starter.vendorStatus) setVendorStatus(starter.vendorStatus);
        if (starter.userSegment) setUserSegment(starter.userSegment);
        setType(starter.type);
        setTitle(starter.title);
        setBody(starter.body);
        setActionUrl(starter.actionUrl);
    };

    const applySavedTemplate = (tpl) => {
        setSpecificIds([]);
        setSpecificLabel("");
        setTargetRole(tpl.targetRole || "VENDOR");
        if (tpl.filters?.vendorStatus) setVendorStatus(tpl.filters.vendorStatus);
        if (tpl.filters?.userSegment) setUserSegment(tpl.filters.userSegment);
        setStateFilter(tpl.filters?.state || "");
        setCityFilter(tpl.filters?.city || "");
        setType(tpl.type || "ADMIN_ANNOUNCEMENT");
        setTitle(tpl.title || "");
        setBody(tpl.body || "");
        setActionUrl(tpl.actionUrl || "/vendor/dashboard");
        setSendEmail(Boolean(tpl.sendEmail));
    };

    const handleDeleteTemplate = async (id) => {
        try {
            const res = await deleteNotificationTemplate(id);
            if (res.success) {
                toast.showSuccess("Template removed");
                setTemplates((prev) => prev.filter((t) => t._id !== id));
            }
        } catch {
            toast.showError("Could not delete template");
        }
    };

    // Validate, then count the audience again so the confirmation is never stale
    const handleReview = async (e) => {
        e?.preventDefault();
        if (!title.trim() || !body.trim()) {
            toast.showError("Please enter both a Title and Message");
            return;
        }
        if (saveAsTemplate && !templateName.trim()) {
            toast.showError("Please enter a Template Name to save this preset");
            return;
        }

        setChecking(true);
        try {
            const res = await previewAdminNotification({
                targetRole,
                vendorStatus,
                userSegment,
                state: stateFilter || null,
                city: cityFilter || null,
                specificRecipientIds: specificIds
            });
            if (!res.success || !res.data?.totalRecipients) {
                toast.showError("No recipients match these filters");
                return;
            }
            setConfirmCount(res.data);
        } catch {
            toast.showError("Could not check the recipient count. Please try again.");
        } finally {
            setChecking(false);
        }
    };

    const handleSend = async () => {
        setConfirmCount(null);
        setSending(true);
        const loadingToast = toast.showLoading(
            sendEmail
                ? "Sending Push, In-App & Email notifications..."
                : "Sending Push & In-App notifications..."
        );
        try {
            const res = await sendAdminNotification({
                title: title.trim(),
                body: body.trim(),
                type,
                actionUrl: actionUrl || null,
                sendEmail,
                targetRole,
                filters: {
                    vendorStatus,
                    userSegment,
                    state: stateFilter || null,
                    city: cityFilter || null,
                    specificRecipientIds: specificIds
                },
                saveAsTemplate,
                templateName: saveAsTemplate ? templateName.trim() : null
            });
            toast.dismissToast(loadingToast);

            if (res.success) {
                toast.showSuccess(res.message || "Notification campaign sent!");
                setSaveAsTemplate(false);
                setTemplateName("");
                if (specificIds.length > 0) {
                    setSpecificIds([]);
                    setSpecificLabel("");
                    setSearchParams({}, { replace: true });
                }
                await loadHistoryAndTemplates();
            } else {
                toast.showError(res.message || "Failed to send notifications");
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            toast.showError(err.response?.data?.message || "Failed to send notification campaign");
        } finally {
            setSending(false);
        }
    };

    const urlChoices = ACTION_URL_PRESETS[targetRole] || ACTION_URL_PRESETS.BOTH;

    return (
        <div className="space-y-6 p-6 pb-20 lg:pb-8 max-w-7xl mx-auto">
            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                    <h1 className="text-2xl font-bold text-gray-900 font-outfit flex items-center gap-2">
                        <IoNotificationsOutline className="text-blue-600" />
                        Custom Notification Center
                    </h1>
                    <p className="text-sm text-gray-500">
                        Configure and send Push &amp; In-App notifications to Experts and Farmers/Users
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Composer Form (2 columns) */}
                <form
                    onSubmit={handleReview}
                    className="lg:col-span-2 bg-white rounded-3xl border border-gray-100 shadow-sm p-6 space-y-5"
                >
                    {/* Quick Starters */}
                    <div className="space-y-2">
                        <label className="text-xs font-extrabold uppercase tracking-wider text-gray-400 flex items-center gap-1.5">
                            <IoSparklesOutline className="text-blue-500" /> Quick Presets
                        </label>
                        <div className="flex flex-wrap gap-2">
                            {BUILTIN_STARTERS.map((s) => (
                                <button
                                    key={s.label}
                                    type="button"
                                    onClick={() => applyStarter(s)}
                                    className="px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/70 text-xs font-bold cursor-pointer transition-colors"
                                >
                                    {s.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {specificIds.length > 0 && (
                        <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-2.5 flex items-center justify-between text-xs font-bold text-amber-900">
                            <span>
                                Targeted to specific Expert: {specificLabel || specificIds[0]}
                            </span>
                            <button
                                type="button"
                                onClick={() => {
                                    setSpecificIds([]);
                                    setSpecificLabel("");
                                    setSearchParams({}, { replace: true });
                                }}
                                className="text-amber-700 underline cursor-pointer"
                            >
                                Clear &amp; Target Group
                            </button>
                        </div>
                    )}

                    {/* Step 1: Audience Selection */}
                    <div className="space-y-3 pt-2 border-t border-gray-100">
                        <label className="text-xs font-extrabold uppercase tracking-wider text-gray-500 flex items-center gap-1.5">
                            <IoPeopleOutline /> 1. Target Audience
                        </label>

                        <div className="grid grid-cols-3 gap-2">
                            {[
                                { id: "VENDOR", label: "Experts" },
                                { id: "USER", label: "Farmers / Users" },
                                { id: "BOTH", label: "Both" }
                            ].map((opt) => (
                                <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => {
                                        setTargetRole(opt.id);
                                        setActionUrl(ACTION_URL_PRESETS[opt.id][0].value);
                                    }}
                                    className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                                        targetRole === opt.id
                                            ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                                            : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                                    }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>

                        {specificIds.length === 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {(targetRole === "VENDOR" || targetRole === "BOTH") && (
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1">
                                            Expert Segment
                                        </label>
                                        <CustomDropdown
                                            size="sm"
                                            value={vendorStatus}
                                            onChange={(val) => setVendorStatus(val)}
                                            options={VENDOR_SEGMENTS}
                                            triggerClassName="h-[42px] text-sm font-medium rounded-xl border-gray-200"
                                        />
                                    </div>
                                )}

                                {(targetRole === "USER" || targetRole === "BOTH") && (
                                    <div>
                                        <label className="block text-xs font-bold text-gray-600 mb-1">
                                            Farmer / User Segment
                                        </label>
                                        <CustomDropdown
                                            size="sm"
                                            value={userSegment}
                                            onChange={(val) => setUserSegment(val)}
                                            options={USER_SEGMENTS}
                                            triggerClassName="h-[42px] text-sm font-medium rounded-xl border-gray-200"
                                        />
                                    </div>
                                )}

                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1">
                                        Filter by State (Optional)
                                    </label>
                                    <CustomDropdown
                                        size="sm"
                                        searchable
                                        searchPlaceholder="Search state..."
                                        value={stateFilter}
                                        onChange={(val) => {
                                            setStateFilter(val);
                                            setCityFilter("");
                                        }}
                                        options={[
                                            { value: "", label: "All States" },
                                            ...stateOptions.map((st) => ({ value: st, label: st }))
                                        ]}
                                        triggerClassName="h-[42px] text-sm font-medium rounded-xl border-gray-200"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-bold text-gray-600 mb-1">
                                        Filter by City / District (Optional)
                                    </label>
                                    <CustomDropdown
                                        size="sm"
                                        searchable
                                        searchPlaceholder="Search city or district..."
                                        value={cityFilter}
                                        onChange={(val) => setCityFilter(val)}
                                        options={[
                                            { value: "", label: "All Cities / Districts" },
                                            ...cityOptions.map((c) => ({ value: c, label: c }))
                                        ]}
                                        triggerClassName="h-[42px] text-sm font-medium rounded-xl border-gray-200"
                                    />
                                </div>
                            </div>
                        )}

                        {/* Live Audience Preview Pill */}
                        <div className="rounded-2xl bg-slate-50 border border-slate-200/80 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-2 font-bold text-slate-700">
                                <IoEyeOutline className="text-blue-600 text-base" />
                                {previewLoading ? (
                                    <span>Calculating reach...</span>
                                ) : preview ? (
                                    <span>
                                        Matches <span className="text-blue-700">{preview.totalRecipients}</span> recipient(s)
                                        {targetRole === "BOTH" && ` (${preview.vendorCount} Experts, ${preview.userCount} Farmers)`}
                                        {" • "}
                                        <span className="text-emerald-700">{preview.reachablePushCount}</span> reachable via Push
                                        {" • "}
                                        <span className="text-sky-700">{preview.reachableEmailCount ?? 0}</span> reachable via Email
                                    </span>
                                ) : (
                                    <span>Select filters to preview audience</span>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Step 2: Message Content */}
                    <div className="space-y-3 pt-2 border-t border-gray-100">
                        <div className="flex items-center justify-between">
                            <label className="text-xs font-extrabold uppercase tracking-wider text-gray-500">
                                2. Message &amp; Destination
                            </label>
                            <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="text-gray-400 font-medium">Insert:</span>
                                <button
                                    type="button"
                                    onClick={() => setBody((b) => `${b}${b && !b.endsWith(" ") ? " " : ""}{{name}}`)}
                                    className="px-2 py-0.5 rounded bg-gray-100 hover:bg-gray-200 font-bold text-gray-700 cursor-pointer"
                                >
                                    {"{{name}}"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setBody((b) => `${b}${b && !b.endsWith(" ") ? " " : ""}{{city}}`)}
                                    className="px-2 py-0.5 rounded bg-gray-100 hover:bg-gray-200 font-bold text-gray-700 cursor-pointer"
                                >
                                    {"{{city}}"}
                                </button>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-bold text-gray-600 mb-1">Notification Type</label>
                                <CustomDropdown
                                    size="sm"
                                    value={type}
                                    onChange={(val) => setType(val)}
                                    options={[
                                        { value: "ONBOARDING_REMINDER", label: "Onboarding / Profile Reminder" },
                                        { value: "ADMIN_ANNOUNCEMENT", label: "Announcement / Alert" },
                                        { value: "CUSTOM_BROADCAST", label: "Offer / Campaign Broadcast" }
                                    ]}
                                    triggerClassName="h-[42px] text-sm font-medium rounded-xl border-gray-200"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-gray-600 mb-1">Tap Action Destination</label>
                                <CustomDropdown
                                    size="sm"
                                    value={actionUrl}
                                    onChange={(val) => setActionUrl(val)}
                                    options={urlChoices}
                                    triggerClassName="h-[42px] text-sm font-medium rounded-xl border-gray-200"
                                />
                            </div>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1">Notification Title *</label>
                            <input
                                type="text"
                                maxLength={140}
                                placeholder="e.g. Complete your Jaladhaara Expert profile"
                                value={title}
                                onChange={(e) => setTitle(e.target.value)}
                                className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-blue-500"
                                required
                            />
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1">Message Body *</label>
                            <textarea
                                rows={3}
                                maxLength={1000}
                                placeholder="Write your message... Use {{name}} or {{city}} to personalize."
                                value={body}
                                onChange={(e) => setBody(e.target.value)}
                                className="w-full rounded-xl border border-gray-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-blue-500"
                                required
                            />
                        </div>

                        <div className="rounded-2xl border border-sky-100 bg-sky-50/60 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2.5 text-xs font-bold text-slate-800 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={sendEmail}
                                    onChange={(e) => setSendEmail(e.target.checked)}
                                />
                                <IoMailOutline className="text-sky-600 text-base shrink-0" />
                                <span>Also send Email to recipients with an email on file</span>
                            </label>
                            {preview && (
                                <span className="text-[11px] font-bold text-sky-700">
                                    {preview.reachableEmailCount ?? 0} email(s)
                                </span>
                            )}
                        </div>

                        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1">
                            <label className="inline-flex items-center gap-2 text-xs font-bold text-gray-700 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={saveAsTemplate}
                                    onChange={(e) => setSaveAsTemplate(e.target.checked)}
                                />
                                Save as reusable Admin template
                            </label>
                            {saveAsTemplate && (
                                <input
                                    type="text"
                                    placeholder="Template name (e.g. Weekly Incomplete Nudge)"
                                    value={templateName}
                                    onChange={(e) => setTemplateName(e.target.value)}
                                    className="flex-1 rounded-xl border border-gray-200 px-3 py-1.5 text-xs font-medium outline-none focus:border-blue-500"
                                />
                            )}
                        </div>
                    </div>

                    <div className="pt-2 flex justify-end">
                        <button
                            type="submit"
                            disabled={sending || checking || (preview && preview.totalRecipients === 0)}
                            className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-sm font-extrabold shadow-md cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            <IoSendOutline />
                            <span>
                                {sending
                                    ? "Sending..."
                                    : sendEmail
                                        ? "Send Push, In-App & Email"
                                        : "Send Push & In-App Notification"}
                            </span>
                        </button>
                    </div>
                </form>

                <ConfirmModal
                    isOpen={Boolean(confirmCount)}
                    onClose={() => setConfirmCount(null)}
                    onConfirm={handleSend}
                    title="Send this notification?"
                    message={`Recipients: ${confirmCount?.totalRecipients ?? 0}. In-app and push (${confirmCount?.reachablePushCount ?? 0} can receive push). ${sendEmail ? `Email: ${confirmCount?.reachableEmailCount ?? 0}.` : "Email is OFF."} This cannot be undone.`}
                    confirmText="Send now"
                    confirmColor="primary"
                />

                {/* Saved Templates Sidebar */}
                <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-5 space-y-4 h-fit">
                    <div className="flex items-center gap-2 text-sm font-extrabold text-gray-900">
                        <IoBookmarkOutline className="text-blue-600" />
                        <span>Saved Templates</span>
                    </div>

                    {loadingHistory ? (
                        <div className="py-8 flex justify-center">
                            <LoadingSpinner />
                        </div>
                    ) : templates.length === 0 ? (
                        <p className="text-xs text-gray-400 py-4 text-center">
                            No saved templates yet. Check &ldquo;Save as reusable Admin template&rdquo; when sending to keep one here.
                        </p>
                    ) : (
                        <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                            {templates.map((tpl) => (
                                <div
                                    key={tpl._id}
                                    className="rounded-2xl border border-gray-100 bg-gray-50/70 p-3 space-y-1.5 hover:border-blue-200 transition-colors"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <button
                                            type="button"
                                            onClick={() => applySavedTemplate(tpl)}
                                            className="text-left text-xs font-extrabold text-blue-700 hover:underline cursor-pointer"
                                        >
                                            {tpl.templateName || tpl.title}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteTemplate(tpl._id)}
                                            className="text-gray-400 hover:text-red-600 cursor-pointer shrink-0"
                                            title="Delete template"
                                        >
                                            <IoTrashOutline />
                                        </button>
                                    </div>
                                    <p className="text-[11px] text-gray-600 line-clamp-2">{tpl.body}</p>
                                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-gray-400">
                                        <span>{tpl.targetRole}</span>
                                        {tpl.filters?.vendorStatus && tpl.targetRole !== "USER" && (
                                            <span>• {tpl.filters.vendorStatus}</span>
                                        )}
                                    </div>
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            </div>

            {/* Campaign History */}
            <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-6 space-y-4">
                <div className="flex items-center gap-2 text-base font-extrabold text-gray-900">
                    <IoTimeOutline className="text-blue-600" />
                    <span>Sent Campaign History</span>
                </div>

                {loadingHistory ? (
                    <div className="py-10 flex justify-center">
                        <LoadingSpinner />
                    </div>
                ) : campaigns.length === 0 ? (
                    <p className="text-sm text-gray-400 py-8 text-center">No custom notifications sent yet.</p>
                ) : (
                    <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                            <thead>
                                <tr className="border-b border-gray-100 text-[11px] font-extrabold uppercase tracking-wider text-gray-400">
                                    <th className="py-3 pr-4">Title &amp; Message</th>
                                    <th className="py-3 px-3">Audience</th>
                                    <th className="py-3 px-3">Targeted</th>
                                    <th className="py-3 px-3">In-App</th>
                                    <th className="py-3 px-3">Push Sent</th>
                                    <th className="py-3 px-3">Email Sent</th>
                                    <th className="py-3 pl-3">Sent At</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-50 text-xs">
                                {campaigns.map((c) => (
                                    <tr key={c._id} className="hover:bg-gray-50/60">
                                        <td className="py-3 pr-4 max-w-xs">
                                            <p className="font-bold text-gray-900 truncate">{c.title}</p>
                                            <p className="text-gray-500 truncate">{c.body}</p>
                                        </td>
                                        <td className="py-3 px-3 whitespace-nowrap">
                                            <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 font-bold text-[10px]">
                                                {c.targetRole}
                                                {c.targetRole === "VENDOR" && c.filters?.vendorStatus ? ` • ${c.filters.vendorStatus}` : ""}
                                                {c.targetRole === "USER" && c.filters?.userSegment ? ` • ${c.filters.userSegment}` : ""}
                                            </span>
                                        </td>
                                        <td className="py-3 px-3 font-bold text-gray-700">{c.stats?.targetedCount ?? 0}</td>
                                        <td className="py-3 px-3 font-bold text-emerald-700">
                                            <span className="inline-flex items-center gap-1">
                                                <IoCheckmarkCircleOutline />
                                                {c.stats?.inAppCreated ?? 0}
                                            </span>
                                        </td>
                                        <td className="py-3 px-3 font-bold text-indigo-700">{c.stats?.pushSent ?? 0}</td>
                                        <td className="py-3 px-3 font-bold text-sky-700">
                                            {!(c.sendEmail || (c.stats?.emailSent ?? 0) > 0) ? (
                                                <span className="text-gray-400 font-medium whitespace-nowrap">Not sent</span>
                                            ) : (c.stats?.emailEligible ?? 0) === 0 && (c.stats?.emailSent ?? 0) === 0 ? (
                                                <span className="text-amber-600 whitespace-nowrap">No email on file</span>
                                            ) : (
                                                <span className="whitespace-nowrap">
                                                    {c.stats?.emailSent ?? 0}
                                                    {(c.stats?.emailEligible ?? 0) > 0 ? `/${c.stats.emailEligible}` : ""} sent
                                                    {(c.stats?.emailFailed ?? 0) > 0 && (
                                                        <span className="text-red-600">, {c.stats.emailFailed} failed</span>
                                                    )}
                                                </span>
                                            )}
                                        </td>
                                        <td className="py-3 pl-3 text-gray-500 whitespace-nowrap">
                                            {new Date(c.createdAt).toLocaleString("en-IN", {
                                                day: "numeric",
                                                month: "short",
                                                hour: "2-digit",
                                                minute: "2-digit"
                                            })}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}

                {!loadingHistory && historyPagination?.totalPages > 1 && (
                    <div className="flex items-center justify-between gap-3 pt-3 border-t border-gray-100">
                        <p className="text-xs text-gray-500">
                            Page {historyPagination.currentPage} of {historyPagination.totalPages} ({historyPagination.total} campaigns)
                        </p>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => goToHistoryPage(historyPagination.currentPage - 1)}
                                disabled={pageLoading || historyPagination.currentPage <= 1}
                                className="px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                                Previous
                            </button>
                            <button
                                type="button"
                                onClick={() => goToHistoryPage(historyPagination.currentPage + 1)}
                                disabled={pageLoading || historyPagination.currentPage >= historyPagination.totalPages}
                                className="px-3 py-1.5 text-xs font-bold rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                            >
                                Next
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}
