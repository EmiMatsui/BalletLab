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

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { signal });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    throw new ApiError("NETWORK_ERROR", "Could not reach the server.", true);
  }
  // A proxy in front of the API can answer with something other than JSON.
  const body: unknown = await response.json().catch(() => null);
  if (response.ok && body !== null) return body as T;
  if (isErrorResponse(body)) {
    const { code, message, retryable } = body.error;
    throw new ApiError(code, message, retryable, body.request_id);
  }
  throw new ApiError("BAD_RESPONSE", "The server gave an unexpected response.", true);
}

export const getReadiness = (signal?: AbortSignal) => get<Schemas["Health"]>("/readyz", signal);
export const getCapabilities = (signal?: AbortSignal) =>
  get<Capabilities>("/api/v1/capabilities", signal);
export const getTechniques = (signal?: AbortSignal) =>
  get<Schemas["TechniqueList"]>("/api/v1/techniques", signal);
