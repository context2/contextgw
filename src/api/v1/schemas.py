# Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
"""Request contracts shared by the REST and MCP bindings."""
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, PositiveInt, StringConstraints, field_validator

NO_NUL = r"^[^\x00]*$"  # NUL bytes are rejected up front: Postgres can't store them, so every backend answers alike
Plain = Annotated[str, StringConstraints(pattern=NO_NUL)]
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, pattern=NO_NUL)]


MAX_QUERY = 8000  # characters
MAX_CHAT = 2_000_000  # characters of message text and parts in one request
Query = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUERY, pattern=NO_NUL)]


class Request(BaseModel):
    # Unknown top-level fields are ignored so newer clients keep working.
    model_config = ConfigDict(extra="ignore")


class Filters(BaseModel):
    # Unknown filters are rejected rather than silently ignored.
    model_config = ConfigDict(extra="forbid")
    source: list[str] | None = None
    updated_after: AwareDatetime | None = None


class SearchRequest(Request):
    query: Query
    spaces: list[str] | None = None
    mode: Literal["keyword", "vector", "hybrid"] | None = None
    top_k: PositiveInt | None = None
    token_budget: PositiveInt | None = None
    filters: Filters = Filters()
    expand: int = Field(0, ge=0, le=5)  # neighbouring chunks to include around each hit
    max_per_document: PositiveInt | None = None
    diversity: float = Field(0, ge=0, le=1)  # maximal marginal relevance: 0 ranks by score alone


class AugmentOptions(BaseModel):
    model_config = ConfigDict(extra="forbid")
    spaces: list[str] | None = None
    mode: Literal["keyword", "vector", "hybrid"] | None = None
    top_k: PositiveInt = 5
    token_budget: PositiveInt = 1500
    expand: int = Field(1, ge=0, le=5)
    max_per_document: PositiveInt | None = 2
    diversity: float = Field(0, ge=0, le=1)
    memory: bool = True  # add the caller's relevant memories
    remember: bool = False  # remember the user's latest message
    spotlight: Literal["none", "delimit", "datamark"] = "none"  # mark retrieved text with a random marker


class AugmentRequest(BaseModel):
    # Any chat-completions request; fields other than `retrieval` pass through untouched.
    model_config = ConfigDict(extra="allow")
    messages: list[dict] = Field(min_length=1, max_length=2000)
    retrieval: AugmentOptions = AugmentOptions()

    @field_validator("messages")
    @classmethod
    def _bounded(cls, messages: list[dict]) -> list[dict]:
        if len(str(messages)) > MAX_CHAT:
            raise ValueError(f"messages are limited to {MAX_CHAT} characters")
        return messages


class FetchRequest(Request):
    document_id: Text
    section: Text | None = None
    token_budget: PositiveInt | None = None


class RelatedRequest(Request):
    chunk_id: Text
    top_k: PositiveInt = 5
    token_budget: PositiveInt | None = None


class GraphRequest(Request):
    spaces: list[str] | None = None


class Acl(BaseModel):
    read: list[str] = Field(default_factory=lambda: ["*"], min_length=1)


class IngestRequest(Request):
    space_id: Text
    document_id: Text
    content: Text
    title: Plain | None = None
    content_type: Literal["text/markdown", "text/plain", "text/csv", "text/html"] = "text/markdown"
    acl: Acl = Acl()
    metadata: dict = {}


class DocumentRef(Request):
    document_id: Text


class TableQuery(Request):
    sql: Text
    max_rows: int = Field(200, ge=1, le=1000)


class TableQuestion(Request):
    question: Text
    spaces: list[str] | None = None


class RememberRequest(Request):
    messages: list[dict] | Text  # chat messages (the user's turns are remembered), or one statement


class RecallRequest(Request):
    query: Text | None = None  # omit to list every memory, newest first
    top_k: PositiveInt = 10
    token_budget: PositiveInt | None = None


class ForgetRequest(Request):
    memory_id: Text | None = None  # omit to forget every memory


class AuditQuery(Request):
    agent: str | None = None
    user: str | None = None
    op: str | None = None
    since: AwareDatetime | None = None  # a time range, inclusive; ISO 8601 with a time zone
    until: AwareDatetime | None = None
    limit: int = Field(100, ge=1, le=1000)


class SyncRequest(Request):
    force: bool = False  # re-index unchanged documents too


