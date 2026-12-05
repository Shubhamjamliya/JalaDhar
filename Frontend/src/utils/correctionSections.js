// Keys match the registration wizard steps and the backend SECTIONS list
export const CORRECTION_SECTIONS = [
    { value: "basic", label: "Basic Information" },
    { value: "qualification", label: "Qualification" },
    { value: "training", label: "Instrumentation" },
    { value: "address", label: "Survey Areas & Availability Timings" },
    { value: "kyc", label: "KYC & Bank Details" }
];

export const getCorrectionSectionLabel = (key) =>
    CORRECTION_SECTIONS.find((s) => s.value === key)?.label || "Profile";
