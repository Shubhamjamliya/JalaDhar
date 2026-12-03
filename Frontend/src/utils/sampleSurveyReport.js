/**
 * Single source of truth for the sample Jaladhaara groundwater survey report
 * used both for the on-screen reference preview and the downloadable PDF.
 */
export const SAMPLE_REPORT_BOOKING = {
    _id: "66f100000000000000SAMPLE",
    createdAt: "2026-10-12T09:30:00.000Z",
    updatedAt: "2026-10-12T16:15:00.000Z",
    purpose: "Borewell Site Selection",
    surveyCategory: "Agriculture Survey",
    landUse: "Agricultural Land",
    village: "Shankarpally",
    mandal: "Shankarpally",
    district: "Rangareddy",
    address: {
        city: "Shankarpally",
        district: "Rangareddy",
        state: "Telangana",
        pincode: "501203"
    },
    user: {
        name: "Ramesh Reddy (Sample Client)"
    },
    vendor: {
        _id: "66f200000000000000EXP001",
        name: "Dr. Arvind Kumar (Sample Expert)",
        qualification: "M.Sc Hydrogeology • Surveyor",
        experience: 9
    },
    report: {
        waterFound: true,
        customerName: "Ramesh Reddy (Sample Client)",
        surveyNumber: "Sy. No. 142/A",
        extent: "4 Acres 15 Guntas",
        purpose: "Borewell Site Selection",
        surveyCategory: "Agriculture Survey",
        landUse: "Agricultural Land",
        expectedFractureDepths: "140 ft, 265 ft, 390 ft",
        existingBorewellDetails: "Neighboring borewell 180 m NE yields ~1.5 inches from 310 ft depth.",
        notes: "Strong vertical fracture anomaly detected between 260–280 ft and secondary deep aquifer zone near 390 ft. Drill vertically with proper surface casing through the weathered granite overburden.",
        geologicalInfo: {
            rockType: "Granite / Granitic Gneiss",
            soilType: "Red Sandy Loam",
            terrainType: "Gentle Slope",
            weatheredZone: "0 – 45 ft"
        },
        surveyRecommendations: {
            recommendedPointNumber: "1",
            expectedYield: "2.5",
            recommendedBoreDepth: "450",
            recommendedCasingDepth: "60",
            latitude: "17.4562",
            longitude: "78.1328"
        },
        drillingInstructions: {
            stopDrillingDepth: "480",
            flushBorewell: true
        },
        images: []
    }
};
