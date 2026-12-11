import { useEffect } from "react";

export function useBodyClass(className, htmlClassName = className) {
  useEffect(() => {
    if (className) {
      document.body.classList.add(className);
    }
    if (htmlClassName) {
      document.documentElement.classList.add(htmlClassName);
    }
    return () => {
      if (className) {
        document.body.classList.remove(className);
      }
      if (htmlClassName) {
        document.documentElement.classList.remove(htmlClassName);
      }
    };
  }, [className, htmlClassName]);
}
