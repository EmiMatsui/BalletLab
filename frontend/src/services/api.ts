import type { components } from "../types/api";

type Schemas = components["schemas"];
export type Capabilities = Schemas["Capabilities"];
export type PracticeMode = Schemas["PracticeMode"];
export type Technique = Schemas["TechniqueOut"];

export class ApiError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryable: boolean,
    readonly requestId?: string,
  ) {
    super(message);
  }
}

/** The sign-in ran out or was refused, so the dancer has to sign in again. */
export function isSignInProblem(error: unknown): error is ApiError {
  return error instanceof ApiError && ["TOKEN_EXPIRED", "INVALID_TOKEN", "ACCOUNT_DELETED"].includes(error.code);
}

function isErrorResponse(body: unknown): body is Schemas["ErrorResponse"] {
  return typeof body === "object" && body !== null && "error" in body && "request_id" in body;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  read?: (response: Response) => Promise<T>,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, options);
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new ApiError("NETWORK_ERROR", "Could not reach the server.", true);
  }
  if (response.status === 204) return undefined as T;
  if (response.ok && read) return read(response);
  // A proxy in front of the API can answer with something other than JSON.
  const body: unknown = await response.json().catch(() => null);
  if (response.ok && body !== null) return body as T;
  if (isErrorResponse(body)) {
    const { code, message, retryable } = body.error;
    throw new ApiError(code, message, retryable, body.request_id);
  }
  throw new ApiError("BAD_RESPONSE", "The server gave an unexpected response.", true);
}

const get = <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal });

export const getReadiness = (signal?: AbortSignal) => get<Schemas["Health"]>("/readyz", signal);
export const getCapabilities = (signal?: AbortSignal) =>
  get<Capabilities>("/api/v1/capabilities", signal);
export const getTechniques = (signal?: AbortSignal) =>
  get<Schemas["TechniqueList"]>("/api/v1/techniques", signal);

export type PracticeSession = Schemas["SessionOut"];
export type Attempt = Schemas["AttemptOut"];
export type AttemptDetail = Schemas["AttemptDetail"];
export type Video = Schemas["AssetOut"];
export type SavedAnalysis = Schemas["AnalysisOut"];
export type ProgressItem = Schemas["ProgressItem"];
export type AnalysisResult = Schemas["AnalysisCreate"];
export type Fact = Schemas["Fact"];
export type Explanation = Schemas["ExplanationOut"];
export type Profile = Schemas["ProfileOut"];
export type ProfileUpdate = Schemas["ProfileUpdate"];

/** Calls made on behalf of a signed-in user. */
export function createUserApi(token: string) {
  const authorization = { Authorization: `Bearer ${token}` };
  const send = <T>(method: string, path: string, body?: unknown, keepalive = false) =>
    request<T>(`/api/v1${path}`, {
      method,
      keepalive,
      headers: {
        ...authorization,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  return {
    getMe: () => send<Schemas["UserOut"]>("GET", "/users/me"),
    deleteAccount: () => send<undefined>("DELETE", "/users/me"),
    /** Repeating a call with the same key and body returns the first session. */
    createSession: (body: Schemas["SessionCreate"], key: string) =>
      request<PracticeSession>("/api/v1/sessions", {
        method: "POST",
        headers: { ...authorization, "Content-Type": "application/json", "Idempotency-Key": key },
        body: JSON.stringify(body),
      }),
    completeSession: (id: string) =>
      send<PracticeSession>("PATCH", `/sessions/${id}`, { status: "completed" }),
    getProfile: () => send<Schemas["ProfileOut"]>("GET", "/users/me/profile"),
    updateProfile: (changes: ProfileUpdate) =>
      send<Profile>("PATCH", "/users/me/profile", changes),
    listSessions: (cursor?: string) =>
      send<Schemas["SessionPage"]>(
        "GET",
        `/sessions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
      ),
    getSession: (id: string) => send<PracticeSession>("GET", `/sessions/${id}`),
    deleteSession: (id: string) => send<undefined>("DELETE", `/sessions/${id}`),
    listAttempts: (sessionId: string) =>
      send<Schemas["AttemptList"]>("GET", `/sessions/${sessionId}/attempts`),
    getVideo: (assetId: string, signal: AbortSignal) =>
      request<Blob>(
        `/api/v1/assets/${assetId}/content`,
        { signal, headers: authorization },
        (response) => response.blob(),
      ),
    startAttempt: (sessionId: string, source: Schemas["AttemptCreate"]["input_source"]) =>
      send<Attempt>("POST", `/sessions/${sessionId}/attempts`, { input_source: source }),
    registerVideo: (
      attemptId: string,
      type: Schemas["AssetCreate"]["content_type"],
      size: number,
      signal: AbortSignal,
    ) =>
      request<Schemas["AssetOut"]>(`/api/v1/attempts/${attemptId}/assets`, {
        method: "POST",
        signal,
        headers: { ...authorization, "Content-Type": "application/json" },
        body: JSON.stringify({ content_type: type, size_bytes: size }),
      }),
    sendVideo: (assetId: string, video: Blob, signal: AbortSignal) =>
      request<Schemas["AssetOut"]>(`/api/v1/assets/${assetId}/content`, {
        method: "PUT",
        signal,
        headers: { ...authorization, "Content-Type": "application/octet-stream" },
        body: video,
      }),
    deleteVideo: (assetId: string) => send<undefined>("DELETE", `/assets/${assetId}`),
    /** Sending the same result again returns the one already saved. */
    saveAnalysis: (attemptId: string, result: AnalysisResult, signal: AbortSignal) =>
      request<SavedAnalysis>(`/api/v1/attempts/${attemptId}/analysis-runs`, {
        method: "POST",
        signal,
        headers: { ...authorization, "Content-Type": "application/json" },
        body: JSON.stringify(result),
      }),
    /** Sends facts to Google. Call it only after the dancer agreed to exactly these. */
    explain: (facts: Fact[], signal: AbortSignal) =>
      request<Explanation>("/api/v1/coach/explanations", {
        method: "POST",
        signal,
        headers: { ...authorization, "Content-Type": "application/json" },
        body: JSON.stringify({ facts, agreed: true }),
      }),
    getProgress: () => send<Schemas["Progress"]>("GET", "/progress"),
    deleteAllAnalyses: () => send<undefined>("DELETE", "/analysis-runs"),
    deleteAnalysis: (id: string) => send<undefined>("DELETE", `/analysis-runs/${id}`),
    completeAttempt: (id: string) =>
      send<Attempt>("PATCH", `/attempts/${id}`, { status: "completed" }),
    /** keepalive lets the request finish even while the page is closing. */
    discardAttempt: (id: string) =>
      send<Attempt>("PATCH", `/attempts/${id}`, { status: "discarded" }, true),
  };
}

export type UserApi = ReturnType<typeof createUserApi>;
