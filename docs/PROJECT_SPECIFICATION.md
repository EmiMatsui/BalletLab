# Ballet Lab 2.0 — Project Specification and Implementation Instructions

## 1. Project context

You are helping me rebuild Ballet Lab, an AI-powered ballet training and personalized coaching web application.

Project owner: Emi Matsui
Existing repository: https://github.com/EmiMatsui/BalletLab

The existing application is a proof of concept. I want to substantially improve its architecture, functionality, reliability, user experience, and code quality.

This project has two equally important goals:

1. Build a genuinely useful ballet training application.
2. Develop and demonstrate software engineering, backend engineering, system design, and AI/ML skills relevant to software engineering internships.

Treat this as a real software engineering project, not a hackathon prototype or a simple AI API wrapper.

---

## 2. Engineering instructions

Before implementing:

1. Inspect the entire existing repository.
2. Understand the current architecture, dependencies, algorithms, and implementation.
3. Identify reusable code, architectural problems, technical debt, and potential bugs.
4. Preserve the existing implementation and Git history.
5. Create an implementation plan based on this specification.
6. Establish clear milestones and acceptance criteria.

During implementation:

- Work incrementally through vertical slices.
- Keep the application runnable after each milestone.
- Write modular, maintainable, typed, and testable code.
- Explain significant architectural decisions and their tradeoffs.
- Do not introduce unnecessary abstractions or dependencies.
- Write tests alongside implementation.
- Keep technical documentation synchronized with the code.
- Never fabricate performance measurements or test results.
- Do not claim a feature is complete if it is mocked or partially implemented.
- Do not push, deploy, delete existing work, or incur paid service charges without authorization.

I am a computer science student building this project partly to learn.

For important engineering concepts, explain:
- What is being implemented.
- Why it is needed.
- How it works.
- What alternatives exist.
- What tradeoffs are involved.

Do not simply generate thousands of lines of code without helping me understand the architecture.

---

## 3. Product vision

Ballet Lab 2.0 is a personalized AI ballet coach that helps dancers practice, understand their movements, receive actionable feedback, track progress, and improve over time.

The application should combine:

- Computer vision
- Mathematical movement analysis
- Real-time feedback
- Post-practice feedback
- Reference movement comparison
- Longitudinal performance tracking
- Personalized recommendations
- Adaptive coaching

The application should progressively learn about each dancer through their practice history, preferences, goals, recurring movement patterns, and previous feedback.

Personalization should initially be implemented through structured memory, statistical analysis, and recommendation algorithms rather than expensive model fine-tuning.

The goal is not simply to give users a score.

The goal is to create a continuous improvement loop:

Practice
→ Analyze
→ Identify observable patterns
→ Provide evidence-based feedback
→ Recommend a focus
→ Practice again
→ Compare results
→ Update personalized coaching

Ballet Lab is an educational movement-analysis tool. It must not claim to diagnose injuries, replace qualified ballet instructors, or make unsupported biomechanical judgments.

---

## 4. Core product requirements

Platform:
- Responsive web application
- Desktop and smartphone support

Video input:
- Live camera
- Uploaded video

Reference input:
- Built-in reference library containing authorized recordings
- User-uploaded private reference videos

Feedback:
- Real-time visual feedback
- Real-time spoken feedback
- Detailed post-practice analysis
- Visualized movement differences
- Personalized recommendations

Video retention:
- Optional
- Users must be able to practice without permanently storing raw video
- Derived pose data and analytical history require separate retention controls

---

## 5. Main user flows

The home page should present four primary practice modes.

### 5.1 Technique Lab

Focused practice of an individual ballet technique.

Initial and future examples:

- Plié
- Pirouette
- Arabesque
- Sauté
- Tendu
- Développé
- Grand battement
- Passé
- Relevé

User flow:

1. Select a technique.
2. Select a practice goal.
3. Optionally select a reference movement.
4. Choose live camera or video upload.
5. Configure feedback and retention preferences.
6. Perform the movement.
7. Receive limited real-time feedback when observable.
8. Review detailed analysis.
9. Repeat the movement.
10. Compare attempts.
11. Receive personalized recommendations.

Start with Plié as the first complete vertical slice.

Do not attempt to implement every ballet movement simultaneously.

### 5.2 Performance Review

Analyze a choreography or sequence of movements.

Capabilities:

- Detect supported movement segments.
- Identify known movement patterns.
- Label unsupported or ambiguous movements as unknown.
- Provide timestamped feedback.
- Display movement timelines.
- Identify recurring observable patterns.
- Analyze timing and consistency.
- Allow users to manually annotate or correct detected segments.

