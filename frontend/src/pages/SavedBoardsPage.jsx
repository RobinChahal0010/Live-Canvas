import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useBodyClass } from "../hooks/useBodyClass";
import { useCursor } from "../context/CursorContext";
import {
  clearAuthSession,
  clearLegacyBoardStorage,
  getLoggedInUser,
  getToken,
  getUserProfilePicIdx,
  verifySession
} from "../utils/auth";
import "../styles/saved.css";

const BOARD_COLOR_PAIRS = [
  { color: "#ea9ec5", tab: "#f3b4d1", dark: "#cc598e" },
  { color: "#97c8f4", tab: "#b5dbfa", dark: "#68a5db" },
  { color: "#b9a7ea", tab: "#cfc2f2", dark: "#8f77cf" },
  { color: "#8ad8c4", tab: "#aae5d5", dark: "#52b097" },
  { color: "#f7b09c", tab: "#fac5b6", dark: "#d9765e" },
  { color: "#f5d378", tab: "#f8df9a", dark: "#cca13d" }
];

const CANVAS_STYLE_OPTIONS = [
  { value: "grid", label: "Grid" },
  { value: "dots", label: "Dots" },
  { value: "blank", label: "Blank" },
  { value: "lines", label: "Lines" }
];

const SORT_LABELS = {
  recent: "Recent",
  name: "Alphabetical",
  oldest: "Oldest"
};

function getBoardColor(board, index) {
  if (typeof board.colorIndex === "number" && !Number.isNaN(board.colorIndex)) {
    const len = BOARD_COLOR_PAIRS.length;
    return BOARD_COLOR_PAIRS[((board.colorIndex % len) + len) % len];
  }
  if (board.id) {
    let hash = 0;
    for (let i = 0; i < board.id.length; i++) {
      hash = (hash * 31 + board.id.charCodeAt(i)) % BOARD_COLOR_PAIRS.length;
    }
    return BOARD_COLOR_PAIRS[Math.abs(hash)];
  }
  return BOARD_COLOR_PAIRS[index % BOARD_COLOR_PAIRS.length];
}

function formatBoardDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Recently";
  }
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

