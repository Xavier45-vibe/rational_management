"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type TwoFactorReply = {
  totpURI?: string;
  backupCodes?: string[];
  message?: string;
  error?: string;
};

async function postTwoFactor(path: string, payload: Record<string, string>) {
  const response = await fetch(`/api/admin/two-factor/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json() as TwoFactorReply;
  if (!response.ok) throw new Error(result.message || result.error || `The server returned ${response.status}.`);
  return result;
}

export function AdminSecurity({ email, twoFactorEnabled }: { email: string; twoFactorEnabled: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [totpURI, setTotpURI] = useState("");
  const [code, setCode] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function enable() {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const result = await postTwoFactor("enable", { password });
      if (!result.totpURI) throw new Error("The authenticator setup could not be loaded.");
      setTotpURI(result.totpURI);
      setBackupCodes(result.backupCodes ?? []);
      setMessage("Add this account to your authenticator app, then verify a current code.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start two-factor setup.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    setError("");
    try {
      await postTwoFactor("verify-totp", { code });
      router.replace("/admin");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The authenticator code was not accepted.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="admin-security-page">
      <section className="admin-security-card">
        <span className="section-kicker">ACCOUNT SECURITY</span>
        <h1>Authenticator verification</h1>
        <p>Two-factor authentication protects administrator access for <strong>{email}</strong>.</p>
        {twoFactorEnabled ? (
          <>
            <div className="admin-security-status"><span aria-hidden="true">✓</span><strong>Authenticator enabled</strong></div>
            <p>Your admin session is protected. Keep your backup codes somewhere private and offline.</p>
            <button className="primary-button" type="button" onClick={() => { router.replace("/admin"); router.refresh(); }}>Continue to workspace</button>
          </>
        ) : (
          <>
            {!totpURI ? (
              <div className="admin-security-form">
                <label className="setting-field">Current password
                  <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
                </label>
                <button className="primary-button" type="button" disabled={busy || !password} onClick={enable}>{busy ? "Preparing…" : "Set up authenticator"}</button>
              </div>
            ) : (
              <>
                <div className="admin-totp-secret">
                  <strong>Authenticator setup URI</strong>
                  <p>In your authenticator app, add an account manually and paste this URI. It contains your private setup secret; do not share it.</p>
                  <code>{totpURI}</code>
                </div>
                {backupCodes.length > 0 && (
                  <div className="admin-backup-codes">
                    <strong>Save these one-time backup codes</strong>
                    <p>Each code can be used once if you lose access to your authenticator.</p>
                    <ul>{backupCodes.map((backupCode) => <li key={backupCode}><code>{backupCode}</code></li>)}</ul>
                  </div>
                )}
                <form className="admin-security-form" onSubmit={verify}>
                  <label className="setting-field">Six-digit authenticator code
                    <input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value)} required />
                  </label>
                  <button className="primary-button" type="submit" disabled={busy || code.length !== 6}>{busy ? "Verifying…" : "Verify and continue"}</button>
                </form>
              </>
            )}
          </>
        )}
        {message && <p className="auth-message" role="status">{message}</p>}
        {error && <p className="auth-message auth-error" role="alert">{error}</p>}
      </section>
    </main>
  );
}
