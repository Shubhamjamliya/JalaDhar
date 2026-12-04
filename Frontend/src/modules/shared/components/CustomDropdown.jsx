import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { IoChevronDownOutline, IoCheckmarkOutline, IoSearchOutline } from "react-icons/io5";

export default function CustomDropdown({
  options = [],
  value,
  onChange,
  label,
  name,
  placeholder = "Select an option",
  disabled = false,
  required = false,
  className = "",
  triggerClassName = "",
  menuClassName = "",
  activeColor = "blue", // "blue" | "teal" | "green" | "indigo" | "emerald" | "orange"
  size = "md", // "xs" | "sm" | "md"
  isInline = false, // If true, menu expands in-flow inside parent containers/modals instead of floating portal
  searchable = false,
  searchPlaceholder = "Search..."
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [menuStyle, setMenuStyle] = useState(null);
  const dropdownRef = useRef(null);
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const computeMenuStyle = useCallback(() => {
    if (!triggerRef.current || isInline) return null;
    const rect = triggerRef.current.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    if (rect.bottom < 0 || rect.top > viewportH) {
      return null;
    }

    const margin = 8;
    const gap = 6;
    const spaceBelow = viewportH - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUpward = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      120,
      Math.min(248, (openUpward ? spaceAbove : spaceBelow) - gap)
    );

    const minMenuWidth = Math.max(rect.width, 160);
    const maxMenuWidth = Math.max(rect.width, Math.min(viewportW - margin * 2, 360));
    const alignRight =
      rect.left + minMenuWidth > viewportW - margin &&
      rect.right <= viewportW - margin;

    return {
      position: "fixed",
      top: openUpward ? "auto" : `${rect.bottom + gap}px`,
      bottom: openUpward ? `${viewportH - rect.top + gap}px` : "auto",
      left: alignRight ? "auto" : `${Math.max(margin, rect.left)}px`,
      right: alignRight ? `${Math.max(margin, viewportW - rect.right)}px` : "auto",
      minWidth: `${rect.width}px`,
      maxWidth: `${maxMenuWidth}px`,
      width: "max-content",
      maxHeight: `${maxHeight}px`,
      zIndex: 9999,
    };
  }, [isInline]);

  const closeMenu = useCallback(() => {
    setIsOpen(false);
    setSearchQuery("");
    setMenuStyle(null);
  }, []);

  const updateMenuPosition = useCallback(() => {
    if (isInline) return;
    const nextStyle = computeMenuStyle();
    if (!nextStyle) {
      closeMenu();
      return;
    }
    setMenuStyle(nextStyle);
  }, [isInline, computeMenuStyle, closeMenu]);

  // Close dropdown on outside click/touch, Escape key, or reposition on scroll/resize
  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(event) {
      const inTrigger = dropdownRef.current && dropdownRef.current.contains(event.target);
      const inMenu = menuRef.current && menuRef.current.contains(event.target);
      if (!inTrigger && !inMenu) {
        closeMenu();
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        closeMenu();
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("touchstart", handleClickOutside, { passive: true });
    document.addEventListener("keydown", handleKeyDown);

    if (!isInline) {
      window.addEventListener("scroll", updateMenuPosition, true);
      window.addEventListener("resize", updateMenuPosition);
    }

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("touchstart", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
      if (!isInline) {
        window.removeEventListener("scroll", updateMenuPosition, true);
        window.removeEventListener("resize", updateMenuPosition);
      }
    };
  }, [isOpen, isInline, closeMenu, updateMenuPosition]);

  const selectedOption = options.find((opt) => opt.value === value);
  const visibleOptions = searchable && searchQuery.trim()
    ? options.filter((opt) =>
        String(opt.label ?? "").toLowerCase().includes(searchQuery.trim().toLowerCase())
      )
    : options;

  // Styling maps based on activeColor
  const focusRingStyles = {
    blue: "border-[#0A84FF] ring-4 ring-blue-50",
    teal: "border-teal-500 ring-4 ring-teal-50",
    green: "border-green-500 ring-4 ring-green-50",
    indigo: "border-indigo-500 ring-4 ring-indigo-50",
    emerald: "border-emerald-500 ring-4 ring-emerald-50",
    orange: "border-orange-500 ring-4 ring-orange-50",
  }[activeColor] || "border-[#0A84FF] ring-4 ring-blue-50";

  const selectedItemStyles = {
    blue: "bg-blue-50 text-blue-700 font-bold",
    teal: "bg-teal-50 text-teal-700 font-bold",
    green: "bg-green-50 text-green-700 font-bold",
    indigo: "bg-indigo-50 text-indigo-700 font-bold",
    emerald: "bg-emerald-50 text-emerald-700 font-bold",
    orange: "bg-orange-50 text-orange-700 font-bold",
  }[activeColor] || "bg-blue-50 text-blue-700 font-bold";

  const checkmarkStyles = {
    blue: "text-blue-600",
    teal: "text-teal-600",
    green: "text-green-600",
    indigo: "text-indigo-600",
    emerald: "text-emerald-600",
    orange: "text-orange-600",
  }[activeColor] || "text-blue-600";

  const chevronActiveColor = {
    blue: "text-blue-500",
    teal: "text-teal-500",
    green: "text-green-500",
    indigo: "text-indigo-500",
    emerald: "text-emerald-500",
    orange: "text-orange-500",
  }[activeColor] || "text-blue-500";

  const heightStyle = {
    xs: "h-8 text-xs px-2.5 rounded-xl",
    sm: "h-10 text-xs px-3 rounded-xl",
    md: "h-12 text-sm px-4 rounded-2xl",
  }[size] || "h-12 text-sm px-4 rounded-2xl";

  const menuBody = (
    <div
      ref={menuRef}
      role="listbox"
      style={!isInline && menuStyle ? menuStyle : undefined}
      className={
        isInline
          ? `relative z-10 w-full mt-2 bg-slate-50/70 border border-slate-200/80 rounded-2xl max-h-56 overflow-y-auto overflow-x-hidden custom-scrollbar ${menuClassName}`
          : `bg-white border border-slate-200/90 rounded-2xl shadow-[0_14px_38px_-10px_rgba(15,23,42,0.22)] overflow-y-auto overflow-x-hidden custom-scrollbar ${menuClassName}`
      }
    >
      {searchable && (
        <div className="sticky top-0 z-10 bg-white p-1.5 border-b border-slate-100">
          <div className="relative">
            <IoSearchOutline className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onClick={(e) => e.stopPropagation()}
              placeholder={searchPlaceholder}
              className="w-full pl-7 pr-2.5 py-1.5 text-xs rounded-lg border border-slate-200 focus:border-blue-500 outline-none"
            />
          </div>
        </div>
      )}
      <div className="p-1.5 space-y-0.5">
        {visibleOptions.map((option) => {
          const isSelected = value === option.value;
          const isOptDisabled = Boolean(option.disabled);
          return (
            <div
              key={String(option.value)}
              role="option"
              aria-selected={isSelected}
              aria-disabled={isOptDisabled}
              onClick={() => {
                if (isOptDisabled) return;
                if (name) {
                  onChange({ target: { name, value: option.value } });
                } else {
                  onChange(option.value);
                }
                closeMenu();
              }}
              className={`px-3 py-2 text-xs font-semibold rounded-xl transition-all flex items-center justify-between gap-2
                ${isOptDisabled
                  ? "text-slate-400 bg-slate-50/50 cursor-not-allowed"
                  : isSelected
                  ? `${selectedItemStyles} cursor-pointer`
                  : "text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
                }
              `}
            >
              <span className="truncate">{option.label}</span>
              <span className="flex items-center gap-1.5 shrink-0">
                {option.badge && (
                  <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">
                    {option.badge}
                  </span>
                )}
                {isSelected && <IoCheckmarkOutline className={`text-base ${checkmarkStyles}`} />}
              </span>
            </div>
          );
        })}
        {visibleOptions.length === 0 && (
          <div className="px-4 py-3 text-xs text-slate-400 text-center italic">
            No matching options
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className={`relative min-w-0 ${className}`} ref={dropdownRef}>
      {label && (
        <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
          {label}
        </label>
      )}

      {required && (
        <input
          tabIndex={-1}
          aria-hidden="true"
          required
          value={value ?? ""}
          onChange={() => {}}
          className="sr-only"
        />
      )}

      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        onClick={() => {
          if (disabled) return;
          if (isOpen) {
            closeMenu();
          } else {
            if (!isInline) {
              setMenuStyle(computeMenuStyle());
            }
            setIsOpen(true);
          }
        }}
        disabled={disabled}
        className={`w-full ${heightStyle} text-left text-slate-800 border flex items-center justify-between transition-all duration-200 bg-white shadow-2xs
          ${isOpen ? focusRingStyles : 'border-slate-200/90 hover:border-slate-300'}
          ${disabled ? 'bg-slate-50 cursor-not-allowed opacity-75' : 'cursor-pointer'}
          ${triggerClassName}
        `}
      >
        <span className={`truncate ${!selectedOption ? 'text-slate-400 font-normal' : 'font-semibold'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <IoChevronDownOutline
          className={`text-slate-400 text-sm shrink-0 ml-2 transition-transform duration-200 ${isOpen ? `rotate-180 ${chevronActiveColor}` : ''}`}
        />
      </button>

      {isOpen && !disabled && (
        isInline
          ? menuBody
          : typeof document !== "undefined" && menuStyle
            ? createPortal(menuBody, document.body)
            : null
      )}
    </div>
  );
}
