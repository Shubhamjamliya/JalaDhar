import { useEffect, useState } from "react";
import * as api from "../../../services/extrasApi";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import OffersManager from "../admin-component/OffersManager";
import NewsManager from "../admin-component/NewsManager";

const GROUPS = [
    ["For experts", [["offers", "Offers"], ["requests", "Claims & Requests"]]],
    ["For the website", [["posts", "Latest News"], ["reviews", "Visitor Reviews"]]]
];
const STATUS = {
    REQUESTED: ["Waiting for you", "bg-amber-50 text-amber-700"],
    APPROVED: ["Approved", "bg-blue-50 text-blue-700"],
    COMPLETED: ["Done", "bg-emerald-50 text-emerald-700"],
    REJECTED: ["Rejected", "bg-red-50 text-red-600"]
};
const STEPS = [
    ["1", "Expert sends it", "Claim button on an offer, or a kit / insurance request from their Rewards screen."],
    ["2", "You approve or reject", "Check the expert and the offer. They see your decision."],
    ["3", "Give it and close", "Pay the reward or send the kit yourself, then mark it done."]
];
const KINDS = [["all", "All types"], ["offer", "Offer claims"], ["KIT", "Welcome kits"], ["INSURANCE", "Insurance"]];
const EMPTY_TEXT = {
    REQUESTED: "Nothing is waiting for you.", APPROVED: "Nothing is approved and pending.",
    COMPLETED: "Nothing has been completed yet.", REJECTED: "Nothing has been rejected."
};
const small = "px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer";
const primary = "px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer";
const card = "bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3";
const badge = "text-[10px] px-2 py-0.5 rounded-full font-bold";

const isClaim = (r) => r.type.startsWith("OFFER_");
const what = (r) => isClaim(r) ? `Offer claim: ${r.details.title} · ₹${r.details.amount}`
    : r.type === "KIT" ? `Welcome kit · size ${r.details.size}` : "Insurance enrolment";