export default function SavedBoardsPage() {
  useBodyClass("page-saved");
  const navigate = useNavigate();
  const location = useLocation();
  const { resetCursor } = useCursor();

  const [user, setUser] = useState(() => getLoggedInUser());
  const [profileIdx] = useState(() => getUserProfilePicIdx());
  const [boards, setBoards] = useState([]);
  const [loadingBoards, setLoadingBoards] = useState(true);
  const [submittingModal, setSubmittingModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState("recent");

  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState("create");
  const [boardName, setBoardName] = useState("");
  const [selectedStyle, setSelectedStyle] = useState("grid");

  const boardNameInputRef = useRef(null);
  const searchInputRef = useRef(null);

  useEffect(() => {
    document.title = "Saved Boards - LiveCanvas";
    resetCursor();
    clearLegacyBoardStorage();
  }, [resetCursor]);

  useEffect(() => {
    let active = true;
    const checkAuthAndFetchBoards = async () => {
      const localUser = getLoggedInUser();
      const token = getToken();
      if (!localUser || !token) {
        const redirect = location.pathname + location.search;
        navigate(`/login?redirect=${encodeURIComponent(redirect)}`, {
          replace: true
        });
        return;
      }
      const verified = await verifySession();
      if (!active) return;
      if (!verified) {
        const redirect = location.pathname + location.search;
        navigate(`/login?redirect=${encodeURIComponent(redirect)}`, {
          replace: true
        });
        return;
      }
      setUser(verified);

      try {
        const res = await fetch("/api/boards", {
          headers: { Authorization: `Bearer ${getToken()}` }
        });
        const data = await res.json();
        if (active && res.ok && Array.isArray(data.boards)) {
          setBoards(data.boards);
        }
      } catch (error) {
        console.error("Could not fetch boards:", error);
      } finally {
        if (active) setLoadingBoards(false);
      }
    };
    checkAuthAndFetchBoards();
    return () => {
      active = false;
    };
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    const closeDropdowns = () => {
      setUserMenuOpen(false);
      setSortMenuOpen(false);
    };
    document.addEventListener("click", closeDropdowns);
    return () => document.removeEventListener("click", closeDropdowns);
  }, []);

  const closeModal = useCallback(() => {
    setModalOpen(false);
    setBoardName("");
    setSelectedStyle("grid");
    setModalMode("create");
  }, []);

  const openModal = () => {
    setModalOpen(true);
    setTimeout(() => {
      const input = boardNameInputRef.current;
      if (input) {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      }
    }, 50);
  };

  const handleSubmitModal = useCallback(async () => {
    const name = boardName.trim();
    if (!name || submittingModal) return;

    const token = getToken();
    if (!token) {
      navigate("/login", { replace: true });
      return;
    }

    setSubmittingModal(true);
    try {
      if (modalMode === "join") {
        const cleanCode = name.replace(/[^a-z0-9]/gi, "").toUpperCase();
        if (!cleanCode) return;

        const res = await fetch("/api/boards/join", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            boardId: cleanCode,
            canvasStyle: selectedStyle === "blank" ? "blank" : selectedStyle
          })
        });
        const data = await res.json();
        if (!res.ok || !data.board) {
          alert(data.error || "Could not join board.");
          return;
        }

        const joinedBoard = data.board;
        setBoards((prev) => {
          const exists = prev.some((b) => b.id === joinedBoard.id);
          return exists ? prev : [joinedBoard, ...prev];
        });

        sessionStorage.setItem("currentBoardId", joinedBoard.id);
        sessionStorage.setItem(
          "currentCanvasStyle",
          joinedBoard.canvasStyle || selectedStyle
        );
        sessionStorage.setItem(
          "currentBoardName",
          joinedBoard.name || joinedBoard.id
        );
        closeModal();
        navigate(`/board?board=${encodeURIComponent(joinedBoard.id)}`);
        return;
      }

      const res = await fetch("/api/boards", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          name,
          canvasStyle: selectedStyle === "blank" ? "blank" : selectedStyle
        })
      });
      const data = await res.json();
      if (!res.ok || !data.board) {
        alert(data.error || "Could not create board.");
        return;
      }

      setBoards((prev) => [data.board, ...prev]);
      closeModal();
    } catch (error) {
      console.error("Board action failed:", error);
      alert("Could not connect to server. Please try again.");
    } finally {
      setSubmittingModal(false);
    }
  }, [boardName, closeModal, modalMode, navigate, selectedStyle, submittingModal]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") closeModal();
      if (e.key === "Enter" && boardName.trim().length > 0) {
        handleSubmitModal();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [boardName, closeModal, handleSubmitModal, modalOpen]);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore
    }
    clearAuthSession();
    navigate("/login");
  };

  const handleOpenBoard = (board) => {
    if (!board?.id) return;
    sessionStorage.setItem("currentBoardId", board.id);
    sessionStorage.setItem("currentBoardName", board.name || "Untitled");
    navigate(`/board?board=${encodeURIComponent(board.id)}`);
  };

  const hasBoards = boards.length > 0;
  const filteredBoards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? boards.filter(
          (b) =>
            (b.name || "").toLowerCase().includes(q) ||
            (b.id || "").toLowerCase().includes(q)
        )
      : [...boards];

    if (sortBy === "name") {
      list.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    } else if (sortBy === "oldest") {
      list.sort((a, b) => (a.created || 0) - (b.created || 0));
    } else {
      list.sort((a, b) => (b.created || 0) - (a.created || 0));
    }
    return list;
  }, [boards, searchQuery, sortBy]);

  const isJoinMode = modalMode === "join";

  return (
    <div
      className={`board-shell${hasBoards ? " has-boards" : ""}`}
      role="main"
    >
      {/* Floating nav */}
      <div className="board-header">
        <div className="header-brand">
          <img src="/assets/logo.png" alt="LiveCanvas" className="logo-img" />
          <h2>Live Canvas</h2>
        </div>
        <div className="header-actions">
          <div
            className="user-avatar-wrap"
            id="userAvatarBtn"
            title="Account"
            onClick={(e) => {
              e.stopPropagation();
              setUserMenuOpen((prev) => !prev);
              setSortMenuOpen(false);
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
          </div>
          <div
            className={`user-menu-dropdown${userMenuOpen ? " open" : ""}`}
            id="userMenuDropdown"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="user-menu-profile-row">
              <p className="user-menu-profile-name" id="userMenuName">
                {user?.name || user?.email || "User"}
              </p>
              <p className="user-menu-profile-email" id="userMenuEmail">
                {user?.email || ""}
              </p>
            </div>
            <Link to="/board?board=new" className="user-menu-item">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="3" />
                <path d="M8 12h8M12 8v8" />
              </svg>
              Whiteboard
            </Link>
            <Link to="/room" className="user-menu-item">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
              Rooms
            </Link>
            <div className="user-menu-divider"></div>
            <button
              type="button"
              className="user-menu-item danger"
              id="logoutBtn"
              onClick={handleLogout}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
              Sign out
            </button>
          </div>
        </div>
      </div>

      <div id="boardBody" className="board-body">
        <div className="projects-hero">
          <h1>Your Projects</h1>
          <p>Pick up where you left off, or start something new.</p>
        </div>

        <div className="projects-toolbar">
          <div className="toolbar-left">
            <button
              type="button"
              id="newBoardBtn"
              className="btn-new-project"
              onClick={openModal}
            >
              <span style={{ fontSize: "16px", lineHeight: 1, fontWeight: 700 }}>
                +
              </span>
              <span>New Project</span>
            </button>
            <div className="search-pill-wrap">
              <svg
                className="search-pill-icon"
                viewBox="0 0 24 24"
                width="16"
                height="16"
                stroke="currentColor"
                strokeWidth="2"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8"></circle>
                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
              </svg>
              <input
                ref={searchInputRef}
                type="text"
                id="boardSearchInput"
                className="search-pill-input"
                placeholder="Search projects..."
                autoComplete="off"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>
          <div className="toolbar-right">
            <button
              type="button"
              id="sortBtn"
              className="sort-pill-btn"
              aria-haspopup="true"
              onClick={(e) => {
                e.stopPropagation();
                setSortMenuOpen((prev) => !prev);
                setUserMenuOpen(false);
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                stroke="currentColor"
                strokeWidth="2"
                fill="none"
                strokeLinecap="round"
              >
                <line x1="4" y1="7" x2="20" y2="7"></line>
                <line x1="4" y1="12" x2="16" y2="12"></line>
                <line x1="4" y1="17" x2="12" y2="17"></line>
              </svg>
              <span id="sortLabel">{SORT_LABELS[sortBy]}</span>
              <svg
                viewBox="0 0 24 24"
                width="12"
                height="12"
                stroke="currentColor"
                strokeWidth="2.5"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9"></polyline>
              </svg>
            </button>
            <div
              className={`sort-menu-dropdown${sortMenuOpen ? " open" : ""}`}
              id="sortDropdown"
              onClick={(e) => e.stopPropagation()}
            >
              {Object.entries(SORT_LABELS).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`sort-option${sortBy === key ? " active" : ""}`}
                  data-sort={key}
                  onClick={() => {
                    setSortBy(key);
                    setSortMenuOpen(false);
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div id="boardList" className="board-grid" hidden={!hasBoards}>
          {hasBoards &&
            (filteredBoards.length > 0 ? (
              filteredBoards.map((board, index) => {
                const colors = getBoardColor(board, index);
                return (
                  <div
                    key={board.id || index}
                    className="board-card"
                    style={{
                      "--board-color": colors.color,
                      "--board-tab": colors.tab,
                      "--board-dark": colors.dark
                    }}
                    data-board-id={board.id || ""}
                    data-board-name={board.name || "Untitled"}
                    onClick={() => handleOpenBoard(board)}
                  >
                    <div className="board-card-folder">
                      <svg
                        className="folder-svg"
                        viewBox="0 0 220 200"
                        fill="none"
                        preserveAspectRatio="none"
                        xmlns="http://www.w3.org/2000/svg"
                      >
                        <path
                          d="M 10 32 C 10 18 18 10 32 10 L 92 10 C 104 10 110 18 112 30 L 114 36 L 198 36 C 210 36 216 42 216 54 L 216 176 C 216 190 206 198 192 198 L 34 198 C 20 198 10 190 10 176 Z"
                          fill="var(--board-tab, #f3b4d1)"
                        />
                        <path
                          d="M 10 46 C 10 36 18 30 28 30 L 198 30 C 208 30 216 36 216 46 L 216 60 C 200 48 150 44 116 44 C 74 44 26 50 10 68 Z"
                          fill="var(--board-dark, #cc598e)"
                        />
                        <path
                          d="M 10 62 C 10 52 16 46 26 46 L 102 46 C 110 46 114 38 118 32 C 122 28 126 26 134 26 L 196 26 C 208 26 216 34 216 46 L 216 174 C 216 188 206 198 192 198 L 34 198 C 20 198 10 188 10 174 Z"
                          fill="var(--board-color, #ea9ec5)"
                        />
                      </svg>
                    </div>
                    <div className="board-card-content">
                      <h3 className="board-card-name">
                        {board.name || "Untitled"}
                      </h3>
                      <div className="board-card-date">
                        {formatBoardDate(board.created || Date.now())}
                      </div>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="boards-no-results">
                <p>
                  No boards found matching "
                  <strong>{searchQuery.trim()}</strong>"
                </p>
                <button
                  type="button"
                  className="btn ghost"
                  id="clearSearchBtn"
                  style={{
                    padding: "7px 16px",
                    fontSize: "13px",
                    borderRadius: "10px"
                  }}
                  onClick={() => {
                    setSearchQuery("");
                    searchInputRef.current?.focus();
                  }}
                >
                  Clear search
                </button>
              </div>
            ))}
        </div>
      </div>

      <img
        id="emptyGraphic"
        src="/assets/saved.png"
        alt="saved graphic"
        className="graphic"
        style={{ display: !loadingBoards && !hasBoards ? "block" : "none" }}
      />

      {/* Create/join modal */}
      <div
        id="backdrop"
        className={`modal-backdrop${modalOpen ? " visible" : ""}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeModal();
        }}
      >
        <div
          className="modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modalTitle"
        >
          <div
            className="modal-top-tabs"
            aria-label="Create or join board options"
          >
            <button
              type="button"
              className={`modal-tab${modalMode === "create" ? " active" : ""}`}
              data-mode="create"
              onClick={() => setModalMode("create")}
            >
              Create
            </button>
            <button
              type="button"
              className={`modal-tab${modalMode === "join" ? " active" : ""}`}
              data-mode="join"
              onClick={() => {
                setModalMode("join");
                setBoardName("");
              }}
            >
              Join
            </button>
          </div>
          <img
            id="modalHeroImage"
            src={isJoinMode ? "/assets/join.png" : "/assets/popup.png"}
            alt={
              isJoinMode ? "Join board illustration" : "Create board illustration"
            }
            className="modal-hero"
          />
          <div className="modal-header">
            <h3 id="modalTitle">
              {isJoinMode ? "Join Board" : "Create New Board"}
            </h3>
          </div>
          <div className="row" id="boardNameRow">
            <label id="boardNameLabel" htmlFor="boardName">
              {isJoinMode ? "Enter the code" : "Board name"}
            </label>
            <input
              ref={boardNameInputRef}
              id="boardName"
              type="text"
              placeholder={
                isJoinMode ? "Enter the code" : "e.g. Project Ideas"
              }
              autoComplete="off"
              value={boardName}
              onChange={(e) => setBoardName(e.target.value)}
            />
          </div>
          <div
            className="row"
            id="styleRow"
            style={{ display: isJoinMode ? "none" : "block" }}
          >
            <label>Canvas style</label>
            <div
              className="options"
              id="options"
              role="radiogroup"
              aria-label="Canvas style options"
            >
              {CANVAS_STYLE_OPTIONS.map((opt) => {
                const isActive = selectedStyle === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    className={`option-btn${isActive ? " active" : ""}`}
                    data-value={opt.value}
                    aria-pressed={isActive ? "true" : "false"}
                    onClick={() => setSelectedStyle(opt.value)}
                  >
                    <span className="option-preview" aria-hidden="true">
                      <span className="option-check">✓</span>
                    </span>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="actions">
            <button
              id="cancelBtn"
              className="btn ghost"
              type="button"
              onClick={closeModal}
            >
              Cancel
            </button>
            <button
              id="createBtn"
              className="btn primary"
              type="button"
              disabled={boardName.trim().length === 0 || submittingModal}
              onClick={handleSubmitModal}
            >
              {isJoinMode ? "Join board" : "Create board"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
