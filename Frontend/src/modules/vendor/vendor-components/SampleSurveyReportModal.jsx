import { useEffect } from "react";
import { createPortal } from "react-dom";
import { PDFDownloadLink } from "@react-pdf/renderer";
import {
    IoClose,
    IoDownloadOutline,
    IoCheckmarkCircleOutline,
    IoDocumentTextOutline,
    IoLocationOutline,
    IoWaterOutline,
    IoConstructOutline,
    IoShieldCheckmarkOutline
} from "react-icons/io5";
import SurveyReportPDF from "../../user/components/SurveyReportPDF";
import { SAMPLE_REPORT_BOOKING } from "../../../utils/sampleSurveyReport";

export default function SampleSurveyReportModal({ isOpen, onClose }) {
    useEffect(() => {
        if (!isOpen) return;
        const prevOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        const handleKey = (e) => {
            if (e.key === "Escape") onClose?.();
        };
        window.addEventListener("keydown", handleKey);
        return () => {
            document.body.style.overflow = prevOverflow || "unset";
            window.removeEventListener("keydown", handleKey);
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    const { report, vendor, user } = SAMPLE_REPORT_BOOKING;
    const rec = report.surveyRecommendations;
    const geo = report.geologicalInfo;

    return createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-5 bg-slate-900/60 backdrop-blur-sm">
            <div className="bg-white rounded-3xl w-full max-w-3xl max-h-[90vh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
                {/* Modal Header */}
                <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100 bg-slate-50/80 shrink-0">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-blue-100 text-[#0A84FF] border border-blue-200">
                                Reference Sample
                            </span>
                            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 truncate">
                                Jaladhaara Official Survey Report
                            </h2>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Use this template as a quality benchmark when submitting field survey reports.
                        </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <PDFDownloadLink
                            document={<SurveyReportPDF booking={SAMPLE_REPORT_BOOKING} />}
                            fileName="Jaladhaara_Sample_Survey_Report.pdf"
                            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0A84FF] hover:bg-blue-600 text-white text-xs font-extrabold shadow-xs transition-colors"
                        >
                            {({ loading }) => (
                                <>
                                    <IoDownloadOutline className="text-sm" />
                                    <span>{loading ? "Preparing PDF..." : "Download PDF"}</span>
                                </>
                            )}
                        </PDFDownloadLink>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close sample report"
                            className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
                        >
                            <IoClose className="text-xl" />
                        </button>
                    </div>
                </div>

                {/* Scrollable Sample Report Content */}
                <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1 custom-scrollbar bg-[#F8FAFC]">
                    {/* Outcome Banner */}
                    <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 text-center">
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-emerald-700">
                            <IoCheckmarkCircleOutline className="text-base" />
                            <span>Official Survey Outcome</span>
                        </div>
                        <p className="text-base sm:text-lg font-black text-emerald-900 mt-1">
                            Recommended Borewell Location Identified
                        </p>
                    </div>

                    {/* Key Metrics Bar */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {[
                            { label: "Rec. Point", value: `#${rec.recommendedPointNumber}` },
                            { label: "Exp. Yield", value: `${rec.expectedYield} in` },
                            { label: "Bore Depth", value: `${rec.recommendedBoreDepth} ft` },
                            { label: "Casing Length", value: `${rec.recommendedCasingDepth} ft` }
                        ].map((m) => (
                            <div key={m.label} className="rounded-2xl bg-[#0A192F] text-white p-3.5 text-center">
                                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-300">{m.label}</p>
                                <p className="text-lg font-black mt-0.5">{m.value}</p>
                            </div>
                        ))}
                    </div>

                    {/* Client & Geological Sections */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0A192F] flex items-center gap-1.5 border-b border-slate-100 pb-2">
                                <IoLocationOutline className="text-[#0A84FF] text-sm" />
                                <span>1. Client &amp; Site Details</span>
                            </h3>
                            <dl className="text-xs space-y-1.5 text-slate-600">
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Client:</dt><dd className="font-bold text-slate-800 text-right">{user.name}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Location:</dt><dd className="font-bold text-slate-800 text-right">Shankarpally, Rangareddy, TS</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Survey No.:</dt><dd className="font-bold text-slate-800 text-right">{report.surveyNumber}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Extent:</dt><dd className="font-bold text-slate-800 text-right">{report.extent}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">GPS Pin:</dt><dd className="font-bold text-[#0A84FF] text-right">{rec.latitude}, {rec.longitude}</dd></div>
                            </dl>
                        </div>

                        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2">
                            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#0A192F] flex items-center gap-1.5 border-b border-slate-100 pb-2">
                                <IoWaterOutline className="text-[#0A84FF] text-sm" />
                                <span>2. Geological Profile</span>
                            </h3>
                            <dl className="text-xs space-y-1.5 text-slate-600">
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Rock Formation:</dt><dd className="font-bold text-slate-800 text-right">{geo.rockType}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Surface Soil:</dt><dd className="font-bold text-slate-800 text-right">{geo.soilType}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Terrain:</dt><dd className="font-bold text-slate-800 text-right">{geo.terrainType}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Weathered Zone:</dt><dd className="font-bold text-slate-800 text-right">{geo.weatheredZone}</dd></div>
                                <div className="flex justify-between gap-2"><dt className="font-semibold text-slate-500">Fracture Zones:</dt><dd className="font-bold text-blue-700 text-right">{report.expectedFractureDepths}</dd></div>
                            </dl>
                        </div>
                    </div>

                    {/* Drilling Instructions & Expert Remarks */}
                    <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 space-y-2">
                        <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-900 flex items-center gap-1.5">
                            <IoConstructOutline className="text-amber-700 text-sm" />
                            <span>3. Drilling Instructions &amp; Expert Remarks</span>
                        </h3>
                        <ul className="text-xs text-amber-950 space-y-1 list-disc pl-4 font-medium">
                            <li>Stop drilling after <strong>{report.drillingInstructions.stopDrillingDepth} ft</strong> if no fracture zone is encountered.</li>
                            <li>Flush borewell thoroughly before yield testing to ensure accurate flow measurement.</li>
                            <li><strong>Nearby Borewell Note:</strong> {report.existingBorewellDetails}</li>
                            <li><strong>Expert Remarks:</strong> {report.notes}</li>
                        </ul>
                    </div>

                    {/* Expert Verification */}
                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                        <div className="space-y-0.5">
                            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Conducted By</p>
                            <p className="text-sm font-extrabold text-slate-900">{vendor.name}</p>
                            <p className="text-xs text-slate-600">{vendor.qualification} • {vendor.experience} Years Experience</p>
                        </div>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-extrabold">
                            <IoShieldCheckmarkOutline className="text-sm" />
                            Verified By Jaladhaara
                        </span>
                    </div>
                </div>

                {/* Footer */}
                <div className="px-5 py-3.5 border-t border-slate-100 bg-white flex flex-col sm:flex-row items-center justify-between gap-2.5 shrink-0">
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 font-medium">
                        <IoDocumentTextOutline className="text-[#0A84FF] text-sm shrink-0" />
                        <span>Upload photos, GPS coordinates &amp; depth readings on site to generate reports like this.</span>
                    </div>
                    <div className="flex items-center gap-2 w-full sm:w-auto">
                        <PDFDownloadLink
                            document={<SurveyReportPDF booking={SAMPLE_REPORT_BOOKING} />}
                            fileName="Jaladhaara_Sample_Survey_Report.pdf"
                            className="sm:hidden flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0A84FF] text-white text-xs font-extrabold"
                        >
                            {({ loading }) => (
                                <>
                                    <IoDownloadOutline className="text-sm" />
                                    <span>{loading ? "Preparing..." : "Download PDF"}</span>
                                </>
                            )}
                        </PDFDownloadLink>
                        <button
                            type="button"
                            onClick={onClose}
                            className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-black text-white text-xs font-extrabold cursor-pointer"
                        >
                            Close
                        </button>
                    </div>
                </div>
            </div>
        </div>,
        document.body
    );
}
