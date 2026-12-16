import { useState, useEffect } from 'react';
import {
    IoCloseOutline,
    IoPrintOutline,
    IoRibbonOutline,
    IoCheckmarkCircleOutline,
    IoShieldCheckmarkOutline,
    IoGlobeOutline,
    IoDocumentTextOutline
} from 'react-icons/io5';
import api from '../../../services/api';
import { useToast } from '../../../hooks/useToast';
import LoadingSpinner from '../../shared/components/LoadingSpinner';

export default function ExpertAgreementDocViewer({
    isOpen,
    onClose,
    expertId
}) {
    const toast = useToast();
    const [loading, setLoading] = useState(true);
    const [vendorData, setVendorData] = useState(null);
    const [agreementVersion, setAgreementVersion] = useState('v1.0');
    const [accepted, setAccepted] = useState(null);
    const [agreementText, setAgreementText] = useState('');

    useEffect(() => {
        if (!isOpen) return;

        const fetchDetails = async () => {
            try {
                setLoading(true);
                const response = await api.get('/vendors/agreement/status');
                if (response.data?.success && response.data?.data) {
                    const { acceptedAgreement, activeVersion, agreementText } = response.data.data;
                    setAccepted(acceptedAgreement);
                    setAgreementVersion(acceptedAgreement?.version || activeVersion);
                    setAgreementText(acceptedAgreement?.text || agreementText || '');
                }

                // Fetch Vendor Profile
                const profileRes = await api.get('/vendors/profile');
                if (profileRes.data?.success && profileRes.data?.data) {
                    setVendorData(profileRes.data.data.vendor || profileRes.data.data);
                }
            } catch (err) {
                console.error('Error loading agreement details:', err);
                toast.showError('Failed to load agreement document details');
            } finally {
                setLoading(false);
            }
        };

        fetchDetails();
    }, [isOpen]);

    if (!isOpen) return null;

    const handlePrint = () => {
        window.print();
    };

    return (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-2 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-fadeIn">
            <div className="bg-white w-full max-w-3xl rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[94vh]">
                
                {/* Modal Top Bar */}
                <div className="bg-slate-900 px-4 py-3.5 sm:px-6 text-white flex items-center justify-between shrink-0">
                    <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-blue-500/20 text-blue-400 flex items-center justify-center text-sm font-black">
                            💧
                        </span>
                        <div>
                            <h3 className="text-sm sm:text-base font-black tracking-tight leading-none text-white">
                                Expert Agreement Certificate
                            </h3>
                            <span className="text-[10px] text-slate-400 font-mono">
                                Official Digital Consent Document
                            </span>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={handlePrint}
                            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer shadow-xs active:scale-95"
                        >
                            <IoPrintOutline className="text-sm" />
                            <span className="hidden sm:inline">Save PDF / Print</span>
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            className="p-1.5 rounded-full hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer"
                        >
                            <IoCloseOutline className="text-xl" />
                        </button>
                    </div>
                </div>

                {/* Printable Container Body */}
                <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 custom-scrollbar text-slate-800">
                    
                    {loading ? (
                        <div className="p-12 flex justify-center"><LoadingSpinner /></div>
                    ) : (
                        <div className="printable-certificate space-y-5">
                            
                            {/* Certificate Header */}
                            <div className="text-center pb-4 border-b border-slate-200">
                                <div className="text-lg sm:text-2xl font-black text-blue-700 uppercase tracking-tight">
                                    💧 Jaladhaara Groundwater Survey
                                </div>
                                <div className="text-xs sm:text-sm font-bold text-slate-500 mt-0.5">
                                    Official Expert Onboarding Agreement &amp; Digital Consent Certificate
                                </div>
                                <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 border border-blue-200 text-blue-700 font-mono font-black text-xs">
                                    <IoRibbonOutline className="text-amber-500 text-sm" />
                                    <span>VERIFIED EXPERT ID: {vendorData?.expertId || expertId || 'EX-2026-ACTIVE'}</span>
                                </div>
                            </div>

                            {/* Expert Metadata Grid (Mobile Responsive: 1 col on mobile, 2 col on sm) */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs">
                                <div>
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">Expert Name</span>
                                    <span className="font-extrabold text-slate-900">{vendorData?.name || 'Registered Hydrogeologist'}</span>
                                </div>

                                <div>
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">Registered Mobile</span>
                                    <span className="font-extrabold text-slate-900">{vendorData?.phone || 'N/A'}</span>
                                </div>

                                <div>
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">Email Address</span>
                                    <span className="font-semibold text-slate-700">{vendorData?.email || 'N/A'}</span>
                                </div>

                                <div>
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">Agreement Version</span>
                                    <span className="font-mono font-black text-blue-600">{agreementVersion}</span>
                                </div>

                                <div>
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">Date &amp; Time of Acceptance</span>
                                    <span className="font-medium text-slate-700">
                                        {accepted ? new Date(accepted.acceptedAt).toLocaleString('en-IN') : 'Not yet accepted'}
                                    </span>
                                </div>

                                <div>
                                    <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">Digital Verification Seal</span>
                                    <span className="font-semibold text-emerald-600 flex items-center gap-1">
                                        <IoCheckmarkCircleOutline className="text-sm" /> Digitally Signed &amp; Recorded
                                    </span>
                                </div>
                            </div>

                            {/* Agreement text as accepted */}
                            <div
                                className="text-xs leading-relaxed [&_p]:mb-2 [&_h3]:font-black [&_h3]:text-slate-900 [&_h3]:mt-4 [&_h3]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-1"
                                dangerouslySetInnerHTML={{ __html: agreementText }}
                            />

                            {/* Digital Consent Declaration Card */}
                            <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 text-xs text-emerald-950 space-y-1">
                                <strong className="font-extrabold uppercase tracking-wider text-emerald-800 text-[11px] block">
                                    Digital Consent Declaration
                                </strong>
                                <p className="leading-relaxed font-medium">
                                    I declare that all information and documents submitted by me are true and correct. I voluntarily accept this Agreement and agree to be bound by its terms. (Digitally Accepted via Click-wrap Consent)
                                </p>
                            </div>

                            {/* Document Footer */}
                            <div className="pt-4 border-t border-slate-200 text-center text-[10px] text-slate-400 font-medium">
                                Jaladhaara Groundwater Survey Pvt. Ltd. • Legal &amp; Compliance Division • Hyderabad, Telangana, India
                            </div>

                        </div>
                    )}
                </div>

            </div>
        </div>
    );
}