General movement analysis must still work when the exact technique cannot be identified.

Do not claim universal choreography recognition.

### 5.3 Reference Comparison

Compare a dancer's movement against a reference video.

Reference sources:

- Authorized built-in references.
- Uploaded teacher demonstrations.
- User-owned reference recordings.
- Previous recordings of the same dancer.

Capabilities:

- Side-by-side playback when videos are available.
- Pose skeleton visualization.
- Temporal alignment.
- Joint-angle comparison.
- Trajectory comparison.
- Phase comparison.
- Timing analysis.
- Timestamped deviation visualization.

Use Dynamic Time Warping or phase-aware temporal alignment.

Keep movement similarity and timing differences separate.

Differences from a reference must not automatically be interpreted as technical mistakes.

### 5.4 Progress Review

Compare current performance with previous compatible practice sessions.

Capabilities:

- Metric trends.
- Attempt history.
- Technique-specific progress.
- Recurring observations.
- Previous feedback.
- Practice consistency.
- Personal goals.
- Recommended next focus.

Progress Review should work without storing original raw videos, provided the user has permitted retention of relevant derived metrics.

---

## 6. Technology stack

### Frontend

- React
- TypeScript
- Vite
- Responsive CSS
- MediaPipe Pose Landmarker for web
- Web Workers
- Canvas-based pose visualization
- Browser camera and recording APIs
- Browser speech synthesis where supported

### Backend

- Python
- FastAPI
- Pydantic
- SQLAlchemy
- Alembic
- PostgreSQL

### Motion analysis

- MediaPipe
- OpenCV
- NumPy
- SciPy
- Custom feature extraction algorithms
- Finite State Machines
- Custom Dynamic Time Warping implementation
- Statistical analysis

### Asynchronous processing

- Redis
- Celery
- Durable PostgreSQL job state
- Idempotency
- Retry mechanisms
- Transactional outbox or durable job reconciliation
- Worker leases and fencing tokens

### Authentication

- Supabase Auth is the preferred initial candidate
- JWT verification
- Resource-level authorization

### Testing

- Pytest
- Vitest
- Playwright
- Locust for local performance testing

### DevOps

- Docker
- Docker Compose
- GitHub Actions
- Railway

### Cost constraint

My initial cloud budget is approximately $0 per month.

Railway is the preferred deployment platform.

Verify actual current free-tier quotas, pricing, and service availability before deployment.

Do not assume continuous workers, large video storage, paid AI APIs, or unlimited cloud resources are affordable.

---

## 7. System architecture

Use a modular monolith with independent analysis execution.

Do not prematurely adopt microservices.

High-level architecture:

Browser
    |
    |-- Camera / Uploaded Video
    |
    |-- Browser Pose Estimation Worker
    |       |
    |       |-- Live Feature Extraction
    |       |-- Real-Time Feedback
    |
    |-- React Frontend
            |
            | REST API
            |
        FastAPI Backend
            |
            |-- Authentication & Authorization
            |-- Practice Session Service
            |-- Asset Service
            |-- Analysis Service
            |-- Feedback Service
            |-- Reference Service
            |-- Personalization Service
            |
            |-- PostgreSQL
            |-- Private Asset Storage
            |
            |-- Redis / Celery (full local profile)
                    |
                    |-- Python Analysis Worker
                    |-- Motion Analysis Engine
                    |-- Feedback Engine

Keep the following concerns independent:

1. Pose estimation
2. Motion recognition
3. Mathematical evaluation
4. Feedback generation
5. Personalization
6. Persistence
7. API communication
8. Presentation

The motion engine must not depend on FastAPI, database access, or frontend components.

Use pure functions and deterministic algorithms where practical.

---

## 8. Deployment profiles

Implement two execution profiles.

### 8.1 Full local development profile

Use Docker Compose to run:

- Frontend
- FastAPI backend
- PostgreSQL
- Redis
- Celery worker
- Optional durable job dispatcher
- Local private asset storage

This profile should demonstrate the full backend architecture, including asynchronous processing, concurrency, job recovery, idempotency, and performance testing.

### 8.2 Railway public demo profile

Prioritize:

- Static frontend when supported
- Lightweight FastAPI backend
- Hosted PostgreSQL
- Private asset storage when economically feasible
- Browser-side pose estimation
- Bounded client-side analysis
- Deterministic personalized coaching

Avoid:

- Always-running polling workers
- Unnecessary background services
- Sending every video frame to the backend
- Mandatory paid LLM APIs
- Unbounded video processing
- Continuous keepalive requests

The public demo does not need full feature parity with the local backend profile.

