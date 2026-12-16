import { useCallback, useEffect, useState } from "react";
import * as api from "../../../services/extrasApi";
import { useToast } from "../../../hooks/useToast";
import { handleApiError } from "../../../utils/toastHelper";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import { useAdminAuth } from "../../../contexts/AdminAuthContext";

const TABS = [
    ["offers", "Coupons & Rewards"],
    ["requests", "Kit & Insurance Requests"],
    ["posts", "Latest News"],
    ["reviews", "Website Reviews"],
    ["bank", "Company Bank Account"]
];
const EMPTY_OFFER = { type: "WELCOME_COUPON", title: "", description: "", code: "", amount: 0, milestoneSurveys: 0, validFrom: "", validTill: "", isActive: true };
const EMPTY_POST = { category: "PRESS", title: "", body: "", imageUrl: "", linkUrl: "", isActive: true };
const BANK_FIELDS = [
    ["accountHolderName", "Account holder name", true],
    ["bankName", "Bank name", true],
    ["accountNumber", "Account number", true],
    ["ifscCode", "IFSC code", true],
    ["upiId", "UPI ID (optional)", false]
];
const inputClass = "w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500";
const buttonClass = "px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer";
const primaryClass = "px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold cursor-pointer";
const cardClass = "bg-white rounded-2xl border border-slate-200 p-4";

const toDateInput = (value) => (value ? String(value).slice(0, 10) : "");
const showDate = (value) => new Date(value).toLocaleDateString("en-IN");

function Field({ label, children }) {
    return (
        <label className="block text-xs font-bold text-slate-600 space-y-1">
            <span>{label}</span>
            {children}
        </label>
    );
}

