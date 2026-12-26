from typing import Annotated, Literal, Self

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Movement = Literal["plie", "releve", "tendu", "retire", "battement"]
Finding = Literal[
    "keep_height",
    "same_height",
    "tempo",
    "way_back",
    "sides",
    "working_knee",
    "supporting_knee",
]


class Fact(BaseModel):
    """One thing the app measured. There is no free text, so nothing private can slip in."""

    model_config = ConfigDict(extra="forbid")

    movement: Movement
    finding: Finding
    kind: Literal["steady", "focus"]
    side: Literal["both", "left", "right"]
    amount: int = Field(ge=0, le=1000, multiple_of=5)
    unit: Literal["degrees", "percent"]
    count: int = Field(ge=1, le=200)

    @model_validator(mode="after")
    def check_side(self) -> Self:
        if self.finding == "sides" and self.side == "both":
            raise ValueError("a difference between the sides needs the higher side")
        return self


class ExplanationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    facts: list[Fact] = Field(min_length=1, max_length=12)
    agreed: Literal[True]
    """The dancer is 18 or older and agreed to send these facts to Google, this time."""


Step = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]


class Explanation(BaseModel):
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=700)]
    plan: list[Step] = Field(min_length=1, max_length=3)


class ExplanationOut(Explanation):
    model: str
    sent: list[str]
    """The sentences that Google received, so the dancer can check them."""
