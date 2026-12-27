import { useState } from "react";
import { describe } from "./useLoad";

interface Props {
  label: string;
  /** What will be lost. Shown before anything happens. */
  warning: string;
  /** Resolves once the server has deleted it. */
  onConfirm: () => Promise<void>;
}

export function ConfirmDelete({ label, warning, onConfirm }: Props) {
  const [step, setStep] = useState<"idle" | "asking" | "deleting">("idle");
  const [problem, setProblem] = useState("");

  if (step === "idle") {
    return (
      <button className="secondary" onClick={() => setStep("asking")}>
        {label}
      </button>
    );
  }

  const confirm = async () => {
    setStep("deleting");
    setProblem("");
    try {
      await onConfirm();
      setStep("idle");
    } catch (error) {
      setProblem(describe(error));
      setStep("asking");
    }
  };

  return (
    <div role="group" aria-label={label} className="notice">
      <p>{warning} This cannot be undone.</p>
      {problem && <p role="alert">{problem}</p>}
      <div className="actions">
        <button disabled={step === "deleting"} onClick={() => void confirm()}>
          {step === "deleting" ? "Deleting…" : "Yes, delete"}
        </button>
        {/* The safe choice has the focus, so pressing Enter twice deletes nothing. */}
        <button
          className="secondary"
          autoFocus
          disabled={step === "deleting"}
          onClick={() => setStep("idle")}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
