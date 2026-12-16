import { getCorrectionSectionLabel } from "../../../utils/correctionSections";
import { useState, useEffect, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
    IoCheckmarkCircle,
    IoCloudUploadOutline,
    IoPersonOutline,
    IoSchoolOutline,
    IoConstructOutline,
    IoCardOutline,
    IoLocationOutline,
    IoTrashOutline,
    IoArrowForwardOutline,
    IoArrowBackOutline,
    IoDocumentTextOutline,
    IoCameraOutline
} from "react-icons/io5";
import { IoLockClosedOutline } from "react-icons/io5";
import { useVendorAuth } from "../../../contexts/VendorAuthContext";
import {
    getVendorProfile,
    updateVendorProfile,
    uploadProfilePicture,
    uploadVendorDocument,
    deleteVendorDocument,
    uploadGalleryImages,
    deleteGalleryImage,
    submitVendorApplication
} from "../../../services/vendorApi";
import { getActiveZones, getActiveCities } from "../../../services/zoneApi";
import { useToast } from "../../../hooks/useToast";
import PageContainer from "../../shared/components/PageContainer";
import LoadingSpinner from "../../shared/components/LoadingSpinner";
import CustomDropdown from "../../shared/components/CustomDropdown";
import AuthPolicyLinks from "../../shared/components/AuthPolicyLinks";
import { useDefaultServiceRadius, toRadiusValue, getRadiusOptions, radiusHint } from "../../../hooks/useServiceRadius";
import {
    ALL_WEEKDAYS,
    detectHoursPreset,
    formatTimeToAMPM,
    normalizeWorkingDays,
    normalizeWorkingHours
} from "../../../utils/availabilityUtils";
import ImageCropModal from "../../shared/components/ImageCropModal";
import PlaceAutocompleteInput from "../../../components/PlaceAutocompleteInput";
import { getStatesList, getDistrictsList } from "../../../utils/indianStatesDistricts";

const TABS = [
    { id: "basic", label: "Basic Info", Icon: IoPersonOutline },
    { id: "qualification", label: "Qualification", Icon: IoSchoolOutline },
    { id: "training", label: "Equipment", Icon: IoConstructOutline },
    { id: "address", label: "Service Area", Icon: IoLocationOutline },
    { id: "kyc", label: "KYC & Bank", Icon: IoCardOutline }
];

const GENDER_OPTIONS = [
    { value: "Male", label: "Male" },
    { value: "Female", label: "Female" },
    { value: "Other", label: "Other" }
];

const BLOOD_GROUP_OPTIONS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((g) => ({
    value: g,
    label: g
}));

const emptyQualification = (label) => ({ label, degree: "", institution: "", year: "" });

// Post-Graduation and Degree rows are always offered; further ones are "Other"
const toQualificationRows = (vendor) => {
    const saved = (vendor?.educationalQualifications?.length
        ? vendor.educationalQualifications
        : vendor?.education ? [{ degree: vendor.education, institution: vendor.institution, year: vendor.graduationYear }] : []
    ).map((q) => ({ degree: q.degree || "", institution: q.institution || "", year: q.year ? String(q.year) : "" }));

    const isPostGraduation = (q) => /^(m\.?\s?(sc|tech|e|a|s)\b|post|master|ph\.?\s?d)/i.test(q.degree);
    const postGraduation = saved.find(isPostGraduation);
    const degree = saved.find((q) => q !== postGraduation);
    return [
        { ...emptyQualification("Post-Graduation"), ...postGraduation },
        { ...emptyQualification("Degree"), ...degree },
        ...saved.filter((q) => q !== postGraduation && q !== degree).map((q) => ({ label: "Other Qualification", ...q }))
    ];
};

const DESIGNATION_OPTIONS = [
    "Hydrogeologist",
    "Geophysicist",
    "Earth Scientist",
    "Surveyor"
].map((d) => ({ value: d, label: d }));

const TRAVEL_MODES = ["Bus", "Car", "Bike", "Train"];

