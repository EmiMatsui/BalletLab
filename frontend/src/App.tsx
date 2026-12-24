import { useSyncExternalStore } from "react";
import { SignIn } from "./features/auth/SignIn";
import { HomePage } from "./features/HomePage";
import { PracticePage } from "./features/practice/PracticePage";

function subscribe(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Two pages do not need a routing library. The hash keeps Back and links working. */
export function App() {
  const route = useSyncExternalStore(subscribe, () => window.location.hash);
  if (route !== "#/practice") return <HomePage />;
  return <SignIn>{(api, signOut) => <PracticePage api={api} onSignedOut={signOut} />}</SignIn>;
}