Expose an API capability endpoint so the frontend knows which execution modes and limits are currently available.

Clearly distinguish client-produced results from independently server-computed results.

Never silently queue jobs that the active deployment profile cannot process.

---

## 9. Motion Analysis Engine

This is one of the most important components.

Pipeline:

Video / Camera
→ Pose Extraction
→ Quality Validation
→ Preprocessing
→ Feature Extraction
→ Movement Recognition
→ Phase Segmentation
→ Mathematical Evaluation
→ Reference Alignment
→ Structured Observations

### 9.1 Pose estimation

Use MediaPipe Pose Landmarker.

Represent pose data using a versioned structure.

PoseFrame:
- frame_id
- timestamp_ms
- landmarks
- coordinate_space
- frame_quality
- orientation
- image_dimensions
- model_version
- schema_version

Each landmark should contain:

- landmark_id
- x
- y
- z
- visibility
- presence
- validity

Use explicit validity masks.

Never replace missing landmarks with zero coordinates and then treat them as valid measurements.

Use actual frame timestamps rather than assuming a constant frame rate.

### 9.2 Preprocessing

Implement:

- Coordinate normalization
- Orientation correction
- Mirroring correction
- Body-relative coordinate representation
- Camera-relative coordinate representation
- Scale normalization
- Noise reduction
- Confidence filtering
- Limited interpolation for valid short gaps
- Missing-data handling

Do not normalize away movement properties that are being measured.

For example, body-relative normalization should not eliminate meaningful camera-relative displacement measurements.

Clearly distinguish model-estimated 3D coordinates from calibrated real-world motion capture.

### 9.3 Mathematical feature extraction

Build reusable feature calculators.

Geometry:

- Joint angles
- Relative joint positions
- Torso inclination
- Limb orientation
- Angular differences

Kinematics:

- Velocity
- Angular velocity
- Acceleration
- Movement duration
- Trajectories

Stability proxies:

- Observable torso displacement
- Observable pelvis displacement
- Position variation
- Movement consistency

Symmetry:

- Left/right feature differences
- Bilateral movement consistency

Temporal features:

- Phase duration
- Repetition count
- Movement onset
- Movement completion
- Timing consistency

Quality features:

- Landmark visibility
- Valid observation coverage
- Camera comparability
- Missing-data rate

Joint angle calculation:

theta = arccos(
    clip(
        dot(A-B, C-B) /
        (norm(A-B) * norm(C-B)),
        -1,
        1
    )
)

Handle invalid vectors and missing landmarks explicitly.

Return units, validity, timestamp, confidence, and coordinate-space metadata for each measurement.

Do not misrepresent pelvis position as true center of mass.

### 9.4 Movement recognition strategy

Implement recognition and evaluation as separate problems.

Recognition answers:
"What movement or phase is occurring?"

Evaluation answers:
"What observable movement characteristics or differences exist?"

Use three progressive recognition approaches.

Stage 1:
Known technique analysis.

The user selects the technique, and the system analyzes its phases using a configurable state machine.

Stage 2:
Template-based movement recognition.

Compare feature sequences with authorized labeled movement templates using methods such as DTW.

Support:

- Distance thresholds
- Confidence or reliability estimates
- Unknown classification
- Ambiguous classification
- Template versioning

Stage 3:
Learned temporal classification.

Consider temporal machine learning models only after collecting sufficient appropriately consented labeled data.

Evaluate using dancer-separated datasets to reduce data leakage.

Do not hard-code a completely independent analysis pipeline for every ballet movement.

Create reusable engines and configurable technique definitions.

### 9.5 Technique registry

Example:

techniques/
    plie.yaml
    pirouette.yaml
    arabesque.yaml
    saute.yaml

Each configuration should define:

- technique_id
- version
- supported_camera_views
- required_landmarks
- applicable_features
- phase_definitions
- phase_transition_conditions
- quality_thresholds
- applicable_comparison_methods
- feedback_rule_ids
- validation_status

The technique registry should make it possible to add new movements without rewriting the entire motion engine.

Technique-specific thresholds and corrective interpretations require validation.

### 9.6 Finite State Machines

Start with Plié.

Proposed states:

READY
DESCENDING
BOTTOM
ASCENDING
UNKNOWN

Use:

- Valid landmark observations
- Relevant joint-angle changes
- Movement direction
- Hysteresis
- Minimum dwell time
- Timestamp-aware transitions

Handle uncertain or incomplete movements through UNKNOWN.

Track repetitions separately from recording attempts.

Do not treat any illustrative joint-angle threshold as a universal ideal.

### 9.7 Reference alignment

