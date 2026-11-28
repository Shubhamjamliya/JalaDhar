import { useEffect, useRef, useCallback, useId } from "react";

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "";

/**
 * PlaceAutocompleteInput - Uses the legacy Autocomplete (with fallback to new API)
 * This component uses Google's legacy Autocomplete for compatibility
 */
export default function PlaceAutocompleteInput({
    onPlaceSelect,
    placeholder = "Search for a location...",
    value = "",
    onChange,
    disabled = false,
    className = "",
    countryRestriction = "in",
    types = ["geocode"]
}) {
    const inputId = useId();
    const inputRef = useRef(null);
    const autocompleteRef = useRef(null);
    const containerRef = useRef(null);
    const initAttemptsRef = useRef(0);
    const onPlaceSelectRef = useRef(onPlaceSelect);
    const pacContainersRef = useRef([]);
    const retryTimerRef = useRef(null);
    const initRef = useRef(null);
    const typesKey = JSON.stringify(types || ["geocode"]);

    useEffect(() => {
        onPlaceSelectRef.current = onPlaceSelect;
    }, [onPlaceSelect]);

    const removeOwnedPacContainers = useCallback(() => {
        pacContainersRef.current.forEach((node) => {
            try {
                node?.remove?.();
            } catch {
                // Ignore DOM removal errors
            }
        });
        pacContainersRef.current = [];
    }, []);

    const initializeAutocomplete = useCallback(() => {
        if (!inputRef.current) {
            // Retry if input is not ready yet
            if (initAttemptsRef.current < 20) {
                initAttemptsRef.current++;
                retryTimerRef.current = setTimeout(() => initRef.current?.(), 100);
            }
            return;
        }

        if (!window.google?.maps?.places) {
            // Retry if Google Maps API is not loaded yet
            if (initAttemptsRef.current < 20) {
                initAttemptsRef.current++;
                retryTimerRef.current = setTimeout(() => initRef.current?.(), 200);
            }
            return;
        }

        // Ensure input is in the DOM
        if (!inputRef.current.isConnected) {
            if (initAttemptsRef.current < 20) {
                initAttemptsRef.current++;
                retryTimerRef.current = setTimeout(() => initRef.current?.(), 100);
            }
            return;
        }

        // Clean up existing autocomplete and its detached .pac-container DOM nodes
        if (autocompleteRef.current) {
            try {
                window.google?.maps?.event?.clearInstanceListeners(autocompleteRef.current);
            } catch {
                // Ignore errors
            }
            autocompleteRef.current = null;
        }
        removeOwnedPacContainers();

        // Initialize autocomplete
        try {
            const parsedTypes = JSON.parse(typesKey);
            const existingContainers = new Set(document.querySelectorAll('.pac-container'));
            const autocomplete = new window.google.maps.places.Autocomplete(inputRef.current, {
                types: parsedTypes,
                componentRestrictions: countryRestriction ? { country: countryRestriction } : undefined,
                fields: ['geometry', 'formatted_address', 'place_id', 'address_components']
            });
            document.querySelectorAll('.pac-container').forEach((node) => {
                if (!existingContainers.has(node)) {
                    pacContainersRef.current.push(node);
                }
            });

            autocomplete.addListener('place_changed', () => {
                const place = autocomplete.getPlace();

                if (!place.geometry || !place.geometry.location) {
                    return;
                }

                // Handle both new and legacy location formats
                let lat, lng;
                if (typeof place.geometry.location.lat === 'function') {
                    lat = place.geometry.location.lat();
                    lng = place.geometry.location.lng();
                } else {
                    lat = place.geometry.location.lat;
                    lng = place.geometry.location.lng;
                }

                if (onPlaceSelectRef.current) {
                    onPlaceSelectRef.current({
                        place: place,
                        lat: lat,
                        lng: lng,
                        formattedAddress: place.formatted_address || '',
                        placeId: place.place_id || '',
                        addressComponents: place.address_components || []
                    });
                }
            });

            autocompleteRef.current = autocomplete;
            initAttemptsRef.current = 0; // Reset attempts on success
        } catch (error) {
            console.error("Error initializing autocomplete:", error);
            // Retry on error
            if (initAttemptsRef.current < 20) {
                initAttemptsRef.current++;
                retryTimerRef.current = setTimeout(() => initRef.current?.(), 300);
            }
        }
    }, [typesKey, countryRestriction, removeOwnedPacContainers]);

    useEffect(() => {
        initRef.current = initializeAutocomplete;
    }, [initializeAutocomplete]);

    useEffect(() => {
        // The Google Maps script is loaded by GoogleMapsProvider (App root).
        // We just need to wait for window.google.maps.places to be ready.
        if (!GOOGLE_MAPS_API_KEY) {
            console.warn("Google Maps API key not set. PlaceAutocompleteInput will work as regular input.");
            return;
        }

        let cancelled = false;
        let waitTimer = null;
        initAttemptsRef.current = 0;

        // Wait for the shared script (loaded by GoogleMapsProvider) to populate window.google
        const waitForMapsAPI = () => {
            if (cancelled) return;
            if (window.google && window.google.maps && window.google.maps.places) {
                waitTimer = setTimeout(() => {
                    if (!cancelled) initializeAutocomplete();
                }, 100);
                return;
            }
            // Poll — the provider loads it asynchronously
            if (initAttemptsRef.current < 50) {
                initAttemptsRef.current++;
                waitTimer = setTimeout(waitForMapsAPI, 150);
            } else {
                console.error("Google Maps Places API did not become available in time");
            }
        };

        waitForMapsAPI();

        return () => {
            cancelled = true;
            if (waitTimer) clearTimeout(waitTimer);
            if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
            if (autocompleteRef.current) {
                try {
                    window.google?.maps?.event?.clearInstanceListeners(autocompleteRef.current);
                } catch {
                    // Ignore errors
                }
                autocompleteRef.current = null;
            }
            removeOwnedPacContainers();
        };
    }, [initializeAutocomplete, removeOwnedPacContainers]);

    // Handle input changes - allow typing while autocomplete is active
    const handleInputChange = (e) => {
        if (onChange) {
            onChange(e);
        }
    };

    // Sync value with input when it changes externally
    useEffect(() => {
        if (inputRef.current && inputRef.current.value !== value) {
            // Only update if the value is different to avoid interfering with autocomplete
            // Don't update if user is currently typing (autocomplete dropdown is open)
            if (document.activeElement !== inputRef.current) {
                inputRef.current.value = value || '';
            }
        }
    }, [value]);

    // Re-initialize autocomplete when disabled state changes
    useEffect(() => {
        if (inputRef.current && autocompleteRef.current) {
            // Autocomplete handles disabled state automatically
            if (disabled) {
                inputRef.current.setAttribute('disabled', 'disabled');
            } else {
                inputRef.current.removeAttribute('disabled');
            }
        }
    }, [disabled]);

    return (
        <div ref={containerRef} className="relative w-full">
            <input
                ref={inputRef}
                type="text"
                placeholder={placeholder}
                defaultValue={value || ''}
                onChange={handleInputChange}
                disabled={disabled}
                className={className}
                autoComplete="off"
                id={`place-autocomplete-${inputId}`}
            />
        </div>
    );
}

