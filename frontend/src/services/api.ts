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

function isErrorResponse(body: unknown): body is Schemas["ErrorResponse"] {
  return typeof body === "object" && body !== null && "error" in body && "request_id" in body;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, options);
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new ApiError("NETWORK_ERROR", "Could not reach the server.", true);
  }
  if (response.status === 204) return undefined as T;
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
    createSession: (body: Schemas["SessionCreate"]) =>
      send<PracticeSession>("POST", "/sessions", body),
    completeSession: (id: string) =>
      send<PracticeSession>("PATCH", `/sessions/${id}`, { status: "completed" }),
    getProfile: () => send<Schemas["ProfileOut"]>("GET", "/users/me/profile"),
    setKeepVideos: (keep: boolean) =>
      send<Schemas["ProfileOut"]>("PATCH", "/users/me/profile", { keep_raw_video: keep }),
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
    completeAttempt: (id: string) =>
      send<Attempt>("PATCH", `/attempts/${id}`, { status: "completed" }),
    /** keepalive lets the request finish even while the page is closing. */
    discardAttempt: (id: string) =>
      send<Attempt>("PATCH", `/attempts/${id}`, { status: "discarded" }, true),
  };
}

export type UserApi = ReturnType<typeof createUserApi>;