Implement Dynamic Time Warping.

Use a configurable multivariate distance function based on comparable motion features.

Requirements:

- Support sequences with different lengths.
- Handle missing features.
- Use explicit feature weights.
- Preserve original timestamps.
- Apply normalized-time or phase-aware constraints.
- Limit excessive warping.
- Return alignment quality.
- Return aligned feature differences.
- Maintain separate timing metrics.

DTW recurrence:

D(i,j) = distance(i,j) +
         min(
             D(i-1,j),
             D(i,j-1),
             D(i-1,j-1)
         )

Implement and benchmark:

- Standard DTW baseline
- Bounded/windowed DTW
- Memory-efficient score-only DTW
- Bounded backpointer storage for alignment visualization

Document time and space complexity.

Do not invent alignment paths when insufficient compatible movement data exists.

### 9.8 Live processing

Use bounded browser processing.

Do not accumulate an unlimited frame queue.

If inference is busy:

- Drop or replace stale pending frames.
- Process the most recent suitable frame.
- Release discarded image resources.
- Preserve monotonic timestamps.
- Track processed and dropped frames.

Keep live and offline analysis behavior explicitly distinguishable.

---

## 10. Feedback Engine

Feedback must be evidence-based.

Do not rely solely on an overall numeric score or an LLM's interpretation of raw video.

### 10.1 Structured observations

Create a versioned feedback event model containing:

- event_id
- analysis_run_id
- attempt_id
- technique_id
- phase
- metric_key
- observed_value
- unit
- comparison_basis
- reference_value
- start_ms
- end_ms
- confidence
- coverage
- severity
- rule_version
- supporting_evidence
- provenance

Low-quality observations must abstain rather than produce definitive corrections.

### 10.2 Feedback prioritization

Implement a configurable ranking algorithm.

Example:

priority =
    confidence *
    (
        severity_weight * severity
        + recurrence_weight * recurrence
        + goal_weight * goal_relevance
    )

Normalize the input factors.

Treat the initial weights as experimental configuration, not scientifically validated constants.

Prioritize a small number of meaningful observations.

### 10.3 Real-time feedback

Support:

- Skeleton overlays
- Relevant visual indicators
- Short textual cues
- Optional spoken cues
- Tracking quality indicators

Real-time feedback should be:

- Optional
- Concise
- Relevant to the selected goal
- Confidence-gated
- Rate-limited
- Non-repetitive

Implement:

- Global cooldown
- Per-rule cooldown
- Duplicate suppression
- Cue prioritization
- Mute
- Stale cue cancellation

Do not repeat the same correction every frame.

### 10.4 Post-practice feedback

Provide:

- Timestamped observations
- Movement phase timeline
- Metric-level analysis
- Annotated playback when video is available
- Reference comparison
- Observable strengths
- Recurring differences
- A small number of prioritized improvement focuses
- Uncertainty and measurement limitations

Allow users to review evidence rather than merely receive a judgment.

### 10.5 Feedback delivery history

Distinguish:

- Feedback generated
- Feedback eligible for delivery
- Feedback suppressed
- Feedback displayed
- Spoken feedback started
- Optional user response

Do not assume that generating feedback means the user actually received, understood, or followed it.

---

## 11. Personalization Engine

The personalization engine should progressively adapt to each dancer.

Implement four types of structured memory.

### Profile memory

- User goals
- Experience level
- Preferred techniques
- Feedback preferences
- Accessibility settings
- Practice preferences

### Performance memory

- Previous attempts
- Compatible movement metrics
- Phase durations
- Reference differences
- Practice history
- Measurement quality

### Pattern memory

- Recurring observations
- Recent trends
- Movement consistency
- Confidence
- Sample counts

### Feedback memory

- Previous delivered cues
- Cue modality
- User responses
- Subsequent compatible observations
- Preferred feedback timing

### Recommendation system

Implement a deterministic recommendation engine first.

Use:

- Goal relevance
- Recurrence
- Recency
- Measurement quality
- User preferences
- Available history
- Compatible performance trends

Return:

- Recommended practice focus
- Reason for recommendation
- Supporting evidence IDs
- Sample count
- Relevant technique
- Confidence and limitations
- Suggested feedback modality
- Alternative focus

Handle cold-start users through their self-selected goals.

Compare historical observations only when their technique, metric definition, units, camera context, coordinate representation, and analysis versions are compatible.

Do not conclude that a particular feedback method caused improvement simply because an observed metric changed afterward.

Support:

- User override
- Personalization reset
- History deletion
- Aggregate recomputation
- Explicit consent for retained history