export default function AdminRewardsNews() {
    const toast = useToast();
    const { admin } = useAdminAuth();
    const isSuper = admin?.role === "SUPER_ADMIN" || admin?.role === "ADMIN";
    const [tab, setTab] = useState("offers");
    const [items, setItems] = useState(null);
    const [offer, setOffer] = useState(EMPTY_OFFER);
    const [post, setPost] = useState(EMPTY_POST);
    const [bank, setBank] = useState({});

    const load = useCallback(async () => {
        setItems(null);
        try {
            if (tab === "bank") {
                setBank((await api.getCompanyBankAccount()).data.account || {});
                setItems([]);
            } else if (tab === "offers") setItems((await api.getBenefitOffers()).data.offers);
            else if (tab === "requests") setItems((await api.getBenefitRequests()).data.requests);
            else setItems((await api.getAdminSiteContent()).data[tab]);
        } catch (err) {
            setItems([]);
            handleApiError(err, "Failed to load");
        }
    }, [tab]);

    useEffect(() => { load(); }, [load]);

    const run = async (action, message) => {
        try {
            await action();
            toast.showSuccess(message);
            await load();
        } catch (err) {
            handleApiError(err, "Action failed");
        }
    };

    const remove = (action) => {
        if (window.confirm("Delete this permanently?")) run(action, "Deleted");
    };

    const saveOffer = (e) => {
        e.preventDefault();
        run(async () => {
            await api.saveBenefitOffer({
                ...offer,
                validFrom: offer.validFrom || new Date().toISOString().slice(0, 10),
                // Valid through the whole of the end date
                validTill: `${toDateInput(offer.validTill)}T23:59:59`
            });
            setOffer(EMPTY_OFFER);
        }, "Offer saved");
    };

    const savePost = (e) => {
        e.preventDefault();
        run(async () => {
            await api.saveLandingPost(post);
            setPost(EMPTY_POST);
        }, "Post saved");
    };

    const set = (setter) => (key) => (e) => setter((prev) => ({ ...prev, [key]: e.target.value }));
    const setO = set(setOffer);
    const setP = set(setPost);

    return (
        <div className="space-y-4">
            <h1 className="text-xl font-black text-slate-900">Rewards &amp; Website News</h1>
            <div className="flex flex-wrap gap-2">
                {TABS.filter(([id]) => isSuper || id !== "bank").map(([key, label]) => (
                    <button key={key} type="button" onClick={() => { setItems(null); setTab(key); }} className={tab === key ? primaryClass : buttonClass}>
                        {label}
                    </button>
                ))}
            </div>

            {tab === "offers" && (
                <form onSubmit={saveOffer} className={`${cardClass} grid gap-3 sm:grid-cols-2`}>
                    <Field label="Type">
                        <select className={inputClass} value={offer.type} onChange={setO("type")}>
                            <option value="WELCOME_COUPON">Expert welcome coupon</option>
                            <option value="REFERRAL">Referral reward</option>
                            <option value="MILESTONE">Survey milestone reward</option>
                        </select>
                    </Field>
                    <Field label="Title"><input required className={inputClass} value={offer.title} onChange={setO("title")} /></Field>
                    <Field label="Amount (₹)"><input type="number" min="0" className={inputClass} value={offer.amount} onChange={setO("amount")} /></Field>
                    <Field label="Coupon code (optional)"><input className={inputClass} value={offer.code} onChange={setO("code")} /></Field>
                    <Field label="Surveys needed (milestone only)"><input type="number" min="0" className={inputClass} value={offer.milestoneSurveys} onChange={setO("milestoneSurveys")} /></Field>
                    <Field label="Description"><input className={inputClass} value={offer.description} onChange={setO("description")} /></Field>
                    <Field label="Valid from"><input type="date" className={inputClass} value={toDateInput(offer.validFrom)} onChange={setO("validFrom")} /></Field>
                    <Field label="Valid till"><input required type="date" className={inputClass} value={toDateInput(offer.validTill)} onChange={setO("validTill")} /></Field>
                    <div className="flex gap-2 sm:col-span-2">
                        <button type="submit" className={primaryClass}>{offer._id ? "Update offer" : "Publish offer"}</button>
                        {offer._id && <button type="button" className={buttonClass} onClick={() => setOffer(EMPTY_OFFER)}>Cancel</button>}
                    </div>
                </form>
            )}

            {tab === "posts" && (
                <form onSubmit={savePost} className={`${cardClass} grid gap-3 sm:grid-cols-2`}>
                    <Field label="Category">
                        <select className={inputClass} value={post.category} onChange={setP("category")}>
                            <option value="PRESS">PR article</option>
                            <option value="PHOTO">Latest photograph</option>
                            <option value="WELCOME">Expert welcome message</option>
                        </select>
                    </Field>
                    <Field label="Title"><input required className={inputClass} value={post.title} onChange={setP("title")} /></Field>
                    <Field label="Image link (https://…)"><input type="url" className={inputClass} value={post.imageUrl} onChange={setP("imageUrl")} /></Field>
                    <Field label="Article link (https://…)"><input type="url" className={inputClass} value={post.linkUrl} onChange={setP("linkUrl")} /></Field>
                    <div className="sm:col-span-2">
                        <Field label="Text"><textarea rows={3} className={inputClass} value={post.body} onChange={setP("body")} /></Field>
                    </div>
                    <div className="flex gap-2 sm:col-span-2">
                        <button type="submit" className={primaryClass}>{post._id ? "Update post" : "Publish post"}</button>
                        {post._id && <button type="button" className={buttonClass} onClick={() => setPost(EMPTY_POST)}>Cancel</button>}
                    </div>
                </form>
            )}

            {tab === "bank" && items && (
                <form
                    onSubmit={(e) => { e.preventDefault(); run(() => api.saveCompanyBankAccount(bank), "Bank details saved"); }}
                    className={`${cardClass} grid gap-3 sm:grid-cols-2`}
                >
                    {BANK_FIELDS.map(([key, label, required]) => (
                        <Field key={key} label={label}>
                            <input required={required} className={inputClass} value={bank[key] || ""} onChange={set(setBank)(key)} />
                        </Field>
                    ))}
                    <div className="sm:col-span-2">
                        <button type="submit" className={primaryClass}>Save bank details</button>
                        <p className="mt-2 text-xs text-slate-500">
                            This keeps the details on record. The account that receives Razorpay settlements is changed in the Razorpay dashboard.
                        </p>
                    </div>
                </form>
            )}

            {tab === "bank" ? null : !items ? <LoadingSpinner /> : items.length === 0 ? (
                <p className="text-sm text-slate-500">Nothing here yet.</p>
            ) : (
                <div className="space-y-2">
                    {items.map((item) => (
                        <div key={item._id} className={`${cardClass} flex flex-wrap items-start justify-between gap-3`}>
                            <div className="min-w-0 text-sm text-slate-700">
                                {tab === "offers" && (
                                    <>
                                        <p className="font-bold">{item.title} · ₹{item.amount}</p>
                                        <p className="text-xs text-slate-500">{item.type.replace(/_/g, " ")} · {showDate(item.validFrom)} to {showDate(item.validTill)}{new Date(item.validTill) < new Date() && " · Expired"}</p>
                                    </>
                                )}
                                {tab === "requests" && (
                                    <>
                                        <p className="font-bold">{item.type === "KIT" ? `Welcome kit · size ${item.details.size}` : "Insurance"} · {item.status}</p>
                                        <p className="text-xs text-slate-500">{item.vendor?.name} · {item.vendor?.expertId} · {item.vendor?.phone}</p>
                                        {item.type === "INSURANCE" && (
                                            <p className="text-xs text-slate-500">Nominee: {item.details.nomineeName} ({item.details.nomineeRelation}) · {item.details.nomineePhone}</p>
                                        )}
                                    </>
                                )}
                                {tab === "posts" && (
                                    <>
                                        <p className="font-bold">{item.title}</p>
                                        <p className="text-xs text-slate-500">{item.category} · {showDate(item.createdAt)}</p>
                                    </>
                                )}
                                {tab === "reviews" && (
                                    <>
                                        <p className="font-bold">{item.name} · {"★".repeat(item.rating)} · {item.role}</p>
                                        <p className="text-xs text-slate-600">{item.text}</p>
                                    </>
                                )}
                            </div>
                            <div className="flex gap-2">
                                {tab === "offers" && (
                                    <>
                                        <button type="button" className={buttonClass} onClick={() => setOffer(item)}>Edit</button>
                                        <button type="button" className={buttonClass} onClick={() => remove(() => api.deleteBenefitOffer(item._id))}>Delete</button>
                                    </>
                                )}
                                {tab === "requests" && ["APPROVED", "COMPLETED", "REJECTED"].map((status) => (
                                    <button key={status} type="button" className={buttonClass} disabled={item.status === status}
                                        onClick={() => run(() => api.updateBenefitRequest(item._id, { status }), "Updated")}>
                                        {status === "APPROVED" ? "Approve" : status === "COMPLETED" ? "Mark sent" : "Reject"}
                                    </button>
                                ))}
                                {tab === "posts" && (
                                    <>
                                        <button type="button" className={buttonClass} onClick={() => setPost(item)}>Edit</button>
                                        <button type="button" className={buttonClass} onClick={() => remove(() => api.deleteLandingPost(item._id))}>Delete</button>
                                    </>
                                )}
                                {tab === "reviews" && (
                                    <>
                                        <button type="button" className={buttonClass}
                                            onClick={() => run(() => api.setSiteReviewApproval(item._id, !item.isApproved), "Updated")}>
                                            {item.isApproved ? "Hide" : "Approve"}
                                        </button>
                                        <button type="button" className={buttonClass} onClick={() => remove(() => api.deleteSiteReview(item._id))}>Delete</button>
                                    </>
                                )}
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
