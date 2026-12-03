import { useState, useEffect, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    IoCallOutline,
    IoShieldCheckmarkOutline,
    IoPersonOutline,
    IoMailOutline,
    IoLocationOutline,
    IoArrowBackOutline,
    IoCheckmarkCircleOutline,
    IoKeyOutline,
    IoRefreshOutline
} from "react-icons/io5";
import { useVendorAuth } from "../../../contexts/VendorAuthContext";
import { sendVendorLoginOTP } from "../../../services/vendorAuthApi";
import { useToast } from "../../../hooks/useToast";
import CustomDropdown from "../../shared/components/CustomDropdown";
import { getStatesList, getDistrictsList, findStateForDistrict } from "../../../utils/indianStatesDistricts";
import logo from "@/assets/AppLogo.png";

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "";

export default function VendorLogin() {
    const navigate = useNavigate();
    const { loginWithOTP, isAuthenticated } = useVendorAuth();
    const toast = useToast();

    // OTP sub-steps: 'phone' | 'otp' | 'basics'
    const [otpStep, setOtpStep] = useState("phone");

    // OTP Flow State
    const [phone, setPhone] = useState("");
    const [otpToken, setOtpToken] = useState("");
    const [otp, setOtp] = useState("");
    const [devOtpHint, setDevOtpHint] = useState("");
    const [cooldown, setCooldown] = useState(0);

    // Quick Lead Basics State (New Experts)
    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [selectedState, setSelectedState] = useState("");
    const [selectedDistrict, setSelectedDistrict] = useState("");
    const [coordinates, setCoordinates] = useState(null);
    const [formattedAddress, setFormattedAddress] = useState("");
    const [detectingLocation, setDetectingLocation] = useState(false);

    const [loading, setLoading] = useState(false);

    useEffect(() => {
        window.scrollTo(0, 0);
        if (isAuthenticated) {
            navigate("/vendor/dashboard", { replace: true });
        }
    }, [isAuthenticated, navigate]);

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = setInterval(() => {
            setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
        }, 1000);
        return () => clearInterval(timer);
    }, [cooldown]);

    const stateOptions = useMemo(
        () => getStatesList().map((s) => ({ label: s, value: s })),
        []
    );

    const districtOptions = useMemo(() => {
        const list = getDistrictsList(selectedState);
        if (selectedDistrict && !list.some((d) => d.toLowerCase() === selectedDistrict.toLowerCase())) {
            return [{ label: selectedDistrict, value: selectedDistrict }, ...list.map((d) => ({ label: d, value: d }))];
        }
        return list.map((d) => ({ label: d, value: d }));
    }, [selectedState, selectedDistrict]);

    const handlePhoneChange = (e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, 10);
        setPhone(digits);
    };

    const handleSendOTP = async (e) => {
        e?.preventDefault();
        const cleanDigits = phone.replace(/\D/g, "");
        if (cleanDigits.length !== 10) {
            toast.showError("Please enter a valid 10-digit Mobile Number");
            return;
        }

        setLoading(true);
        const loadingToast = toast.showLoading("Sending OTP...");
        try {
            const res = await sendVendorLoginOTP({ phone: cleanDigits });
            toast.dismissToast(loadingToast);
            if (res.success && res.data?.token) {
                setOtpToken(res.data.token);
                setCooldown(res.data.cooldownRemaining || 60);
                setDevOtpHint(res.data.devOtp || "");
                setOtpStep("otp");
                toast.showSuccess(res.message || "OTP sent to your mobile number");
            } else {
                toast.showError(res.message || "Failed to send OTP");
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            toast.showError(err.response?.data?.message || "Failed to send OTP");
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyOTP = async (e) => {
        e?.preventDefault();
        const cleanOtp = otp.replace(/\D/g, "");
        if (cleanOtp.length !== 6) {
            toast.showError("Please enter the 6-digit OTP");
            return;
        }

        setLoading(true);
        const loadingToast = toast.showLoading("Verifying OTP...");
        try {
            const result = await loginWithOTP({ token: otpToken, otp: cleanOtp });
            toast.dismissToast(loadingToast);

            if (result.success && result.requiresProfileBasics) {
                setOtpStep("basics");
                toast.showSuccess("Mobile verified! Add your name, email, and location to continue.");
                return;
            }

            if (result.success) {
                toast.showSuccess("Login successful! Redirecting...");
                setTimeout(() => navigate("/vendor/dashboard", { replace: true }), 300);
            } else {
                toast.showError(result.message || "Invalid OTP");
            }
        } catch {
            toast.dismissToast(loadingToast);
            toast.showError("Verification failed. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    const handleDetectCurrentLocation = () => {
        if (!navigator.geolocation) {
            toast.showError("Location detection is not supported on this browser");
            return;
        }

        setDetectingLocation(true);
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                const lat = pos.coords.latitude;
                const lng = pos.coords.longitude;
                setCoordinates({ lat, lng });

                try {
                    let detectedState = "";
                    let detectedDistrict = "";
                    let addrLabel = "";

                    if (GOOGLE_MAPS_API_KEY) {
                        const resp = await fetch(
                            `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${GOOGLE_MAPS_API_KEY}`
                        );
                        if (resp.ok) {
                            const data = await resp.json();
                            const first = data.results?.[0];
                            if (first) {
                                addrLabel = first.formatted_address || "";
                                (first.address_components || []).forEach((comp) => {
                                    if (comp.types?.includes("administrative_area_level_1")) {
                                        detectedState = comp.long_name;
                                    }
                                    if (
                                        comp.types?.includes("administrative_area_level_2") ||
                                        comp.types?.includes("locality")
                                    ) {
                                        if (!detectedDistrict) detectedDistrict = comp.long_name;
                                    }
                                });
                            }
                        }
                    } else {
                        const resp = await fetch(
                            `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`
                        );
                        if (resp.ok) {
                            const data = await resp.json();
                            addrLabel = data.display_name || "";
                            detectedState = data.address?.state || "";
                            detectedDistrict =
                                data.address?.city ||
                                data.address?.state_district ||
                                data.address?.county ||
                                "";
                        }
                    }

                    if (!detectedState && detectedDistrict) {
                        detectedState = findStateForDistrict(detectedDistrict) || "";
                    }

                    if (detectedState) {
                        const matchedState = getStatesList().find(
                            (s) => s.toLowerCase() === detectedState.toLowerCase()
                        );
                        if (matchedState) setSelectedState(matchedState);
                    }
                    if (detectedDistrict) {
                        const cleanDist = detectedDistrict.replace(/\s+district$/i, "").trim();
                        const stateToCheck = detectedState ? (getStatesList().find((s) => s.toLowerCase() === detectedState.toLowerCase()) || selectedState) : selectedState;
                        const matchedDist = getDistrictsList(stateToCheck).find((d) => d.toLowerCase() === cleanDist.toLowerCase());
                        setSelectedDistrict(matchedDist || cleanDist);
                    }
                    if (addrLabel) setFormattedAddress(addrLabel);

                    toast.showSuccess("Location detected!");
                } catch {
                    toast.showError("Could not resolve city name. Please select State and City below.");
                } finally {
                    setDetectingLocation(false);
                }
            },
            () => {
                setDetectingLocation(false);
                toast.showError("Location permission denied. Please select State and City manually.");
            },
            { enableHighAccuracy: true, timeout: 10000 }
        );
    };

    const handleCompleteQuickBasics = async (e) => {
        e?.preventDefault();
        if (!name.trim()) {
            toast.showError("Please enter your full name");
            return;
        }
        if (!selectedState) {
            toast.showError("Please select your State");
            return;
        }
        if (!selectedDistrict.trim()) {
            toast.showError("Please select or enter your City / District");
            return;
        }

        const cleanEmail = email.trim().toLowerCase();
        if (!cleanEmail) {
            toast.showError("Please enter your email address");
            return;
        }
        if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
            toast.showError("Please enter a valid email address");
            return;
        }

        setLoading(true);
        const loadingToast = toast.showLoading("Creating your expert account...");
        try {
            const result = await loginWithOTP({
                token: otpToken,
                otp: otp.replace(/\D/g, ""),
                name: name.trim(),
                email: cleanEmail,
                state: selectedState,
                district: selectedDistrict.trim(),
                city: selectedDistrict.trim(),
                coordinates,
                formattedAddress
            });
            toast.dismissToast(loadingToast);

            if (result.success) {
                toast.showSuccess("Welcome to Jaladhaara! Complete your profile from the dashboard.");
                setTimeout(() => navigate("/vendor/dashboard", { replace: true }), 300);
            } else {
                toast.showError(result.message || "Could not create account");
            }
        } catch {
            toast.dismissToast(loadingToast);
            toast.showError("An error occurred. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="relative flex min-h-screen w-full items-center justify-center bg-gradient-to-br from-slate-50 via-blue-50/40 to-teal-50/30 px-4 py-8 overflow-y-auto overflow-x-hidden">
            {/* Ambient Blurred Background Accents */}
            <div className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-blue-400/10 rounded-full blur-3xl" />
            <div className="pointer-events-none absolute bottom-10 right-10 w-80 h-80 bg-teal-400/10 rounded-full blur-3xl" />

            <div className="relative z-10 w-full max-w-md">
                <div className="w-full rounded-3xl bg-white/95 backdrop-blur-md p-6 sm:p-8 shadow-xl shadow-slate-200/60 border border-slate-200/80">
                    {/* Header / Logo */}
                    <div className="mb-5 flex flex-col items-center text-center">
                        <div className="relative mb-3 flex items-center justify-center p-3 rounded-2xl bg-slate-50 border border-slate-100 shadow-2xs">
                            <img
                                src={logo}
                                alt="Jaladhaara Logo"
                                className="h-20 sm:h-24 object-contain"
                            />
                        </div>
                        <div className="flex justify-center mb-1.5">
                            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-blue-50 text-[#0A84FF] text-xs font-extrabold border border-blue-200/80 tracking-wide shadow-2xs">
                                <IoShieldCheckmarkOutline className="text-sm" />
                                {otpStep === "basics"
                                    ? "Almost There • Expert Setup"
                                    : "Expert Portal"}
                            </span>
                        </div>
                        <p className="mt-1 text-xs sm:text-sm font-semibold text-slate-500">
                            {otpStep === "phone"
                                ? "Enter your mobile number to login or join as an Expert."
                                : otpStep === "otp"
                                ? `Enter the 6-digit OTP sent to +91 ${phone}`
                                : "Tell us your name, email, and service city to get started."}
                        </p>
                    </div>

                    {/* OTP FLOW */}
                    {otpStep === "phone" && (
                        <form className="space-y-4" onSubmit={handleSendOTP}>
                            <div className="relative flex items-center">
                                <span className="absolute left-4 text-sm font-bold text-slate-500 select-none flex items-center gap-1.5">
                                    <IoCallOutline className="text-slate-400 text-lg" />
                                    +91
                                </span>
                                <input
                                    className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-20 pr-4 text-slate-800 text-sm font-semibold tracking-wide shadow-2xs focus:border-[#0A84FF] focus:ring-4 focus:ring-blue-100 transition-all outline-none"
                                    placeholder="10-digit Mobile Number"
                                    type="tel"
                                    inputMode="numeric"
                                    value={phone}
                                    onChange={handlePhoneChange}
                                    maxLength={10}
                                    disabled={loading}
                                    autoFocus
                                    required
                                />
                            </div>

                            <button
                                className="w-full rounded-2xl bg-gradient-to-r from-[#0A84FF] via-blue-600 to-[#00C2A8] py-3.5 text-sm sm:text-base font-extrabold text-white shadow-lg shadow-blue-500/25 hover:shadow-xl hover:shadow-blue-500/35 hover:scale-[1.01] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                type="submit"
                                disabled={loading || phone.length !== 10}
                            >
                                <span>{loading ? "Sending OTP..." : "Continue with OTP"}</span>
                            </button>
                        </form>
                    )}

                    {otpStep === "otp" && (
                        <form className="space-y-4" onSubmit={handleVerifyOTP}>
                            <div className="flex items-center justify-between text-xs text-slate-500 px-1">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setOtpStep("phone");
                                        setOtp("");
                                    }}
                                    className="inline-flex items-center gap-1 font-bold text-slate-600 hover:text-[#0A84FF] cursor-pointer"
                                >
                                    <IoArrowBackOutline /> Change Number
                                </button>
                                <button
                                    type="button"
                                    disabled={cooldown > 0 || loading}
                                    onClick={handleSendOTP}
                                    className="inline-flex items-center gap-1 font-bold text-[#0A84FF] disabled:text-slate-400 cursor-pointer disabled:cursor-not-allowed"
                                >
                                    <IoRefreshOutline />
                                    {cooldown > 0 ? `Resend in ${cooldown}s` : "Resend OTP"}
                                </button>
                            </div>

                            <div className="relative">
                                <IoKeyOutline className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-slate-400 text-lg" />
                                <input
                                    className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-11 pr-4 text-slate-800 text-base font-extrabold tracking-[0.35em] text-center shadow-2xs focus:border-[#0A84FF] focus:ring-4 focus:ring-blue-100 transition-all outline-none"
                                    placeholder="••••••"
                                    type="tel"
                                    inputMode="numeric"
                                    name="otp"
                                    autoComplete="one-time-code"
                                    value={otp}
                                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                                    maxLength={6}
                                    disabled={loading}
                                    autoFocus
                                    required
                                />
                            </div>

                            {devOtpHint && (
                                <p className="text-center text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl py-1.5 px-3">
                                    Dev Mode OTP: <span className="tracking-widest">{devOtpHint}</span>
                                </p>
                            )}

                            <button
                                className="w-full rounded-2xl bg-gradient-to-r from-[#0A84FF] via-blue-600 to-[#00C2A8] py-3.5 text-sm sm:text-base font-extrabold text-white shadow-lg shadow-blue-500/25 hover:shadow-xl hover:shadow-blue-500/35 hover:scale-[1.01] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                type="submit"
                                disabled={loading || otp.length !== 6}
                            >
                                <span>{loading ? "Verifying..." : "Verify & Continue"}</span>
                            </button>
                        </form>
                    )}

                    {otpStep === "basics" && (
                        <form className="space-y-4" onSubmit={handleCompleteQuickBasics}>
                            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 flex items-center gap-2 text-xs font-semibold text-emerald-800">
                                <IoCheckmarkCircleOutline className="text-base text-emerald-600 shrink-0" />
                                <span>Mobile +91 {phone} verified!</span>
                            </div>

                            <div className="relative">
                                <IoPersonOutline className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-slate-400 text-lg" />
                                <input
                                    className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-11 pr-4 text-slate-800 text-sm font-medium shadow-2xs focus:border-[#0A84FF] focus:ring-4 focus:ring-blue-100 transition-all outline-none"
                                    placeholder="Your Full Name"
                                    type="text"
                                    value={name}
                                    onChange={(e) => setName(e.target.value)}
                                    disabled={loading}
                                    autoFocus
                                    required
                                />
                            </div>

                            <div className="relative">
                                <IoMailOutline className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-slate-400 text-lg" />
                                <input
                                    className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-11 pr-4 text-slate-800 text-sm font-medium shadow-2xs focus:border-[#0A84FF] focus:ring-4 focus:ring-blue-100 transition-all outline-none"
                                    placeholder="Email Address *"
                                    type="email"
                                    autoComplete="email"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                    disabled={loading}
                                    required
                                />
                            </div>

                            <div className="space-y-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-1">
                                    <label className="text-xs font-bold text-slate-600">
                                        Your Location (State &amp; City/District)
                                    </label>
                                    <button
                                        type="button"
                                        onClick={handleDetectCurrentLocation}
                                        disabled={detectingLocation || loading}
                                        className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-extrabold text-[#0A84FF] hover:text-blue-700 cursor-pointer disabled:opacity-50"
                                    >
                                        <IoLocationOutline className="text-sm" />
                                        {detectingLocation ? "Detecting..." : "Use Current Location"}
                                    </button>
                                </div>

                                <CustomDropdown
                                    options={stateOptions}
                                    value={selectedState}
                                    onChange={(val) => {
                                        setSelectedState(val);
                                        setSelectedDistrict("");
                                    }}
                                    placeholder="Select State"
                                    searchable
                                    searchPlaceholder="Search state..."
                                    disabled={loading}
                                />

                                <CustomDropdown
                                    options={districtOptions}
                                    value={selectedDistrict}
                                    onChange={(val) => setSelectedDistrict(val)}
                                    placeholder={selectedState ? "Select City / District" : "Select State first"}
                                    searchable
                                    searchPlaceholder="Search city or district..."
                                    disabled={loading || !selectedState}
                                />
                            </div>

                            <button
                                className="w-full rounded-2xl bg-gradient-to-r from-[#0A84FF] via-blue-600 to-[#00C2A8] py-3.5 text-sm sm:text-base font-extrabold text-white shadow-lg shadow-blue-500/25 hover:shadow-xl hover:shadow-blue-500/35 hover:scale-[1.01] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                type="submit"
                                disabled={loading}
                            >
                                <span>{loading ? "Setting up..." : "Go to Dashboard"}</span>
                            </button>
                        </form>
                    )}

                    {/* Footer Policies */}
                    <div className="mt-6 pt-4 border-t border-slate-100 text-center">
                        <p className="text-xs text-slate-500 font-medium">
                            By continuing, you agree to our{" "}
                            <Link
                                to="/terms-and-conditions"
                                className="font-bold text-[#0A84FF] underline hover:text-blue-700 transition-colors cursor-pointer"
                            >
                                Terms &amp; Conditions
                            </Link>
                            {" "}and{" "}
                            <Link
                                to="/privacy-policy"
                                className="font-bold text-[#0A84FF] underline hover:text-blue-700 transition-colors cursor-pointer"
                            >
                                Privacy Policy
                            </Link>
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}
