import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
    IoMailOutline,
    IoLockClosedOutline
} from "react-icons/io5";
import { useAdminAuth } from "../../../contexts/AdminAuthContext";
import { useToast } from "../../../hooks/useToast";

import { sendAdminLoginOtp } from "../../../services/adminApi";
import logo from "@/assets/AppLogo.png";

export default function AdminLogin() {
    const [showPassword, setShowPassword] = useState(false);
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [loading, setLoading] = useState(false);
    const [usePassword, setUsePassword] = useState(false);
    const [otpToken, setOtpToken] = useState("");
    const [otp, setOtp] = useState("");
    const navigate = useNavigate();
    const { login, isAuthenticated } = useAdminAuth();
    const toast = useToast();

    useEffect(() => {
        window.scrollTo(0, 0);
        if (isAuthenticated) {
            navigate("/admin/dashboard", { replace: true });
        }
    }, [isAuthenticated, navigate]);

    const handleAdminLogin = async (e) => {
        e?.preventDefault();
        setLoading(true);

        // Basic validation
        if (!email || (usePassword && !password) || (!usePassword && otpToken && otp.length !== 6)) {
            toast.showError("Please fill in all fields");
            setLoading(false);
            return;
        }

        // OTP step 1: send the code
        if (!usePassword && !otpToken) {
            try {
                const sent = await sendAdminLoginOtp(email.trim());
                setOtpToken(sent.data.token);
                toast.showSuccess(sent.message);
            } catch (err) {
                toast.showError(err.response?.data?.message || "Failed to send OTP");
            } finally {
                setLoading(false);
            }
            return;
        }

        const loadingToast = toast.showLoading("Logging in...");

        try {
            const result = await login(usePassword ? { email, password } : { token: otpToken, otp });

            if (result.success) {
                toast.dismissToast(loadingToast);
                toast.showSuccess("Login successful! Redirecting...");
                setTimeout(() => {
                    navigate("/admin/dashboard");
                }, 500);
            } else {
                toast.dismissToast(loadingToast);
                toast.showError(result.message || "Login failed. Please try again.");
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            toast.showError("An unexpected error occurred. Please try again.");
            console.error("Login error:", err);
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="relative flex min-h-screen w-full flex-col items-center justify-center bg-gradient-to-br from-slate-50 via-blue-50/40 to-teal-50/30 px-4 py-8 overflow-y-auto">
            {/* Ambient Blurred Background Accents */}
            <div className="pointer-events-none absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-blue-400/10 rounded-full blur-3xl" />
            <div className="pointer-events-none absolute bottom-10 right-10 w-80 h-80 bg-teal-400/10 rounded-full blur-3xl" />

            <div className="relative z-10 w-full max-w-md">
                {/* Main Card Container */}
                <div className="w-full rounded-3xl bg-white/95 backdrop-blur-md p-6 sm:p-8 shadow-xl shadow-slate-200/60 border border-slate-200/80">
                    {/* Header / Logo */}
                    <div className="mb-6 flex flex-col items-center text-center">
                        <div className="relative mb-3 flex items-center justify-center p-3 rounded-2xl bg-slate-50 border border-slate-100 shadow-2xs">
                            <img
                                src={logo}
                                alt="Jaladhaara Logo"
                                className="h-20 sm:h-24 object-contain"
                            />
                        </div>
                        <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight mt-1">
                            Admin Login
                        </h2>
                    </div>

                    <form className="space-y-4" onSubmit={handleAdminLogin}>
                        {/* Email or Mobile Number Input */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5 ml-1">
                                Email or Mobile Number
                            </label>
                            <div className="relative">
                                <IoMailOutline className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-slate-400 text-lg" />
                                <input
                                    type="text"
                                    placeholder="Enter your email or mobile number"
                                    value={email}
                                    onChange={(e) => { setEmail(e.target.value); setOtpToken(""); setOtp(""); }}
                                    className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-11 pr-4 text-slate-800 text-sm font-medium shadow-2xs focus:border-[#0A84FF] focus:ring-4 focus:ring-blue-100 transition-all outline-none"
                                    disabled={loading}
                                    autoComplete="username"
                                    required
                                    autoFocus
                                />
                            </div>
                        </div>

                        {!usePassword && otpToken && (
                            <input
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={6}
                                placeholder="Enter 6-digit OTP"
                                value={otp}
                                onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                                className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 px-4 text-center tracking-[0.4em] text-slate-800 text-sm font-bold outline-none focus:border-[#0A84FF] focus:ring-4 focus:ring-blue-100"
                                autoFocus
                            />
                        )}

                        <button
                            type="button"
                            onClick={() => { setUsePassword(!usePassword); setOtpToken(""); setOtp(""); }}
                            className="block w-full text-center text-xs font-bold text-[#0A84FF] hover:underline cursor-pointer"
                        >
                            {usePassword ? "Log in with OTP instead" : "Log in with password instead"}
                        </button>

                        {usePassword && (
                        <>
                        {/* Password Input */}
                        <div>
                            <div className="flex items-center justify-between mb-1.5 ml-1">
                                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                                    Password
                                </label>
                                <Link
                                    to="/admin/forgot-password"
                                    className="text-xs font-bold text-[#0A84FF] hover:underline"
                                >
                                    Forgot?
                                </Link>
                            </div>
                            <div className="relative">
                                <IoLockClosedOutline className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-slate-400 text-lg" />
                                <input
                                    type={showPassword ? "text" : "password"}
                                    placeholder="Enter your password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                    className="w-full rounded-2xl border border-slate-200 bg-white py-3.5 pl-11 pr-16 text-slate-800 text-sm font-medium shadow-2xs focus:border-[#0A84FF] focus:ring-4 focus:ring-blue-100 transition-all outline-none"
                                    disabled={loading}
                                    autoComplete="new-password"
                                    required
                                />
                                <button
                                    type="button"
                                    className="absolute top-1/2 right-3.5 -translate-y-1/2 text-xs font-extrabold text-[#0A84FF] hover:text-blue-700 px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100/80 transition-colors cursor-pointer select-none"
                                    onClick={() => setShowPassword(!showPassword)}
                                    disabled={loading}
                                >
                                    {showPassword ? "Hide" : "Show"}
                                </button>
                            </div>
                        </div>

                        {/* Forgot Password Link */}
                        <div className="text-right pt-0.5">
                            <Link
                                to="/admin/forgot-password"
                                className="text-xs font-extrabold text-[#0A84FF] hover:text-blue-700 underline transition-colors"
                            >
                                Forgot Password?
                            </Link>
                        </div>

                        </>
                        )}

                        {/* Submit Button */}
                        <button
                            type="submit"
                            disabled={loading || !email || (usePassword && !password)}
                            className="w-full rounded-2xl bg-gradient-to-r from-[#0A84FF] via-blue-600 to-[#00C2A8] py-3.5 text-sm sm:text-base font-extrabold text-white shadow-lg shadow-blue-500/25 hover:shadow-xl hover:shadow-blue-500/35 hover:scale-[1.01] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 flex items-center justify-center gap-2 mt-2"
                        >
                            <span>{loading ? "Please wait..." : usePassword ? "Login" : otpToken ? "Verify & Login" : "Send OTP"}</span>
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
}
