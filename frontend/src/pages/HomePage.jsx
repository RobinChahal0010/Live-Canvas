import React, { useEffect, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useBodyClass } from "../hooks/useBodyClass";
import { useCursor } from "../context/CursorContext";
import { getLoggedInUser, getToken } from "../utils/auth";
import "../styles/home.css";

const TITLE_TEXT = "Live Canvas";
const TAGLINE_WORDS = "Work Collaboratively With Your Team".split(" ");

const STICKERS = [
  { num: 1, alt: "Good Work sticker" },
  { num: 2, alt: "Monitor sticker" },
  { num: 3, alt: "OK hand sticker" },
  { num: 4, alt: "Coffee cup sticker" },
  { num: 5, alt: "FRIYAY sticker" },
  { num: 6, alt: "SUPER sticker" },
  { num: 7, alt: "AWESOME WORK sticker" },
  { num: 8, alt: "SNACK BREAK sticker" },
  { num: 9, alt: "Mail notification sticker" }
];

export default function HomePage() {
  useBodyClass("page-home");
  const navigate = useNavigate();
  const { setCursorStyle, resetCursor } = useCursor();
  const rootRef = useRef(null);
  const section1Ref = useRef(null);
  const footerRef = useRef(null);

  useEffect(() => {
    document.title = "Live Canvas - Welcome";
    resetCursor();
    return () => {
      resetCursor();
    };
  }, [resetCursor]);

  // Eye tracking across all .eye elements
  useEffect(() => {
    const handleMouseMove = (e) => {
      const root = rootRef.current;
      if (!root) return;
      root.querySelectorAll(".eye").forEach((eye) => {
        const r = eye.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const dx = e.clientX - cx;
        const dy = e.clientY - cy;
        const angle = Math.atan2(dy, dx);
        const maxD = (r.width / 2) * 0.45;
        const dist = Math.min(maxD, Math.hypot(dx, dy) / 10);
        const pupil = eye.querySelector(".pupil");
        if (pupil) {
          pupil.style.transform = `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px)`;
        }
      });
    };

    document.addEventListener("mousemove", handleMouseMove);
    return () => document.removeEventListener("mousemove", handleMouseMove);
  }, []);

  // Reset cursor when scrolling out of Section 1 + Scroll reveal for Sections 2, 3, 4
  useEffect(() => {
    const section1 = section1Ref.current;
    const root = rootRef.current;
    if (!section1 || !root) return;

    const resetObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) {
            setCursorStyle({ color: "#111", showLabel: false });
          }
        });
      },
      { threshold: 0.05 }
    );
    resetObserver.observe(section1);

    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in-view");
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.15 }
    );

    const revealEls = root.querySelectorAll(
      "#section2 .reveal-left, #section2 .reveal-right, #section3 .reveal-left, #section3 .reveal-right, #section4 .reveal-left, #section4 .reveal-right"
    );
    revealEls.forEach((el) => revealObserver.observe(el));

    return () => {
      resetObserver.disconnect();
      revealObserver.disconnect();
    };
  }, [setCursorStyle]);

  // Draggable footer stickers with boundary clamping
  useEffect(() => {
    const footer = footerRef.current;
    if (!footer) return;

    const stickers = Array.from(footer.querySelectorAll(".footer-sticker"));
    const cleanups = [];

    stickers.forEach((sticker) => {
      let isDragging = false;
      let offsetX = 0;
      let offsetY = 0;

      const onMouseDown = (e) => {
        isDragging = true;
        sticker.classList.add("dragging");
        const parent = sticker.offsetParent || footer;
        const parentRect = parent.getBoundingClientRect();
        const rect = sticker.getBoundingClientRect();

        offsetX = e.clientX - rect.left;
        offsetY = e.clientY - rect.top;

        const initialLeft = rect.left - parentRect.left;
        const initialTop = rect.top - parentRect.top;

        sticker.style.position = "absolute";
        sticker.style.left = `${initialLeft}px`;
        sticker.style.top = `${initialTop}px`;
        sticker.style.right = "auto";
        sticker.style.bottom = "auto";
        e.preventDefault();
      };

      const onMouseMove = (e) => {
        if (!isDragging) return;
        const parent = sticker.offsetParent || footer;
        const parentRect = parent.getBoundingClientRect();

        let newLeft = e.clientX - parentRect.left - offsetX;
        let newTop = e.clientY - parentRect.top - offsetY;

        const maxLeft = Math.max(0, parentRect.width - sticker.offsetWidth);
        const maxTop = Math.max(0, parentRect.height - sticker.offsetHeight);

        newLeft = Math.max(0, Math.min(newLeft, maxLeft));
        newTop = Math.max(0, Math.min(newTop, maxTop));

        sticker.style.left = `${newLeft}px`;
        sticker.style.top = `${newTop}px`;
      };

      const onMouseUp = () => {
        if (isDragging) {
          isDragging = false;
          sticker.classList.remove("dragging");
        }
      };

      sticker.addEventListener("mousedown", onMouseDown);
      document.addEventListener("mousemove", onMouseMove);
      document.addEventListener("mouseup", onMouseUp);

      cleanups.push(() => {
        sticker.removeEventListener("mousedown", onMouseDown);
        document.removeEventListener("mousemove", onMouseMove);
        document.removeEventListener("mouseup", onMouseUp);
      });
    });

    return () => cleanups.forEach((fn) => fn());
  }, []);

  const handleShapeEnter = (color, name) => {
    setCursorStyle({ color, label: name, showLabel: true });
  };

  const handleShapeLeave = () => {
    setCursorStyle({ showLabel: false });
  };

  const handleMediaEnter = (name) => {
    setCursorStyle({ color: "#111", label: name, showLabel: true });
  };

  const handleMediaLeave = () => {
    setCursorStyle({ showLabel: false });
  };

  const handleStartNow = (e) => {
    e.preventDefault();
    const logged = getLoggedInUser();
    const token = getToken();
    const target = "/saved";
    if (logged && token) {
      navigate(target);
    } else {
      navigate(`/login?redirect=${encodeURIComponent(target)}`);
    }
  };

  return (
    <div ref={rootRef} className="home-page-root">
      {/* HERO SECTION (SECTION 1) */}
      <section id="section1" ref={section1Ref}>
        <div
          className="shape shape-purple"
          data-color="#9900ff"
          data-name="Boop"
          onMouseEnter={() => handleShapeEnter("#9900ff", "Boop")}
          onMouseLeave={handleShapeLeave}
        >
          <div className="eyes-container">
            <div className="eye">
              <div className="pupil"></div>
            </div>
            <div className="eye">
              <div className="pupil"></div>
            </div>
          </div>
        </div>

        <div
          className="shape shape-pink"
          data-color="#ff0080"
          data-name="Bubble"
          onMouseEnter={() => handleShapeEnter("#ff0080", "Bubble")}
          onMouseLeave={handleShapeLeave}
        >
          <div className="eyes-container">
            <div className="eye">
              <div className="pupil"></div>
            </div>
            <div className="eye">
              <div className="pupil"></div>
            </div>
          </div>
        </div>

        <div
          className="shape shape-orange"
          data-color="#ff6600"
          data-name="Squash"
          onMouseEnter={() => handleShapeEnter("#ff6600", "Squash")}
          onMouseLeave={handleShapeLeave}
        >
          <div className="eyes-container">
            <div className="eye">
              <div className="pupil"></div>
            </div>
            <div className="eye">
              <div className="pupil"></div>
            </div>
          </div>
        </div>

        <div
          className="shape shape-green"
          data-color="#00cc66"
          data-name="Bean"
          onMouseEnter={() => handleShapeEnter("#00cc66", "Bean")}
          onMouseLeave={handleShapeLeave}
        >
          <div className="eyes-container">
            <div className="eye">
              <div className="pupil"></div>
            </div>
            <div className="eye">
              <div className="pupil"></div>
            </div>
          </div>
        </div>

        <div className="hero-content">
          <h1 className="title" id="titleText">
            {[...TITLE_TEXT].map((ch, i) => (
              <span
                key={i}
                className="letter"
                style={{ animationDelay: `${0.6 + i * 0.05}s` }}
              >
                {ch === " " ? "\u00A0" : ch}
              </span>
            ))}
          </h1>
          <p className="tagline" id="taglineText">
            {TAGLINE_WORDS.map((w, i) => (
              <React.Fragment key={i}>
                <span
                  className="letter"
                  style={{ animationDelay: `${1.2 + i * 0.15}s` }}
                >
                  {w}
                </span>
                {i < TAGLINE_WORDS.length - 1 ? " " : ""}
              </React.Fragment>
            ))}
          </p>
          <a
            href="/saved"
            id="startNow"
            className="hero-btn"
            data-color="#ffc800"
            data-name="Launch"
            onClick={handleStartNow}
          >
            Start Now
          </a>
        </div>
      </section>

      {/* SECTION 2: ABOUT LIVE CANVAS */}
      <section id="section2">
        <div className="section2-container">
          <div className="section2-content reveal-left">
            <h2 className="section2-title">
              Any tool. Any idea. Any canvas you want.
            </h2>
            <p className="section2-description">
              The most intuitive real-time collaborative workspace for teams and
              creators. Brainstorm, sketch, draw, and build together seamlessly
              on an endless canvas.
            </p>
          </div>
          <div className="section2-media reveal-right">
            <div
              className="puzzle-card"
              data-name="Collaboration"
              onMouseEnter={() => handleMediaEnter("Collaboration")}
              onMouseLeave={handleMediaLeave}
            >
              <img
                src="/assets/puzzle.png"
                alt="Live Canvas Collaboration"
                className="puzzle-img"
              />
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 3: ILLUSTRATION */}
      <section id="section3">
        <div className="section3-container">
          <div className="section3-media reveal-left">
            <div
              className="illustration-card"
              data-name="Ideation"
              onMouseEnter={() => handleMediaEnter("Ideation")}
              onMouseLeave={handleMediaLeave}
            >
              <img
                src="/assets/illustration.png"
                alt="Live Canvas Ideation"
                className="illustration-img"
              />
            </div>
          </div>
          <div className="section3-content reveal-right">
            <h2 className="section3-title">Think it. Sketch it. Ship it.</h2>
            <p className="section3-description">
              From rough wireframes to polished diagrams, Live Canvas gives
              every idea a place to breathe. Drag, drop, draw, and connect your
              thoughts at the speed of imagination.
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 4: SHARE & COLLABORATE */}
      <section id="section4">
        <div className="section4-container">
          <div className="section4-content reveal-left">
            <h2 className="section4-title">Share it. Ship it. Together.</h2>
            <p className="section4-description">
              Collaboration is at the heart of Live Canvas. Invite your team in
              real time, share canvases instantly, and watch your ideas grow
              together — no back-and-forth, no friction, just flow.
            </p>
          </div>
          <div className="section4-media reveal-right">
            <div
              className="illustration2-card"
              data-name="Share"
              onMouseEnter={() => handleMediaEnter("Share")}
              onMouseLeave={handleMediaLeave}
            >
              <img
                src="/assets/illustration2.png"
                alt="Live Canvas Share"
                className="illustration2-img"
              />
            </div>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      <div className="footer-wrapper">
        <footer className="site-footer" ref={footerRef}>
          <div className="footer-top">
            <div className="footer-col">
              <span className="footer-badge">about us</span>
              <h3 className="footer-heading">Live Canvas</h3>
              <p className="footer-subtext">
                A real-time collaborative canvas built for teams, creators, and
                thinkers everywhere.
              </p>
            </div>

            <div className="footer-col">
              <span className="footer-badge">navigate</span>
              <h3 className="footer-heading">Quick Links</h3>
              <Link
                to="/saved"
                className="footer-link"
                style={{ display: "block" }}
              >
                Open Canvas
              </Link>
              <Link
                to="/login"
                className="footer-link"
                style={{ display: "block" }}
              >
                Login
              </Link>
              <Link
                to="/signup"
                className="footer-link"
                style={{ display: "block" }}
              >
                Sign Up
              </Link>
            </div>

            <div className="footer-col">
              <span className="footer-badge">college project</span>
              <h3 className="footer-heading">Built With</h3>
              <p className="footer-subtext">
                Powered by React, Node.js, Express, Socket.io &amp; HTML5 Canvas
                API. Created for real-time team collaboration &amp; ideation.
              </p>
              <div className="footer-social">
                <a
                  href="https://github.com/RobinChahal0010/Live-Canvas"
                  target="_blank"
                  rel="noreferrer"
                  title="GitHub Project"
                  aria-label="GitHub"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.531 1.032 1.531 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.942.359.31.678.921.678 1.856 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z" />
                  </svg>
                </a>
              </div>
            </div>
          </div>

          {STICKERS.map((s) => (
            <div
              key={s.num}
              className={`footer-sticker sticker-${s.num} sticker-pos-${s.num}`}
            >
              <img src="/assets/stickers.png" alt={s.alt} draggable={false} />
            </div>
          ))}
        </footer>
      </div>
    </div>
  );
}
