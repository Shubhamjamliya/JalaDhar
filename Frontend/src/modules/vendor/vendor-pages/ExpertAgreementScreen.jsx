import SignaturePad from "../vendor-components/SignaturePad";
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    IoShieldCheckmarkOutline,
    IoDocumentTextOutline,
    IoCheckmarkCircleOutline,
    IoDownloadOutline,
    IoCheckmarkOutline,
    IoCloseOutline,
    IoAlertCircleOutline,
    IoSparklesOutline,
    IoRibbonOutline,
    IoArrowForwardOutline
} from 'react-icons/io5';
import api from '../../../services/api';
import { useToast } from '../../../hooks/useToast';
import LoadingSpinner from '../../shared/components/LoadingSpinner';
import ExpertAgreementDocViewer from '../vendor-components/ExpertAgreementDocViewer';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api';

export default function ExpertAgreementScreen() {
    const toast = useToast();
    const navigate = useNavigate();

    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [isChecked, setIsChecked] = useState(false);
    const [showDocViewer, setShowDocViewer] = useState(false);

    const [agreementText, setAgreementText] = useState('');
    const [agreementVersion, setAgreementVersion] = useState('v1.0');
    const [verificationStatus, setVerificationStatus] = useState('VERIFIED_PENDING_AGREEMENT');
    const [expertId, setExpertId] = useState('');

    // Success State
    const [signature, setSignature] = useState("");
    const [isActivated, setIsActivated] = useState(false);
    const [awaitingActivation, setAwaitingActivation] = useState(false);
    const [issuedExpertId, setIssuedExpertId] = useState('');

    const fetchAgreementStatus = async () => {
        try {
            setLoading(true);
            const response = await api.get('/vendors/agreement/status');

            if (response.data?.success && response.data?.data) {
                const { activeVersion, agreementText, verificationStatus, expertId, requiresAcceptance } = response.data.data;
                setAgreementVersion(activeVersion || 'v1.0');
                setAgreementText(agreementText || '');
                setVerificationStatus(verificationStatus || 'PENDING');
                setExpertId(expertId || '');

                setAwaitingActivation(verificationStatus === 'AWAITING_ACTIVATION');
                if (['ACTIVATED', 'AWAITING_ACTIVATION'].includes(verificationStatus) && !requiresAcceptance) {
                    setIsActivated(true);
                    setIssuedExpertId(expertId || 'EX-2026-ACTIVE');
                }
            }
        } catch (err) {
            console.error('Error fetching Expert Agreement status:', err);
            toast.showError('Failed to load Expert Onboarding Agreement');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchAgreementStatus();
    }, []);

    const handleAcceptAndActivate = async () => {
        if (!isChecked || !signature || submitting) return;

        try {
            setSubmitting(true);

            const response = await api.post('/vendors/agreement/accept', {
                deviceId: navigator.userAgent || 'Web/Browser',
                appVersion: '1.0.0',
                signature
            });

            if (response.data?.success) {
                const assignedId = response.data.data?.expertId || expertId || 'EX-2026-ACTIVE';
                setAwaitingActivation(response.data.data?.verificationStatus === 'AWAITING_ACTIVATION');
                setIsActivated(true);
                setIssuedExpertId(assignedId);
                toast.showSuccess(response.data.message);
            } else {
                toast.showError(response.data?.message || 'Failed to activate account');
            }
        } catch (err) {
            console.error('Error accepting Expert Agreement:', err);
            toast.showError(err.response?.data?.message || 'Failed to accept agreement & activate account');
        } finally {
            setSubmitting(false);
        }
    };

    const handleDownloadPdf = () => {
        setShowDocViewer(true);
    };

    if (loading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
                <LoadingSpinner />
            </div>
        );
    }

    // Success Activation Screen
    if (isActivated) {
        return (
            <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 sm:p-6 animate-fadeIn">
                <div className="bg-white w-full max-w-lg rounded-3xl p-6 sm:p-8 text-center shadow-2xl border border-slate-100 space-y-6 relative overflow-hidden">
                    
                    <div className="w-20 h-20 rounded-full bg-emerald-50 text-emerald-500 mx-auto flex items-center justify-center text-4xl shadow-inner border border-emerald-100">
                        <IoCheckmarkCircleOutline />
                    </div>

                    <div className="space-y-2">
                        <span className="px-3 py-1 bg-emerald-100 text-emerald-800 text-xs font-black uppercase tracking-wider rounded-full">
                            {awaitingActivation ? 'Agreement Signed' : 'Account Activated & Verified'}
                        </span>
                        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                            Welcome to Jaladhaara!
                        </h2>
                        <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                            Your Expert Onboarding Agreement ({agreementVersion}) has been digitally recorded. {awaitingActivation
                                ? 'Your account will be activated after admin permission.'
                                : 'Your profile is now active for receiving customer survey bookings.'}
                        </p>
                    </div>

                    {/* Verified Expert ID Card */}
                    <div className="p-4 bg-gradient-to-r from-blue-600 to-indigo-600 rounded-2xl text-white shadow-lg space-y-1">
                        <div className="flex items-center justify-center gap-1.5 text-xs font-extrabold uppercase tracking-widest text-blue-100">
                            <IoRibbonOutline className="text-base text-amber-300" />
                            Official Verified Expert ID
                        </div>
                        <div className="text-2xl font-black font-mono tracking-wider text-amber-300">
                            {issuedExpertId}
                        </div>
                    </div>

                    <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                        <button
                            onClick={handleDownloadPdf}
                            className="w-full sm:w-auto px-5 py-3 rounded-2xl border border-slate-200 text-slate-700 font-bold text-xs hover:bg-slate-50 flex items-center justify-center gap-2 cursor-pointer"
                        >
                            <IoDownloadOutline className="text-base text-blue-600" />
                            <span>Download Agreement PDF</span>
                        </button>

                        <button
                            onClick={() => navigate('/vendor/dashboard')}
                            className="w-full sm:w-auto px-6 py-3 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs shadow-md flex items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all"
                        >
                            <span>Go to Dashboard</span>
                            <IoArrowForwardOutline />
                        </button>
                    </div>

                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-100 py-6 px-4 sm:px-6 flex items-center justify-center">
            <div className="w-full max-w-3xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
                
                {/* Banner Header */}
                <div className="bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-800 p-5 sm:p-6 text-white shrink-0">
                    <div className="flex items-center justify-between gap-3 mb-2">
                        <div className="flex items-center gap-2">
                            <span className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center text-white text-lg">
                                💧
                            </span>
                            <span className="text-xs font-black uppercase tracking-widest text-blue-100 bg-white/15 px-2.5 py-1 rounded-full border border-white/20">
                                Mandatory Expert Onboarding
                            </span>
                        </div>

                        <span className="text-xs font-black uppercase tracking-wider bg-emerald-500 text-white px-3 py-1 rounded-full shadow-xs">
                            {agreementVersion}
                        </span>
                    </div>

                    <h1 className="text-xl sm:text-2xl font-black tracking-tight text-white">
                        Jaladhaara Expert Onboarding Agreement
                    </h1>
                    <p className="text-xs text-blue-100/90 mt-1 max-w-2xl font-medium">
                        Congratulations! Your documents have been verified by Jaladhaara Admin. Please review and digitally accept the agreement below to issue your Verified Expert ID.
                    </p>
                </div>

                {/* Status Callout Banner */}
                <div className="p-4 bg-emerald-50 border-b border-emerald-100 flex items-start gap-3 shrink-0">
                    <IoCheckmarkCircleOutline className="text-xl text-emerald-600 shrink-0 mt-0.5" />
                    <div className="text-xs text-emerald-950">
                        <strong className="font-extrabold block">Admin Document Verification Complete:</strong>
                        Your Aadhaar, PAN, Bank Details, and Qualifications have been approved. Accept this click-wrap agreement to generate your <strong>Verified Expert ID</strong> and activate booking acceptance.
                    </div>
                </div>

                {/* Agreement Body Container */}
                <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-4 text-xs sm:text-sm text-slate-700 leading-relaxed custom-scrollbar">
                    
                    {/* PDF Download Button */}
                    <div className="flex justify-end">
                        <button
                            type="button"
                            onClick={handleDownloadPdf}
                            className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-blue-700 font-extrabold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                        >
                            <IoDownloadOutline className="text-base" />
                            <span>Download PDF Copy</span>
                        </button>
                    </div>

                    {/* Formatted Agreement Text */}
                    {agreementText ? (
                        <div
                            className="prose prose-xs max-w-none text-slate-700 space-y-3 [&_p]:mb-2 [&_h3]:font-black [&_h3]:text-slate-900 [&_h3]:mt-4 [&_h3]:mb-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-1"
                            dangerouslySetInnerHTML={{ __html: agreementText }}
                        />
                    ) : (
                        <p>Agreement text could not be loaded. Please reopen this screen.</p>
                    )}
                </div>

                {/* Footer Consent Controls */}
                <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 shrink-0 space-y-3">
                    <label className="flex items-start gap-3 cursor-pointer select-none">
                        <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => setIsChecked(e.target.checked)}
                            className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                        />
                        <span className="text-xs text-slate-800 font-semibold leading-snug">
                            I have read, understood, and agree to the <strong>Expert Onboarding Agreement ({agreementVersion})</strong>, Terms & Conditions, Privacy Policy, and Platform Policies.
                        </span>
                    </label>
                    <SignaturePad onChange={setSignature} />

                    <div className="flex flex-col sm:flex-row items-center gap-3">
                        <button
                            type="button"
                            onClick={() => navigate('/vendor/dashboard')}
                            className="w-full sm:w-auto px-5 py-3 rounded-2xl border border-slate-200 font-bold text-xs text-slate-600 hover:bg-slate-100"
                        >
                            Decline & Exit
                        </button>

                        <button
                            type="button"
                            onClick={handleAcceptAndActivate}
                            disabled={!isChecked || !signature || submitting || !agreementText}
                            className={`w-full flex-1 py-3.5 px-6 rounded-2xl font-black text-sm transition-all flex items-center justify-center gap-2 shadow-md ${
                                isChecked && signature && !submitting
                                    ? 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white shadow-blue-500/25 active:scale-98 cursor-pointer'
                                    : 'bg-slate-200 text-slate-400 border border-slate-300 cursor-not-allowed'
                            }`}
                        >
                            {submitting ? (
                                <>
                                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                                    <span>Recording Digital Consent & Issuing ID...</span>
                                </>
                            ) : (
                                <>
                                    <IoShieldCheckmarkOutline className="text-lg" />
                                    <span>Accept & Continue</span>
                                </>
                            )}
                        </button>
                    </div>
                </div>

            </div>

            {/* In-App Responsive Document & PDF Viewer Modal */}
            <ExpertAgreementDocViewer
                isOpen={showDocViewer}
                onClose={() => setShowDocViewer(false)}
                expertId={issuedExpertId || expertId}
            />
        </div>
    );
}