function FileUploadRow({
    label,
    hint,
    required = false,
    documents = [],
    allowMultiple = true,
    accept = "image/*,.pdf",
    onUploadFiles,
    onDeleteDoc,
    uploading
}) {
    const fileList = Array.isArray(documents) ? documents.filter((d) => d && d.url) : [];
    const hasFiles = fileList.length > 0;

    return (
        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800">
                        {label} {required && <span className="text-rose-500">*</span>}
                        {hasFiles && (
                            <span className="ml-2 text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                                {fileList.length} uploaded
                            </span>
                        )}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                        {hint || "JPG, PNG or PDF (max 10 MB per file)."}
                    </p>
                </div>
                <label className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold cursor-pointer shadow-2xs shrink-0 transition-colors ${
                    hasFiles && allowMultiple
                        ? "bg-white border-[#0A84FF] text-[#0A84FF] hover:bg-blue-50"
                        : "bg-white border-slate-200 hover:border-[#0A84FF] text-slate-700 hover:text-[#0A84FF]"
                }`}>
                    <IoCloudUploadOutline className="text-base" />
                    <span>{uploading ? "Uploading..." : hasFiles ? (allowMultiple ? "+ Add More" : "Replace") : "Upload"}</span>
                    <input
                        type="file"
                        accept={accept}
                        multiple={allowMultiple}
                        className="hidden"
                        disabled={uploading}
                        onChange={(e) => {
                            const files = e.target.files ? Array.from(e.target.files) : [];
                            if (files.length > 0 && onUploadFiles) onUploadFiles(files);
                            e.target.value = "";
                        }}
                    />
                </label>
            </div>

            {hasFiles && (
                <div className="space-y-1.5 pt-1 border-t border-slate-200/70">
                    {fileList.map((doc, idx) => (
                        <div
                            key={doc._id || `${doc.url}-${idx}`}
                            className="flex items-center justify-between gap-2 rounded-xl bg-white border border-slate-200/80 px-3 py-2"
                        >
                            <a
                                href={doc.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 hover:underline min-w-0 truncate"
                            >
                                <IoCheckmarkCircle className="text-emerald-600 shrink-0 text-sm" />
                                <span className="truncate">{doc.name || `Document ${idx + 1}`}</span>
                            </a>
                            {doc._id && onDeleteDoc && (
                                <button
                                    type="button"
                                    disabled={uploading}
                                    onClick={() => onDeleteDoc(doc._id)}
                                    className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 px-2 py-1 rounded-lg hover:bg-rose-50 cursor-pointer shrink-0 disabled:opacity-50"
                                    title="Remove document"
                                >
                                    <IoTrashOutline />
                                    <span className="hidden sm:inline">Remove</span>
                                </button>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

export default function VendorCompleteProfile() {
    const navigate = useNavigate();
    const [searchParams, setSearchParams] = useSearchParams();
    const { refreshVendorProfile } = useVendorAuth();
    const toast = useToast();

    const initialStepParam = searchParams.get("step");
    const [localTab, setLocalTab] = useState(
        TABS.some((t) => t.id === initialStepParam) ? initialStepParam : null
    );
    const requestedTab = TABS.some((t) => t.id === initialStepParam) ? initialStepParam : localTab;

    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [uploadingKey, setUploadingKey] = useState("");
    const [cropRequest, setCropRequest] = useState(null);

    // Offer cropping for each picked image; PDFs pass through. Cancelled pictures are left out.
    const cropImages = async (files) => {
        const result = [];
        for (const file of files) {
            if (!file.type.startsWith("image/")) {
                result.push(file);
                continue;
            }
            const cropped = await new Promise((resolve) => setCropRequest({ file, resolve }));
            setCropRequest(null);
            if (cropped) result.push(cropped);
        }
        return result;
    };

    const [vendorData, setVendorData] = useState(null);
    const [completion, setCompletion] = useState(null);

    // Steps open one at a time: nothing beyond the first incomplete step is shown
    const firstIncomplete = TABS.findIndex((t) => !completion?.steps?.[t.id]);
    const unlockedTabs = firstIncomplete === -1 ? TABS : TABS.slice(0, firstIncomplete + 1);
    const activeTab = unlockedTabs.some((t) => t.id === requestedTab)
        ? requestedTab
        : unlockedTabs[unlockedTabs.length - 1].id;
    const [activeCities, setActiveCities] = useState([]);
    const defaultRadiusKm = useDefaultServiceRadius();
    const [activeZones, setActiveZones] = useState([]);

    const [form, setForm] = useState({
        name: "",
        email: "",
        phone: "",
        gender: "",
        dob: "",
        bloodGroup: "",
        designation: "",
        languages: "",
        qualifications: toQualificationRows(),
        education: "",
        specialization: "",
        institution: "",
        graduationYear: "",
        experience: "",
        experienceDetails: "",
        surveysCompleted: "",
        equipment: [""],
        customMachine: "",
        servicePrice: "",
        perAcre: "",
        perPoint: "",
        isGstRegistered: "",
        gstNumber: "",
        panNo: "",
        accountHolderName: "",
        bankName: "",
        ifscCode: "",
        accountNumber: "",
        confirmAccountNumber: "",
        branchName: "",
        state: "",
        district: "",
        street: "",
        pincode: "",
        formattedAddress: "",
        coordinates: null,
        cityId: "",
        zoneId: "",
        coverAllCityZones: true,
        waitlistCity: false,
        requestedCity: "",
        serviceRadius: "",
        multipleStates: [],
        willingToTravel: "Yes",
        modeOfTravel: ["Bike"],
        travelChargesPerKm: "0",
        workingDays: normalizeWorkingDays(),
        workingHoursStart: "06:30",
        workingHoursEnd: "18:30"
    });

    const [declarations, setDeclarations] = useState({
        certifyTrue: false,
        responsibility: false,
        timeframe: false,
        agreement: false
    });

    const [locating, setLocating] = useState(false);

    // Fill the address and map pin from the device GPS
    const useCurrentLocation = () => {
        if (!navigator.geolocation) {
            toast.showError("Location is not supported on this device");
            return;
        }
        setLocating(true);
        navigator.geolocation.getCurrentPosition(
            async ({ coords }) => {
                const lat = coords.latitude;
                const lng = coords.longitude;
                let address = "";
                try {
                    const { results } = await new window.google.maps.Geocoder().geocode({ location: { lat, lng } });
                    address = results?.[0]?.formatted_address || "";
                } catch (error) {
                    console.error("Reverse geocoding failed:", error);
                }
                setForm((p) => ({
                    ...p,
                    coordinates: { lat, lng },
                    formattedAddress: address || `Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5)}`
                }));
                setLocating(false);
                toast.showSuccess("Location captured");
            },
            (error) => {
                setLocating(false);
                toast.showError(
                    error.code === error.PERMISSION_DENIED
                        ? "Location permission denied. Please allow location access and try again."
                        : "Unable to get your location. Please search your address instead."
                );
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    };

    const hydrateFromProfile = (v, comp) => {
        setVendorData(v);
        setCompletion(comp || v?.profileCompletion || null);

        const bank = v?.bankDetails || {};
        setForm((prev) => ({
            ...prev,
            name: v?.name || "",
            email: v?.email || "",
            phone: v?.phone || "",
            gender: v?.gender || "",
            dob: v?.dob || "",
            bloodGroup: v?.bloodGroup || "",
            designation: v?.designation || "",
            languages: Array.isArray(v?.languages) ? v.languages.join(", ") : "",
            qualifications: toQualificationRows(v),
            education: v?.education || "",
            specialization: v?.specialization || "",
            institution: v?.institution || "",
            graduationYear: v?.graduationYear ? String(v.graduationYear) : "",
            experience: v?.experience !== undefined && v?.experience !== null ? String(v.experience) : "",
            experienceDetails: v?.experienceDetails || "",
            surveysCompleted: v?.surveysCompleted !== undefined && v?.surveysCompleted !== null ? String(v.surveysCompleted) : "",
            equipment: v?.machineType
                ? v.machineType.split(",").map((item) => item.trim()).filter(Boolean)
                : [""],
            servicePrice: v?.servicePrice !== undefined && v?.servicePrice !== null ? String(v.servicePrice) : "",
            perAcre: v?.serviceCharges?.perAcre ?? "",
            perPoint: v?.serviceCharges?.perPoint ?? "",
            isGstRegistered: v?.isGstRegistered || "",
            gstNumber: v?.gstNumber || "",
            panNo: v?.panNo || "",
            accountHolderName: bank.accountHolderName || "",
            bankName: bank.bankName || "",
            ifscCode: bank.ifscCode || "",
            accountNumber: bank.accountNumber || "",
            confirmAccountNumber: bank.accountNumber || "",
            branchName: bank.branchName || "",
            state: v?.state || v?.address?.state || "",
            district: v?.district || v?.address?.district || v?.address?.city || "",
            street: v?.address?.street || "",
            pincode: v?.address?.pincode || "",
            formattedAddress: v?.address?.geoLocation?.formattedAddress || "",
            coordinates: v?.address?.coordinates || null,
            cityId: v?.cityId ? String(v.cityId?._id || v.cityId) : "",
            zoneId: v?.zoneId ? String(v.zoneId?._id || v.zoneId) : "",
            coverAllCityZones: v?.coverAllCityZones !== false,
            waitlistCity: v?.coverageStatus === "WAITLISTED_CITY",
            requestedCity: v?.requestedCity || "",
            serviceRadius: v?.serviceRadius || "",
            multipleStates: Array.isArray(v?.multipleStates) ? v.multipleStates : [],
            willingToTravel: "Yes",
            modeOfTravel: Array.isArray(v?.modeOfTravel) && v.modeOfTravel.length > 0 ? v.modeOfTravel : ["Bike"],
            travelChargesPerKm: v?.travelChargesPerKm !== undefined && v?.travelChargesPerKm !== null ? String(v.travelChargesPerKm) : "0",
            workingDays: normalizeWorkingDays(v?.workingDays),
            workingHoursStart: normalizeWorkingHours(v?.workingHours).start,
            workingHoursEnd: normalizeWorkingHours(v?.workingHours).end
        }));
    };

    useEffect(() => {
        const loadAll = async () => {
            try {
                setLoading(true);
                const [profileRes, citiesRes, zonesRes] = await Promise.all([
                    getVendorProfile(),
                    getActiveCities().catch(() => ({ success: false })),
                    getActiveZones().catch(() => ({ success: false }))
                ]);

                if (profileRes.success && profileRes.data?.vendor) {
                    hydrateFromProfile(profileRes.data.vendor, profileRes.data.profileCompletion);
                    // Without a ?step= link, open where the expert left off
                    const next = profileRes.data.profileCompletion?.nextStep;
                    setLocalTab((prev) => prev || (next === "submit" ? "kyc" : next) || null);
                }
                if (citiesRes?.success && Array.isArray(citiesRes.data?.cities)) {
                    setActiveCities(citiesRes.data.cities);
                }
                if (zonesRes?.success && Array.isArray(zonesRes.data?.zones)) {
                    setActiveZones(zonesRes.data.zones);
                }
            } catch {
                toast.showError("Failed to load your profile");
            } finally {
                setLoading(false);
            }
        };
        loadAll();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const stateOptions = useMemo(
        () => getStatesList().map((s) => ({ value: s, label: s })),
        []
    );
    const districtOptions = useMemo(() => {
        const list = getDistrictsList(form.state);
        if (form.district && !list.some((d) => d.toLowerCase() === form.district.toLowerCase())) {
            return [{ value: form.district, label: form.district }, ...list.map((d) => ({ value: d, label: d }))];
        }
        return list.map((d) => ({ value: d, label: d }));
    }, [form.state, form.district]);
    const cityOptions = useMemo(
        () => activeCities.map((c) => ({ value: String(c._id), label: `${c.name}${c.stateName ? `, ${c.stateName}` : ""}` })),
        [activeCities]
    );
    const zonesInCity = useMemo(() => {
        if (!form.cityId) return activeZones;
        return activeZones.filter((z) => String(z.cityId?._id || z.cityId) === form.cityId);
    }, [activeZones, form.cityId]);
    const zoneOptions = useMemo(
        () => zonesInCity.map((z) => ({ value: String(z._id), label: z.displayName || z.name })),
        [zonesInCity]
    );

    const switchTab = (tabId) => {
        setLocalTab(tabId);
        setSearchParams({ step: tabId }, { replace: true });
    };

    const handleUploadProfilePhoto = async (file) => {
        if (!file) return;
        if (!file.type.startsWith("image/")) {
            toast.showError("Please choose an image file (JPG or PNG).");
            return;
        }
        [file] = await cropImages([file]);
        if (!file) return;
        if (file.size > 10 * 1024 * 1024) {
            toast.showError("Photo must be 10 MB or smaller.");
            return;
        }
        setUploadingKey("PROFILE_PICTURE");
        const loadingToast = toast.showLoading("Uploading selfie...");
        try {
            const res = await uploadProfilePicture(file);
            toast.dismissToast(loadingToast);
            if (res.success) {
                toast.showSuccess("Photo uploaded!");
                const refreshed = await refreshVendorProfile();
                const latestProfile = await getVendorProfile();
                if (latestProfile.success && latestProfile.data?.vendor) {
                    setVendorData(latestProfile.data.vendor);
                    setCompletion(latestProfile.data.profileCompletion || refreshed?.profileCompletion);
                }
            } else {
                toast.showError(res.message || "Photo upload failed");
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            toast.showError(err.response?.data?.message || "Photo upload failed");
        } finally {
            setUploadingKey("");
        }
    };

    const handleUploadDocs = async (documentType, files, customName = "") => {
        const list = await cropImages(Array.isArray(files) ? files : [files]);
        if (list.length === 0) return;
        for (const file of list) {
            const isImageOrPdf = file.type.startsWith("image/") || file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
            if (!isImageOrPdf) {
                toast.showError(`${file.name}: Only JPG, PNG, or PDF files are allowed.`);
                return;
            }
            if (file.size > 10 * 1024 * 1024) {
                toast.showError(`${file.name}: File must be 10 MB or smaller.`);
                return;
            }
        }
        setUploadingKey(documentType);
        const loadingToast = toast.showLoading(list.length > 1 ? `Uploading ${list.length} documents...` : "Uploading document...");
        try {
            let uploadedCount = 0;
            for (const file of list) {
                const label = customName || file.name;
                const res = await uploadVendorDocument(documentType, file, label);
                if (res.success) uploadedCount += 1;
            }
            toast.dismissToast(loadingToast);
            if (uploadedCount > 0) {
                toast.showSuccess(uploadedCount > 1 ? `${uploadedCount} documents uploaded!` : "Document uploaded!");
                const refreshed = await refreshVendorProfile();
                const latestProfile = await getVendorProfile();
                if (latestProfile.success && latestProfile.data?.vendor) {
                    setVendorData(latestProfile.data.vendor);
                    setCompletion(latestProfile.data.profileCompletion || refreshed?.profileCompletion);
                }
            } else {
                toast.showError("Upload failed");
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            toast.showError(err.response?.data?.message || "Upload failed");
        } finally {
            setUploadingKey("");
        }
    };

    const handleDeleteDoc = async (documentId) => {
        if (!documentId) return;
        setUploadingKey(`DELETE_${documentId}`);
        try {
            const res = await deleteVendorDocument(documentId);
            if (res.success) {
                toast.showSuccess("Document removed");
                await refreshVendorProfile();
                const latestProfile = await getVendorProfile();
                if (latestProfile.success && latestProfile.data?.vendor) {
                    setVendorData(latestProfile.data.vendor);
                    setCompletion(latestProfile.data.profileCompletion);
                }
            } else {
                toast.showError(res.message || "Could not remove document");
            }
        } catch (err) {
            toast.showError(err.response?.data?.message || "Could not remove document");
        } finally {
            setUploadingKey("");
        }
    };

    const handleUploadSurveyPhotos = async (files) => {
        if (!files || files.length === 0) return;
        const photos = await cropImages(Array.from(files));
        if (photos.length === 0) return;
        setUploadingKey("SURVEY_PHOTOS");
        const loadingToast = toast.showLoading("Uploading survey photos...");
        try {
            const res = await uploadGalleryImages(photos);
            toast.dismissToast(loadingToast);
            if (res.success) {
                toast.showSuccess(res.message || "Photos uploaded!");
                await refreshVendorProfile();
                const latestProfile = await getVendorProfile();
                if (latestProfile.success && latestProfile.data?.vendor) {
                    setVendorData(latestProfile.data.vendor);
                    setCompletion(latestProfile.data.profileCompletion);
                }
            } else {
                toast.showError(res.message || "Failed to upload photos");
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            toast.showError(err.response?.data?.message || "Failed to upload photos");
        } finally {
            setUploadingKey("");
        }
    };

    const handleDeleteGalleryPhoto = async (imageId) => {
        try {
            const res = await deleteGalleryImage(imageId);
            if (res.success) {
                toast.showSuccess("Photo removed");
                await refreshVendorProfile();
                const latestProfile = await getVendorProfile();
                if (latestProfile.success && latestProfile.data?.vendor) {
                    setVendorData(latestProfile.data.vendor);
                    setCompletion(latestProfile.data.profileCompletion);
                }
            }
        } catch {
            toast.showError("Could not remove photo");
        }
    };

    // Admin-configurable: fields listed here are optional
    const isRequired = (key) => !(completion?.optionalFields || []).includes(key);
    const mark = (key) => (isRequired(key) ? " *" : " (Optional)");

    const saveCurrentStep = async (nextTabId = null) => {
        let payload = {};

        if (activeTab === "basic") {
            if (!form.name.trim()) { toast.showError("Full Name is required"); return false; }
            const cleanEmail = form.email.trim().toLowerCase();
            if (!cleanEmail || !/^\S+@\S+\.\S+$/.test(cleanEmail)) {
                toast.showError("Please enter a valid Email Address");
                return false;
            }
            if (isRequired("gender") && !form.gender) { toast.showError("Gender is required"); return false; }
            if (isRequired("dob") && !form.dob) { toast.showError("Date of Birth is required"); return false; }
            if (isRequired("bloodGroup") && !form.bloodGroup) { toast.showError("Blood Group is required"); return false; }
            if (isRequired("designation") && !form.designation) { toast.showError("Designation is required"); return false; }
            const hasPhoto = Boolean(vendorData?.documents?.profilePicture?.url || vendorData?.profilePicture);
            if (isRequired("profilePicture") && !hasPhoto) {
                toast.showError("Please take a selfie");
                return false;
            }

            payload = {
                name: form.name.trim(),
                email: cleanEmail,
                gender: form.gender,
                dob: form.dob,
                bloodGroup: form.bloodGroup,
                designation: form.designation,
                languages: form.languages
                    ? form.languages.split(",").map((l) => l.trim()).filter(Boolean)
                    : undefined
            };
        } else if (activeTab === "qualification") {
            const filled = form.qualifications
                .map((q) => ({ ...q, degree: q.degree.trim(), institution: q.institution.trim() }))
                .filter((q) => q.degree || q.institution || q.year);
            if (filled.length === 0) { toast.showError("Add your degree or post-graduation"); return false; }
            if (filled.some((q) => !q.degree || !q.institution)) { toast.showError("Enter the course and college / university for each qualification"); return false; }
            if (filled.some((q) => q.year && !/^\d{4}$/.test(q.year))) { toast.showError("Please enter a valid 4-digit year"); return false; }
            if (!form.specialization.trim()) { toast.showError("Specialization is required"); return false; }
            if (form.experience === "" || Number(form.experience) < 0) {
                toast.showError("Years of Experience is required");
                return false;
            }

            // The first filled row is the highest qualification
            const [highest] = filled;
            payload = {
                education: highest.degree,
                institution: highest.institution,
                graduationYear: highest.year || null,
                educationalQualifications: filled.map(({ degree, institution, year }) => ({ degree, institution, year: year ? Number(year) : undefined })),
                specialization: form.specialization.trim(),
                experience: Number(form.experience),
                experienceDetails: form.experienceDetails.trim()
            };
        } else if (activeTab === "training") {
            const equipmentList = form.equipment.map((item) => item.trim()).filter(Boolean);
            if (equipmentList.length === 0) { toast.showError("Enter the survey equipment you use"); return false; }
            if (!form.servicePrice || Number(form.servicePrice) <= 0) {
                toast.showError("Please enter a valid per visit charge");
                return false;
            }

            payload = {
                machineType: equipmentList.join(", "),
                servicePrice: Number(form.servicePrice),
                serviceCharges: {
                    perAcre: form.perAcre === "" ? null : Number(form.perAcre),
                    perPoint: form.perPoint === "" ? null : Number(form.perPoint)
                },
                surveysCompleted: form.surveysCompleted ? Number(form.surveysCompleted) : 0
            };
        } else if (activeTab === "kyc") {
            if (!form.isGstRegistered) { toast.showError("Select GST registration status"); return false; }
            if (form.isGstRegistered === "Yes" && !form.gstNumber.trim()) {
                toast.showError("GST Number is required");
                return false;
            }
            const cleanPan = form.panNo.trim().toUpperCase();
            if (!cleanPan) { toast.showError("PAN Number is required"); return false; }
            if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(cleanPan)) {
                toast.showError("Invalid PAN format (e.g. ABCDE1234F)");
                return false;
            }
            if (!form.accountHolderName.trim() || !form.bankName.trim() || !form.ifscCode.trim() || !form.accountNumber.trim()) {
                toast.showError("All Bank Account fields are required");
                return false;
            }
            const cleanIfsc = form.ifscCode.trim().toUpperCase();
            if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(cleanIfsc)) {
                toast.showError("Invalid IFSC format (e.g. SBIN0001234)");
                return false;
            }
            const cleanAcc = form.accountNumber.trim();
            if (!/^\d{9,18}$/.test(cleanAcc) || /^0+$/.test(cleanAcc)) {
                toast.showError("Bank Account Number must be 9 to 18 digits");
                return false;
            }
            if (cleanAcc !== form.confirmAccountNumber.trim()) {
                toast.showError("Account numbers do not match");
                return false;
            }

            payload = {
                isGstRegistered: form.isGstRegistered,
                gstNumber: form.isGstRegistered === "Yes" ? form.gstNumber.trim().toUpperCase() : "",
                panNo: cleanPan,
                bankDetails: {
                    accountHolderName: form.accountHolderName.trim(),
                    bankName: form.bankName.trim(),
                    ifscCode: cleanIfsc,
                    accountNumber: cleanAcc,
                    branchName: form.branchName.trim() || null
                }
            };
        } else if (activeTab === "address") {
            if (!form.state) { toast.showError("State is required"); return false; }
            if (!form.district.trim()) { toast.showError("District / City is required"); return false; }
            if (!form.coordinates?.lat || !form.coordinates?.lng) {
                toast.showError("Search your address or use your current location. Distance to customers is measured from this location.");
                return false;
            }
            if (!form.waitlistCity && activeCities.length > 0 && !form.cityId) {
                toast.showError("Select an Operating City or enable Expansion Waitlist");
                return false;
            }
            if (!form.waitlistCity && form.cityId && zonesInCity.length > 1 && !form.coverAllCityZones && !form.zoneId) {
                toast.showError("Select a Primary Zone or enable 'Serve all active zones in this city'");
                return false;
            }
            if (form.willingToTravel === "Yes" && form.modeOfTravel.length === 0) {
                toast.showError("Select at least one Mode of Travel");
                return false;
            }
            if (form.workingDays.length === 0) {
                toast.showError("Select at least one working day");
                return false;
            }
            if (!form.workingHoursStart || !form.workingHoursEnd || form.workingHoursEnd <= form.workingHoursStart) {
                toast.showError("Working hours end time must be after the start time");
                return false;
            }

            payload = {
                state: form.state,
                district: form.district.trim(),
                address: {
                    street: form.street.trim(),
                    city: form.district.trim(),
                    district: form.district.trim(),
                    state: form.state,
                    pincode: form.pincode.trim(),
                    ...(form.coordinates ? { coordinates: form.coordinates } : {}),
                    ...(form.formattedAddress
                        ? { geoLocation: { formattedAddress: form.formattedAddress, geocodedAt: new Date() } }
                        : {})
                },
                waitlistCity: form.waitlistCity,
                requestedCity: form.waitlistCity ? (form.requestedCity || form.district.trim()) : null,
                cityId: form.waitlistCity ? null : (form.cityId || null),
                coverAllCityZones: form.coverAllCityZones,
                zoneId: form.waitlistCity || form.coverAllCityZones ? null : (form.zoneId || null),
                serviceRadius: form.serviceRadius,
                multipleStates: [],
                willingToTravel: form.willingToTravel,
                modeOfTravel: form.willingToTravel === "Yes" ? form.modeOfTravel : [],
                travelChargesPerKm: form.willingToTravel === "Yes" ? Number(form.travelChargesPerKm || 0) : 0,
                workingDays: form.workingDays,
                workingHours: {
                    start: form.workingHoursStart,
                    end: form.workingHoursEnd,
                    preset: detectHoursPreset({ start: form.workingHoursStart, end: form.workingHoursEnd })
                }
            };
        }

        setSaving(true);
        const loadingToast = toast.showLoading("Saving progress...");
        try {
            const res = await updateVendorProfile(payload);
            toast.dismissToast(loadingToast);
            if (res.success) {
                toast.showSuccess("Progress saved!");
                await refreshVendorProfile();
                if (res.data?.profileCompletion) {
                    setCompletion(res.data.profileCompletion);
                }
                const stillNeeded = res.data?.profileCompletion?.stepMissing?.[activeTab] || [];
                if (nextTabId && stillNeeded.length > 0) {
                    toast.showError(`Saved. To continue, add: ${stillNeeded.join(", ")}`);
                } else if (nextTabId) {
                    switchTab(nextTabId);
                    window.scrollTo({ top: 0, behavior: "smooth" });
                }
                return true;
            } else {
                toast.showError(res.message || "Could not save changes");
                return false;
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            toast.showError(err.response?.data?.message || "Failed to save profile step");
            return false;
        } finally {
            setSaving(false);
        }
    };

    const handleFinalSubmit = async () => {
        if (!declarations.certifyTrue || !declarations.responsibility || !declarations.timeframe || !declarations.agreement) {
            toast.showError("Please accept all 4 declarations before submitting");
            return;
        }

        // Save the last step first, and abort if validation or save fails
        const saved = await saveCurrentStep(null);
        if (!saved) return;

        setSubmitting(true);
        const loadingToast = toast.showLoading("Submitting application for review...");
        try {
            const res = await submitVendorApplication();
            toast.dismissToast(loadingToast);
            if (res.success) {
                await refreshVendorProfile();
                toast.showSuccess("Application submitted! Our team will verify your details soon.");
                navigate("/vendor/dashboard", { replace: true });
            } else {
                const missing = res.data?.profileCompletion?.missingFields;
                toast.showError(
                    missing?.length
                        ? `Missing: ${missing.slice(0, 3).join(", ")}`
                        : (res.message || "Please complete all required steps")
                );
                if (res.data?.profileCompletion?.nextStep && res.data.profileCompletion.nextStep !== "submit") {
                    switchTab(res.data.profileCompletion.nextStep);
                }
            }
        } catch (err) {
            toast.dismissToast(loadingToast);
            const missing = err.response?.data?.data?.profileCompletion?.missingFields;
            toast.showError(
                missing?.length
                    ? `Please complete: ${missing.slice(0, 3).join(", ")}`
                    : (err.response?.data?.message || "Submission failed")
            );
            const nextStep = err.response?.data?.data?.profileCompletion?.nextStep;
            if (nextStep && nextStep !== "submit") {
                switchTab(nextStep);
            }
        } finally {
            setSubmitting(false);
        }
    };

    if (loading) {
        return (
            <PageContainer>
                <LoadingSpinner message="Loading your onboarding profile..." />
            </PageContainer>
        );
    }

    const docs = vendorData?.documents || {};
    const docsList = Array.isArray(vendorData?.documentsList) ? vendorData.documentsList : [];
    const pickDocs = (docType, arrayKey, singleObj) => {
        const fromList = docsList.filter((d) => d && d.documentType === docType && d.isActive !== false && d.url);
        if (fromList.length > 0) return fromList;
        if (Array.isArray(docs[arrayKey]) && docs[arrayKey].length > 0) return docs[arrayKey];
        return singleObj?.url ? [singleObj] : [];
    };
    const profilePhotoUrl = docs.profilePicture?.url || vendorData?.profilePicture || null;
    const degreeDocs = pickDocs("CERTIFICATE", "certificates", docs.certificates?.[0]);
    const pgDocs = pickDocs("PG_CERTIFICATE", "pgCertificates", docs.pgCertificates?.[0]);
    const trainingDocs = pickDocs("TRAINING_CERTIFICATE", "trainingCertificates", docs.trainingCertificates?.[0]);
    const equipDocs = pickDocs("EQUIPMENT_PHOTO", "equipmentPhotos", docs.equipmentPhoto);
    const panDocs = pickDocs("PAN", "panCards", docs.panCard);
    const aadharDocs = pickDocs("AADHAR", "aadharCards", docs.aadharCard);
    const gwDocs = pickDocs("GROUNDWATER_REG", "groundwaterRegDocs", docs.groundwaterRegDetails);
    const gallery = Array.isArray(vendorData?.gallery) ? vendorData.gallery : [];
    const pct = completion?.percentage ?? 0;
    const stepsDone = completion?.steps || {};

    return (
        <PageContainer className="max-w-4xl mx-auto pb-2">
            {/* Header & Progress */}
            <div className="my-3 rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 shadow-2xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                        <button
                            type="button"
                            onClick={() => navigate("/vendor/dashboard")}
                            className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-[#0A84FF] mb-1.5 cursor-pointer"
                        >
                            <IoArrowBackOutline /> Back to Dashboard
                        </button>
                        <h1 className="text-lg sm:text-xl font-extrabold text-slate-900">
                            Complete Your Expert Registration
                        </h1>
                        <p className="text-xs text-slate-500 mt-0.5">
                            Tap "Save &amp; Next" to save each step. Step {TABS.findIndex((t) => t.id === activeTab) + 1} of {TABS.length}.
                        </p>
                    </div>
                    <div className="text-left sm:text-right shrink-0">
                        <span className="inline-block px-3 py-1 rounded-full bg-blue-50 text-[#0A84FF] border border-blue-200 text-xs font-extrabold">
                            {pct}% Complete
                        </span>
                    </div>
                </div>

                {vendorData?.verificationStatus === "MORE_DOCS_NEEDED" && vendorData?.correctionRequest && (
                    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                        <p className="font-extrabold">Correction required: {getCorrectionSectionLabel(vendorData.correctionRequest.section)}</p>
                        <p className="mt-0.5">{vendorData.correctionRequest.reason}</p>
                        <p className="mt-1.5">Remove the old file, upload a new one, then open KYC &amp; Bank Details and tap "Submit for Verification".</p>
                    </div>
                )}

                <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden mt-3">
                    <div
                        className="h-full rounded-full bg-gradient-to-r from-[#0A84FF] to-emerald-500 transition-all duration-300"
                        style={{ width: `${Math.max(5, pct)}%` }}
                    />
                </div>

                {/* Tab Bar */}
                <div className="mt-4 grid grid-cols-5 gap-1.5 sm:gap-2">
                    {unlockedTabs.map((tab) => {
                        const TabIcon = tab.Icon;
                        const { id, label } = tab;
                        const isActive = activeTab === id;
                        const isDone = Boolean(stepsDone[id]);
                        return (
                            <button
                                key={id}
                                type="button"
                                onClick={() => switchTab(id)}
                                className={`min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1.5 px-1 py-2.5 rounded-xl border text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                                    isActive
                                        ? "bg-[#0A84FF] text-white border-[#0A84FF] shadow-xs"
                                        : isDone
                                        ? "bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100/70"
                                        : "bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100"
                                }`}
                            >
                                <TabIcon className="text-sm shrink-0" />
                                <span className="w-full text-center leading-tight break-words">{label}</span>
                                {isDone && !isActive && <IoCheckmarkCircle className="text-emerald-600 text-xs shrink-0" />}
                            </button>
                        );
                    })}
                    {/* Later steps show only as locked, without their names */}
                    {TABS.slice(unlockedTabs.length).map((tab, i) => (
                        <div
                            key={tab.id}
                            className="min-w-0 flex flex-col sm:flex-row items-center justify-center gap-1.5 px-1 py-2.5 rounded-xl border border-dashed border-slate-200 text-slate-400 text-[11px] sm:text-xs font-bold"
                        >
                            <IoLockClosedOutline className="text-sm shrink-0" />
                            <span>Step {unlockedTabs.length + i + 1}</span>
                        </div>
                    ))}
                </div>
            </div>

            {completion?.stepMissing?.[activeTab]?.length > 0 && (
                <div className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
                    <span className="font-extrabold">Needed for this step: </span>
                    {completion.stepMissing[activeTab].join(", ")}
                </div>
            )}

            {/* Active Tab Card */}
            <div className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-5">
                {activeTab === "basic" && (
                    <div className="space-y-4">
                        <h2 className="text-base font-extrabold text-slate-900">1. Basic Information</h2>

                        {/* Latest Passport Photo or Selfie */}
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                            <div className="relative h-20 w-20 rounded-2xl border-2 border-white shadow-sm bg-white overflow-hidden flex items-center justify-center shrink-0">
                                {profilePhotoUrl ? (
                                    <img
                                        src={profilePhotoUrl}
                                        alt="Expert selfie"
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    <IoPersonOutline className="text-3xl text-slate-300" />
                                )}
                            </div>
                            <div className="flex-1 min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <p className="text-xs font-extrabold text-slate-800">
                                        Your Selfie{mark("profilePicture")}
                                    </p>
                                    {profilePhotoUrl && (
                                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                                            <IoCheckmarkCircle className="text-xs" /> Uploaded
                                        </span>
                                    )}
                                </div>
                                <p className="text-[11px] text-slate-500 leading-relaxed">
                                    Take a clear selfie against a plain background.
                                </p>
                                <div className="flex flex-wrap gap-2 pt-1.5">
                                    <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-[#0A84FF] text-slate-700 hover:text-[#0A84FF] text-xs font-bold cursor-pointer shadow-2xs transition-colors">
                                        <IoCameraOutline className="text-sm" />
                                        <span>{uploadingKey === "PROFILE_PICTURE" ? "Uploading..." : profilePhotoUrl ? "Retake Selfie" : "Take Selfie"}</span>
                                        <input
                                            type="file"
                                            accept="image/*"
                                            capture="user"
                                            className="hidden"
                                            disabled={uploadingKey === "PROFILE_PICTURE"}
                                            onChange={(e) => {
                                                const file = e.target.files?.[0];
                                                if (file) handleUploadProfilePhoto(file);
                                                e.target.value = "";
                                            }}
                                        />
                                    </label>
                                </div>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Full Name *</label>
                                <input
                                    type="text"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.name}
                                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Verified Mobile</label>
                                <input
                                    type="text"
                                    disabled
                                    className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3.5 py-2.5 text-sm font-semibold text-slate-500"
                                    value={form.phone}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Email Address *</label>
                                <input
                                    type="email"
                                    placeholder="expert@example.com"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.email}
                                    onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Gender{mark("gender")}</label>
                                <CustomDropdown
                                    options={GENDER_OPTIONS}
                                    value={form.gender}
                                    onChange={(val) => setForm((p) => ({ ...p, gender: val }))}
                                    placeholder="Select Gender"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Date of Birth{mark("dob")}</label>
                                <input
                                    type="date"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.dob}
                                    onChange={(e) => setForm((p) => ({ ...p, dob: e.target.value }))}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Blood Group{mark("bloodGroup")}</label>
                                <CustomDropdown
                                    options={BLOOD_GROUP_OPTIONS}
                                    value={form.bloodGroup}
                                    onChange={(val) => setForm((p) => ({ ...p, bloodGroup: val }))}
                                    placeholder="Select Blood Group"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Designation{mark("designation")}</label>
                                <CustomDropdown
                                    options={DESIGNATION_OPTIONS}
                                    value={form.designation}
                                    onChange={(val) => setForm((p) => ({ ...p, designation: val }))}
                                    placeholder="Select Designation"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Languages Known (Optional)</label>
                                <input
                                    type="text"
                                    placeholder="e.g. English, Hindi, Telugu"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.languages}
                                    onChange={(e) => setForm((p) => ({ ...p, languages: e.target.value }))}
                                />
                            </div>
                        </div>
                        <div className="flex justify-end pt-2">
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => saveCurrentStep("qualification")}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A84FF] hover:bg-blue-600 text-white text-sm font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                            >
                                <span>{saving ? "Saving..." : "Save & Next"}</span>
                                <IoArrowForwardOutline />
                            </button>
                        </div>
                    </div>
                )}

                {activeTab === "qualification" && (
                    <div className="space-y-4">
                        <h2 className="text-base font-extrabold text-slate-900">2. Qualification &amp; Experience</h2>
                        <div className="space-y-3">
                            {form.qualifications.map((row, index) => (
                                <div key={index} className="rounded-2xl border border-slate-200 p-3.5 space-y-3">
                                    <div className="flex items-center justify-between">
                                        <p className="text-xs font-extrabold text-slate-800">{row.label}</p>
                                        {index > 1 && (
                                            <button
                                                type="button"
                                                onClick={() => setForm((p) => ({ ...p, qualifications: p.qualifications.filter((_, i) => i !== index) }))}
                                                className="text-xs font-bold text-red-600 cursor-pointer"
                                            >
                                                Remove
                                            </button>
                                        )}
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        {[["degree", "Course / Degree"], ["year", "Year"], ["institution", row.label === "Post-Graduation" ? "University" : "College / University"]].map(([key, label]) => (
                                            <label key={key} className="block text-xs font-bold text-slate-600">
                                                {label}
                                                <input
                                                    type="text"
                                                    inputMode={key === "year" ? "numeric" : "text"}
                                                    maxLength={key === "year" ? 4 : 120}
                                                    value={row[key]}
                                                    onChange={(e) => {
                                                        const value = key === "year" ? e.target.value.replace(/\D/g, "") : e.target.value;
                                                        setForm((p) => ({ ...p, qualifications: p.qualifications.map((q, i) => (i === index ? { ...q, [key]: value } : q)) }));
                                                    }}
                                                    className="mt-1 w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                                />
                                            </label>
                                        ))}
                                    </div>
                                </div>
                            ))}
                            <button
                                type="button"
                                onClick={() => setForm((p) => ({ ...p, qualifications: [...p.qualifications, emptyQualification("Other Qualification")] }))}
                                className="px-3.5 py-2 rounded-xl border border-[#0A84FF] text-[#0A84FF] text-xs font-extrabold cursor-pointer"
                            >
                                + Add More
                            </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Specialization *</label>
                                <input
                                    type="text"
                                    placeholder="e.g. Hydrogeology / Geophysics"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.specialization}
                                    onChange={(e) => setForm((p) => ({ ...p, specialization: e.target.value }))}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Years of Experience *</label>
                                <input
                                    type="number"
                                    min="0"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.experience}
                                    onChange={(e) => setForm((p) => ({ ...p, experience: e.target.value }))}
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Experience Details (Optional)</label>
                                <input
                                    type="text"
                                    placeholder="Brief summary of past survey work"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.experienceDetails}
                                    onChange={(e) => setForm((p) => ({ ...p, experienceDetails: e.target.value }))}
                                />
                            </div>
                        </div>

                        <FileUploadRow
                            label="Post-Graduation Certificate"
                            hint="Upload your post-graduation certificate, if you have one."
                            documents={pgDocs}
                            allowMultiple
                            uploading={uploadingKey === "PG_CERTIFICATE"}
                            onUploadFiles={(files) => handleUploadDocs("PG_CERTIFICATE", files)}
                            onDeleteDoc={handleDeleteDoc}
                        />

                        <FileUploadRow
                            label="Graduation Certificate"
                            hint="Upload one or more degree/diploma certificates. Use + Add More for additional certificates."
                            required
                            documents={degreeDocs}
                            allowMultiple
                            uploading={uploadingKey === "CERTIFICATE"}
                            onUploadFiles={(files) => handleUploadDocs("CERTIFICATE", files)}
                            onDeleteDoc={handleDeleteDoc}
                        />

                        <FileUploadRow
                            label="Groundwater Dept. Registration / Supporting Docs (Optional)"
                            hint="Upload state groundwater department registration or additional compliance documents."
                            documents={gwDocs}
                            allowMultiple
                            uploading={uploadingKey === "GROUNDWATER_REG"}
                            onUploadFiles={(files) => handleUploadDocs("GROUNDWATER_REG", files)}
                            onDeleteDoc={handleDeleteDoc}
                        />

                        <FileUploadRow
                            label="Additional Training / Experience Certificates (Optional)"
                            hint="Upload any extra hydrology training, workshop, or field certification documents."
                            documents={trainingDocs}
                            allowMultiple
                            uploading={uploadingKey === "TRAINING_CERTIFICATE"}
                            onUploadFiles={(files) => handleUploadDocs("TRAINING_CERTIFICATE", files)}
                            onDeleteDoc={handleDeleteDoc}
                        />

                        <div className="flex justify-between pt-2">
                            <button
                                type="button"
                                onClick={() => switchTab("basic")}
                                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                                Back
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => saveCurrentStep("training")}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A84FF] hover:bg-blue-600 text-white text-sm font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                            >
                                <span>{saving ? "Saving..." : "Save & Next"}</span>
                                <IoArrowForwardOutline />
                            </button>
                        </div>
                    </div>
                )}

                {activeTab === "training" && (
                    <div className="space-y-4">
                        <h2 className="text-base font-extrabold text-slate-900">3. Equipment &amp; Survey Details</h2>

                        <div>
                            <label className="block text-xs font-bold text-slate-600 mb-2">Survey Equipment Used *</label>
                            <div className="space-y-2">
                                {form.equipment.map((item, index) => (
                                    <div key={index} className="flex gap-2">
                                        <input
                                            type="text"
                                            placeholder={`Equipment ${index + 1}`}
                                            className="flex-1 min-w-0 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                            value={item}
                                            onChange={(e) =>
                                                setForm((p) => ({
                                                    ...p,
                                                    equipment: p.equipment.map((x, i) => (i === index ? e.target.value : x))
                                                }))
                                            }
                                        />
                                        {form.equipment.length > 1 && (
                                            <button
                                                type="button"
                                                aria-label={`Remove equipment ${index + 1}`}
                                                onClick={() => setForm((p) => ({ ...p, equipment: p.equipment.filter((_, i) => i !== index) }))}
                                                className="px-3 rounded-xl border border-slate-200 text-slate-500 text-sm font-bold cursor-pointer"
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </div>
                            <button
                                type="button"
                                onClick={() => setForm((p) => ({ ...p, equipment: [...p.equipment, ""] }))}
                                className="mt-2 px-3.5 py-2 rounded-xl border border-[#0A84FF] text-[#0A84FF] text-xs font-extrabold cursor-pointer"
                            >
                                + Add More
                            </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Per Visit Charge (₹) *</label>
                                <input
                                    type="number"
                                    min="1"
                                    placeholder="e.g. 3500"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.servicePrice}
                                    onChange={(e) => setForm((p) => ({ ...p, servicePrice: e.target.value }))}
                                />
                            </div>
                            {[["perAcre", "Per Acre Charge (₹)"], ["perPoint", "Per Point Charge (₹)"]].map(([key, label]) => (
                                <div key={key}>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">{label}</label>
                                    <input
                                        type="number"
                                        min="0"
                                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                        value={form[key]}
                                        onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.value }))}
                                    />
                                </div>
                            ))}
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Surveys Completed So Far (Optional)</label>
                                <input
                                    type="number"
                                    min="0"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                    value={form.surveysCompleted}
                                    onChange={(e) => setForm((p) => ({ ...p, surveysCompleted: e.target.value }))}
                                />
                            </div>
                        </div>

                        <FileUploadRow
                            label="Equipment Photos"
                            hint="Upload clear photos of your survey instruments. Use + Add More for additional equipment."
                            required={isRequired("equipmentPhoto")}
                            accept="image/*"
                            documents={equipDocs}
                            allowMultiple
                            uploading={uploadingKey === "EQUIPMENT_PHOTO"}
                            onUploadFiles={(files) => handleUploadDocs("EQUIPMENT_PHOTO", files)}
                            onDeleteDoc={handleDeleteDoc}
                        />

                        {/* Survey Photos Gallery (Min 3) */}
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <div>
                                    <p className="text-xs font-bold text-slate-800">
                                        Field Survey Photos ({gallery.length}{isRequired("surveyPhotos") ? "/3 minimum" : " uploaded, optional"}){" "}
                                        {isRequired("surveyPhotos") && <span className="text-rose-500">*</span>}
                                    </p>
                                    <p className="text-[11px] text-slate-500">{isRequired("surveyPhotos") ? "Upload at least 3 photos" : "You can add photos"} of your previous site surveys.</p>
                                </div>
                                <label className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-[#0A84FF] text-xs font-bold text-slate-700 cursor-pointer shrink-0">
                                    <IoCloudUploadOutline className="text-base" />
                                    <span>{uploadingKey === "SURVEY_PHOTOS" ? "Uploading..." : "Add Photos"}</span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        multiple
                                        className="hidden"
                                        disabled={uploadingKey === "SURVEY_PHOTOS"}
                                        onChange={(e) => {
                                            if (e.target.files?.length) handleUploadSurveyPhotos(e.target.files);
                                            e.target.value = "";
                                        }}
                                    />
                                </label>
                            </div>
                            {gallery.length > 0 && (
                                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                                    {gallery.map((img) => (
                                        <div key={img._id || img.publicId} className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-white">
                                            <img src={img.url} alt="Survey" className="w-full h-full object-cover" />
                                            {img._id && (
                                                <button
                                                    type="button"
                                                    onClick={() => handleDeleteGalleryPhoto(img._id)}
                                                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/60 text-white flex items-center justify-center text-xs hover:bg-rose-600 cursor-pointer"
                                                    title="Remove photo"
                                                >
                                                    <IoTrashOutline />
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        <div className="flex justify-between pt-2">
                            <button
                                type="button"
                                onClick={() => switchTab("qualification")}
                                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                                Back
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => saveCurrentStep("address")}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A84FF] hover:bg-blue-600 text-white text-sm font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                            >
                                <span>{saving ? "Saving..." : "Save & Next"}</span>
                                <IoArrowForwardOutline />
                            </button>
                        </div>
                    </div>
                )}

                {activeTab === "address" && (
                    <div className="space-y-4">
                        <h2 className="text-base font-extrabold text-slate-900">4. Service Area</h2>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">State *</label>
                                <CustomDropdown
                                    options={stateOptions}
                                    value={form.state}
                                    onChange={(val) => setForm((p) => ({ ...p, state: val, district: "" }))}
                                    placeholder="Select State"
                                    searchable
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">Primary District *</label>
                                <CustomDropdown
                                    options={districtOptions}
                                    value={form.district}
                                    onChange={(val) => setForm((p) => ({ ...p, district: val }))}
                                    placeholder="Select District / City"
                                    searchable
                                    disabled={!form.state}
                                />
                            </div>
                        </div>

                        {activeCities.length > 0 && (
                            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                                <div className="flex items-center justify-between gap-2">
                                    <label className="text-xs font-bold text-slate-800">Operating City / Zone *</label>
                                    <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={form.waitlistCity}
                                            onChange={(e) => setForm((p) => ({ ...p, waitlistCity: e.target.checked }))}
                                        />
                                        City not listed? Join Expansion Waitlist
                                    </label>
                                </div>

                                {!form.waitlistCity ? (
                                    <div className="space-y-3">
                                        <CustomDropdown
                                            options={cityOptions}
                                            value={form.cityId}
                                            onChange={(val) => setForm((p) => ({ ...p, cityId: val, zoneId: "" }))}
                                            placeholder="Select Active Operating City"
                                            searchable
                                        />
                                        {form.cityId && zoneOptions.length > 1 && (
                                            <div className="space-y-2">
                                                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                                                    <input
                                                        type="checkbox"
                                                        checked={form.coverAllCityZones}
                                                        onChange={(e) => setForm((p) => ({ ...p, coverAllCityZones: e.target.checked }))}
                                                    />
                                                    Serve all active zones in this city
                                                </label>
                                                {!form.coverAllCityZones && (
                                                    <CustomDropdown
                                                        options={zoneOptions}
                                                        value={form.zoneId}
                                                        onChange={(val) => setForm((p) => ({ ...p, zoneId: val }))}
                                                        placeholder="Select Primary Zone"
                                                    />
                                                )}
                                            </div>
                                        )}
                                    </div>
                                ) : (
                                    <input
                                        type="text"
                                        placeholder="Enter your requested city name"
                                        className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                        value={form.requestedCity || form.district}
                                        onChange={(e) => setForm((p) => ({ ...p, requestedCity: e.target.value }))}
                                    />
                                )}
                            </div>
                        )}

                        <div>
                            <label className="block text-xs font-bold text-slate-600 mb-1">Map Location * (distance to customers is measured from here)</label>
                            <PlaceAutocompleteInput
                                value={form.formattedAddress}
                                onChange={(e) => setForm((p) => ({ ...p, formattedAddress: e.target.value }))}
                                onPlaceSelect={({ lat, lng, formattedAddress: addr }) => {
                                    setForm((p) => ({
                                        ...p,
                                        formattedAddress: addr || p.formattedAddress,
                                        coordinates: lat && lng ? { lat, lng } : p.coordinates
                                    }));
                                }}
                                placeholder="Search your office or home landmark..."
                                className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                            />
                            <button
                                type="button"
                                onClick={useCurrentLocation}
                                disabled={locating}
                                className="mt-2 w-full inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-white px-4 py-2.5 text-sm font-extrabold text-[#0A84FF] hover:bg-blue-50 cursor-pointer disabled:opacity-50"
                            >
                                <IoLocationOutline className="text-lg" />
                                <span>{locating ? "Locating..." : "Use Current Location"}</span>
                            </button>
                        </div>

                        <div>
                            <label className="block text-xs font-bold text-slate-600 mb-1">Service Radius *</label>
                            <CustomDropdown
                                options={getRadiusOptions(defaultRadiusKm)}
                                value={toRadiusValue(form.serviceRadius, defaultRadiusKm)}
                                onChange={(val) => setForm((p) => ({ ...p, serviceRadius: val }))}
                                placeholder="Select Service Radius"
                            />
                            <p className="text-[11px] font-semibold text-slate-500 mt-1">{radiusHint(defaultRadiusKm)}</p>
                        </div>

                        {form.willingToTravel === "Yes" && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1.5">Modes of Travel *</label>
                                    <div className="flex flex-wrap gap-2">
                                        {TRAVEL_MODES.map((mode) => {
                                            const active = form.modeOfTravel.includes(mode);
                                            return (
                                                <button
                                                    key={mode}
                                                    type="button"
                                                    onClick={() =>
                                                        setForm((p) => ({
                                                            ...p,
                                                            modeOfTravel: active
                                                                ? p.modeOfTravel.filter((m) => m !== mode)
                                                                : [...p.modeOfTravel, mode]
                                                        }))
                                                    }
                                                    className={`px-3 py-1.5 rounded-full border text-xs font-bold cursor-pointer ${
                                                        active
                                                            ? "bg-[#0A84FF] text-white border-[#0A84FF]"
                                                            : "bg-slate-50 text-slate-700 border-slate-200"
                                                    }`}
                                                >
                                                    {mode}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>
                        )}

                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1.5">Working Days *</label>
                                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                                    {ALL_WEEKDAYS.map((day) => {
                                        const isSelected = form.workingDays.includes(day);
                                        return (
                                            <button
                                                key={day}
                                                type="button"
                                                aria-pressed={isSelected}
                                                onClick={() => setForm((p) => ({
                                                    ...p,
                                                    workingDays: ALL_WEEKDAYS.filter((d) =>
                                                        d === day ? !isSelected : p.workingDays.includes(d)
                                                    )
                                                }))}
                                                className={`py-2 rounded-xl text-xs font-bold cursor-pointer ${
                                                    isSelected
                                                        ? "bg-[#0A84FF] text-white"
                                                        : "bg-white text-slate-600 border border-slate-200"
                                                }`}
                                            >
                                                {day.substring(0, 3)}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                                {[
                                    ["workingHoursStart", "Start Time *"],
                                    ["workingHoursEnd", "End Time *"]
                                ].map(([field, label]) => (
                                    <div key={field}>
                                        <label htmlFor={field} className="block text-xs font-bold text-slate-600 mb-1">{label}</label>
                                        <input
                                            id={field}
                                            type="time"
                                            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                            value={form[field]}
                                            onChange={(e) => setForm((p) => ({ ...p, [field]: e.target.value }))}
                                        />
                                        <span className="text-[11px] font-semibold text-blue-600 block mt-0.5">
                                            {formatTimeToAMPM(form[field])}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="flex justify-between pt-2">
                            <button
                                type="button"
                                onClick={() => switchTab("training")}
                                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                                Back
                            </button>
                            <button
                                type="button"
                                disabled={saving}
                                onClick={() => saveCurrentStep("kyc")}
                                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0A84FF] hover:bg-blue-600 text-white text-sm font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                            >
                                <span>{saving ? "Saving..." : "Save & Next"}</span>
                                <IoArrowForwardOutline />
                            </button>
                        </div>
                    </div>
                )}

                {activeTab === "kyc" && (
                    <div className="space-y-4">
                        <h2 className="text-base font-extrabold text-slate-900">5. KYC Documents, Bank Details &amp; Final Submission</h2>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">GST Registered? *</label>
                                <CustomDropdown
                                    options={[
                                        { value: "No", label: "No" },
                                        { value: "Yes", label: "Yes" }
                                    ]}
                                    value={form.isGstRegistered}
                                    onChange={(val) => setForm((p) => ({ ...p, isGstRegistered: val }))}
                                    placeholder="Select GST Status"
                                />
                            </div>
                            {form.isGstRegistered === "Yes" && (
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">GST Number *</label>
                                    <input
                                        type="text"
                                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium uppercase outline-none focus:border-[#0A84FF]"
                                        value={form.gstNumber}
                                        onChange={(e) => setForm((p) => ({ ...p, gstNumber: e.target.value.toUpperCase() }))}
                                    />
                                </div>
                            )}
                            <div>
                                <label className="block text-xs font-bold text-slate-600 mb-1">PAN Number *</label>
                                <input
                                    type="text"
                                    maxLength={10}
                                    placeholder="ABCDE1234F"
                                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium uppercase outline-none focus:border-[#0A84FF]"
                                    value={form.panNo}
                                    onChange={(e) => setForm((p) => ({ ...p, panNo: e.target.value.toUpperCase() }))}
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-1 gap-3">
                            <FileUploadRow
                                label="PAN Card"
                                hint="Upload PAN Card copy. Use + Add More if adding supporting pages."
                                required
                                documents={panDocs}
                                allowMultiple
                                uploading={uploadingKey === "PAN"}
                                onUploadFiles={(files) => handleUploadDocs("PAN", files)}
                                onDeleteDoc={handleDeleteDoc}
                            />
                            <FileUploadRow
                                label="Aadhaar Card (Front & Back / Multiple Pages)"
                                hint="Upload Aadhaar front & back or combined PDF. Use + Add More to attach multiple sides."
                                required
                                documents={aadharDocs}
                                allowMultiple
                                uploading={uploadingKey === "AADHAR"}
                                onUploadFiles={(files) => handleUploadDocs("AADHAR", files)}
                                onDeleteDoc={handleDeleteDoc}
                            />
                        </div>

                        <div className="pt-2 border-t border-slate-100 space-y-3">
                            <h3 className="text-sm font-extrabold text-slate-800">Bank Account Details (for Payouts)</h3>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">Account Holder Name *</label>
                                    <input
                                        type="text"
                                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                        value={form.accountHolderName}
                                        onChange={(e) => setForm((p) => ({ ...p, accountHolderName: e.target.value }))}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">Bank Name *</label>
                                    <input
                                        type="text"
                                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                        value={form.bankName}
                                        onChange={(e) => setForm((p) => ({ ...p, bankName: e.target.value }))}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">IFSC Code *</label>
                                    <input
                                        type="text"
                                        maxLength={11}
                                        placeholder="SBIN0001234"
                                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium uppercase outline-none focus:border-[#0A84FF]"
                                        value={form.ifscCode}
                                        onChange={(e) => setForm((p) => ({ ...p, ifscCode: e.target.value.toUpperCase() }))}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">Branch Name (Optional)</label>
                                    <input
                                        type="text"
                                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                        value={form.branchName}
                                        onChange={(e) => setForm((p) => ({ ...p, branchName: e.target.value }))}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">Account Number *</label>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                        value={form.accountNumber}
                                        onChange={(e) => setForm((p) => ({ ...p, accountNumber: e.target.value.replace(/\D/g, "") }))}
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-600 mb-1">Confirm Account Number *</label>
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-medium outline-none focus:border-[#0A84FF]"
                                        value={form.confirmAccountNumber}
                                        onChange={(e) => setForm((p) => ({ ...p, confirmAccountNumber: e.target.value.replace(/\D/g, "") }))}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Declarations */}
                        <div className="rounded-2xl border border-blue-100 bg-blue-50/40 p-4 space-y-2.5">
                            <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                                <IoDocumentTextOutline className="text-[#0A84FF] text-base" />
                                <span>Expert Declarations</span>
                            </div>
                            {[
                                { key: "certifyTrue", label: "I certify that all information and documents provided are accurate and genuine." },
                                { key: "responsibility", label: "I take professional responsibility for groundwater survey reports submitted under my profile." },
                                { key: "timeframe", label: "I agree to respond to assigned bookings within the 30-minute acceptance window." },
                                { key: "agreement", label: "I accept the Jaladhaara Expert Terms, Privacy Policy, WALTA Act Disclaimer, and Settlement Rules." }
                            ].map((item) => (
                                <label key={item.key} className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        className="mt-0.5"
                                        checked={declarations[item.key]}
                                        onChange={(e) => setDeclarations((p) => ({ ...p, [item.key]: e.target.checked }))}
                                    />
                                    <span>{item.label}</span>
                                </label>
                            ))}
                            <AuthPolicyLinks role="vendor" className="!mt-2 !pt-2 border-blue-100 text-left" />
                        </div>

                        <div className="flex flex-col sm:flex-row justify-between gap-2 pt-2">
                            <button
                                type="button"
                                onClick={() => switchTab("address")}
                                className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                            >
                                Back
                            </button>
                            <div className="flex flex-col sm:flex-row gap-2">
                                <button
                                    type="button"
                                    disabled={saving || submitting}
                                    onClick={() => saveCurrentStep(null)}
                                    className="px-4 py-2.5 rounded-xl border border-[#0A84FF] text-[#0A84FF] text-xs font-extrabold hover:bg-blue-50 cursor-pointer disabled:opacity-50"
                                >
                                    {saving ? "Saving..." : "Save Draft"}
                                </button>
                                <button
                                    type="button"
                                    disabled={saving || submitting}
                                    onClick={handleFinalSubmit}
                                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#0A84FF] to-emerald-600 text-white text-sm font-extrabold shadow-sm hover:opacity-95 cursor-pointer disabled:opacity-50"
                                >
                                    {submitting ? "Submitting..." : "Submit for Verification"}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
            {cropRequest && <ImageCropModal file={cropRequest.file} onDone={cropRequest.resolve} />}
        </PageContainer>
    );
}