Future AI coaching may use an LLM to explain structured evidence.

However:

- The application must function without a paid LLM.
- The LLM must not invent technical judgments.
- Raw videos must not be sent to external models by default.
- Private practice history must not be used for shared model training without separate permission.

---

## 12. Database architecture

Use PostgreSQL.

Design normalized relational tables with appropriate constraints, relationships, indexes, and migrations.

Initial entities:

users
- id
- auth_issuer
- auth_provider_subject
- created_at
- deletion_state

dancer_profiles
- user_id
- experience_level
- goals
- feedback_preferences
- retention_preferences
- updated_at

techniques
- id
- slug
- name
- config_version
- status

reference_motions
- id
- owner_id
- technique_id
- visibility
- license_metadata

reference_versions
- id
- reference_id
- version_number
- asset_id
- config_hash
- created_at

practice_sessions
- id
- user_id
- mode
- technique_id
- goal
- status
- created_at
- started_at
- ended_at

attempts
- id
- session_id
- ordinal
- status
- capture_context
- started_at
- ended_at

media_assets
- id
- owner_id
- attempt_id or reference_id
- asset_type
- storage_key
- checksum
- size_bytes
- content_type
- retention_policy
- expires_at
- state

analysis_runs
- id
- attempt_id
- reference_version_id
- engine_version
- model_version
- config_hash
- execution_mode
- provenance
- state
- quality_summary
- created_at

analysis_jobs
- id
- analysis_run_id
- state
- attempt_count
- lease_generation
- lease_expires_at
- error_code

motion_segments
- id
- analysis_run_id
- ordinal
- technique_label
- phase
- start_ms
- end_ms
- confidence

analysis_metrics
- id
- analysis_run_id
- segment_id
- metric_key
- metric_version
- value
- unit
- validity
- confidence
- coverage

feedback_events

feedback_deliveries

personalization_records

attempt_annotations

idempotency_keys

outbox_events

deletion_jobs

Add fields and constraints as required by actual implementation.

Database requirements:

- UUID primary keys.
- Foreign keys.
- Unique constraints.
- Ownership integrity.
- Explicit state constraints.
- UTC timestamps.
- Alembic migrations.
- Transactional updates.
- Versioned analysis results.
- Appropriate composite indexes.
- Cursor-based pagination.
- Query performance benchmarking.

Use PostgreSQL EXPLAIN ANALYZE to investigate important queries.

Do not indiscriminately create indexes.

Do not store every video frame or individual landmark as a separate relational database row.

Store large video and pose artifacts through a private storage adapter.

Keep frequently queried analytical summaries in PostgreSQL.

---

## 13. API architecture

Use versioned REST APIs under:

/api/v1

Implement typed Pydantic request and response schemas.

Generate OpenAPI documentation.

Initial endpoint catalog:

GET    /capabilities

GET    /users/me
GET    /users/me/profile
PATCH  /users/me/profile
DELETE /users/me

GET    /techniques
GET    /techniques/{id}

GET    /references
POST   /references
GET    /references/{id}
DELETE /references/{id}

GET    /sessions
POST   /sessions
GET    /sessions/{id}
PATCH  /sessions/{id}
DELETE /sessions/{id}

GET    /sessions/{id}/attempts
POST   /sessions/{id}/attempts
PATCH  /attempts/{id}

POST   /attempts/{id}/assets
POST   /references/{id}/assets
POST   /assets/{id}/complete
GET    /assets/{id}/download-url
DELETE /assets/{id}

POST   /attempts/{id}/analysis-runs
GET    /analysis-runs/{id}
GET    /analysis-runs/{id}/result
PUT    /analysis-runs/{id}/result
POST   /analysis-runs/{id}/cancel
GET    /analysis-runs/{id}/feedback
GET    /analysis-runs/{id}/segments

POST   /attempts/{id}/feedback-deliveries
POST   /attempts/{id}/annotations

GET    /progress
GET    /coach/patterns
GET    /coach/recommendations

POST   /users/me/personalization/reset
POST   /users/me/exports
GET    /users/me/exports/{id}
GET    /deletion-jobs/{id}

Implement endpoints incrementally.

Use appropriate HTTP status codes.

For asynchronous server analysis:

POST creates a durable analysis run and returns 202 Accepted.

For browser analysis:

POST creates a run awaiting a client result and returns 201 Created.

Client results must be schema-validated and explicitly marked as client-produced.

Use consistent structured errors:

{
    "error": {
        "code": "INSUFFICIENT_POSE_DATA",
        "message": "Not enough valid pose frames.",
        "retryable": false
    },
    "request_id": "..."
}

