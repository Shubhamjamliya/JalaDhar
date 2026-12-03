import { useState } from "react";
import PolicyModal from "./PolicyModal";

const BASE_POLICIES = [
    { key: "terms", label: "Terms & Conditions" },
    { key: "privacy", label: "Privacy Policy" },
    { key: "walta", label: "WALTA Act Disclaimer" },
    { key: "cancellation", label: "Cancellation Policy" },
    { key: "refund", label: "Refund Policy" },
    { key: "data_deletion", label: "Data Deletion Policy" },
];

/**
 * Displays clickable legal & policy links inside auth/OTP flows using PolicyModal
 * so users and experts can inspect every policy without losing form or OTP state.
 */
export default function AuthPolicyLinks({ role = "user", className = "" }) {
    const [activePolicy, setActivePolicy] = useState(null);

    const items = role === "vendor"
        ? [
            ...BASE_POLICIES.slice(0, 3),
            { key: "expert_agreement", label: "Expert Agreement" },
            ...BASE_POLICIES.slice(3),
        ]
        : BASE_POLICIES;

    return (
        <>
            <div className={`mt-6 pt-4 border-t border-slate-100 text-center ${className}`}>
                <p className="text-xs text-slate-500 font-medium leading-relaxed">
                    By continuing, you agree to our{" "}
                    {items.map((item, idx) => (
                        <span key={item.key}>
                            {idx > 0 && (idx === items.length - 1 ? ", and " : ", ")}
                            <button
                                type="button"
                                onClick={() => setActivePolicy(item.key)}
                                className="font-bold text-[#0A84FF] hover:underline hover:text-blue-700 transition-colors cursor-pointer"
                            >
                                {item.label}
                            </button>
                        </span>
                    ))}
                    .
                </p>
            </div>

            {activePolicy && (
                <PolicyModal type={activePolicy} onClose={() => setActivePolicy(null)} />
            )}
        </>
    );
}
