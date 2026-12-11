import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useBodyClass } from "../hooks/useBodyClass";
import { useCursor } from "../context/CursorContext";
import {
  getLoggedInUser,
  getToken,
  normalizeInternalRedirect,
  setAuthSession,
  verifySession
} from "../utils/auth";
import "../styles/auth.css";

export default function LoginPage() {
  useBodyClass("page-auth");
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { resetCursor } = useCursor();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formMessage, setFormMessage] = useState({ text: "", type: "" });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Login - LiveCanvas";
    resetCursor();
    let active = true;
    const existingUser = getLoggedInUser();
    const existingToken = getToken();
    if (existingUser && existingToken) {
      verifySession().then((verified) => {
        if (!active || !verified) return;
        const target = normalizeInternalRedirect(
          searchParams.get("redirect"),
          "/saved"
        );
        navigate(target, { replace: true });
      });
    }
    return () => {
      active = false;
    };
  }, [navigate, resetCursor, searchParams]);

  const handleLogin = async () => {
    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();

    if (trimmedEmail === "" || trimmedPassword === "") {
      setFormMessage({ text: "Please enter email and password.", type: "error" });
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmedEmail, password: trimmedPassword })
      });
      const data = await response.json();
      if (response.ok) {
        setAuthSession(data.token, data.user);
        const target = normalizeInternalRedirect(
          searchParams.get("redirect"),
          "/saved"
        );
        navigate(target, { replace: true });
      } else {
        setFormMessage({ text: data.error || "Login failed.", type: "error" });
      }
    } catch {
      setFormMessage({
        text: "Could not connect to server. Please try again.",
        type: "error"
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === "Enter") {
      handleLogin();
    }
  };

  const redirectParam = searchParams.get("redirect");
  const signupUrl = redirectParam
    ? `/signup?redirect=${encodeURIComponent(redirectParam)}`
    : "/signup";

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-visual">
          <img src="/assets/login.png" alt="Login visual" />
        </div>

        <div className="auth-form">
          <div className="auth-logo">
            <img
              src="/assets/logo_bg.png"
              alt="LiveCanvas"
              className="auth-logo-img"
            />
            <h2>LiveCanvas</h2>
          </div>

          <h1>Welcome Back!</h1>

          <p className="subtitle">Login to continue to your whiteboard</p>

          <div className="input-group">
            <label htmlFor="email">Email</label>
            <input
              type="email"
              id="email"
              placeholder="Enter your email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={handleKeyDown}
            />
          </div>

          <div className="input-group">
            <label htmlFor="password">Password</label>
            <div className="password-container">
              <input
                type={showPassword ? "text" : "password"}
                id="password"
                placeholder="Enter your password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={handleKeyDown}
              />
              <span
                id="togglePassword"
                className="eye-icon"
                onClick={() => setShowPassword((prev) => !prev)}
              >
                <img
                  id="eyeIcon"
                  src={showPassword ? "/assets/eye.png" : "/assets/eye-off.png"}
                  alt={showPassword ? "Hide password" : "Show password"}
                />
              </span>
            </div>
          </div>

          <p
            id="formMessage"
            className={`form-message${formMessage.type ? ` ${formMessage.type}` : ""}`}
            aria-live="polite"
          >
            {formMessage.text}
          </p>

          <button id="loginBtn" type="button" onClick={handleLogin} disabled={submitting}>
            Login
          </button>

          <p className="switch-text">
            Don't have an account? <Link to={signupUrl}>Create Account</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
