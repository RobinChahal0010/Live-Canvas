import React from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useSearchParams
} from "react-router-dom";
import { CursorProvider } from "./context/CursorContext";
import CustomCursor from "./components/CustomCursor";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import SignupPage from "./pages/SignupPage";
import SavedBoardsPage from "./pages/SavedBoardsPage";
import RoomPage from "./pages/RoomPage";
import CanvasPage from "./pages/CanvasPage";
import "./styles/cursor.css";

function RootEntry() {
  const [searchParams] = useSearchParams();
  if (searchParams.has("board")) {
    return <CanvasPage />;
  }
  return <HomePage />;
}

export default function App() {
  return (
    <CursorProvider>
      <BrowserRouter>
        <CustomCursor />
        <Routes>
          <Route path="/" element={<RootEntry />} />
          <Route path="/home" element={<HomePage />} />
          <Route path="/home.html" element={<HomePage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/login.html" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/signup.html" element={<SignupPage />} />
          <Route path="/saved" element={<SavedBoardsPage />} />
          <Route path="/saved.html" element={<SavedBoardsPage />} />
          <Route path="/room" element={<RoomPage />} />
          <Route path="/room.html" element={<RoomPage />} />
          <Route path="/board" element={<CanvasPage />} />
          <Route path="/canvas" element={<CanvasPage />} />
          <Route path="/index.html" element={<CanvasPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </CursorProvider>
  );
}