Implement:

- Request validation
- Ownership checks
- Idempotency keys
- Pagination
- Appropriate rate limits
- Resource quotas
- Bounded polling
- Request correlation IDs
- Error handling

Do not trust user-submitted owner IDs.

Do not expose stack traces, secrets, or sensitive media metadata.

WebSockets may be considered later if a genuine requirement emerges.

---

## 14. Asynchronous processing and reliability

Implement the complete asynchronous backend in the local development profile.

Server analysis flow:

1. Register the asset.
2. Authorize upload.
3. Confirm and validate uploaded data.
4. Create an analysis run.
5. Persist job and publication state.
6. Publish a bounded queue message.
7. Worker claims the job.
8. Worker verifies authorization and input manifest.
9. Worker performs motion analysis.
10. Worker generates structured results.
11. Worker commits results transactionally.
12. Client retrieves result.

Analysis states:

QUEUED
PROCESSING
RETRY_PENDING
SUCCEEDED
FAILED
CANCEL_REQUESTED
CANCELLED

Client-execution runs additionally support:

AWAITING_CLIENT_RESULT

Implement:

- Idempotent job creation.
- Duplicate request handling.
- Duplicate worker delivery handling.
- Bounded retries.
- Exponential backoff with jitter.
- Worker leases.
- Fencing tokens.
- Stale-job reconciliation.
- Cooperative cancellation.
- Durable job state.
- Transactional result persistence.
- Orphaned artifact cleanup.

PostgreSQL is the durable source of truth.

Redis is a message transport and temporary-state component, not the only durable analysis-state store.

Do not claim exactly-once task delivery.

Instead, make duplicate execution safe.

Explicitly test:

- API crash after DB commit but before queue publication.
- Duplicate queue publication.
- Worker crash after job claim.
- Worker crash after result commit.
- Expired worker lease.
- Job cancellation.
- Deletion during analysis.
- Invalid video.
- Storage outage.
- Duplicate result submission.

---

## 15. Security and privacy

Implement authentication and authorization from the beginning.

Requirements:

- Verify JWT signatures.
- Verify issuer, audience, expiration, and subject.
- Scope every private resource query to the authenticated user.
- Use private storage.
- Use bounded, short-lived authorized download/upload URLs where appropriate.
- Validate uploaded video size and format.
- Enforce decode, CPU, memory, and duration limits.
- Prevent path traversal.
- Protect secrets using environment variables.
- Restrict CORS.
- Apply request limits.
- Prevent sensitive information in logs.
- Test cross-user access explicitly.

Raw video retention is optional.

Derived-data retention is a separate choice.

Deletion must:

1. Mark the resource as deleting.
2. Prevent new work and download URLs.
3. Cancel or fence active analysis.
4. Remove applicable storage objects.
5. Invalidate dependent recommendations and aggregates.
6. Prevent late worker results from recreating deleted data.
7. Record cleanup completion.

Do not promise immediate removal from provider backups unless verified.

Do not use unauthorized ballet reference recordings.

---

## 16. Non-functional requirements

These are proposed engineering targets, not measured accomplishments.

Performance:

- Warm lightweight API p95 latency target: <= 300 ms.
- Live capture-to-visible-feedback p95 latency target: <= 200 ms.
- Pose processing target: >= 15 analyzed FPS on a documented supported test device.
- Benchmark 15-second, 30-second, and 60-second clips.
- Test local workloads at 10, 25, and 50 concurrent virtual users.

Reliability:

- No duplicate logical results in tested duplicate-delivery scenarios.
- Recover stale local analysis jobs.
- Handle timeouts and dependency failures gracefully.

Observability:

- Request correlation IDs.
- Structured logs.
- Analysis run state.
- Job queue wait time.
- Processing duration.
- Error codes.
- Frame processing rate.
- Dropped-frame count.
- Peak memory.
- API latency distributions.
- Analysis engine version.

Privacy:

- Verify no unwanted raw video uploads.
- Verify retention settings.
- Verify deletion and aggregate invalidation.

Accessibility:

- Keyboard navigation.
- Text equivalents for spoken feedback.
- Mute and disable controls.
- No reliance on color alone.

Report actual measured results with:

- Hardware
- Browser
- Workload
- Dataset
- Sample size
- Software versions
- Warm/cold conditions
- Known limitations

Do not run heavy load tests against the free public deployment.

---

## 17. Testing strategy

Implement multiple testing layers.

### Unit tests

- Joint-angle calculations.
- Invalid and missing landmark handling.
- Coordinate normalization.
- Temporal feature extraction.
- Finite State Machine transitions.
- Repetition counting.
- DTW.
- Feedback ranking.
- Cue cooldown.
- Recommendation ranking.