class VersionRequest(Request):
    space_id: Text
    action: Literal["list", "snapshot", "rollback", "resume"] = "list"
    version: Text | None = None  # rollback target, e.g. "v3"
    label: Text = "snapshot"


class Empty(Request):
    pass


MAX_PASSAGE = 100_000  # characters of one inline candidate or document


class Candidate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: Annotated[str, StringConstraints(min_length=1, max_length=512, pattern=NO_NUL)]
    text: Annotated[str, StringConstraints(max_length=MAX_PASSAGE, pattern=NO_NUL)]


class ClassifyRequest(Request):
    kind: Literal["query", "document"] = "query"
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_PASSAGE, pattern=NO_NUL)]
    space_id: str | None = None  # document: where it is being added
    document_id: str | None = None
    title: Plain | None = None


class RouteRequest(Request):
    query: Query
    kind: Literal["space", "agent", "tool", "source", "step"] = "space"
    tools: dict[str, str] | None = Field(None, max_length=200)  # kind tool: name -> description of what to choose among
    history: list[Plain] = Field(default_factory=list, max_length=20)  # kind step: what has been done so far


class ScoreRequest(Request):
    query: Query
    candidates: list[Candidate] = Field(default_factory=list, max_length=50)  # your own text
    document_ids: list[str] = Field(default_factory=list, max_length=50)  # documents you may read
    space: str | None = None


class RiskRequest(Request):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUERY, pattern=NO_NUL)]
    spaces: list[str] = Field(default_factory=list, max_length=50)


class DiscoverRequest(Request):
    query: Query
    top_k: PositiveInt | None = None
    token_budget: PositiveInt | None = None
    personalize: bool = False  # rank by the caller's own memories, when the personalization feature is on


class DecisionQuery(Request):
    decision_type: str | None = None
    agent: str | None = None
    limit: int = Field(50, ge=1, le=500)


class PolicyUpdate(Request):
    policies: dict[str, dict] = Field(min_length=1)


class FeatureUpdate(Request):
    features: dict[str, bool] = Field(min_length=1)


class AgentRef(Request):
    agent: Annotated[str, StringConstraints(min_length=1, max_length=200, pattern=NO_NUL)]


class DiscoverySettings(Request):
    mode: Literal["off", "auto"] | None = None
    spaces: list[str] | None = Field(None, max_length=200)  # what discovery may choose among; empty is every readable
    fallback: Literal["all", "candidates", "none"] | None = None
    features: dict[str, bool] | None = None


class DiscoveryUpdate(DiscoverySettings, AgentRef):
    pass


class PolicyCompare(Request):
    a: str
    b: str
    decision_type: str | None = None


class ReviewQuery(Request):
    status: Literal["pending", "approved", "rejected"] | None = "pending"


class ReviewAction(Request):
    review_id: str
    action: Literal["approve", "reject"]
    note: Annotated[str, StringConstraints(max_length=1000, pattern=NO_NUL)] | None = None
    apply: bool = False  # after approving a lifecycle recommendation: snapshot the space, then remove the document


class LifecycleRequest(Request):
    space_id: str | None = None
    limit: int = Field(100, ge=1, le=500)


class IntentRequest(Request):
    query: Query


class ExpandRequest(Request):
    query: Query
    spaces: list[str] | None = None


class BudgetRequest(ScoreRequest):
    token_budget: PositiveInt


class FreshnessRequest(Request):
    document_ids: list[str] = Field(min_length=1, max_length=50)


class GateRequest(Request):
    tool: Annotated[str, StringConstraints(min_length=1, max_length=200, pattern=NO_NUL)]
    arguments: dict = Field(default_factory=dict)


class GuardRequest(Request):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_QUERY, pattern=NO_NUL)]
    space: str | None = None


class JudgeCase(BaseModel):
    model_config = ConfigDict(extra="forbid")
    query: Query
    candidates: list[Candidate] = Field(default_factory=list, max_length=50)
    document_ids: list[str] = Field(default_factory=list, max_length=50)
    expected: bool | None = None  # whether a person judged some candidate relevant


class JudgeRequest(Request):
    cases: list[JudgeCase] = Field(min_length=1, max_length=100)


class ConsistencyRequest(Request):
    query: Query
    kind: Literal["space", "agent"] = "space"
    runs: int = Field(5, ge=2, le=50)


class TuneRequest(Request):
    decision_type: str


class GapQuery(Request):
    limit: int = Field(50, ge=1, le=500)
