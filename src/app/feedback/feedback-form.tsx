"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";

export function FeedbackForm({ name }: { name: string }) {
  const [rating, setRating] = useState("5");
  const [category, setCategory] = useState("other");
  const [message, setMessage] = useState("");
  const [screenshot, setScreenshot] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const formData = new FormData();
    formData.set("rating", rating);
    formData.set("category", category);
    formData.set("message", message);
    const sessionId = window.sessionStorage.getItem("morrow-activity-session");
    if (sessionId) formData.set("sessionId", sessionId);
    if (screenshot) formData.set("screenshot", screenshot);
    try {
      const response = await fetch("/api/feedback", { method: "POST", body: formData });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || `The server returned ${response.status}.`);
      setSubmitted(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to send feedback.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="feedback-page">
      <Link href="/" className="feedback-back">← Back to Morrow</Link>
      <section className="feedback-card">
        <span className="section-kicker">YOUR VOICE MATTERS</span>
        <h1>How is Morrow working for you{name ? `, ${name}` : ""}?</h1>
        {submitted ? (
          <div className="feedback-success" role="status">
            <strong>Thank you for sharing.</strong>
            <p>Your feedback has been sent to the Morrow team.</p>
            <Link className="primary-button" href="/">Return to your dashboard</Link>
          </div>
        ) : (
          <form className="feedback-form" onSubmit={submit}>
            <label className="setting-field">Rating
              <select value={rating} onChange={(event) => setRating(event.target.value)}>
                <option value="5">5 — Excellent</option>
                <option value="4">4 — Good</option>
                <option value="3">3 — Okay</option>
                <option value="2">2 — Not great</option>
                <option value="1">1 — Needs work</option>
              </select>
            </label>
            <label className="setting-field">Topic
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="bug">Something isn&apos;t working</option>
                <option value="idea">I have an idea</option>
                <option value="account">My account</option>
                <option value="spending">Spending and transactions</option>
                <option value="other">Something else</option>
              </select>
            </label>
            <label className="setting-field">Your message
              <textarea value={message} onChange={(event) => setMessage(event.target.value)} minLength={5} maxLength={3000} rows={6} required placeholder="Tell us what happened or what could be better." />
            </label>
            <label className="setting-field">Screenshot (optional)
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setScreenshot(event.target.files?.[0] ?? null)} />
            </label>
            <p className="feedback-privacy">We never ask for passwords or card details. A screenshot is optional and will be visible only to authorized support staff.</p>
            {error && <p className="admin-error" role="alert">{error}</p>}
            <button className="primary-button" type="submit" disabled={busy || message.trim().length < 5}>{busy ? "Sending…" : "Send feedback"}</button>
          </form>
        )}
      </section>
    </main>
  );
}
