import React, { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { io } from "socket.io-client";
import { useBodyClass } from "../hooks/useBodyClass";
import { useCursor } from "../context/CursorContext";
import {
  clearAuthSession,
  getCollabColor,
  getLoggedInUser,
  getToken,
  getUserProfilePicIdx
} from "../utils/auth";
import "../styles/canvas.css";

const WORLD_GRID_SIZE = 28;
const MAX_HISTORY = 50;
const CURSOR_EMIT_INTERVAL = 25;
const VALID_CANVAS_STYLES = ["blank", "grid", "dots", "lines"];
const COLOR_SWATCHES = [
  { color: "#172033", label: "Black" },
  { color: "#ef4444", label: "Red" },
  { color: "#f59e0b", label: "Orange" },
  { color: "#22c55e", label: "Green" },
  { color: "#3b82f6", label: "Blue" },
  { color: "#8b5cf6", label: "Purple" }
];

function normalizeCanvasStyle(style) {
  const safeStyle =
    typeof style === "string" ? style.trim().toLowerCase() : "blank";
  if (safeStyle === "plain") return "blank";
  return VALID_CANVAS_STYLES.includes(safeStyle) ? safeStyle : "blank";
}

function getSavedBoardCanvasStyle(boardId) {
  if (!boardId) return "blank";
  try {
    const savedBoards = JSON.parse(localStorage.getItem("savedBoards") || "[]");
    const board = savedBoards.find(
      (item) =>
        String(item?.id || "").toUpperCase() === String(boardId).toUpperCase()
    );
    return typeof board?.canvasStyle === "string" ? board.canvasStyle : "blank";
  } catch {
    return "blank";
  }
}

function getInitialBoardName(boardId) {
  const name = sessionStorage.getItem("currentBoardName");
  if (name && name.trim()) return name.trim();
  try {
    const saved = JSON.parse(localStorage.getItem("savedBoards") || "[]");
    const found = saved.find(
      (b) => String(b.id || "").toUpperCase() === String(boardId || "").toUpperCase()
    );
    if (found?.name?.trim()) return found.name.trim();
  } catch {
    // ignore
  }
  return boardId ? `Board ${boardId}` : "Untitled Board";
}

function generateObjectId() {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 10)}`;
}

function isSafeUploadUrl(src) {
  return typeof src === "string" && src.startsWith("/uploads/");
}

function isSafeImageSrc(src) {
  return (
    isSafeUploadUrl(src) ||
    (typeof src === "string" && src.startsWith("data:image/"))
  );
}

async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }

  const input = document.createElement("textarea");
  input.value = text;
  input.setAttribute("readonly", "");
  input.style.position = "fixed";
  input.style.opacity = "0";
  document.body.appendChild(input);
  input.select();

  let copied = false;
  try {
    copied = document.execCommand("copy");
  } finally {
    input.remove();
  }
  return copied;
}

export default function CanvasPage() {
  useBodyClass("page-canvas");
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { setCursorStyle, resetCursor } = useCursor();

  const boardId =
    searchParams.get("board") || sessionStorage.getItem("currentBoardId");

  const [loggedInUser] = useState(() => getLoggedInUser());
  const [profileIdx] = useState(() => getUserProfilePicIdx());
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const [activeTool, setActiveTool] = useState("pen");
  const [brushColor, setBrushColor] = useState("#172033");
  const [brushSize, setBrushSize] = useState(4);
  const [zoomDisplay, setZoomDisplay] = useState(100);
  const [titleValue, setTitleValue] = useState(() =>
    getInitialBoardName(boardId)
  );
  const [copiedBoardCode, setCopiedBoardCode] = useState(false);

  const [popoverOpen, setPopoverOpen] = useState(false);
  const [popoverTool, setPopoverTool] = useState("pen");
  const [popoverTop, setPopoverTop] = useState(120);

  const [collaborators, setCollaborators] = useState([]);
  const [tooltip, setTooltip] = useState({
    visible: false,
    text: "",
    color: "#111",
    left: 0,
    top: 0
  });

  // DOM refs
  const canvasRef = useRef(null);
  const notebookPageRef = useRef(null);
  const paperBackgroundRef = useRef(null);
  const objectLayerRef = useRef(null);
  const canvasPointersRef = useRef(null);
  const viewportRef = useRef(null);
  const titleInputRef = useRef(null);
  const popoverRef = useRef(null);
  const userAvatarBtnRef = useRef(null);

  const drawBtnRef = useRef(null);
  const eraserBtnRef = useRef(null);
  const highlighterBtnRef = useRef(null);
  const selectToolRef = useRef(null);
  const textBtnRef = useRef(null);

  // Mutable live values read by the imperative canvas engine
  const brushColorRef = useRef(brushColor);
  const brushSizeRef = useRef(brushSize);
  const titleValueRef = useRef(titleValue);
  brushColorRef.current = brushColor;
  brushSizeRef.current = brushSize;
  titleValueRef.current = titleValue;

  // Exposed imperative actions from engine effect
  const engineActionsRef = useRef({});

  // Redirect if no board query param
  useEffect(() => {
    document.title = "LiveCanvas";
    if (!searchParams.has("board")) {
      navigate("/", { replace: true });
    }
  }, [navigate, searchParams]);

  // Sync local collaborative "Me" cursor
  useEffect(() => {
    const userName =
      loggedInUser?.name || loggedInUser?.email?.split("@")[0] || "Me";
    const color = getCollabColor(userName);
    setCursorStyle({ color, label: "Me", showLabel: true });
    return () => {
      resetCursor();
    };
  }, [loggedInUser, resetCursor, setCursorStyle]);

  // Auto-resize document title input width
  const resizeDocumentTitle = (value) => {
    const titleInput = titleInputRef.current;
    if (!titleInput) return;
    const measureCanvas = document.createElement("canvas");
    const context = measureCanvas.getContext("2d");
    const styles = window.getComputedStyle(titleInput);
    context.font = `${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
    const text = value || titleInput.placeholder || "Board name";
    titleInput.style.width = `${Math.min(
      260,
      Math.max(18, Math.ceil(context.measureText(text).width + 8))
    )}px`;
  };

  useEffect(() => {
    resizeDocumentTitle(titleValue);
  }, [titleValue]);

  // Close user menu on outside click
  useEffect(() => {
    const onDocClick = (e) => {
      if (userAvatarBtnRef.current && !userAvatarBtnRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener("click", onDocClick);
    return () => document.removeEventListener("click", onDocClick);
  }, []);

  // Close tool settings popover on outside pointerdown
  useEffect(() => {
    const onDocPointerDown = (e) => {
      if (
        popoverOpen &&
        popoverRef.current &&
        !popoverRef.current.contains(e.target) &&
        !e.target.closest("#drawBtn, #highlighterBtn, #eraserBtn, #textBtn")
      ) {
        setPopoverOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, [popoverOpen]);

  // Main Canvas + ObjectLayer + Socket.IO Engine
  useEffect(() => {
    if (!searchParams.has("board") || !boardId) return;

    const token = getToken();
    if (!token) {
      clearAuthSession();
      navigate(
        `/login?redirect=${encodeURIComponent(location.pathname + location.search)}`,
        { replace: true }
      );
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    const notebookPage = notebookPageRef.current;
    const paperBackground = paperBackgroundRef.current;
    const objectLayer = objectLayerRef.current;
    const canvasPointers = canvasPointersRef.current;
    const canvasViewport = viewportRef.current;

    if (!canvas || !ctx || !notebookPage || !objectLayer || !canvasViewport) {
      return;
    }

    let currentUsername = loggedInUser?.name || "User";
    const savedBoardCanvasStyle = getSavedBoardCanvasStyle(boardId);
    const userAvatarMap = new Map();
    let lastKnownUsersList = [];

    let socket = null;
    let camera = { x: 0, y: 0, initialized: false };
    let zoom = 100;
    let isPanningCanvas = false;
    let panStart = null;

    let currentTool = "pen";
    let isDrawing = false;
    let lastX = 0;
    let lastY = 0;
    let currentStroke = [];
    let activePointerId = null;

    let undoStack = [];
    let redoStack = [];
    let isApplyingRemoteState = false;
    let serverReady = false;
    let pages = [{ drawings: [], objects: [] }];
    let currentPage = 0;
    let currentCanvasStyle = "blank";

    let selectedCanvasObject = null;
    let resizeOverlay = null;
    let objectControls = null;
    let syncTimer = null;
    let nudgeTimer = null;
    let remoteDrawSaveTimer = null;
    let lastCursorEmit = 0;

    const remoteCursorMap = new Map();
    const documentDragCleanups = [];

    const getDocumentKey = () =>
      boardId ? `liveCanvasDocument_${boardId}` : null;

    const getUserAvatarIdx = (name, fallbackIdx = 0) => {
      if (!name) return "1";
      const clean = name.trim().toLowerCase();
      if (userAvatarMap.has(clean)) return userAvatarMap.get(clean);

      if (
        (loggedInUser &&
          (clean === (loggedInUser.name || "").toLowerCase() ||
            clean === (loggedInUser.email || "").toLowerCase())) ||
        clean === currentUsername.toLowerCase()
      ) {
        const stored = getUserProfilePicIdx();
        userAvatarMap.set(clean, stored);
        return stored;
      }

      let hash = 0;
      for (let i = 0; i < clean.length; i++) {
        hash = (hash * 37 + clean.charCodeAt(i) * 19) >>> 0;
      }
      let assigned = ((hash + Number(fallbackIdx || 0)) % 5) + 1;
      const myIdx = Number(getUserProfilePicIdx() || 1);
      if (assigned === myIdx) assigned = (myIdx % 5) + 1;
      const assignedStr = String(assigned);
      userAvatarMap.set(clean, assignedStr);
      return assignedStr;
    };

    const updateCollaboratorsList = (users = []) => {
      lastKnownUsersList = users;
      if (!Array.isArray(users)) {
        setCollaborators([]);
        return;
      }
      const userMap = new Map();
      const myName = (currentUsername || "").trim().toLowerCase();
      const loggedName = loggedInUser?.name
        ? loggedInUser.name.trim().toLowerCase()
        : "";
      const loggedEmail = loggedInUser?.email
        ? loggedInUser.email.trim().toLowerCase()
        : "";

      users.forEach((u, idx) => {
        if (!u) return;
        const name = typeof u === "string" ? u.trim() : (u.username || "").trim();
        if (!name) return;
        const cleanLower = name.toLowerCase();
        if (
          cleanLower === myName ||
          (loggedName && cleanLower === loggedName) ||
          (loggedEmail && cleanLower === loggedEmail)
        ) {
          return;
        }
        let pic =
          typeof u === "object" && u.profileIdx ? String(u.profileIdx) : null;
        if (pic) {
          userAvatarMap.set(cleanLower, pic);
        } else {
          pic = getUserAvatarIdx(name, idx);
        }
        if (!userMap.has(name)) {
          userMap.set(name, pic);
        }
      });

      setCollaborators(
        Array.from(userMap.entries()).map(([name, picIdx]) => ({
          name,
          picIdx,
          color: getCollabColor(name)
        }))
      );
    };

    const setupCanvas = () => {
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#172033";
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    const updateInfiniteBackground = () => {
      if (!paperBackground) return;
      const scale = zoom / 100;
      const size = WORLD_GRID_SIZE * scale;
      const offset = (value) => ((value % size) + size) % size;

      paperBackground.style.backgroundColor =
        paperBackground.dataset.backgroundColor || "#ffffff";
      paperBackground.style.backgroundImage =
        paperBackground.dataset.backgroundImage || "none";

      if (currentCanvasStyle === "lines") {
        paperBackground.style.backgroundSize = `100% ${size}px`;
        paperBackground.style.backgroundPosition = `0 ${offset(camera.y)}px`;
      } else if (
        currentCanvasStyle === "grid" ||
        currentCanvasStyle === "dots"
      ) {
        paperBackground.style.backgroundSize = `${size}px ${size}px`;
        paperBackground.style.backgroundPosition = `${offset(camera.x)}px ${offset(
          camera.y
        )}px`;
      } else {
        paperBackground.style.backgroundSize = "auto";
        paperBackground.style.backgroundPosition = "0 0";
      }
    };

    const renderSegment = (segment) => {
      if (!segment) return;
      const tool = segment.tool || "pen";
      let lineWidth = Number(segment.lineWidth || 4);
      let alpha = 1;

      if (tool === "eraser") {
        ctx.globalCompositeOperation = "destination-out";
        lineWidth *= 2;
      } else if (tool === "highlighter") {
        alpha = 0.28;
        lineWidth *= 3;
      } else if (tool === "lightPen") {
        alpha = 0.18;
        lineWidth *= 1.5;
      }

      ctx.globalAlpha = alpha;
      ctx.strokeStyle = segment.color || "#172033";
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(segment.x1, segment.y1);
      ctx.lineTo(segment.x2, segment.y2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    const renderWorld = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const scale = zoom / 100;
      ctx.setTransform(scale, 0, 0, scale, camera.x, camera.y);

      const page = pages[currentPage];
      if (page?.legacyImage) {
        ctx.drawImage(page.legacyImage, 0, 0);
      }
      (page?.drawings || []).forEach(renderSegment);

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      setupCanvas();
    };

    const restoreCanvas = (data) => {
      if (!data) {
        renderWorld();
        return;
      }
      const image = new Image();
      image.onload = () => {
        if (pages[currentPage]) {
          pages[currentPage].legacyImage = image;
        }
        renderWorld();
      };
      image.src = data;
    };

    const applyCanvasStyle = (style, sync = true) => {
      currentCanvasStyle = normalizeCanvasStyle(style);

      if (sync && boardId) {
        try {
          const savedBoards = JSON.parse(
            localStorage.getItem("savedBoards") || "[]"
          );
          const board = savedBoards.find(
            (item) =>
              String(item?.id || "").toUpperCase() ===
              String(boardId).toUpperCase()
          );
          if (board && board.canvasStyle !== currentCanvasStyle) {
            board.canvasStyle = currentCanvasStyle;
            localStorage.setItem("savedBoards", JSON.stringify(savedBoards));
          }
        } catch {
          // ignore
        }
      }

      notebookPage.setAttribute("data-canvas-style", currentCanvasStyle);

      if (paperBackground) {
        const styles = {
          blank: {
            backgroundColor: "#fff",
            backgroundImage: "none"
          },
          grid: {
            backgroundColor: "#fffdf5",
            backgroundImage:
              "linear-gradient(rgba(120,155,190,0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(120,155,190,0.16) 1px, transparent 1px)"
          },
          dots: {
            backgroundColor: "#fffdf5",
            backgroundImage:
              "radial-gradient(circle, rgba(120,155,190,0.35) 1.25px, transparent 1.35px)"
          },
          lines: {
            backgroundColor: "#fffdf5",
            backgroundImage:
              "repeating-linear-gradient(to bottom, rgba(120,155,190,0.18) 0, rgba(120,155,190,0.18) 1px, transparent 1px, transparent 28px)"
          }
        };
        const selected = styles[currentCanvasStyle] || styles.lines;
        paperBackground.dataset.backgroundColor = selected.backgroundColor;
        paperBackground.dataset.backgroundImage = selected.backgroundImage;
        updateInfiniteBackground();
      }

      if (sync && socket?.connected) {
        socket.emit("canvas-style-change", { style: currentCanvasStyle });
      }
    };

    const getMousePosition = (e) => {
      const rect = canvas.getBoundingClientRect();
      const scale = zoom / 100;
      return {
        x: (e.clientX - rect.left - camera.x) / scale,
        y: (e.clientY - rect.top - camera.y) / scale
      };
    };

    const getObjectData = (element) => {
      if (!element) return null;
      return {
        id: element.dataset.objectId,
        type: element.dataset.type || "object",
        x: Number(element.dataset.worldX ?? parseFloat(element.style.left) ?? 0),
        y: Number(element.dataset.worldY ?? parseFloat(element.style.top) ?? 0),
        width: element.offsetWidth,
        height: element.offsetHeight,
        text: ["sticky", "text"].includes(element.dataset.type)
          ? element.textContent
          : "",
        color: element.style.color || "",
        fontSize: element.style.fontSize || "",
        fontFamily: element.style.fontFamily || "",
        src: element.dataset.src || null,
        name: element.dataset.name || "",
        mimetype: element.dataset.mimetype || "",
        annotations: (() => {
          try {
            return JSON.parse(element.dataset.annotations || "[]");
          } catch {
            return [];
          }
        })()
      };
    };

    const saveCurrentPage = () => {
      if (!pages[currentPage]) return;
      pages[currentPage].drawings ||= [];
      pages[currentPage].objects = Array.from(objectLayer.children || [])
        .filter((el) => el.dataset.objectId)
        .map(getObjectData)
        .filter(Boolean);
    };

    const saveLocalCache = () => {
      const key = getDocumentKey();
      if (!key) return;
      try {
        saveCurrentPage();
        const currentTitle =
          titleInputRef.current?.value ||
          titleValueRef.current ||
          getInitialBoardName(boardId);

        const data = {
          boardId,
          pages,
          currentPage,
          zoom,
          title: currentTitle,
          canvasStyle: currentCanvasStyle,
          savedAt: Date.now()
        };

        localStorage.setItem(key, JSON.stringify(data));

        if (boardId) {
          try {
            const boards = JSON.parse(
              localStorage.getItem("savedBoards") || "[]"
            );
            const idx = boards.findIndex((b) => b.id === boardId);
            if (idx !== -1) {
              boards[idx].name = currentTitle;
              boards[idx].updated = Date.now();
              localStorage.setItem("savedBoards", JSON.stringify(boards));
            } else {
              boards.unshift({
                id: boardId,
                name: currentTitle,
                created: Date.now(),
                updated: Date.now()
              });
              localStorage.setItem("savedBoards", JSON.stringify(boards));
            }
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      }
    };

    const getBoardState = () => {
      saveCurrentPage();
      return {
        boardId,
        pages,
        currentPage,
        canvasStyle: currentCanvasStyle,
        title:
          titleInputRef.current?.value ||
          titleValueRef.current ||
          getInitialBoardName(boardId)
      };
    };

    const scheduleServerStateSync = () => {
      saveLocalCache();
      if (!socket?.connected || isApplyingRemoteState) return;
      clearTimeout(syncTimer);
      syncTimer = setTimeout(() => {
        const state = getBoardState();
        socket.emit("save-board-state", state);
        socket.emit("document-state", state);
      }, 250);
    };

    const saveState = () => {
      if (isApplyingRemoteState) return;
      undoStack.push(structuredClone(pages[currentPage]?.drawings || []));
      if (undoStack.length > MAX_HISTORY) undoStack.shift();
      redoStack = [];
    };

    const redrawFileAnnotations = (
      wrapper,
      annotCanvas = wrapper?.querySelector(".file-annotation-canvas"),
      pageIndex = 0
    ) => {
      if (!annotCanvas) return;
      const aCtx = annotCanvas.getContext("2d");
      aCtx.clearRect(0, 0, annotCanvas.width, annotCanvas.height);

      let annotations = [];
      try {
        annotations = JSON.parse(wrapper.dataset.annotations || "[]");
      } catch {
        annotations = [];
      }

      for (const stroke of annotations) {
        if ((stroke.pageIndex || 0) !== pageIndex) continue;
        if (!Array.isArray(stroke.points) || stroke.points.length < 2) continue;

        aCtx.save();
        aCtx.beginPath();
        aCtx.strokeStyle = stroke.color || "#172033";
        const displayWidth =
          annotCanvas.getBoundingClientRect().width || annotCanvas.width;
        aCtx.lineWidth = (stroke.width || 3) * (annotCanvas.width / displayWidth);
        aCtx.lineCap = "round";
        aCtx.lineJoin = "round";
        aCtx.globalAlpha = stroke.tool === "highlighter" ? 0.3 : 1;
        aCtx.globalCompositeOperation =
          stroke.tool === "eraser" ? "destination-out" : "source-over";

        stroke.points.forEach((pt, index) => {
          const px = pt.x * annotCanvas.width;
          const py = pt.y * annotCanvas.height;
          if (index === 0) aCtx.moveTo(px, py);
          else aCtx.lineTo(px, py);
        });
        aCtx.stroke();
        aCtx.restore();
      }
    };

    const refreshImageAnnotationResolution = () => {
      const pixelRatio = Math.max(window.devicePixelRatio || 1, 1);
      objectLayer
        .querySelectorAll('[data-type="image"] .file-annotation-canvas')
        .forEach((annotCanvas) => {
          const rect = annotCanvas.getBoundingClientRect();
          const width = Math.max(1, Math.round(rect.width * pixelRatio));
          const height = Math.max(1, Math.round(rect.height * pixelRatio));
          if (annotCanvas.width === width && annotCanvas.height === height)
            return;
          annotCanvas.width = width;
          annotCanvas.height = height;
          redrawFileAnnotations(
            annotCanvas.closest('[data-type="image"]'),
            annotCanvas
          );
        });
    };

    const prepareFileCardForSizing = (el) => {
      el.style.boxSizing = "border-box";
      el.style.maxWidth = "none";
    };

    const setFileCardScale = (el, fontPx) => {
      const f = Math.max(4, fontPx);
      const r = f / 14;
      el.style.fontSize = `${f}px`;
      el.style.padding = `${12 * r}px ${16 * r}px`;
      el.style.borderRadius = `${10 * r}px`;
    };

    const commitObjectChange = (el) => {
      const data = getObjectData(el);
      if (data && socket?.connected) {
        socket.emit("object-update", data);
      }
      saveLocalCache();
      scheduleServerStateSync();
    };

    const deleteSelectedCanvasObject = () => {
      if (
        !selectedCanvasObject ||
        !["image", "text", "sticky", "file"].includes(
          selectedCanvasObject.dataset.type
        )
      ) {
        return;
      }
      const id = selectedCanvasObject.dataset.objectId;
      selectedCanvasObject.remove();
      selectedCanvasObject = null;
      updateResizeOverlay();

      if (socket?.connected && id) {
        socket.emit("object-delete", { objectId: id, id });
      }
      saveLocalCache();
      scheduleServerStateSync();
    };

    const scaleSelectedImage = (factor) => {
      const el = selectedCanvasObject;
      const isFile = el?.dataset.type === "file";
      if (!el || (el.dataset.type !== "image" && !isFile)) return;

      const oldW = el.offsetWidth || 1;
      const oldH = el.offsetHeight || 1;
      const minW = isFile ? 80 : 40;
      const newW = Math.max(minW, Math.min(4000, oldW * factor));
      const newH = newW * (oldH / oldW);

      if (isFile) {
        prepareFileCardForSizing(el);
        setFileCardScale(
          el,
          (parseFloat(el.style.fontSize) || 14) * (newW / oldW)
        );
      }

      const left = (parseFloat(el.style.left) || 0) - (newW - oldW) / 2;
      const top = (parseFloat(el.style.top) || 0) - (newH - oldH) / 2;

      el.style.width = `${newW}px`;
      el.style.height = `${newH}px`;
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
      el.dataset.worldX = left;
      el.dataset.worldY = top;

      updateResizeOverlay();
      commitObjectChange(el);
    };

    const getObjectControls = () => {
      if (objectControls && objectControls.isConnected) return objectControls;

      const bar = document.createElement("div");
      bar.id = "objectControls";
      bar.style.position = "fixed";
      bar.style.display = "none";
      bar.style.gap = "6px";
      bar.style.padding = "6px";
      bar.style.background = "#ffffff";
      bar.style.border = "1px solid #d8dee9";
      bar.style.borderRadius = "10px";
      bar.style.boxShadow = "0 6px 20px rgba(0,0,0,0.15)";
      bar.style.zIndex = "10000";

      bar.addEventListener("mousedown", (e) => e.stopPropagation());

      const addButton = (iconClass, title, onClick) => {
        const button = document.createElement("button");
        button.type = "button";
        button.title = title;
        button.innerHTML = `<i class="${iconClass}"></i>`;
        button.style.width = "34px";
        button.style.height = "34px";
        button.style.border = "none";
        button.style.borderRadius = "8px";
        button.style.background = "#f1f5f9";
        button.style.cursor = "pointer";
        button.style.fontSize = "15px";
        button.addEventListener("click", (e) => {
          e.stopPropagation();
          onClick();
        });
        bar.appendChild(button);
      };

      addButton("fa-solid fa-magnifying-glass-minus", "Zoom out", () =>
        scaleSelectedImage(1 / 1.15)
      );
      addButton("fa-solid fa-magnifying-glass-plus", "Zoom in", () =>
        scaleSelectedImage(1.15)
      );
      addButton("fa-solid fa-trash", "Delete", deleteSelectedCanvasObject);

      document.body.appendChild(bar);
      objectControls = bar;
      return bar;
    };

    const positionObjectControls = (el) => {
      const bar = getObjectControls();
      const rect = el.getBoundingClientRect();
      bar.style.display = "flex";

      const barWidth = bar.offsetWidth || 130;
      const barHeight = bar.offsetHeight || 46;
      let left = rect.left + rect.width / 2 - barWidth / 2;
      let top = rect.top - barHeight - 10;
      if (top < 8) top = rect.bottom + 10;

      left = Math.max(8, Math.min(window.innerWidth - barWidth - 8, left));
      top = Math.max(8, Math.min(window.innerHeight - barHeight - 8, top));

      bar.style.left = `${left}px`;
      bar.style.top = `${top}px`;
    };

    const RESIZE_CURSORS = {
      nw: "nwse-resize",
      se: "nwse-resize",
      ne: "nesw-resize",
      sw: "nesw-resize"
    };

    const startResize = (e, corner) => {
      const el = selectedCanvasObject;
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();

      const start = getMousePosition(e);
      const startW = el.offsetWidth || 1;
      const startH = el.offsetHeight || 1;
      const startLeft = parseFloat(el.style.left) || 0;
      const startTop = parseFloat(el.style.top) || 0;
      const aspect = startW / startH;

      const isFile = el.dataset.type === "file";
      const startFont = parseFloat(el.style.fontSize) || 14;
      if (isFile) prepareFileCardForSizing(el);

      const MIN_WIDTH = isFile ? 80 : 40;
      const MAX_WIDTH = 4000;

      const onMove = (ev) => {
        const p = getMousePosition(ev);
        const dx = p.x - start.x;
        let newW = corner.includes("e") ? startW + dx : startW - dx;
        newW = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, newW));
        const newH = newW / aspect;
        const newLeft = corner.includes("w")
          ? startLeft + (startW - newW)
          : startLeft;
        const newTop = corner.includes("n")
          ? startTop + (startH - newH)
          : startTop;

        if (isFile) {
          setFileCardScale(el, startFont * (newW / startW));
        }
        el.style.width = `${newW}px`;
        el.style.height = `${newH}px`;
        el.style.left = `${newLeft}px`;
        el.style.top = `${newTop}px`;
        el.dataset.worldX = newLeft;
        el.dataset.worldY = newTop;
        updateResizeOverlay();
      };

      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        commitObjectChange(el);
      };

      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    };

    const getResizeOverlay = () => {
      if (resizeOverlay && resizeOverlay.isConnected) return resizeOverlay;

      const overlay = document.createElement("div");
      overlay.className = "resize-overlay";
      overlay.style.position = "absolute";
      overlay.style.border = "2px solid #3b82f6";
      overlay.style.pointerEvents = "none";
      overlay.style.display = "none";
      overlay.style.zIndex = "9999";
      overlay.style.boxSizing = "border-box";

      ["nw", "ne", "sw", "se"].forEach((corner) => {
        const handle = document.createElement("div");
        handle.className = "resize-handle";
        handle.dataset.corner = corner;
        handle.style.position = "absolute";
        handle.style.background = "#ffffff";
        handle.style.border = "2px solid #3b82f6";
        handle.style.borderRadius = "50%";
        handle.style.boxSizing = "border-box";
        handle.style.pointerEvents = "auto";
        handle.style.cursor = RESIZE_CURSORS[corner];
        handle.addEventListener("mousedown", (e) => startResize(e, corner));
        overlay.appendChild(handle);
      });

      objectLayer.appendChild(overlay);
      resizeOverlay = overlay;
      return overlay;
    };

    function updateResizeOverlay() {
      const el = selectedCanvasObject;
      const visible =
        el &&
        el.isConnected &&
        (el.dataset.type === "image" || el.dataset.type === "file") &&
        currentTool === "select";

      if (!visible) {
        if (resizeOverlay) resizeOverlay.style.display = "none";
        if (objectControls) objectControls.style.display = "none";
        return;
      }

      const overlay = getResizeOverlay();
      const scale = zoom / 100;
      const x = parseFloat(el.style.left) || 0;
      const y = parseFloat(el.style.top) || 0;

      overlay.style.display = "block";
      overlay.style.left = `${x}px`;
      overlay.style.top = `${y}px`;
      overlay.style.width = `${el.offsetWidth}px`;
      overlay.style.height = `${el.offsetHeight}px`;

      const size = 12 / scale;
      const offset = -(size / 2) - 1 / scale;

      overlay.querySelectorAll(".resize-handle").forEach((handle) => {
        handle.style.width = `${size}px`;
        handle.style.height = `${size}px`;
        handle.style.borderWidth = `${2 / scale}px`;
        const c = handle.dataset.corner;
        handle.style.left = c.includes("w") ? `${offset}px` : "auto";
        handle.style.right = c.includes("e") ? `${offset}px` : "auto";
        handle.style.top = c.includes("n") ? `${offset}px` : "auto";
        handle.style.bottom = c.includes("s") ? `${offset}px` : "auto";
      });

      positionObjectControls(el);
    }

    const selectCanvasObject = (element) => {
      selectedCanvasObject?.classList.remove("is-selected-object");
      selectedCanvasObject = element;
      selectedCanvasObject?.classList.add("is-selected-object");
      updateResizeOverlay();
    };

    const makeDraggable = (element) => {
      let dragging = false;
      let offsetX = 0;
      let offsetY = 0;

      element.addEventListener("mousedown", (e) => {
        if (currentTool !== "select") return;
        selectCanvasObject(element);
        dragging = true;
        const rect = element.getBoundingClientRect();
        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;
        e.stopPropagation();
        e.preventDefault();
      });

      const onDocMove = (e) => {
        if (!dragging) return;
        const pointer = getMousePosition(e);
        const scale = zoom / 100;
        const x = pointer.x - offsetX / scale;
        const y = pointer.y - offsetY / scale;
        element.dataset.worldX = x;
        element.dataset.worldY = y;
        element.style.left = `${x}px`;
        element.style.top = `${y}px`;
        if (element === selectedCanvasObject) {
          updateResizeOverlay();
        }
      };

      const onDocUp = () => {
        if (!dragging) return;
        dragging = false;
        const data = getObjectData(element);
        if (data && socket?.connected) {
          socket.emit("object-update", data);
        }
        saveLocalCache();
        scheduleServerStateSync();
      };

      document.addEventListener("mousemove", onDocMove);
      document.addEventListener("mouseup", onDocUp);
      documentDragCleanups.push(() => {
        document.removeEventListener("mousemove", onDocMove);
        document.removeEventListener("mouseup", onDocUp);
      });
    };

    const setupFileAnnotation = (
      wrapper,
      annotCanvas = wrapper.querySelector(".file-annotation-canvas"),
      getPageIndex = () => 0
    ) => {
      if (!annotCanvas || annotCanvas.dataset.annotationReady === "true") return;
      annotCanvas.dataset.annotationReady = "true";
      let activeStroke = null;

      annotCanvas.addEventListener("pointerdown", (event) => {
        if (!["pen", "eraser", "highlighter", "lightPen"].includes(currentTool)) {
          return;
        }
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();

        const rect = annotCanvas.getBoundingClientRect();
        activeStroke = {
          tool: currentTool,
          color: brushColorRef.current || "#172033",
          width: Number(brushSizeRef.current || 3),
          pageIndex: getPageIndex(),
          points: [
            {
              x: (event.clientX - rect.left) / rect.width,
              y: (event.clientY - rect.top) / rect.height
            }
          ]
        };

        annotCanvas.setPointerCapture(event.pointerId);
        const strokes = JSON.parse(wrapper.dataset.annotations || "[]");
        strokes.push(activeStroke);
        wrapper.dataset.annotations = JSON.stringify(strokes);
        redrawFileAnnotations(wrapper, annotCanvas, getPageIndex());
      });

      annotCanvas.addEventListener("pointermove", (event) => {
        if (!activeStroke) return;
        event.preventDefault();
        const rect = annotCanvas.getBoundingClientRect();
        const strokes = JSON.parse(wrapper.dataset.annotations || "[]");
        const storedStroke = strokes[strokes.length - 1];
        if (!storedStroke) return;

        const samples = event.getCoalescedEvents?.() || [event];
        for (const sample of samples) {
          storedStroke.points.push({
            x: Math.max(0, Math.min(1, (sample.clientX - rect.left) / rect.width)),
            y: Math.max(0, Math.min(1, (sample.clientY - rect.top) / rect.height))
          });
        }
        activeStroke = storedStroke;
        wrapper.dataset.annotations = JSON.stringify(strokes);
        redrawFileAnnotations(wrapper, annotCanvas, getPageIndex());
      });

      const finishStroke = () => {
        if (!activeStroke) return;
        activeStroke = null;
        saveLocalCache();
        scheduleServerStateSync();
        const data = getObjectData(wrapper);
        if (socket?.connected && data) {
          socket.emit("object-update", data);
        }
      };

      annotCanvas.addEventListener("pointerup", finishStroke);
      annotCanvas.addEventListener("pointercancel", finishStroke);
    };

    const getFreeObjectPosition = (width = 250, height = 190) => {
      const scale = zoom / 100;
      const centerX = (canvas.width / 2 - camera.x) / scale;
      const centerY = (canvas.height / 2 - camera.y) / scale;
      let x = Math.round(centerX - width / 2);
      let y = Math.round(centerY - height / 2);

      const taken = Array.from(objectLayer.children)
        .filter((el) => el.dataset?.objectId)
        .map((el) => ({
          x: parseFloat(el.style.left) || 0,
          y: parseFloat(el.style.top) || 0
        }));

      const STEP = 32;
      for (let i = 0; i < 100; i++) {
        const overlapping = taken.some(
          (t) => Math.abs(t.x - x) < STEP / 2 && Math.abs(t.y - y) < STEP / 2
        );
        if (!overlapping) break;
        x += STEP;
        y += STEP;
      }
      return { x, y };
    };

    const createTextObject = (text, x, y, sync = true, id = generateObjectId()) => {
      const element = document.createElement("div");
      element.textContent = text;
      element.style.position = "absolute";
      element.style.left = `${x}px`;
      element.style.top = `${y}px`;
      element.style.fontSize = "22px";
      element.style.fontFamily = "Poppins, sans-serif";
      element.style.color = brushColorRef.current || "#172033";
      element.style.padding = "4px 8px";
      element.style.cursor = "move";
      element.style.pointerEvents = "auto";
      element.dataset.type = "text";
      element.dataset.objectId = id;

      objectLayer.appendChild(element);
      makeDraggable(element);

      if (sync && socket?.connected) {
        socket.emit("object-add", {
          id,
          type: "text",
          text,
          x,
          y,
          fontSize: "22px",
          fontFamily: "Poppins, sans-serif",
          color: element.style.color
        });
      }
      return element;
    };

    const createStickyNote = (
      text = "",
      x = 20,
      y = 20,
      sync = true,
      id = generateObjectId()
    ) => {
      const note = document.createElement("div");
      note.className = "sticky-note";
      note.textContent = text;
      note.contentEditable = "true";
      note.spellcheck = true;
      note.style.left = `${x}px`;
      note.style.top = `${y}px`;
      note.dataset.type = "sticky";
      note.dataset.objectId = id;
      objectLayer.appendChild(note);

      note.addEventListener("pointerenter", () => {
        note.style.cursor = "text";
      });
      note.addEventListener("input", () => {
        const data = getObjectData(note);
        if (socket?.connected && data) socket.emit("object-update", data);
        saveLocalCache();
        scheduleServerStateSync();
      });

      makeDraggable(note);

      if (sync && socket?.connected) {
        socket.emit("object-add", {
          id,
          type: "sticky",
          text,
          x,
          y,
          width: 180,
          height: 120
        });
      }
      return note;
    };

    const createImageObject = (
      src,
      sync = true,
      x = 150,
      y = 200,
      id = generateObjectId(),
      annotations = [],
      width = 250,
      height = null
    ) => {
      const wrapper = document.createElement("div");
      wrapper.dataset.type = "image";
      wrapper.dataset.objectId = id;
      wrapper.dataset.src = src;
      wrapper.dataset.annotations = JSON.stringify(annotations);

      wrapper.style.position = "absolute";
      wrapper.style.left = `${x}px`;
      wrapper.style.top = `${y}px`;
      wrapper.style.width = `${width || 250}px`;
      wrapper.style.height = height ? `${height}px` : "auto";
      wrapper.style.cursor = "move";
      wrapper.style.boxSizing = "border-box";

      const image = document.createElement("img");
      image.src = src;
      image.draggable = false;
      image.style.display = "block";
      image.style.width = "100%";
      image.style.height = "auto";
      image.style.borderRadius = "10px";
      image.style.boxShadow = "0 5px 20px rgba(0,0,0,0.12)";
      image.style.pointerEvents = "none";

      const annotationCanvas = document.createElement("canvas");
      annotationCanvas.className = "file-annotation-canvas";
      annotationCanvas.style.position = "absolute";
      annotationCanvas.style.left = "0";
      annotationCanvas.style.top = "0";
      annotationCanvas.style.width = "100%";
      annotationCanvas.style.height = "100%";
      annotationCanvas.style.pointerEvents = [
        "pen",
        "eraser",
        "highlighter",
        "lightPen"
      ].includes(currentTool)
        ? "auto"
        : "none";
      annotationCanvas.style.touchAction = "none";

      wrapper.appendChild(image);
      wrapper.appendChild(annotationCanvas);
      objectLayer.appendChild(wrapper);

      image.onload = () => {
        wrapper.style.height = `${image.offsetHeight}px`;
        refreshImageAnnotationResolution();
      };

      setupFileAnnotation(wrapper);
      makeDraggable(wrapper);

      if (sync && socket?.connected) {
        socket.emit("object-add", {
          id,
          type: "image",
          src,
          x,
          y,
          width: width || 250,
          annotations
        });
      }
      saveLocalCache();
      scheduleServerStateSync();
      return wrapper;
    };

    const createFileObject = (
      url,
      name,
      sync = true,
      id = generateObjectId(),
      x = null,
      y = null,
      data = {}
    ) => {
      if (x === null || y === null) {
        const spot = getFreeObjectPosition(220, 44);
        x = spot.x;
        y = spot.y;
      }

      const card = document.createElement("div");
      card.textContent = `\u{1F4C4} ${name}`;
      card.title = "Double-click to open";
      card.style.position = "absolute";
      card.style.left = `${x}px`;
      card.style.top = `${y}px`;
      card.style.padding = "12px 16px";
      card.style.background = "#ffffff";
      card.style.border = "1px solid #d8dee9";
      card.style.borderRadius = "10px";
      card.style.boxShadow = "0 5px 20px rgba(0,0,0,0.12)";
      card.style.cursor = "move";
      card.style.pointerEvents = "auto";
      card.style.maxWidth = "260px";
      card.style.overflow = "hidden";
      card.style.textOverflow = "ellipsis";
      card.style.whiteSpace = "nowrap";
      card.style.fontSize = "14px";

      card.dataset.type = "file";
      card.dataset.objectId = id;
      card.dataset.src = url;
      card.dataset.name = name;
      card.dataset.mimetype = data.mimetype || "";
      card.dataset.annotations = JSON.stringify(
        Array.isArray(data.annotations) ? data.annotations : []
      );

      const isDocument = /\.(pdf|txt)$/i.test(name);
      if (isDocument) {
        card.textContent = "";
        card.style.width = `${Number(data.width) > 0 ? Number(data.width) : 600}px`;
        card.style.height = `${Number(data.height) > 0 ? Number(data.height) : 800}px`;
        card.style.padding = "0";
        card.style.whiteSpace = "normal";

        const preview = document.createElement("iframe");
        preview.className = "file-document-preview";
        preview.src = url;
        preview.title = name;
        preview.setAttribute("aria-label", name);
        preview.style.width = "100%";
        preview.style.height = "100%";
        preview.style.border = "0";
        preview.style.pointerEvents = "none";
        preview.style.display = "block";
        card.appendChild(preview);

        const annotationCanvas = document.createElement("canvas");
        annotationCanvas.className = "file-annotation-canvas";
        annotationCanvas.width = 600;
        annotationCanvas.height = 800;
        annotationCanvas.style.position = "absolute";
        annotationCanvas.style.inset = "0";
        annotationCanvas.style.width = "100%";
        annotationCanvas.style.height = "100%";
        annotationCanvas.style.pointerEvents = [
          "pen",
          "eraser",
          "highlighter",
          "lightPen"
        ].includes(currentTool)
          ? "auto"
          : "none";
        annotationCanvas.style.touchAction = "none";
        card.appendChild(annotationCanvas);

        setupFileAnnotation(card);
        redrawFileAnnotations(card);
      }

      card.addEventListener("dblclick", () => {
        window.open(url, "_blank", "noopener");
      });

      if (Number(data.width) > 0 && Number(data.height) > 0) {
        prepareFileCardForSizing(card);
        if (data.fontSize) {
          setFileCardScale(card, parseFloat(data.fontSize) || 14);
        }
        card.style.width = `${Number(data.width)}px`;
        card.style.height = `${Number(data.height)}px`;
      }

      objectLayer.appendChild(card);
      makeDraggable(card);

      if (sync && socket?.connected) {
        socket.emit("object-add", {
          id,
          type: "file",
          src: url,
          name,
          mimetype: card.dataset.mimetype,
          x,
          y,
          annotations: Array.isArray(data.annotations) ? data.annotations : []
        });
      }
    };

    const createObjectFromData = (data, sync = false) => {
      if (!data?.id) return;
      const existing = objectLayer.querySelector(
        `[data-object-id="${data.id}"]`
      );
      if (existing) return;

      if (data.type === "image" && data.src) {
        if (isSafeImageSrc(data.src)) {
          createImageObject(
            data.src,
            false,
            Number(data.x) || 150,
            Number(data.y) || 200,
            data.id,
            Array.isArray(data.annotations) ? data.annotations : [],
            Number(data.width) || 250,
            Number(data.height) || null
          );
        }
        return;
      }

      if (data.type === "text") {
        const element = createTextObject(
          data.text || "",
          Number(data.x) || 0,
          Number(data.y) || 0,
          sync,
          data.id
        );
        if (element) {
          if (data.color) element.style.color = data.color;
          if (data.fontSize) element.style.fontSize = data.fontSize;
          if (data.fontFamily) element.style.fontFamily = data.fontFamily;
        }
        return;
      }

      if (data.type === "sticky") {
        createStickyNote(
          data.text || "",
          Number(data.x) || 0,
          Number(data.y) || 0,
          sync,
          data.id
        );
        return;
      }

      if (data.type === "file") {
        if (isSafeUploadUrl(data.src)) {
          createFileObject(
            data.src,
            data.name || "file",
            false,
            data.id,
            Number(data.x) || 0,
            Number(data.y) || 0,
            data
          );
        }
        return;
      }

      const element = document.createElement("div");
      element.dataset.objectId = data.id;
      element.dataset.type = data.type || "object";
      element.style.position = "absolute";
      element.style.left = `${Number(data.x) || 0}px`;
      element.style.top = `${Number(data.y) || 0}px`;
      element.style.width = `${Number(data.width) || 150}px`;
      element.style.height = `${Number(data.height) || 100}px`;
      element.style.cursor = "move";
      element.style.pointerEvents = "auto";
      if (data.color) {
        element.style.border = `2px solid ${data.color}`;
      }
      objectLayer.appendChild(element);
      makeDraggable(element);
    };

    const updateObjectFromData = (data) => {
      const targetId = data?.id || data?.objectId;
      if (!targetId) return;
      const element = objectLayer.querySelector(
        `[data-object-id="${targetId}"]`
      );
      if (!element) return;

      if (data.x !== undefined) {
        element.dataset.worldX = Number(data.x);
        element.style.left = `${Number(data.x)}px`;
      }
      if (data.y !== undefined) {
        element.dataset.worldY = Number(data.y);
        element.style.top = `${Number(data.y)}px`;
      }
      if (element.dataset.type === "file" && data.width !== undefined) {
        prepareFileCardForSizing(element);
        if (data.fontSize) {
          setFileCardScale(element, parseFloat(data.fontSize) || 14);
        }
      }
      if (data.width !== undefined) {
        element.style.width = `${Number(data.width)}px`;
      }
      if (data.height !== undefined) {
        element.style.height = `${Number(data.height)}px`;
      }
      if (data.annotations !== undefined) {
        element.dataset.annotations = JSON.stringify(
          Array.isArray(data.annotations) ? data.annotations : []
        );
        redrawFileAnnotations(element);
      }
      if (element.dataset.type === "text" || element.dataset.type === "sticky") {
        if (data.text !== undefined && document.activeElement !== element) {
          element.textContent = data.text;
        }
        if (data.color) element.style.color = data.color;
        if (data.fontSize) element.style.fontSize = data.fontSize;
        if (data.fontFamily) element.style.fontFamily = data.fontFamily;
      }
    };

    const updateCanvasViewport = () => {
      const scale = zoom / 100;
      objectLayer.style.transform = `translate(${camera.x}px, ${camera.y}px) scale(${scale})`;
      refreshImageAnnotationResolution();
      updateResizeOverlay();

      document.querySelectorAll(".remote-canvas-cursor").forEach((pointer) => {
        const x = Number(pointer.dataset.worldX);
        const y = Number(pointer.dataset.worldY);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          pointer.style.left = `${camera.x + x * scale}px`;
          pointer.style.top = `${camera.y + y * scale}px`;
        }
      });

      updateInfiniteBackground();
      renderWorld();
    };

    const initializeCanvas = () => {
      const rect = canvasViewport.getBoundingClientRect();
      canvas.width = Math.max(1, Math.round(rect?.width || 1));
      canvas.height = Math.max(1, Math.round(rect?.height || 1));
      if (!camera.initialized) {
        camera.x = canvas.width / 2;
        camera.y = canvas.height / 2;
        camera.initialized = true;
      }
      updateInfiniteBackground();
      renderWorld();
    };

    const stopDrawing = () => {
      if (!isDrawing) return;
      isDrawing = false;
      if (
        activePointerId != null &&
        canvas.hasPointerCapture?.(activePointerId)
      ) {
        canvas.releasePointerCapture?.(activePointerId);
      }
      activePointerId = null;
      ctx.closePath();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      currentStroke = [];
      saveCurrentPage();
      saveLocalCache();
      scheduleServerStateSync();
    };

    const activateTool = (tool, cursor = "crosshair") => {
      if (isDrawing) stopDrawing();
      currentTool = tool;
      setActiveTool(tool);

      const annotationMode = [
        "pen",
        "eraser",
        "highlighter",
        "lightPen"
      ].includes(tool);
      objectLayer
        .querySelectorAll("[data-type='file'] .file-annotation-canvas, [data-type='image'] .file-annotation-canvas")
        .forEach((annotCanvas) => {
          annotCanvas.style.pointerEvents = annotationMode ? "auto" : "none";
        });

      updateResizeOverlay();
      canvas.style.cursor = cursor;
      notebookPage.classList.toggle("canvas-pan-ready", tool === "select");
    };

    const loadPage = (index, notifyServer = true) => {
      if (index < 0 || index >= pages.length) return;
      if (index !== currentPage) saveCurrentPage();
      currentPage = index;

      const page = pages[currentPage];
      page.drawings ||= [];
      page.objects ||= [];

      objectLayer.innerHTML = "";
      resizeOverlay = null;
      page.objects.forEach((obj) => createObjectFromData(obj, false));
      if (page.canvasData && !page.legacyImage) {
        restoreCanvas(page.canvasData);
      } else {
        renderWorld();
      }

      if (notifyServer && !isApplyingRemoteState) {
        scheduleServerStateSync();
      }
    };

    const updateZoom = () => {
      setZoomDisplay(zoom);
      updateCanvasViewport();
    };

    const setZoomLevel = (nextZoom, anchorX, anchorY) => {
      const rect = canvas.getBoundingClientRect();
      const focusX = anchorX ?? rect.width / 2;
      const focusY = anchorY ?? rect.height / 2;
      const oldScale = zoom / 100;
      const worldX = (focusX - camera.x) / oldScale;
      const worldY = (focusY - camera.y) / oldScale;
      zoom = nextZoom;
      const newScale = zoom / 100;
      camera.x = focusX - worldX * newScale;
      camera.y = focusY - worldY * newScale;
    };

    const applyServerBoardState = (state) => {
      if (!state) return;
      isApplyingRemoteState = true;
      let serverHasContent = false;
      let localHasContent = false;

      try {
        if (Array.isArray(state.pages) && state.pages.length) {
          serverHasContent = state.pages.some((p) =>
            Boolean(
              p &&
                (p.canvasData ||
                  (p.drawings && p.drawings.length) ||
                  (p.objects && p.objects.length))
            )
          );
          localHasContent = pages.some((p) =>
            Boolean(
              p &&
                (p.canvasData ||
                  (p.drawings && p.drawings.length) ||
                  (p.objects && p.objects.length))
            )
          );
          if (serverHasContent || !localHasContent) {
            pages = state.pages;
          }
        }

        if (typeof state.currentPage === "number") {
          currentPage = Math.min(
            Math.max(state.currentPage, 0),
            pages.length - 1
          );
        }

        if (state.canvasStyle) {
          applyCanvasStyle(state.canvasStyle, true);
        }

        if (typeof state.zoom === "number") {
          zoom = Math.min(200, Math.max(50, state.zoom));
        }

        if (
          state.title &&
          state.title.trim() &&
          state.title !== "Study Notes"
        ) {
          setTitleValue(state.title);
          resizeDocumentTitle(state.title);
        }

        loadPage(currentPage, false);
        updateZoom();
        saveLocalCache();

        if (localHasContent && !serverHasContent) {
          scheduleServerStateSync();
        }
      } finally {
        isApplyingRemoteState = false;
      }
    };

    const applyServerCanvasData = (canvasData) => {
      if (!canvasData || !pages[currentPage]) return;
      isApplyingRemoteState = true;
      pages[currentPage].canvasData = canvasData;
      restoreCanvas(canvasData);
      isApplyingRemoteState = false;
      saveLocalCache();
    };

    const applyServerPages = (serverPages, serverCurrentPage, serverStyle) => {
      if (!Array.isArray(serverPages) || !serverPages.length) return;
      isApplyingRemoteState = true;
      pages = serverPages;
      if (typeof serverCurrentPage === "number") {
        currentPage = Math.min(
          Math.max(serverCurrentPage, 0),
          pages.length - 1
        );
      }
      if (serverStyle) applyCanvasStyle(serverStyle, true);
      loadPage(currentPage, false);
      updateZoom();
      isApplyingRemoteState = false;
      saveLocalCache();
    };

    const loadLocalCache = () => {
      const key = getDocumentKey();
      if (!key) return false;
      try {
        const saved = localStorage.getItem(key);
        if (!saved) return false;
        const data = JSON.parse(saved);
        if (Array.isArray(data.pages) && data.pages.length) {
          pages = data.pages;
        }
        if (typeof data.currentPage === "number") {
          currentPage = Math.min(
            Math.max(data.currentPage, 0),
            pages.length - 1
          );
        }
        if (typeof data.zoom === "number") {
          zoom = Math.min(200, Math.max(50, data.zoom));
        }
        if (data.canvasStyle) {
          applyCanvasStyle(data.canvasStyle, true);
        }
        if (data.title && data.title !== "Study Notes") {
          setTitleValue(data.title);
          resizeDocumentTitle(data.title);
        }
        loadPage(currentPage, false);
        updateZoom();
        return true;
      } catch {
        return false;
      }
    };

    const broadcastCursorMove = (e) => {
      if (!socket?.connected || !boardId) return;
      const rect = canvas.getBoundingClientRect();
      const x = (e.clientX - rect.left - camera.x) / (zoom / 100);
      const y = (e.clientY - rect.top - camera.y) / (zoom / 100);
      const now = performance.now();
      if (now - lastCursorEmit > CURSOR_EMIT_INTERVAL || isDrawing) {
        lastCursorEmit = now;
        socket.emit("cursor-move", {
          x: Math.round(x),
          y: Math.round(y),
          username: currentUsername,
          color: getCollabColor(currentUsername)
        });
      }
    };

    const createInlineTextEditor = (x, y) => {
      const element = createTextObject("", x, y, false);
      if (!element) return;

      element.contentEditable = "true";
      element.spellcheck = false;
      element.dataset.isEditing = "true";
      element.style.minWidth = "120px";
      element.style.outline = "2px solid #8b5cf6";
      element.style.borderRadius = "4px";
      element.style.cursor = "text";
      element.focus();

      const finish = () => {
        if (element.dataset.isEditing !== "true") return;
        element.dataset.isEditing = "false";
        const text = element.textContent.trim();
        if (!text) {
          element.remove();
          return;
        }
        element.textContent = text;
        element.contentEditable = "false";
        element.style.minWidth = "";
        element.style.outline = "";
        element.style.cursor = "move";

        if (socket?.connected) {
          socket.emit("object-add", {
            id: element.dataset.objectId,
            type: "text",
            text,
            x,
            y,
            fontSize: "22px",
            fontFamily: "Poppins, sans-serif",
            color: element.style.color
          });
        }

        saveLocalCache();
        scheduleServerStateSync();
        activateTool("select", "default");
      };

      element.addEventListener("blur", finish, { once: true });
      element.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          element.textContent = "";
          element.blur();
        }
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          element.blur();
        }
      });
    };

    const uploadAndAddFile = async (file, position = null) => {
      const form = new FormData();
      form.append("files", file);
      form.append("boardId", boardId || "");

      try {
        const res = await fetch("/api/upload", {
          method: "POST",
          headers: { Authorization: `Bearer ${getToken() || ""}` },
          body: form
        });
        const data = await res.json();
        if (!data.success) {
          alert(data.error || "Upload failed.");
          return;
        }
        const f = data.files[0];
        const objectPosition = position || getFreeObjectPosition();

        if (f.isImage) {
          createImageObject(f.url, true, objectPosition.x, objectPosition.y);
        } else {
          createFileObject(
            f.url,
            f.originalName,
            true,
            undefined,
            objectPosition.x,
            objectPosition.y,
            { mimetype: f.mimetype }
          );
        }

        const created = Array.from(objectLayer.children)
          .filter((el) => el.dataset?.objectId)
          .pop();
        activateTool("select", "default");
        if (created) selectCanvasObject(created);
        saveLocalCache();
        scheduleServerStateSync();
      } catch (error) {
        console.error("Upload failed:", error);
        alert("Upload failed. Please try again.");
      }
    };

    const openUploadPicker = (accept) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = accept;
      input.addEventListener("change", () => {
        const file = input.files?.[0];
        if (file) uploadAndAddFile(file);
      });
      input.click();
    };

    // Expose actions to React buttons
    engineActionsRef.current = {
      activateTool,
      openUploadPicker,
      createStickyNote: () => {
        const note = createStickyNote("", 20, 20);
        if (note) note.focus();
      },
      undo: () => {
        if (!undoStack.length) return;
        redoStack.push(structuredClone(pages[currentPage]?.drawings || []));
        pages[currentPage].drawings = undoStack.pop();
        renderWorld();
        saveCurrentPage();
        scheduleServerStateSync();
      },
      redo: () => {
        if (!redoStack.length) return;
        undoStack.push(structuredClone(pages[currentPage]?.drawings || []));
        pages[currentPage].drawings = redoStack.pop();
        renderWorld();
        saveCurrentPage();
        scheduleServerStateSync();
      },
      zoomIn: () => {
        setZoomLevel(Math.min(200, zoom + 10));
        updateZoom();
        saveLocalCache();
      },
      zoomOut: () => {
        setZoomLevel(Math.max(50, zoom - 10));
        updateZoom();
        saveLocalCache();
      },
      onTitleChange: () => {
        scheduleServerStateSync();
      },
      shareBoard: async () => {
        const shareUrl = `${window.location.origin}${window.location.pathname}?board=${encodeURIComponent(
          boardId
        )}`;
        const shareMessage = `You have been invited to collaborate\nBoard code: ${boardId}\n${shareUrl}`;

        const boardSynced = await new Promise((resolve) => {
          if (!socket?.connected) {
            resolve(false);
            return;
          }
          socket
            .timeout(2000)
            .emit("board-state-update", getBoardState(), (error, response) =>
              resolve(!error && response?.success === true)
            );
        });

        const copied = await copyTextToClipboard(shareMessage);

        try {
          if (navigator.share) {
            await navigator.share({
              title: "LiveCanvas Board",
              text: shareMessage,
              url: shareUrl
            });
            return;
          }
        } catch (error) {
          if (error.name !== "AbortError") {
            console.warn("Native sharing failed; using copied link.", error);
          }
        }

        if (copied) {
          alert(
            boardSynced
              ? "Share link copied! Live board state is synced."
              : "Share link copied. Live sync will resume when the board reconnects."
          );
        } else {
          window.prompt("Copy this board link:", shareUrl);
        }
      },
      disconnectSocket: () => {
        socket?.disconnect();
      }
    };

    // Socket.IO connection
    const socketUrl = window.LIVECANVAS_SOCKET_URL || window.location.origin;
    socket = io(socketUrl, {
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 500,
      reconnectionDelayMax: 5000,
      auth: (cb) => {
        cb({ token: getToken() });
      }
    });

    socket.on("connect", () => {
      const myProfileIdx = getUserProfilePicIdx();
      socket.emit(
        "join-room",
        boardId,
        currentUsername,
        myProfileIdx,
        savedBoardCanvasStyle
      );
      socket.emit("user-profile-sync", {
        username: currentUsername,
        profileIdx: myProfileIdx
      });
    });

    socket.on("room-joined", (data) => {
      currentUsername = data.username || currentUsername;
      const myProfileIdx = getUserProfilePicIdx();
      socket.emit("user-profile-sync", {
        username: currentUsername,
        profileIdx: myProfileIdx
      });
      setCursorStyle({
        color: getCollabColor(currentUsername),
        label: "Me",
        showLabel: true
      });
      updateCollaboratorsList(data.users || []);
      if (data.boardState || data.state) {
        applyServerBoardState(data.boardState || data.state);
      }
      if (data.canvasData) {
        applyServerCanvasData(data.canvasData);
      }
      if (data.canvasStyle) {
        applyCanvasStyle(data.canvasStyle, true);
      }
      if (data.pages) {
        applyServerPages(data.pages, data.currentPage, data.canvasStyle);
      }
    });

    socket.on("board-state", (data) => {
      if (data) applyServerBoardState(data);
    });
    socket.on("document-state", (data) => {
      if (data) applyServerBoardState(data);
    });
    socket.on("board-state-update", (data) => {
      if (data) applyServerBoardState(data);
    });
    socket.on("user-joined", (data) => {
      updateCollaboratorsList(data?.users || []);
    });
    socket.on("user-left", (data) => {
      if (data?.socketId) {
        const pointer = remoteCursorMap.get(data.socketId);
        if (pointer) {
          pointer.remove();
          remoteCursorMap.delete(data.socketId);
        }
      }
      updateCollaboratorsList(data?.users || []);
    });
    socket.on("canvas-style-change", (data) => {
      if (data?.style) applyCanvasStyle(data.style, true);
    });
    socket.on("canvas-draw", (data) => {
      if (!data) return;
      const pageIndex = Number.isInteger(data.pageIndex)
        ? data.pageIndex
        : currentPage;
      if (!pages[pageIndex]) return;
      pages[pageIndex].drawings ||= [];
      pages[pageIndex].drawings.push(data);
      if (pageIndex === currentPage) renderWorld();

      clearTimeout(remoteDrawSaveTimer);
      remoteDrawSaveTimer = setTimeout(() => {
        saveCurrentPage();
        saveLocalCache();
      }, 300);
    });
    socket.on("canvas-state", (data) => {
      if (data?.canvasData) applyServerCanvasData(data.canvasData);
    });
    socket.on("canvas-style", (data) => {
      const style = typeof data === "string" ? data : data?.style;
      if (style) {
        applyCanvasStyle(style, true);
        saveLocalCache();
      }
    });
    socket.on("pages-update", (data) => {
      if (data) {
        applyServerPages(data.pages, data.currentPage, data.canvasStyle);
      }
    });
    socket.on("object-add", (data) => {
      if (!data) return;
      createObjectFromData(data.object || data, false);
      saveLocalCache();
    });
    socket.on("object-update", (data) => {
      if (!data) return;
      updateObjectFromData(data.object || data);
      saveLocalCache();
    });
    socket.on("object-delete", (data) => {
      const targetId = data?.id || data?.objectId;
      if (!targetId) return;
      const element = objectLayer.querySelector(
        `[data-object-id="${targetId}"]`
      );
      element?.remove();
      if (selectedCanvasObject === element) {
        selectedCanvasObject = null;
        updateResizeOverlay();
      }
      saveLocalCache();
    });
    socket.on("user-profile-sync", (data) => {
      if (data?.username && data?.profileIdx) {
        userAvatarMap.set(
          data.username.trim().toLowerCase(),
          String(data.profileIdx)
        );
        if (Array.isArray(lastKnownUsersList) && lastKnownUsersList.length) {
          updateCollaboratorsList(lastKnownUsersList);
        }
      }
    });
    socket.on("cursor-move", (data) => {
      if (!data?.socketId || !canvasPointers) return;
      let pointer = remoteCursorMap.get(data.socketId);
      if (!pointer || !pointer.parentElement) {
        pointer = document.createElement("div");
        pointer.id = `pointer-${data.socketId}`;
        pointer.className = "remote-canvas-cursor";
        const userCol = data.color || getCollabColor(data.username);
        pointer.style.color = userCol;
        pointer.innerHTML = `
          <svg class="cursor-pointer" viewBox="0 0 24 24" fill="none">
            <path d="M4.15 2.5 L20.35 11.2 L12.8 12.8 L11.2 20.35 Z" fill="currentColor" stroke="white" stroke-width="1.5" stroke-linejoin="round" />
          </svg>
          <div class="cursor-label" style="background-color: ${userCol};"></div>
        `;
        const labelEl = pointer.querySelector(".cursor-label");
        if (labelEl) labelEl.textContent = data.username || "Collaborator";
        canvasPointers.appendChild(pointer);
        remoteCursorMap.set(data.socketId, pointer);
      }
      const userCol = data.color || getCollabColor(data.username);
      pointer.style.color = userCol;
      const labelEl = pointer.querySelector(".cursor-label");
      if (labelEl) {
        labelEl.style.backgroundColor = userCol;
        labelEl.textContent = data.username || "Collaborator";
      }
      pointer.dataset.worldX = data.x;
      pointer.dataset.worldY = data.y;
      const scale = zoom / 100;
      pointer.style.left = `${camera.x + data.x * scale}px`;
      pointer.style.top = `${camera.y + data.y * scale}px`;
      pointer.style.display = "flex";
      pointer.style.opacity = "1";

      if (pointer.fadeTimer) clearTimeout(pointer.fadeTimer);
      pointer.fadeTimer = setTimeout(() => {
        pointer.style.opacity = "0";
      }, 4000);
    });
    socket.on("cursor-leave", (data) => {
      if (!data?.socketId) return;
      const pointer = remoteCursorMap.get(data.socketId);
      if (pointer) pointer.style.display = "none";
    });
    socket.on("board-ready", () => {
      serverReady = true;
    });
    socket.on("connect_error", (error) => {
      if (
        /auth|token|jwt/i.test(
          `${error.message || ""} ${error.description || ""}`
        )
      ) {
        clearAuthSession();
        navigate(
          `/login?redirect=${encodeURIComponent(
            location.pathname + location.search
          )}`,
          { replace: true }
        );
      }
    });

    // Canvas pointer drawing & shape / text events
    const onCanvasPointerDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (currentTool === "select" || currentTool === "text" || currentTool === "shape") {
        return;
      }
      e.preventDefault();
      isDrawing = true;
      activePointerId = e.pointerId ?? null;
      if (e.pointerId != null) {
        canvas.setPointerCapture?.(e.pointerId);
      }
      const pos = getMousePosition(e);
      lastX = pos.x;
      lastY = pos.y;
      currentStroke = [{ x: lastX, y: lastY }];
      saveState();
      broadcastCursorMove(e);
    };

    const onCanvasPointerMove = (e) => {
      if (
        !isDrawing ||
        (activePointerId != null &&
          e.pointerId != null &&
          e.pointerId !== activePointerId)
      ) {
        return;
      }
      e.preventDefault();
      broadcastCursorMove(e);

      const pos = getMousePosition(e);
      const currentX = pos.x;
      const currentY = pos.y;
      currentStroke.push({ x: currentX, y: currentY });

      let color = brushColorRef.current || "#172033";
      let alpha = 1;
      if (currentTool === "highlighter") alpha = 0.28;
      if (currentTool === "lightPen") {
        alpha = 0.18;
        color = brushColorRef.current || "#ffffff";
      }

      const segment = {
        x1: lastX,
        y1: lastY,
        x2: currentX,
        y2: currentY,
        color,
        lineWidth: Number(brushSizeRef.current || 4),
        tool: currentTool,
        alpha
      };

      pages[currentPage].drawings ||= [];
      pages[currentPage].drawings.push(segment);
      renderWorld();

      if (socket?.connected) {
        socket.emit("canvas-draw", { ...segment, pageIndex: currentPage });
      }

      lastX = currentX;
      lastY = currentY;
    };

    const onCanvasClick = (e) => {
      if (currentTool !== "text") return;
      const pos = getMousePosition(e);
      createInlineTextEditor(pos.x, pos.y);
    };

    canvas.addEventListener("pointerdown", onCanvasPointerDown);
    canvas.addEventListener("pointermove", onCanvasPointerMove);
    canvas.addEventListener("pointerup", stopDrawing);
    canvas.addEventListener("pointercancel", stopDrawing);
    canvas.addEventListener("lostpointercapture", stopDrawing);
    canvas.addEventListener("click", onCanvasClick);

    // Viewport pan + wheel + touch pan
    const startCanvasPan = (e) => {
      if (
        currentTool !== "select" ||
        e.button !== 0 ||
        (e.target !== canvas && e.target !== canvasViewport)
      ) {
        return;
      }
      isPanningCanvas = true;
      panStart = { x: e.clientX, y: e.clientY };
      notebookPage.classList.add("is-panning-canvas");
      e.preventDefault();
    };

    const moveCanvasPan = (e) => {
      if (!isPanningCanvas || !panStart) return;
      camera.x += e.clientX - panStart.x;
      camera.y += e.clientY - panStart.y;
      updateCanvasViewport();
      panStart = { x: e.clientX, y: e.clientY };
    };

    const stopCanvasPan = () => {
      if (!isPanningCanvas) return;
      isPanningCanvas = false;
      panStart = null;
      notebookPage.classList.remove("is-panning-canvas");
    };

    const onTouchStart = (e) => {
      if (
        currentTool !== "select" ||
        !e.touches[0] ||
        (e.target !== canvas && e.target !== canvasViewport)
      ) {
        return;
      }
      const touch = e.touches[0];
      isPanningCanvas = true;
      panStart = { x: touch.clientX, y: touch.clientY };
      notebookPage.classList.add("is-panning-canvas");
    };

    const onTouchMove = (e) => {
      if (!isPanningCanvas || !e.touches[0]) return;
      e.preventDefault();
      moveCanvasPan(e.touches[0]);
    };

    const onWheel = (e) => {
      if (currentTool !== "select") return;
      e.preventDefault();
      const horizontalDelta = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      camera.x += -horizontalDelta;
      camera.y += -e.deltaY;
      updateCanvasViewport();
    };

    canvasViewport.addEventListener("mousedown", startCanvasPan);
    window.addEventListener("mousemove", moveCanvasPan);
    window.addEventListener("mouseup", stopCanvasPan);
    canvasViewport.addEventListener("touchstart", onTouchStart, { passive: false });
    canvasViewport.addEventListener("touchmove", onTouchMove, { passive: false });
    canvasViewport.addEventListener("touchend", stopCanvasPan);
    canvasViewport.addEventListener("touchcancel", stopCanvasPan);
    canvasViewport.addEventListener("wheel", onWheel, { passive: false });

    // Deselect object when clicking empty canvas
    const onDocMouseDown = (e) => {
      if (!selectedCanvasObject) return;
      if (!canvasViewport.contains(e.target)) return;
      selectCanvasObject(null);
    };
    document.addEventListener("mousedown", onDocMouseDown);

    // Drag & drop files onto canvas
    const hasFiles = (e) =>
      Array.from(e.dataTransfer?.types || []).includes("Files");
    const onWinDragOver = (e) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onWinDrop = (e) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onViewportDragOver = (e) => {
      if (hasFiles(e)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }
    };
    const onViewportDrop = async (e) => {
      const files = Array.from(e.dataTransfer?.files || []).slice(0, 5);
      if (!files.length) return;
      e.preventDefault();
      const point = getMousePosition(e);
      for (let i = 0; i < files.length; i++) {
        await uploadAndAddFile(files[i], {
          x: Math.round(point.x - 125 + i * 32),
          y: Math.round(point.y - 90 + i * 32)
        });
      }
    };

    window.addEventListener("dragover", onWinDragOver);
    window.addEventListener("drop", onWinDrop);
    canvasViewport.addEventListener("dragover", onViewportDragOver);
    canvasViewport.addEventListener("drop", onViewportDrop);

    // Cursor broadcast
    const onWinMouseMoveCursor = (e) => broadcastCursorMove(e);
    const onDocMouseLeave = () => {
      if (socket?.connected && boardId) socket.emit("cursor-leave");
    };
    window.addEventListener("mousemove", onWinMouseMoveCursor, { passive: true });
    window.addEventListener("pointermove", onWinMouseMoveCursor, { passive: true });
    document.addEventListener("mouseleave", onDocMouseLeave);

    // Keyboard shortcuts + arrow nudge
    const onDocKeyDown = (e) => {
      const key = e.key.toLowerCase();

      if (e.ctrlKey && !e.shiftKey && key === "z") {
        e.preventDefault();
        engineActionsRef.current.undo?.();
        return;
      }
      if (e.ctrlKey && key === "y") {
        e.preventDefault();
        engineActionsRef.current.redo?.();
        return;
      }
      if (e.ctrlKey && e.shiftKey && key === "z") {
        e.preventDefault();
        engineActionsRef.current.redo?.();
        return;
      }

      const target = e.target;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const el = selectedCanvasObject;
      if (el && el.isConnected) {
        const arrows = {
          ArrowLeft: [-1, 0],
          ArrowRight: [1, 0],
          ArrowUp: [0, -1],
          ArrowDown: [0, 1]
        };
        const move = arrows[e.key];
        if (move) {
          e.preventDefault();
          const step = e.shiftKey ? 10 : 1;
          const left = (parseFloat(el.style.left) || 0) + move[0] * step;
          const top = (parseFloat(el.style.top) || 0) + move[1] * step;
          el.style.left = `${left}px`;
          el.style.top = `${top}px`;
          el.dataset.worldX = left;
          el.dataset.worldY = top;
          updateResizeOverlay();
          clearTimeout(nudgeTimer);
          nudgeTimer = setTimeout(() => commitObjectChange(el), 250);
          return;
        }
      }

      if (key === "p") {
        drawBtnRef.current?.click();
      } else if (key === "e") {
        eraserBtnRef.current?.click();
      } else if (key === "h") {
        highlighterBtnRef.current?.click();
      } else if (key === "delete" || key === "backspace") {
        e.preventDefault();
        deleteSelectedCanvasObject();
      }
    };
    document.addEventListener("keydown", onDocKeyDown);

    // Periodic auto-save & beforeunload
    const autoSaveInterval = setInterval(() => {
      saveLocalCache();
      if (socket?.connected && serverReady) {
        scheduleServerStateSync();
      }
    }, 10000);

    const onBeforeUnload = () => {
      saveLocalCache();
      if (socket?.connected && serverReady) {
        try {
          socket.emit("save-board-state", getBoardState());
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener("beforeunload", onBeforeUnload);

    window.addEventListener("resize", initializeCanvas);

    // Initial setup
    initializeCanvas();
    activateTool("pen", "crosshair");
    applyCanvasStyle(savedBoardCanvasStyle, false);
    loadLocalCache();
    updateZoom();

    return () => {
      clearInterval(autoSaveInterval);
      clearTimeout(syncTimer);
      clearTimeout(nudgeTimer);
      clearTimeout(remoteDrawSaveTimer);
      documentDragCleanups.forEach((fn) => fn());
      if (objectControls && objectControls.parentElement) {
        objectControls.remove();
      }
      if (canvasPointers) {
        canvasPointers.innerHTML = "";
      }
      if (objectLayer) {
        objectLayer.innerHTML = "";
      }

      canvas.removeEventListener("pointerdown", onCanvasPointerDown);
      canvas.removeEventListener("pointermove", onCanvasPointerMove);
      canvas.removeEventListener("pointerup", stopDrawing);
      canvas.removeEventListener("pointercancel", stopDrawing);
      canvas.removeEventListener("lostpointercapture", stopDrawing);
      canvas.removeEventListener("click", onCanvasClick);

      canvasViewport.removeEventListener("mousedown", startCanvasPan);
      window.removeEventListener("mousemove", moveCanvasPan);
      window.removeEventListener("mouseup", stopCanvasPan);
      canvasViewport.removeEventListener("touchstart", onTouchStart);
      canvasViewport.removeEventListener("touchmove", onTouchMove);
      canvasViewport.removeEventListener("touchend", stopCanvasPan);
      canvasViewport.removeEventListener("touchcancel", stopCanvasPan);
      canvasViewport.removeEventListener("wheel", onWheel);

      document.removeEventListener("mousedown", onDocMouseDown);
      window.removeEventListener("dragover", onWinDragOver);
      window.removeEventListener("drop", onWinDrop);
      canvasViewport.removeEventListener("dragover", onViewportDragOver);
      canvasViewport.removeEventListener("drop", onViewportDrop);

      window.removeEventListener("mousemove", onWinMouseMoveCursor);
      window.removeEventListener("pointermove", onWinMouseMoveCursor);
      document.removeEventListener("mouseleave", onDocMouseLeave);
      document.removeEventListener("keydown", onDocKeyDown);
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("resize", initializeCanvas);

      socket?.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);

  const openToolSettings = (tool, buttonEl) => {
    engineActionsRef.current.activateTool?.(tool, "crosshair");
    setPopoverTool(tool);
    if (buttonEl) {
      const rect = buttonEl.getBoundingClientRect();
      setPopoverTop(Math.min(window.innerHeight - 180, Math.max(76, rect.top)));
    }
    setPopoverOpen(true);
  };

  const handleSelectTool = () => {
    engineActionsRef.current.activateTool?.("select", "default");
    setPopoverOpen(false);
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    clearAuthSession();
    engineActionsRef.current.disconnectSocket?.();
    navigate("/login");
  };

  const handleCopyBoardCode = async () => {
    if (!boardId) return;
    const copied = await copyTextToClipboard(boardId);
    if (copied) {
      setCopiedBoardCode(true);
      setTimeout(() => setCopiedBoardCode(false), 1200);
    }
  };

  const handleSelectColor = (color) => {
    setBrushColor(color);
    if (activeTool === "eraser") {
      engineActionsRef.current.activateTool?.("pen", "crosshair");
      setPopoverTool("pen");
    }
  };

  const isPaletteColor = COLOR_SWATCHES.some(
    (s) => s.color.toLowerCase() === brushColor.toLowerCase()
  );

  const visibleCollaborators = collaborators.slice(0, 5);
  const extraCollaborators = Math.max(0, collaborators.length - 5);

  const popoverTitle =
    popoverTool === "eraser"
      ? "Eraser settings"
      : popoverTool === "text"
      ? "Text settings"
      : popoverTool === "highlighter"
      ? "Highlighter settings"
      : "Pen settings";

  return (
    <div className="canvas-page-root">
      {/* HEADER */}
      <header>
        <div className="logo">
          <img
            src="/assets/logo_bg.png"
            alt="LiveCanvas"
            className="logo-img"
          />
          <h2>LiveCanvas</h2>
        </div>

        <div className="header-right">
          <div className="auth-section">
            {loggedInUser ? (
              <div
                ref={userAvatarBtnRef}
                className="user-avatar-wrap"
                id="userAvatarBtn"
                title="Account"
                onClick={(e) => {
                  e.stopPropagation();
                  setUserMenuOpen((prev) => !prev);
                }}
              >
                <div className="user-avatar-ring"></div>
                <div className="user-avatar">
                  <img
                    id="userProfileImg"
                    src={`/assets/profile/${profileIdx}.png`}
                    alt="Profile"
                  />
                </div>
                <div
                  className={`user-menu-dropdown${userMenuOpen ? " show" : ""}`}
                  id="userMenuDropdown"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="user-menu-header">
                    <p className="user-menu-name" id="userMenuName">
                      {loggedInUser.name || loggedInUser.email || "User"}
                    </p>
                    <p className="user-menu-email" id="userMenuEmail">
                      {loggedInUser.email || ""}
                    </p>
                  </div>
                  <div className="user-menu-divider"></div>
                  <Link to="/saved" className="user-menu-item">
                    <i className="fa-solid fa-folder-open"></i>
                    <span>Saved Canvases</span>
                  </Link>
                  <div className="user-menu-divider"></div>
                  <button
                    className="user-menu-item user-menu-logout"
                    id="dropdownLogoutBtn"
                    type="button"
                    onClick={handleLogout}
                  >
                    <i className="fa-solid fa-right-from-bracket"></i>
                    <span>Log out</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                <button
                  id="loginHeaderBtn"
                  type="button"
                  onClick={() => navigate("/login")}
                >
                  <i className="fa-solid fa-right-to-bracket"></i> Login
                </button>
                <button
                  id="signupHeaderBtn"
                  type="button"
                  onClick={() => navigate("/signup")}
                >
                  <i className="fa-solid fa-user-plus"></i> Signup
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* MAIN */}
      <main>
        <section className="canvas-section">
          {/* CANVAS TOP BAR */}
          <div className="canvas-topbar">
            <div className="document-info">
              <input
                ref={titleInputRef}
                type="text"
                id="documentTitle"
                placeholder="Board name"
                value={titleValue}
                onChange={(e) => {
                  setTitleValue(e.target.value);
                  engineActionsRef.current.onTitleChange?.();
                }}
              />
            </div>

            <div
              className="collaborators"
              id="collaborators"
              style={{ display: boardId ? "flex" : "none" }}
            >
              <div className="collaborator-list" id="collaboratorList">
                {visibleCollaborators.map((collab) => (
                  <div
                    key={collab.name}
                    className="avatar"
                    onMouseEnter={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      setTooltip({
                        visible: true,
                        text: collab.name,
                        color: collab.color,
                        left: r.left + r.width / 2,
                        top: r.bottom + 8
                      });
                    }}
                    onMouseLeave={() =>
                      setTooltip((prev) => ({ ...prev, visible: false }))
                    }
                  >
                    <img
                      src={`/assets/profile/${collab.picIdx}.png`}
                      alt={collab.name}
                      draggable={false}
                      className="avatar-img"
                    />
                  </div>
                ))}
                {extraCollaborators > 0 && (
                  <span
                    className="avatar more"
                    title={`${extraCollaborators} more collaborators`}
                  >
                    +{extraCollaborators}
                  </span>
                )}
              </div>

              <button
                className="share-btn"
                id="shareBtn"
                type="button"
                onClick={() => engineActionsRef.current.shareBoard?.()}
              >
                Share
              </button>

              <button
                className="board-code-btn"
                id="boardCodeBtn"
                type="button"
                title="Copy board code"
                onClick={handleCopyBoardCode}
              >
                {copiedBoardCode ? (
                  "Copied"
                ) : (
                  <>
                    Code: <span id="boardCode">{boardId || "Unavailable"}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* CANVAS TOOLBAR */}
          <div className="canvas-toolbar">
            <button
              ref={selectToolRef}
              className={`tool${activeTool === "select" ? " active-tool" : ""}`}
              id="selectTool"
              type="button"
              onClick={handleSelectTool}
            >
              <i className="fa-solid fa-arrow-pointer"></i>
            </button>

            <button
              ref={drawBtnRef}
              className={`tool${activeTool === "pen" ? " active-tool" : ""}`}
              id="drawBtn"
              type="button"
              onClick={() => openToolSettings("pen", drawBtnRef.current)}
            >
              <i className="fa-solid fa-pen"></i>
            </button>

            <button
              ref={highlighterBtnRef}
              className={`tool${
                activeTool === "highlighter" ? " active-tool" : ""
              }`}
              id="highlighterBtn"
              type="button"
              onClick={() =>
                openToolSettings("highlighter", highlighterBtnRef.current)
              }
            >
              <i className="fa-solid fa-highlighter"></i>
            </button>

            <button
              ref={eraserBtnRef}
              className={`tool${activeTool === "eraser" ? " active-tool" : ""}`}
              id="eraserBtn"
              type="button"
              onClick={() => openToolSettings("eraser", eraserBtnRef.current)}
            >
              <i className="fa-solid fa-eraser"></i>
            </button>

            <div className="toolbar-divider"></div>

            <button
              ref={textBtnRef}
              className={`tool${activeTool === "text" ? " active-tool" : ""}`}
              id="textBtn"
              type="button"
              onClick={() => openToolSettings("text", textBtnRef.current)}
            >
              <i className="fa-solid fa-t"></i>
            </button>

            <button
              className="tool"
              id="stickyBtn"
              type="button"
              onClick={() => engineActionsRef.current.createStickyNote?.()}
            >
              <i className="fa-solid fa-note-sticky"></i>
            </button>

            <button
              className="tool"
              id="imageBtn"
              type="button"
              onClick={() =>
                engineActionsRef.current.openUploadPicker?.(
                  ".png,.jpg,.jpeg,.gif,.webp,.pdf,.txt"
                )
              }
            >
              <i className="fa-solid fa-file"></i>
            </button>

            <div className="toolbar-divider"></div>
            <div className="toolbar-spacer"></div>
          </div>

          {/* NOTEBOOK AREA */}
          <div className="notebook-area" ref={viewportRef}>
            <div
              ref={notebookPageRef}
              className="notebook-page"
              id="notebookPage"
              data-canvas-style="blank"
            >
              <div ref={canvasPointersRef} id="canvasPointers" aria-hidden="true"></div>
              <div
                id="localCanvasPointer"
                className="canvas-pointer local-canvas-pointer"
                aria-hidden="true"
              ></div>

              <div ref={paperBackgroundRef} className="paper-background"></div>

              <canvas
                ref={canvasRef}
                id="drawingBoard"
                width="1000"
                height="700"
              ></canvas>

              <div
                ref={objectLayerRef}
                className="object-layer"
                id="objectLayer"
              ></div>
            </div>
          </div>

          {/* BOTTOM-RIGHT NAVIGATION DOCK */}
          <div
            className="canvas-navigation"
            aria-label="Canvas navigation controls"
          >
            <button
              className="tool"
              id="undoBtn"
              title="Undo"
              type="button"
              onClick={() => engineActionsRef.current.undo?.()}
            >
              <i className="fa-solid fa-rotate-left"></i>
            </button>
            <button
              className="tool"
              id="redoBtn"
              title="Redo"
              type="button"
              onClick={() => engineActionsRef.current.redo?.()}
            >
              <i className="fa-solid fa-rotate-right"></i>
            </button>
            <span className="navigation-divider" aria-hidden="true"></span>
            <button
              className="tool"
              id="zoomOut"
              title="Zoom Out"
              type="button"
              onClick={() => engineActionsRef.current.zoomOut?.()}
            >
              <i className="fa-solid fa-minus"></i>
            </button>
            <span id="zoomValue">{zoomDisplay}%</span>
            <button
              className="tool"
              id="zoomIn"
              title="Zoom In"
              type="button"
              onClick={() => engineActionsRef.current.zoomIn?.()}
            >
              <i className="fa-solid fa-plus"></i>
            </button>
          </div>

          {/* TOOL SETTINGS POPOVER */}
          <div
            ref={popoverRef}
            id="toolSettingsPopover"
            className={`tool-settings-popover${popoverOpen ? " show" : ""}`}
            aria-hidden={popoverOpen ? "false" : "true"}
            style={{ top: `${popoverTop}px` }}
          >
            <div className="tool-settings-heading" id="toolSettingsTitle">
              {popoverTitle}
            </div>
            <div
              className={`tool-colors${
                popoverTool === "eraser" ? " is-hidden" : ""
              }`}
              id="toolColorOptions"
              aria-label="Stroke color"
            >
              {COLOR_SWATCHES.map((swatch) => (
                <button
                  key={swatch.color}
                  type="button"
                  data-color={swatch.color}
                  className={
                    brushColor.toLowerCase() === swatch.color.toLowerCase()
                      ? "is-selected"
                      : ""
                  }
                  style={{ "--swatch": swatch.color }}
                  aria-label={swatch.label}
                  onClick={() => handleSelectColor(swatch.color)}
                ></button>
              ))}
              <label
                className={`tool-custom-color${
                  !isPaletteColor ? " is-selected" : ""
                }`}
                title="Custom color"
              >
                <input
                  id="toolColorInput"
                  type="color"
                  value={brushColor}
                  onChange={(e) => handleSelectColor(e.target.value)}
                />
              </label>
            </div>
            <label
              className={`tool-width-control${
                popoverTool === "text" ? " is-hidden" : ""
              }`}
              id="toolWidthControl"
            >
              <span>Width</span>
              <input
                id="toolWidthInput"
                type="range"
                min="1"
                max="20"
                value={brushSize}
                onChange={(e) => setBrushSize(Number(e.target.value))}
              />
              <output id="toolWidthValue">{brushSize}</output>
            </label>
          </div>
        </section>
      </main>

      <div
        id="avatarGlobalTooltip"
        className={tooltip.visible ? "visible" : ""}
        style={{
          background: tooltip.color,
          boxShadow: `0 6px 20px ${tooltip.color}66`,
          left: `${tooltip.left}px`,
          top: `${tooltip.top}px`,
          transform: "translateX(-50%)"
        }}
      >
        {tooltip.text}
      </div>
    </div>
  );
}
