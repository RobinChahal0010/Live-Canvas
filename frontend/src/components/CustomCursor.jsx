import React, { useEffect, useRef } from "react";
import { useCursor } from "../context/CursorContext";

export default function CustomCursor() {
  const { cursorStyle } = useCursor();
  const cursorRef = useRef(null);

  useEffect(() => {
    const el = cursorRef.current;
    if (!el) return;

    const handlePointerMove = (e) => {
      el.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
      el.style.display = "flex";
    };

    const handleMouseLeave = () => {
      el.style.display = "none";
    };

    const handleMouseEnter = () => {
      el.style.display = "flex";
    };

    document.addEventListener("pointermove", handlePointerMove);
    document.addEventListener("mouseleave", handleMouseLeave);
    document.addEventListener("mouseenter", handleMouseEnter);

    return () => {
      document.removeEventListener("pointermove", handlePointerMove);
      document.removeEventListener("mouseleave", handleMouseLeave);
      document.removeEventListener("mouseenter", handleMouseEnter);
    };
  }, []);

  return (
    <div
      ref={cursorRef}
      id="customCursor"
      className={`custom-cursor${cursorStyle.showLabel ? " show-label" : ""}`}
      style={{ color: cursorStyle.color || "#111", display: "none" }}
    >
      <svg className="cursor-pointer" viewBox="0 0 24 24" fill="none">
        <path
          d="M4.15 2.5 L20.35 11.2 L12.8 12.8 L11.2 20.35 Z"
          fill="currentColor"
          stroke="white"
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
      <div
        className="cursor-label"
        id="cursorLabel"
        style={{ backgroundColor: cursorStyle.color || "#111" }}
      >
        {cursorStyle.label}
      </div>
    </div>
  );
}