### Integration tests

- PostgreSQL persistence.
- Alembic migrations.
- API contracts.
- Storage adapter.
- Authentication.
- Authorization.
- Analysis-run lifecycle.
- Redis/Celery processing.
- Idempotency.
- Deletion.

### End-to-end tests

- Camera input.
- Video upload.
- Session creation.
- Technique practice.
- Live feedback.
- Post-practice feedback.
- Reference comparison.
- Progress review.
- Retention settings.

### AI and motion evaluation

Evaluate separately:

- Feature calculation correctness.
- Pose observation quality.
- Phase segmentation accuracy.
- Repetition counting.
- Movement classification.
- Alignment quality.
- Feedback appropriateness.
- Personalization behavior.

Use synthetic fixtures for deterministic mathematical tests.

Use appropriately authorized real recordings for movement validation.

For future classifiers, use metrics such as precision, recall, F1, confusion matrices, and unknown detection.

Report coverage and abstention, not only accuracy among accepted results.

Do not claim objectively validated ballet feedback before appropriate evaluation.

---

## 18. Repository structure

Use an evolving monorepo.

ballet-lab/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── pages/
│   │   ├── features/
│   │   ├── services/
│   │   ├── workers/
│   │   └── types/
│   └── package.json
├── backend/
│   ├── app/
│   │   ├── api/v1/
│   │   ├── core/
│   │   ├── schemas/
│   │   ├── models/
│   │   ├── repositories/
│   │   ├── services/
│   │   ├── workers/
│   │   └── main.py
│   ├── motion_engine/
│   │   ├── pose/
│   │   ├── preprocessing/
│   │   ├── features/
│   │   ├── recognition/
│   │   ├── alignment/
│   │   ├── evaluation/
│   │   └── technique_configs/
│   ├── feedback_engine/
│   ├── personalization_engine/
│   ├── migrations/
│   └── tests/
├── shared/
│   ├── contracts/
│   └── test_fixtures/
├── infrastructure/
├── docs/
│   ├── technical-design/
│   ├── architecture/
│   ├── api/
│   ├── benchmarks/
│   └── decisions/
├── .github/workflows/
├── docker-compose.yml
├── .env.example
├── .gitignore
├── CLAUDE.md
└── README.md

Do not create every directory or abstraction before it has a purpose.

Create modules as their corresponding vertical slices are implemented.

---

## 19. DevOps and CI/CD

Implement reproducible local development.

Requirements:

- Dependency lockfiles.
- Dockerfiles.
- Docker Compose.
- Environment variable validation.
- .env.example containing placeholders only.
- Database migrations.
- Health endpoint.
- Readiness endpoint.
- Automated linting.
- Automated type checking.
- Automated tests.
- Build verification.
- GitHub Actions workflows.

Suggested checks:

- Ruff
- mypy
- Pytest
- ESLint
- TypeScript
- Vitest
- Playwright

Railway deployment should eventually include:

- Verified free-tier configuration.
- Lightweight backend profile.
- Static frontend if supported.
- Environment-based secrets.
- Database migration strategy.
- Health/readiness checks.
- CI-gated deployment where supported.
- Deployment smoke tests.
- Rollback instructions.

Verify current platform documentation before implementing deployment configuration.

---

## 20. Internship and portfolio objectives

This project should demonstrate practical competence in:

Backend engineering:
- REST API design
- Request validation
- Database transactions
- Authentication
- Authorization
- Asynchronous processing

System design:
- Modular architecture
- Service boundaries
- Execution profiles
- Scalability tradeoffs
- Failure handling

Database engineering:
- Relational modeling
- Indexing
- Query optimization
- Migrations
- Data lifecycle management

Algorithms:
- Linear algebra
- Geometry
- Dynamic programming
- Finite State Machines
- Temporal sequence alignment
- Ranking algorithms

AI/ML:
- Computer vision
- Feature engineering
- Temporal pattern recognition
- Model evaluation
- Personalized recommendations

Distributed processing:
- Message queues
- Worker concurrency
- Idempotency
- Retries
- Durable state
- Fault recovery

Software engineering:
- Unit testing
- Integration testing
- End-to-end testing
- Type safety
- Documentation
- Git workflows

Cloud and DevOps:
- Docker
- CI/CD
- Railway
- Environment configuration
- Deployment reliability

Performance engineering:
- Profiling
- Benchmarking
- Time and space complexity
- Load testing
- Optimization

However, do not introduce technologies merely to increase the number of resume keywords.

