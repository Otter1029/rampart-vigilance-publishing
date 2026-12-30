// © 2026 Rampart Vigilance Publishing LLC (TX SOS File #805847716). All rights reserved.
"use client";

import { useState } from "react";
import { BRAND } from "@/lib/brand";
import { csrfFetch } from "@/lib/csrf-fetch";
import { CypressBoundLogo } from "@/components/CypressBoundLogo";
import { LegalLinks } from "@/components/LegalLinks";

type RecoveryQuestion = { key: string; label: string };

export function SignInGate() {
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [resetMethod, setResetMethod] = useState<"email" | "questions">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [questions, setQuestions] = useState<RecoveryQuestion[]>([]);
  const [answers, setAnswers] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function resetForgotState() {
    setResetMethod("email");
    setQuestions([]);
    setAnswers([]);
    setError("");
    setMessage("");
    setEmail("");
    setPassword("");
  }

  async function submit() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "forgot" && resetMethod === "email") {
        const response = await csrfFetch("/api/auth/forgot-password", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const data = await response.json().catch(() => ({})) as { error?: string; message?: string };
        if (!response.ok) {
          setError(data.error || "Could not send a reset link.");
          return;
        }
        setMessage(data.message || "Ask your store owner or manager to reset your password.");
        return;
      }
      if (mode === "forgot" && resetMethod === "questions" && questions.length === 0) {
        const response = await csrfFetch("/api/auth/recovery-questions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const data = await response.json().catch(() => ({})) as {
          error?: string;
          configured?: boolean;
          message?: string;
          questions?: RecoveryQuestion[];
        };
        if (!response.ok) {
          setError(data.error || "Could not check recovery questions.");
          return;
        }
        if (!data.configured || !data.questions?.length) {
          setMessage(data.message || "If that email has recovery questions, they will appear here. If not, use the email reset link or ask your store owner.");
          return;
        }
        setQuestions(data.questions);
        setAnswers(data.questions.map(() => ""));
        return;
      }
      if (mode === "forgot" && resetMethod === "questions") {
        const response = await csrfFetch("/api/auth/recovery-reset", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, answers, password }),
        });
        const data = await response.json().catch(() => ({})) as { error?: string };
        if (!response.ok) {
          setError(data.error || "Those answers did not match.");
          return;
        }
        setMessage("Password saved. You can sign in with the new password.");
        setQuestions([]);
        setAnswers([]);
        setPassword("");
        return;
      }
      const response = await csrfFetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) {
        setError(data.error || "That email or password did not match.");
        return;
      }
      window.location.assign("/");
    } finally {
      setBusy(false);
    }
  }

  const forgotQuestions = mode === "forgot" && resetMethod === "questions";

  return (
    <div className="shell gate-shell">
      <header className="topbar">
        <div className="brand">
          <CypressBoundLogo variant="light" showWordmark />
          <span>Independent bookstore operations</span>
        </div>
      </header>
      <main className="gate-main">
        <section className="card gate-card">
          <p className="eyebrow">{mode === "forgot" ? "Account help" : "Welcome"}</p>
          <h1>{mode === "forgot" ? "Forgot password?" : "Sign in to CypressBound"}</h1>
          <p>
            {mode === "forgot"
              ? "Enter the staff email for this store. If email is not set up, ask your store owner or manager to reset your password."
              : "Use the email and password for your bookstore staff account."}
          </p>
          {mode === "forgot" ? (
            <div className="gate-actions">
              <button className={resetMethod === "email" ? "btn primary" : "btn"} type="button" onClick={() => { setResetMethod("email"); setQuestions([]); setAnswers([]); setError(""); setMessage(""); setPassword(""); }}>
                Email reset link
              </button>
              <button className={resetMethod === "questions" ? "btn primary" : "btn"} type="button" onClick={() => { setResetMethod("questions"); setQuestions([]); setAnswers([]); setError(""); setMessage(""); setPassword(""); }}>
                Reset with security questions
              </button>
            </div>
          ) : null}
          <div className="fields">
            <label className="field span">Email
              <input value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="username" />
            </label>
            {mode === "signin" ? (
              <label className="field span">Password
                <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="current-password" />
              </label>
            ) : null}
            {forgotQuestions && questions.length > 0 ? questions.map((question, index) => (
              <label className="field span" key={question.key}>{question.label}
                <input value={answers[index] ?? ""} onChange={(event) => setAnswers((current) => current.map((answer, answerIndex) => answerIndex === index ? event.target.value : answer))} autoComplete="off" />
              </label>
            )) : null}
            {forgotQuestions && questions.length > 0 ? (
              <label className="field span">New password
                <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" />
              </label>
            ) : null}
          </div>
          {error ? <p className="field-error">{error}</p> : null}
          {message ? <p className="banner match" role="status">{message}</p> : null}
          <div className="gate-actions">
            <button className="btn primary gate-primary" type="button" disabled={busy} onClick={() => { void submit(); }}>
              {mode === "forgot" && resetMethod === "email" ? "Ask for a reset" : null}
              {mode === "forgot" && resetMethod === "questions" && questions.length === 0 ? "Show my questions" : null}
              {mode === "forgot" && resetMethod === "questions" && questions.length > 0 ? "Save new password" : null}
              {mode === "signin" ? "Sign in" : null}
            </button>
            <button className="btn" type="button" onClick={() => { setMode(mode === "forgot" ? "signin" : "forgot"); resetForgotState(); }}>
              {mode === "forgot" ? "Back to sign in" : "Forgot password?"}
            </button>
            {mode === "signin" ? <a className="btn" href="/signup">Create a store account</a> : null}
          </div>
        </section>
      </main>
      <footer className="gate-footer">
        <span>{BRAND.displayName}</span>
        <span>Independent bookstore operations</span>
        <LegalLinks />
      </footer>
    </div>
  );
}
