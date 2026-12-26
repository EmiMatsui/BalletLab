"""Lets Gemini put measured facts into other words. It never measures or judges.

The app's own feedback is complete without this. Gemini receives sentences written
here from a fixed list of findings, and its answer is refused if it adds numbers or
talks about things that the app cannot see.
"""

import re
import threading
import time
from collections import defaultdict, deque

from pydantic import ValidationError

from app.core.errors import ApiError
from app.core.gemini import GeminiClient
from app.schemas.coach import Explanation, ExplanationOut, Fact

NAMES = {
    "plie": "pliés",
    "releve": "relevés",
    "tendu": "tendus",
    "retire": "retirés",
    "battement": "grands battements",
}

INSTRUCTION = """\
You rewrite measurements from a ballet practice app for the dancer who was filmed.
The app compared the dancer's repetitions only with each other, never with an ideal.

Rules:
- Use only the facts in the message. Do not add observations, causes or judgements.
- Do not write any measurement that is not in the facts.
- Do not mention turnout, posture, arms, hips, back, core, heels, feet or muscles, unless
  a fact is about them. The app cannot see them.
- Never mention injuries, pain, health, scores, grades or talent.
- A difference is not a mistake. Say "varied" or "differed", not "wrong" or "bad".
- Write simple, warm English for a dancer whose first language may not be English.

Answer with:
- summary: two to four short sentences that say what was steady and what varied.
- plan: one to three short steps for the next practice, each about one of the facts.
"""

SCHEMA = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "plan": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 3},
    },
    "required": ["summary", "plan"],
}


def describe(fact: Fact) -> str:
    """One fact as a sentence. This is all that Google receives about the dancer."""
    many = NAMES[fact.movement]
    amount = f"{fact.amount}{'°' if fact.unit == 'degrees' else '%'}"
    leg = "" if fact.side == "both" else f" on the {fact.side} leg"
    group = f"{fact.count} {many}{leg}"
    steady = fact.kind == "steady"
    height = "depth" if fact.movement == "plie" else "height"
    match fact.finding:
        case "keep_height":
            return (
                f"{group}: the last ones kept the {height} of the first ones."
                if steady
                else f"{group}: the last ones had {amount} less {height} than the first ones."
            )
        case "same_height":
            return (
                f"{group}: the {height} was about the same every time."
                if steady
                else f"{group}: the {height} differed by {amount} between the most and the least."
            )
        case "tempo":
            return (
                f"{group}: the tempo was steady."
                if steady
                else f"{group}: the time for each one differed by {amount} of the usual time."
            )
        case "way_back":
            return (
                f"{group}: going down and coming up took about the same time."
                if steady
                else f"{group}: going down and coming up took different times, by {amount}."
            )
        case "sides":
            return f"{fact.count} {many}: the {fact.side} leg went {amount} higher than the other."
        case "working_knee" | "supporting_knee":
            if fact.movement == "releve":
                knee, verb = "the knees", "were"
            elif fact.finding == "working_knee":
                knee, verb = "the knee of the lifted leg", "was"
            else:
                knee, verb = "the supporting knee", "was"
            return (
                f"{group}: {knee} {verb} about as straight as when standing."
                if steady
                else f"{group}: {knee} {verb} bent {amount} more than when standing."
            )


# Things the app cannot see or must not say. A fact about knees or height never needs them.
FORBIDDEN = re.compile(
    r"\b(turn(ed)?[ -]?out|posture|arms?|hips?|pelvis|spine|back muscles?|core|shoulders?|"
    r"muscles?|abs|glutes?|quads?|hamstrings?|calf|calves|heels?|alignment|"
    r"injur\w*|pain\w*|hurts?|health\w*|medical\w*|doctor|diagnos\w*|therap\w*|"
    r"scores?|grades?|perfect\w*|flawless\w*|wrong|incorrect\w*|bad|mistakes?|talent\w*|weak\w*)\b",
    re.IGNORECASE,
)
# "relevé" facts are about the heels, so the word is needed there.
HEELS = re.compile(r"\bheels?\b", re.IGNORECASE)
MEASUREMENT = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(?:°|º|%|-?\s*(?:degrees?|percent|per cent|seconds?|secs?|s|cm|"
    r"centimet\w+|inch\w*)\b)",
    re.IGNORECASE,
)
# "Forty degrees" would escape the check of numbers.
WORDED = re.compile(r"(?<!\d)(?<!\d[ -])\b(?:degrees?|percent|per cent)\b", re.IGNORECASE)
NUMBER = re.compile(r"\d+(?:[.,]\d+)?")
MAX_COUNT = 16  # "Do 4 tendus" and "count to 8" are not measurements
UNSAFE = re.compile(r"https?:|www\.|[<>\[\]{}`]", re.IGNORECASE)


def problem_in(answer: Explanation, facts: list[Fact]) -> str | None:
    """Why this answer cannot be shown, or None. It can only find what it looks for."""
    text = " ".join([answer.summary, *answer.plan])
    if UNSAFE.search(text):
        return "markup"
    allowed_words = text
    if any(fact.movement == "releve" for fact in facts):
        allowed_words = HEELS.sub("", text)
    if FORBIDDEN.search(allowed_words):
        return "forbidden_word"
    if WORDED.search(text):
        return "measurement_in_words"
    amounts = {str(fact.amount) for fact in facts if fact.kind == "focus"}
    if any(number not in amounts for number in MEASUREMENT.findall(text)):
        return "invented_measurement"
    known = amounts | {str(fact.count) for fact in facts} | {str(n) for n in range(MAX_COUNT + 1)}
    if any(number not in known for number in NUMBER.findall(text)):
        return "invented_number"
    return None


class ExplanationLimit:
    """Protects the free allowance. In memory, which is enough for one local server."""

    PER_MINUTE = 5
    PER_DAY = 100  # by everyone together

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._recent: defaultdict[str, deque[float]] = defaultdict(deque)
        self._today: deque[float] = deque()

    def take(self, user: str, now: float | None = None) -> None:
        now = time.monotonic() if now is None else now
        with self._lock:
            while self._today and now - self._today[0] >= 86_400:
                self._today.popleft()
            mine = self._recent[user]
            while mine and now - mine[0] >= 60:
                mine.popleft()
            if len(mine) >= self.PER_MINUTE or len(self._today) >= self.PER_DAY:
                raise ApiError(
                    429,
                    "TOO_MANY_EXPLANATIONS",
                    "That was a lot of questions. Wait a while and try again.",
                    retryable=True,
                )
            mine.append(now)
            self._today.append(now)


def explain(gemini: GeminiClient, facts: list[Fact]) -> ExplanationOut:
    sent = [describe(fact) for fact in facts]
    question = "Facts:\n" + "\n".join(f"- {sentence}" for sentence in sent)
    text = gemini.ask(INSTRUCTION, question, SCHEMA)
    try:
        answer = Explanation.model_validate_json(text)
    except ValidationError as exc:
        raise _rejected() from exc
    if problem_in(answer, facts):
        raise _rejected()
    return ExplanationOut(**answer.model_dump(), model=gemini.model, sent=sent)


def _rejected() -> ApiError:
    return ApiError(
        502,
        "EXPLANATION_REJECTED",
        "Gemini's answer went beyond what was measured, so it is not shown.",
        retryable=True,
    )
