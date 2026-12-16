import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { getPublicSettings } from "../../../services/settingsApi";
import LoadingSpinner from "../components/LoadingSpinner";

/** States the reschedule rules the server enforces, using the admin's current settings. */
export default function ReschedulePolicyPage() {
    const [rules, setRules] = useState(null);

    useEffect(() => {
        getPublicSettings("policy")
            .then((res) => setRules(Object.fromEntries(res.data.settings.map((s) => [s.key, s.value]))))
            .catch(() => setRules({}));
    }, []);

    if (!rules) return <LoadingSpinner />;

    const allowed = String(rules.ALLOW_CUSTOMER_RESCHEDULE ?? true) !== "false";
    const max = Number(rules.MAX_FREE_RESCHEDULES ?? 1);
    const notice = Number(rules.RESCHEDULE_NOTICE_HOURS ?? 24);
    const days = Number(rules.RESCHEDULE_WINDOW_DAYS ?? 30);

    return (
        <main className="max-w-2xl mx-auto px-5 py-10 space-y-4 text-slate-700">
            <Link to="/" className="text-sm font-bold text-[#0A84FF]">← Home</Link>
            <h1 className="text-2xl font-extrabold text-slate-900">Reschedule Policy</h1>
            {allowed ? (
                <ul className="list-disc pl-5 space-y-2 text-sm leading-relaxed">
                    <li>You can reschedule a survey online up to {max} time{max === 1 ? "" : "s"} per booking.</li>
                    <li>The request must be made at least {notice} hours before the scheduled survey time.</li>
                    <li>The new date must be within the next {days} days.</li>
                    <li>For urgent changes or after the limit is reached, contact customer support.</li>
                </ul>
            ) : (
                <p className="text-sm">Online rescheduling is not available at present. Please contact customer support.</p>
            )}
        </main>
    );
}
