import React, { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useBodyClass } from "../hooks/useBodyClass";
import { useCursor } from "../context/CursorContext";
import { verifySession } from "../utils/auth";
import "../styles/canvas.css";

function generateRoomId() {
  return Math.random().toString(36).substring(2, 8).toUpperCase();
}

export default function RoomPage() {
  useBodyClass("page-room");
  const navigate = useNavigate();
  const location = useLocation();
  const { resetCursor } = useCursor();

  const [showJoinSection, setShowJoinSection] = useState(false);
  const [showCreatedRoom, setShowCreatedRoom] = useState(false);
  const [roomCode, setRoomCode] = useState("");
  const [createdRoomId, setCreatedRoomId] = useState("");
  const [copyLabel, setCopyLabel] = useState("Copy Link");

  const roomCodeInputRef = useRef(null);
  const roomLinkInputRef = useRef(null);

  useEffect(() => {
    document.title = "LiveCanvas";
    resetCursor();
  }, [resetCursor]);

  const requireLogin = async () => {
    const user = await verifySession();
    if (user) return true;
    const redirect = location.pathname + location.search;
    navigate(`/login?redirect=${encodeURIComponent(redirect)}`, { replace: true });
    return false;
  };

  const handleCreateRoom = async () => {
    if (!(await requireLogin())) return;
    const roomId = generateRoomId();
    sessionStorage.setItem("roomId", roomId);
    setCreatedRoomId(roomId);
    setShowCreatedRoom(true);
    setCopyLabel("Copy Link");
  };

  const handleShowJoin = async () => {
    if (!(await requireLogin())) return;
    setShowJoinSection(true);
    setTimeout(() => roomCodeInputRef.current?.focus(), 0);
  };

  const handleJoinRoom = async () => {
    if (!(await requireLogin())) return;
    const code = roomCode.trim().toUpperCase();
    if (!code) {
      alert("Please enter a room code.");
      return;
    }
    sessionStorage.setItem("roomId", code);
    navigate(`/board?board=${encodeURIComponent(code)}`);
  };

  const handleCopyRoom = async () => {
    const roomId = createdRoomId || sessionStorage.getItem("roomId");
    if (!roomId) {
      alert("No room available.");
      return;
    }

    try {
      await navigator.clipboard.writeText(roomId);
      setCopyLabel("Copied ✓");
      setTimeout(() => {
        setCopyLabel("Copy Code");
      }, 1500);
    } catch {
      if (roomLinkInputRef.current) {
        roomLinkInputRef.current.select();
        document.execCommand("copy");
      }
    }
  };

  const handleEnterRoom = async () => {
    if (!(await requireLogin())) return;
    const roomId = createdRoomId || sessionStorage.getItem("roomId");
    if (!roomId) {
      alert("Room not created.");
      return;
    }
    navigate(`/board?board=${encodeURIComponent(roomId)}`);
  };

  return (
    <div className="room-page">
      <div className="room-card">
        <h1>LiveCanvas</h1>
        <p>Your collaborative workspace</p>

        <button id="createRoomBtn" type="button" onClick={handleCreateRoom}>
          👥 Create Room
        </button>

        <button id="joinRoomBtn" type="button" onClick={handleShowJoin}>
          🔗 Join Room
        </button>

        <div
          id="joinSection"
          className={`join-section${showJoinSection ? " open" : ""}`}
        >
          <input
            ref={roomCodeInputRef}
            type="text"
            id="roomCode"
            placeholder="Enter Room Code"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleJoinRoom();
            }}
          />
          <button id="joinBtn" type="button" onClick={handleJoinRoom}>
            Join
          </button>
        </div>

        <div
          id="createdRoom"
          className={`created-room${showCreatedRoom ? " open" : ""}`}
        >
          <p>Your room is ready 🎉</p>
          <input
            ref={roomLinkInputRef}
            type="text"
            id="roomLink"
            readOnly
            value={createdRoomId}
          />
          <button id="copyRoomBtn" type="button" onClick={handleCopyRoom}>
            {copyLabel}
          </button>
          <button id="enterRoomBtn" type="button" onClick={handleEnterRoom}>
            Enter Room
          </button>
        </div>
      </div>
    </div>
  );
}
