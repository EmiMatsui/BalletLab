import { type ReactNode, useSyncExternalStore } from "react";
import { SignIn } from "./features/auth/SignIn";
import { type Focus, isFocus } from "./features/coach/feedback";
import { ProgressPage } from "./features/coach/ProgressPage";
import { ComparePage } from "./features/compare/ComparePage";
import { SessionPage } from "./features/history/SessionPage";
import { SessionsPage } from "./features/history/SessionsPage";
import { HomePage } from "./features/home/HomePage";
import { PracticePage } from "./features/practice/PracticePage";
import { ReviewPage } from "./features/review/ReviewPage";
import { SettingsPage } from "./features/settings/SettingsPage";
import type { UserApi } from "./services/api";

type SignedInPage = (api: UserApi, onSignedOut: (reason: string) => void) => ReactNode;

const LINKS = [
  { href: "#/", label: "Home" },
  { href: "#/practice", label: "Practice" },
  { href: "#/progress", label: "Progress" },
  { href: "#/review", label: "Review" },
  { href: "#/compare", label: "Compare" },
  { href: "#/sessions", label: "Past sessions" },
  { href: "#/settings", label: "Settings" },
];

function findPage(route: string, focus: Focus | null): SignedInPage | null {
  const session = /^#\/sessions\/([0-9a-f-]{36})$/.exec(route)?.[1];
  if (session) {
    return (api, out) => (
      <SessionPage key={session} api={api} sessionId={session} onSignedOut={out} />
    );
  }
  switch (route) {
    case "#/practice":
      return (api, out) => <PracticePage api={api} focus={focus} onSignedOut={out} />;
    case "#/progress":
      return (api, out) => <ProgressPage api={api} onSignedOut={out} />;
    case "#/review":
      return (api, out) => <ReviewPage api={api} onSignedOut={out} />;
    case "#/compare":
      return () => <ComparePage />;
    case "#/sessions":
      return (api, out) => <SessionsPage api={api} onSignedOut={out} />;
    case "#/settings":
      return (api, out) => <SettingsPage api={api} onSignedOut={out} />;
    default:
      return null;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** The hash keeps Back, reload and links working without a routing library. */
export function App() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const [route = "", query] = hash.split("?");
  const focus = new URLSearchParams(query).get("focus");
  const page = findPage(route, isFocus(focus) ? focus : null);
  if (!page) return <HomePage />;
  return (
    <SignIn>
      {(api, signOut) => (
        <>
          <nav aria-label="Main">
            {LINKS.map(({ href, label }) => (
              <a key={href} href={href} aria-current={href === route ? "page" : undefined}>
                {label}
              </a>
            ))}
            <button className="link" onClick={() => signOut("You are signed out.")}>
              Sign out
            </button>
          </nav>
          {page(api, signOut)}
        </>
      )}
    </SignIn>
  );
}
