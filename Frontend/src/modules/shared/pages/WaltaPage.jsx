import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { IoArrowBackOutline } from "react-icons/io5";
import { getPublicSettings } from "../../../services/settingsApi";
import { WALTA_TITLE, WALTA_DEFAULT } from "../../../utils/waltaDefault";

export default function WaltaPage() {
    const navigate = useNavigate();
    const [html, setHtml] = useState(null);

    useEffect(() => {
        window.scrollTo(0, 0);
        getPublicSettings("policy")
            .then((res) => {
                const value = res.data?.settings?.find((s) => s.key === "walta_policy")?.value;
                setHtml(value?.trim() ? value : WALTA_DEFAULT);
            })
            .catch(() => setHtml(WALTA_DEFAULT));
    }, []);

    return (
        <div className="max-w-3xl mx-auto px-4 py-5">
            <button
                type="button"
                onClick={() => navigate(-1)}
                className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 mb-3 cursor-pointer"
            >
                <IoArrowBackOutline /> Back
            </button>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs">
                <h1 className="text-lg font-extrabold text-slate-900 mb-3">{WALTA_TITLE}</h1>
                {html === null ? (
                    <p className="text-sm text-slate-500">Loading...</p>
                ) : (
                    <div
                        className="text-sm leading-relaxed text-slate-700 space-y-3 break-words [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                        dangerouslySetInnerHTML={{ __html: html }}
                    />
                )}
            </div>
        </div>
    );
}
