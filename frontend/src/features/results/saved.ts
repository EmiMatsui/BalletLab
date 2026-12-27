import type { AnalysisResult, SavedAnalysis } from "../../services/api";
import { type PlieAnalysis, SETTINGS } from "../motion/plie";
import { POSE_MODEL } from "../motion/poses";

/**
 * What the server receives when the dancer saves measurements: the pliés, and what
 * they were measured with. Body positions stay on the device. Null if nothing was measured.
 */
export function toResult({ problem, legs, repetitions }: PlieAnalysis): AnalysisResult | null {
  if (problem || !legs) return null;
  return {
    engine_version: SETTINGS.version,
    model_version: POSE_MODEL,
    legs,
    repetitions: repetitions.map((plie) => ({
      start_ms: Math.round(plie.startMs),
      bottom_start_ms: Math.round(plie.bottomStartMs),
      bottom_end_ms: Math.round(plie.bottomEndMs),
      end_ms: Math.round(plie.endMs),
      max_bend_deg: Math.round(plie.maxBendDeg * 10) / 10,
    })),
  };
}

/** A saved result, in the form that PlieTable shows. */
export function fromSaved({ legs, repetitions }: SavedAnalysis) {
  return {
    legs,
    repetitions: repetitions.map((plie) => ({
      startMs: plie.start_ms,
      bottomStartMs: plie.bottom_start_ms,
      bottomEndMs: plie.bottom_end_ms,
      endMs: plie.end_ms,
      maxBendDeg: plie.max_bend_deg,
    })),
  };
}
