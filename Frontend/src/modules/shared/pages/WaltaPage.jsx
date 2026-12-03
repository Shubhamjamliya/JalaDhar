import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { IoArrowBackOutline, IoDocumentTextOutline, IoDownloadOutline, IoOpenOutline } from "react-icons/io5";
import { getPublicSettings } from "../../../services/settingsApi";
import { WALTA_TITLE, WALTA_DEFAULT, extractWaltaPdf, formatPdfFileSize } from "../../../utils/waltaDefault";

export default function WaltaPage() {
    const navigate = useNavigate();
    const [html, setHtml] = useState(null);
    const [waltaPdf, setWaltaPdf] = useState(null);

    useEffect(() => {
        window.scrollTo(0, 0);
        getPublicSettings("policy")
            .then((res) => {
                const settings = res.data?.settings || [];
                const value = settings.find((s) => s.key === "walta_policy")?.value;
                setHtml(value?.trim() ? value : WALTA_DEFAULT);
                setWaltaPdf(extractWaltaPdf(settings));
            })
            .catch(() => setHtml(WALTA_DEFAULT));
    }, []);

    return (
        <div className="max-w-3xl mx-auto px-4 py-5 space-y-4">
            <button
                type="button"
                onClick={() => navigate(-1)}
                className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 cursor-pointer"
            >
                <IoArrowBackOutline /> Back
            </button>
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-4">
                <h1 className="text-lg font-extrabold text-slate-900">{WALTA_TITLE}</h1>
                {html === null ? (
                    <p className="text-sm text-slate-500">Loading...</p>
                ) : (
                    <div
                        className="text-sm leading-relaxed text-slate-700 space-y-3 break-words [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                        dangerouslySetInnerHTML={{ __html: html }}
                    />
                )}

                {waltaPdf && (
                    <div className="pt-4 border-t border-slate-100 space-y-3">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-teal-50/70 border border-teal-200 p-3.5">
                            <div className="flex items-center gap-3 min-w-0">
                                <div className="h-10 w-10 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                                    <IoDocumentTextOutline className="text-xl" />
                                </div>
                                <div className="min-w-0">
                                    <p className="text-xs font-extrabold text-slate-900">Official WALTA Act Document (PDF)</p>
                                    <p className="text-[11px] text-slate-600 truncate">
                                        {[waltaPdf.fileName, formatPdfFileSize(waltaPdf.fileSize)].filter(Boolean).join(" • ")}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                                <a
                                    href={waltaPdf.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-teal-200 text-teal-700 text-xs font-bold hover:bg-teal-50 transition-colors"
                                >
                                    <IoOpenOutline className="text-sm" /> Open PDF
                                </a>
                                <a
                                    href={waltaPdf.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    download={waltaPdf.fileName}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-600 text-white text-xs font-bold hover:bg-teal-700 transition-colors"
                                >
                                    <IoDownloadOutline className="text-sm" /> Download
                                </a>
                            </div>
                        </div>
                        <iframe
                            src={waltaPdf.url}
                            title="WALTA Act Official PDF"
                            className="w-full h-[520px] rounded-xl border border-slate-200 bg-slate-50"
                        />
                    </div>
                )}
            </div>
        </div>
    );
}
