import React, { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useBodyClass } from "../hooks/useBodyClass";
import { useCursor } from "../context/CursorContext";
import {
  normalizeInternalRedirect,
  setAuthSession
} from "../utils/auth";
import "../styles/auth.css";

export default function SignupPage() {
  useBodyClass("page-auth");
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { resetCursor } = useCursor();

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formMessage, setFormMessage] = useState({ text: "", type: "" });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    document.title = "Signup - LiveCanvas";
    resetCursor();
  }, [resetCursor]);

  const handleSignup = async () => {
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();

    if (trimmedName === "" || trimmedEmail === "" || trimmedPassword === "") {
      setFormMessage({ text: "Please fill all fields.", type: "error" });
      return;
    }

    if (
      trimmedName.length < 3 ||
      !/^[A-Za-z]+(?: [A-Za-z]+)*$/.test(trimmedName)
    ) {
      setFormMessage({
        text: "Name must be at least 3 characters and contain only alphabets and spaces.",
        type: "error"
      });
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormMessage({
        text: "Please enter a valid email address.",
        type: "error"
      });
      return;
    }

    if (
      trimmedPassword.length < 8 ||
      !/[A-Z]/.test(trimmedPassword) ||
      !/[a-z]/.test(trimmedPassword) ||
      !/[0-9]/.test(trimmedPassword) ||
      !/[!@#$%^&*(),.?":{}|<>]/.test(trimmedPassword)
    ) {
      setFormMessage({
        text: "Password must be at least 8 characters and include uppercase, lowercase, number, and special character.",
        type: "error"
      });
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          email: trimmedEmail,
          password: trimmedPassword
        })
      });
      const data = await response.json();
      if (response.ok) {
        setAuthSession(data.token, data.user);
        const redirect = normalizeInternalRedirect(
          searchParams.get("redirect"),
          "/saved"
        );
        navigate(redirect, { replace: true });
      } else {
        setFormMessage({ text: data.error || "Signup failed.", type: "error" });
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
      handleSignup();
    }
  };

  const redirectParam = searchParams.get("redirect");
  const loginUrl = redirectParam
    ? `/login?redirect=${encodeURIComponent(redirectParam)}`
    : "/login";

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-visual">
          <img src="/assets/signup.png" alt="Signup visual" />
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

          <h1>Create Account</h1>

          <p className="subtitle">Join LiveCanvas and start creating</p>

          <div className="input-group">
            <label htmlFor="name">Name</label>
            <input
              type="text"
              id="name"
              placeholder="Enter your name"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={handleKeyDown}
            />
          </div>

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
                placeholder="Create a password"
                autoComplete="new-password"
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

          <button id="signupBtn" type="button" onClick={handleSignup} disabled={submitting}>
            Create Account
          </button>

          <p className="switch-text">
            Already have an account? <Link to={loginUrl}>Login</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
