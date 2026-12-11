export const COLLAB_COLORS = [
  "#9900ff", // Boop Purple
  "#ff0080", // Bubble Pink
  "#0070f3", // Vibrant Blue
  "#10b981", // Emerald Green
  "#ff6600", // Orange
  "#8b5cf6", // Violet
  "#06b6d4", // Cyan
  "#ec4899", // Rose
  "#f59e0b"  // Amber
];

export function getCollabColor(str) {
  if (!str) return COLLAB_COLORS[0];
  let hash = 0;
  const clean = str.trim().toLowerCase();
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return COLLAB_COLORS[hash % COLLAB_COLORS.length];
}

export function getToken() {
  return localStorage.getItem("token");
}

export function getLoggedInUser() {
  try {
    const raw = localStorage.getItem("loggedInUser");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setAuthSession(token, user) {
  localStorage.setItem("token", token);
  localStorage.setItem("loggedInUser", JSON.stringify(user));
}

export function clearAuthSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("loggedInUser");
}

export function clearLegacyBoardStorage() {
  try {
    localStorage.removeItem("savedBoards");
    const keysToRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith("liveCanvasDocument_")) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
  } catch {
    // ignore storage errors
  }
}

export function getUserProfilePicIdx() {
  let idx = localStorage.getItem("userProfilePicIdx");
  if (!idx) {
    idx = String(Math.floor(Math.random() * 5) + 1);
    localStorage.setItem("userProfilePicIdx", idx);
  }
  return idx;
}

export async function verifySession() {
  const token = getToken();
  if (!token) return null;

  try {
    const response = await fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.ok) {
      const data = await response.json();
      if (data?.user) {
        localStorage.setItem("loggedInUser", JSON.stringify(data.user));
        return data.user;
      }
      return getLoggedInUser() || { name: "User", email: "" };
    }
    clearAuthSession();
    return null;
  } catch {
    return null;
  }
}

export function normalizeInternalRedirect(redirectParam, fallback = "/saved") {
  if (!redirectParam || typeof redirectParam !== "string") return fallback;
  const trimmed = redirectParam.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    // Support legacy relative paths like saved.html or index.html?board=XYZ
    if (/^[a-zA-Z0-9_-]+\.html(\?.*)?$/.test(trimmed)) {
      return `/${trimmed}`;
    }
    return fallback;
  }
  return trimmed;
}
