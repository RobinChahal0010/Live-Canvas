import React, { createContext, useCallback, useContext, useState } from "react";

const CursorContext = createContext({
  cursorStyle: { color: "#111", label: "", showLabel: false },
  setCursorStyle: () => {},
  resetCursor: () => {}
});

export function CursorProvider({ children }) {
  const [cursorStyle, setCursorStyleState] = useState({
    color: "#111",
    label: "",
    showLabel: false
  });

  const setCursorStyle = useCallback((next) => {
    setCursorStyleState((prev) => ({ ...prev, ...next }));
  }, []);

  const resetCursor = useCallback(() => {
    setCursorStyleState({ color: "#111", label: "", showLabel: false });
  }, []);

  return (
    <CursorContext.Provider value={{ cursorStyle, setCursorStyle, resetCursor }}>
      {children}
    </CursorContext.Provider>
  );
}

export function useCursor() {
  return useContext(CursorContext);
}