Each technology must solve a concrete project problem.

Maintain a portfolio evidence directory containing:

- Architecture diagrams
- Entity relationship diagrams
- Architecture decision records
- API documentation
- Test reports
- Performance benchmarks
- Database query optimization examples
- Fault-injection results
- Algorithm complexity analysis
- Known limitations

Never invent quantitative achievements for my resume.

---

## 21. Implementation roadmap

Implement in this order.

### v0.1 — Foundation

- Inspect existing repository.
- Preserve the original baseline.
- Establish React and FastAPI.
- Configure PostgreSQL.
- Configure Docker Compose.
- Implement health/readiness endpoints.
- Establish initial database migrations.
- Configure automated tests and GitHub Actions.
- Document local development.

### v0.2 — Practice System

- Authentication.
- User profiles.
- Practice sessions.
- Attempts.
- Live camera input.
- Video upload.
- Retention preferences.
- Ownership enforcement.

### v0.3 — Motion Analysis

- Pose data contracts.
- Pose estimation.
- Quality validation.
- Feature extraction.
- Plié phase segmentation.
- Mathematical unit tests.
- Shared browser/Python fixtures.

### v0.4 — Feedback System

- Structured observations.
- Feedback prioritization.
- Real-time visual feedback.
- Optional spoken feedback.
- Post-practice reports.
- Practice/review/retry loop.

### v0.5 — Backend Reliability

- Redis.
- Celery.
- Server-side analysis workers.
- Durable job state.
- Idempotency.
- Worker leases and fencing.
- Retries.
- Cancellation.
- Fault-injection tests.

### v0.6 — Advanced Practice Modes

- Reference library.
- Reference uploads.
- DTW.
- Reference Comparison.
- Bounded Performance Review.
- Movement segmentation and unknown labels.
- Timeline visualization.

### v0.7 — Progress Analytics

- Compatible performance history.
- Metric trends.
- Recurring observations.
- Attempt comparison.
- Progress Review.

### v0.8 — Personalized AI Coaching

- Structured dancer memory.
- Profile aggregation.
- Feedback history.
- Recommendation algorithms.
- Personalized next-practice goals.
- Cold-start behavior.
- Personalization reset.

### v1.0 — Public Release

- Railway deployment.
- Free-profile capability configuration.
- Security verification.
- Performance benchmarks.
- Documentation.
- Demonstration workflow.
- Portfolio preparation.

Each milestone must include implementation, tests, documentation, and acceptance criteria.

Do not jump directly to advanced AI features before the underlying data and analysis systems are reliable.

---

## 22. Documentation requirements

Create and maintain:

docs/technical-design/

    00_Index.md
    01_Product_Requirements_and_UX.md
    02_System_Architecture.md
    03_Motion_Analysis_Recognition.md
    04_Feedback_Engine.md
    05_Personalization_Engine.md
    06_Data_Architecture.md
    07_API_Contracts.md
    08_Async_Processing_Reliability.md
    09_Security_Privacy.md
    10_Nonfunctional_Observability.md
    11_Testing_Evaluation.md
    12_Infrastructure_DevOps_Railway.md
    13_Implementation_Roadmap_Portfolio.md
    14_ADRs_and_References.md
    Integrated_Technical_Design.md

Create a concise CLAUDE.md containing the project context,
architecture constraints, development conventions, testing
requirements, and instructions to consult these documents.

Include architecture diagrams, ER diagrams, sequence diagrams,
state diagrams, API contracts, and acceptance criteria where useful.

The integrated technical design should be the canonical design
document. Keep individual topic documents synchronized with it.

Clearly distinguish:
- Confirmed requirements
- Proposed implementation decisions
- Open questions
- Implemented features
- Measured results

---

## 23. Immediate task

Do not attempt to implement the entire application in one step.

Start by inspecting the existing BalletLab repository.

Then:

1. Produce a repository audit.
2. Identify reusable algorithms and code.
3. Identify weaknesses in the existing implementation.
4. Recommend a migration strategy that preserves existing work.
5. Create the technical documentation structure.
6. Create or update CLAUDE.md.
7. Break v0.1 Foundation into concrete implementation tasks.
8. Identify any decisions that genuinely require my approval.
9. Begin implementing v0.1 Foundation.
10. Run the relevant tests and verify that the resulting application works.

At the end of each development milestone, provide:

- What was implemented
- Files created or changed
- Architecture decisions
- Tests actually executed and their results
- Current limitations
- Unresolved decisions
- Recommended next task

Build Ballet Lab 2.0 as a maintainable, evidence-driven, cost-aware,
and technically substantial software engineering project.
