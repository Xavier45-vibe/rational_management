import Link from "next/link";

export default function AccountSuspendedPage() {
  return (
    <main className="account-suspended-page">
      <section>
        <span className="section-kicker">ACCOUNT ACCESS</span>
        <h1>Your account is temporarily unavailable.</h1>
        <p>For help, contact Morrow support. Your saved financial records remain protected.</p>
        <Link className="primary-button" href="/login">Return to sign in</Link>
      </section>
    </main>
  );
}
