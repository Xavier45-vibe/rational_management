"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { authClient } from "@/lib/auth-client";

type AuthMode = "login" | "signup" | "forgot" | "reset";

const copy: Record<AuthMode, { eyebrow: string; title: string; text: string; button: string }> = {
  login: { eyebrow: "WELCOME BACK", title: "Good to see you again.", text: "Pick up right where you left off.", button: "Log in" },
  signup: { eyebrow: "A FRESH START", title: "Make room for clarity.", text: "Your next chapter with money starts here.", button: "Create my account" },
  forgot: { eyebrow: "IT HAPPENS", title: "Let’s get you back in.", text: "A reset link will help you find your way back.", button: "Send reset link" },
  reset: { eyebrow: "A NEW BEGINNING", title: "Choose a new password.", text: "Make it one only you know.", button: "Save new password" },
};

export function AuthPage({ mode, resetToken }: { mode: AuthMode; resetToken?: string }) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const content = copy[mode];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setErrorMessage("");

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();
    const password = String(formData.get("password") ?? "");

    if (mode === "reset" && password !== formData.get("confirmPassword")) {
      setErrorMessage("Those passwords don’t match.");
      return;
    }

    setIsSubmitting(true);

    try {
      if (mode === "signup") {
        const name = String(formData.get("name") ?? "").trim();
        const { error } = await authClient.signUp.email({ name, email, password });
        if (error) throw new Error(error.message);
        router.replace("/");
        router.refresh();
        return;
      }

      if (mode === "login") {
        const { error } = await authClient.signIn.email({ email, password });
        if (error) throw new Error(error.message);
        router.replace("/");
        router.refresh();
        return;
      }

      if (mode === "forgot") {
        const { error } = await authClient.requestPasswordReset({
          email,
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (error) throw new Error(error.message);
        setMessage("If an account exists for this address, a password-reset link is on its way.");
        return;
      }

      if (!resetToken) {
        throw new Error("This password-reset link is missing or invalid. Request a new one.");
      }
      const { error } = await authClient.resetPassword({ newPassword: password, token: resetToken });
      if (error) throw new Error(error.message);
      router.replace("/");
      router.refresh();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Authentication failed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <Link href="/" className="auth-back"><span>←</span> Back to Morrow</Link>
      <section className="auth-layout">
        <aside className="auth-story">
          <Link className="brand auth-brand" href="/">
            <span className="brand-mark"><span /></span><span>morrow<span className="brand-period">.</span></span>
          </Link>
          <div className="auth-story-copy">
            <span className="auth-eyebrow"><span className="live-dot" /> A CALMER WAY TO KEEP TRACK</span>
            <h1>Your money<br />should feel like <em>yours.</em></h1>
            <p>Small steps, honest numbers, and a little more room to breathe.</p>
            <div className="auth-quote"><div className="quote-dots"><span /><span /><span /></div><div className="quote-line" /><strong>“Finally, money stuff that feels like me.”</strong><span>— someone getting there, too</span></div>
          </div>
          <span className="auth-story-foot">GOOD THINGS TAKE TIME. SO DOES SAVING.</span>
          <div className="auth-decoration" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /><i /><i /></div>
        </aside>
        <section className="auth-form-panel">
          <div className="auth-form-wrap">
            <div className="auth-heading"><span className="section-kicker">{content.eyebrow}</span><h2>{content.title}</h2><p>{content.text}</p></div>
            <form className="auth-form" onSubmit={submit}>
              {mode === "signup" && <label className="field-label">Your name<div className="auth-input"><Icon name="overview" size={17} /><input type="text" name="name" placeholder="Alex Morgan" autoComplete="name" required /></div></label>}
              {mode !== "reset" && <label className="field-label">Email address<div className="auth-input"><Icon name="mail" size={17} /><input type="email" name="email" placeholder="you@example.com" autoComplete="email" required /></div></label>}
              {mode !== "forgot" && <label className="field-label">Password<div className="auth-input"><Icon name="lock" size={17} /><input type={showPassword ? "text" : "password"} name="password" placeholder="At least 8 characters" minLength={8} autoComplete={mode === "login" ? "current-password" : "new-password"} required /><button className="password-toggle" type="button" aria-label={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword((value) => !value)}><Icon name="eye" size={17} /></button></div></label>}
              {mode === "reset" && <label className="field-label">Confirm new password<div className="auth-input"><Icon name="lock" size={17} /><input type={showPassword ? "text" : "password"} name="confirmPassword" placeholder="Enter your password again" minLength={8} autoComplete="new-password" required /></div></label>}
              {mode === "login" && <div className="auth-options"><label className="remember-label"><input type="checkbox" /> <span>Remember me</span></label><Link href="/forgot-password">Forgot password?</Link></div>}
              {message && <p className="auth-message" role="status">{message}</p>}
              {errorMessage && <p className="auth-message auth-error" role="alert">{errorMessage}</p>}
              <button className="primary-button auth-submit" type="submit" disabled={isSubmitting}>{isSubmitting ? "Please wait…" : content.button}<span>↗</span></button>
            </form>
            <div className="auth-switch">
              {mode === "login" && <>New around here? <Link href="/sign-up">Create an account <span>↗</span></Link></>}
              {mode === "signup" && <>Already have a little space here? <Link href="/login">Log in</Link></>}
              {mode === "forgot" && <>Remembered it? <Link href="/login">Back to log in</Link></>}
              {mode === "reset" && <>Found your way back? <Link href="/login">Log in</Link></>}
            </div>
            {(mode === "login" || mode === "signup") && <p className="auth-legal">By continuing, you agree to our <a href="#terms">Terms</a> and <a href="#privacy">Privacy Policy</a>.</p>}
          </div>
          <footer className="auth-footer"><span>© Morrow</span><span>YOUR MONEY, YOUR PACE.</span></footer>
        </section>
      </section>
    </main>
  );
}