export default function AdminRewardsNews() {
    const toast = useToast();
    const [tab, setTab] = useState("offers");
    const [requests, setRequests] = useState(null);
    const [reviews, setReviews] = useState(null);
    const [status, setStatus] = useState("REQUESTED");
    const [kind, setKind] = useState("all");
    const [showLive, setShowLive] = useState(false);

    // Loaded up front so the tabs can show how many are waiting
    const load = async () => {
        const [r, s] = await Promise.allSettled([api.getBenefitRequests(), api.getAdminSiteContent()]);
        setRequests(r.status === "fulfilled" ? r.value.data.requests : []);
        setReviews(s.status === "fulfilled" ? s.value.data.reviews : []);
        const failed = [r, s].find((x) => x.status === "rejected");
        if (failed) handleApiError(failed.reason, "Failed to load");
    };

    useEffect(() => { load(); }, []);

    const run = async (action, message) => {
        try {
            await action();
            toast.showSuccess(message);
            await load();
        } catch (err) {
            handleApiError(err, "Action failed");
        }
    };

    const waiting = {
        requests: (requests || []).filter((r) => r.status === "REQUESTED").length,
        reviews: (reviews || []).filter((r) => !r.isApproved).length
    };
    const shown = (requests || []).filter((r) => r.status === status && (kind === "all" || (kind === "offer" ? isClaim(r) : r.type === kind)));

    return (
        <div className="space-y-4">
            <h1 className="text-xl font-black text-slate-900">Rewards &amp; Website News</h1>

            <div className="flex flex-wrap gap-4">
                {GROUPS.map(([group, tabs]) => (
                    <div key={group}>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1">{group}</p>
                        <div className="flex gap-1 p-1 rounded-xl bg-slate-200/60">
                            {tabs.map(([id, label]) => (
                                <button key={id} type="button" onClick={() => setTab(id)}
                                    className={`px-4 py-2 rounded-lg text-sm font-bold cursor-pointer flex items-center gap-2 ${tab === id ? "bg-white text-blue-600 shadow-xs" : "text-slate-600"}`}>
                                    {label}
                                    {waiting[id] > 0 && <span className="min-w-5 h-5 px-1 rounded-full bg-amber-500 text-white text-[11px] flex items-center justify-center">{waiting[id]}</span>}
                                </button>
                            ))}
                        </div>
                    </div>
                ))}
            </div>

            {tab === "offers" && <OffersManager />}
            {tab === "posts" && <NewsManager />}

            {tab === "requests" && (!requests ? <LoadingSpinner /> : (
                <div className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                        {STEPS.map(([n, title, text]) => (
                            <div key={n} className="flex gap-3 rounded-2xl bg-blue-50/60 border border-blue-100 p-3">
                                <span className="w-6 h-6 shrink-0 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">{n}</span>
                                <div>
                                    <p className="text-sm font-bold text-slate-900">{title}</p>
                                    <p className="text-xs text-slate-500">{text}</p>
                                </div>
                            </div>
                        ))}
                    </div>

                    <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
                        {Object.entries(STATUS).map(([id, [label]]) => (
                            <button key={id} type="button" onClick={() => setStatus(id)} aria-pressed={status === id}
                                className={`text-left rounded-2xl border p-4 cursor-pointer ${status === id ? "border-blue-500 bg-white ring-2 ring-blue-100" : "border-slate-200 bg-white"}`}>
                                <span className="block text-2xl font-black text-slate-900">{requests.filter((r) => r.status === id).length}</span>
                                <span className="block text-xs font-bold text-slate-500">{label}</span>
                            </button>
                        ))}
                    </div>

                    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                        <div className="flex flex-wrap gap-2 p-3 border-b border-slate-100">
                            {KINDS.map(([id, label]) => (
                                <button key={id} type="button" onClick={() => setKind(id)} className={kind === id ? primary : small}>{label}</button>
                            ))}
                        </div>
                        {shown.length === 0 && (
                            <div className="py-12 text-center">
                                <p className="text-sm font-bold text-slate-700">{EMPTY_TEXT[status]}</p>
                                <p className="text-xs text-slate-500 mt-1">
                                    {status === "REQUESTED" ? "New requests from experts appear here with a number on the tab." : "Pick another status above."}
                                </p>
                            </div>
                        )}
                        {shown.map((item) => {
                            const update = (next, message) => run(() => api.updateBenefitRequest(item._id, { status: next }), message);
                            return (
                                <div key={item._id} className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100 last:border-0">
                                    <span className="w-9 h-9 shrink-0 rounded-full bg-slate-100 text-slate-600 text-sm font-bold flex items-center justify-center">
                                        {item.vendor?.name?.[0]?.toUpperCase() || "?"}
                                    </span>
                                    <div className="min-w-[180px] flex-1">
                                        <p className="text-sm font-bold text-slate-900">{item.vendor?.name || "Deleted expert"}</p>
                                        <p className="text-xs text-slate-500">{[item.vendor?.expertId, item.vendor?.phone].filter(Boolean).join(" · ")}</p>
                                    </div>
                                    <div className="min-w-[220px] flex-[2] text-sm text-slate-700">
                                        <p className="font-bold">{what(item)}</p>
                                        <p className="text-xs text-slate-500">
                                            {item.type === "INSURANCE" && `Nominee: ${item.details.nomineeName} (${item.details.nomineeRelation}) · ${item.details.nomineePhone} · `}
                                            {new Date(item.updatedAt).toLocaleDateString("en-IN")}
                                        </p>
                                    </div>
                                    <span className={`${badge} ${STATUS[item.status][1]}`}>{STATUS[item.status][0]}</span>
                                    <div className="flex gap-2">
                                        {item.status === "REQUESTED" && <button type="button" className={primary} onClick={() => update("APPROVED", "Approved")}>Approve</button>}
                                        {item.status === "APPROVED" && (
                                            <button type="button" className={primary} onClick={() => update("COMPLETED", "Marked done")}>
                                                {isClaim(item) ? "Mark paid" : item.type === "KIT" ? "Mark sent" : "Mark enrolled"}
                                            </button>
                                        )}
                                        {(item.status === "REQUESTED" || item.status === "APPROVED") && (
                                            <button type="button" className={small}
                                                onClick={() => window.confirm("Reject this request?") && update("REJECTED", "Rejected")}>Reject</button>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            ))}

            {tab === "reviews" && (!reviews ? <LoadingSpinner /> : (() => {
                const live = reviews.filter((r) => r.isApproved).length;
                const average = reviews.length ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1) : "-";
                const list = reviews.filter((r) => Boolean(r.isApproved) === showLive);
                return (
                    <div className="space-y-4">
                        <div className={`rounded-2xl border p-3 text-sm ${live ? "bg-emerald-50 border-emerald-200 text-emerald-900" : "bg-amber-50 border-amber-200 text-amber-900"}`}>
                            {live
                                ? <>The home page shows your approved reviews, newest first. Only the latest <b>3</b> are visible there.</>
                                : <>No review is approved yet, so the home page shows <b>3 sample testimonials</b>. They are replaced as soon as you approve one.</>}
                        </div>

                        <div className="grid gap-3 grid-cols-3">
                            {[[false, reviews.length - live, "Waiting for you"], [true, live, "On website"]].map(([value, count, label]) => (
                                <button key={label} type="button" onClick={() => setShowLive(value)} aria-pressed={showLive === value}
                                    className={`text-left rounded-2xl border p-4 bg-white cursor-pointer ${showLive === value ? "border-blue-500 ring-2 ring-blue-100" : "border-slate-200"}`}>
                                    <span className="block text-2xl font-black text-slate-900">{count}</span>
                                    <span className="block text-xs font-bold text-slate-500">{label}</span>
                                </button>
                            ))}
                            <div className="rounded-2xl border border-slate-200 bg-white p-4">
                                <span className="block text-2xl font-black text-slate-900">{average} <span className="text-amber-400">★</span></span>
                                <span className="block text-xs font-bold text-slate-500">Average of {reviews.length} review{reviews.length === 1 ? "" : "s"}</span>
                            </div>
                        </div>

                        {list.length === 0 ? (
                            <div className="rounded-2xl border border-slate-200 bg-white py-12 px-4 text-center">
                                <p className="text-sm font-bold text-slate-700">{showLive ? "No review is on the website yet." : "No review is waiting for you."}</p>
                                <p className="text-xs text-slate-500 mt-1">
                                    Visitors use <b>Write a review</b> on the home page, under Reviews &amp; Testimonials.
                                </p>
                                <a href="/landing#reviews" target="_blank" rel="noopener noreferrer" className={`${small} inline-block mt-3`}>Open the home page</a>
                            </div>
                        ) : (
                            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                                {list.map((item) => (
                                    <div key={item._id} className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col gap-2">
                                        <span className="text-amber-400">{"★".repeat(item.rating)}<span className="text-slate-200">{"★".repeat(5 - item.rating)}</span></span>
                                        <p className="text-sm text-slate-700 break-words flex-1">"{item.text}"</p>
                                        <p className="text-xs text-slate-500">
                                            <b className="text-slate-900">{item.name}</b> · {item.role === "EXPERT" ? "Expert" : "User"}{item.place ? ` · ${item.place}` : ""}
                                            {item.createdAt && ` · ${new Date(item.createdAt).toLocaleDateString("en-IN")}`}
                                        </p>
                                        <div className="flex gap-2 pt-1">
                                            <button type="button" className={item.isApproved ? small : primary}
                                                onClick={() => run(() => api.setSiteReviewApproval(item._id, !item.isApproved), item.isApproved ? "Removed from website" : "Now on the website")}>
                                                {item.isApproved ? "Hide" : "Show on website"}
                                            </button>
                                            <button type="button" className={small}
                                                onClick={() => window.confirm("Delete this review permanently?") && run(() => api.deleteSiteReview(item._id), "Deleted")}>
                                                Delete
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                );
            })())}
        </div>
    );
}
