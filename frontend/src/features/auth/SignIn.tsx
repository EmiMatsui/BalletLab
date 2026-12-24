import { type FormEvent, type ReactNode, useCallback, useMemo, useState } from "react";
import { ApiError, createUserApi, type UserApi } from "../../services/api";

const STORAGE_KEY = "ballet-lab-local-token";

interface Props {
  children: (api: UserApi, signOut: (reason: string) => void) => ReactNode;
}

/**
 * Shows its children once someone is signed in.
 *
 * For now this accepts only the local test tokens printed by `make dev-token`,
 * and only in development builds. A real provider will replace the form.
 */
export function SignIn({ children }: Props) {
  // sessionStorage: survives a reload, but is gone when the tab closes.
  const [token, setToken] = useState(() => sessionStorage.getItem(STORAGE_KEY));
  const [message, setMessage] = useState("");
  const [checking, setChecking] = useState(false);
  const api = useMemo(() => (token ? createUserApi(token) : null), [token]);

  const signOut = useCallback((reason: string) => {
    sessionStorage.removeItem(STORAGE_KEY);
    setToken(null);
    setMessage(reason);
  }, []);

  if (api) return children(api, signOut);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const entered = String(new FormData(event.currentTarget).get("token")).trim();
    setChecking(true);
    setMessage("");
    try {
      await createUserApi(entered).getMe();
      sessionStorage.setItem(STORAGE_KEY, entered);
      setToken(entered);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "Sign-in failed.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <main>
      <p>
        <a href="#/">Back to home</a>
      </p>
      <h1>Sign in</h1>
      {message && <p role="alert">{message}</p>}
      {import.meta.env.DEV ? (
        <form onSubmit={(event) => void submit(event)}>
          <label htmlFor="token">Local test token</label>
          <input id="token" name="token" type="password" required autoComplete="off" />
          <p className="detail">
            Run <code>make dev-token DEV_USER=alice</code> and paste the result.
          </p>
          <button disabled={checking}>{checking ? "Checking…" : "Sign in"}</button>
        </form>
      ) : (
        <p>Sign-in is not available yet.</p>
      )}
    </main>
  );
}
