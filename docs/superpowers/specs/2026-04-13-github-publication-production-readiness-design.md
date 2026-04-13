# GitHub Publication And Production Readiness Design

## Context

This repository is a small self-hosted video download web app built with a plain Node.js HTTP server and a static frontend. It already supports yt-dlp downloads, background queueing, captions, history, deletion, and local playback. The main gaps before publishing are repository hygiene, operational clarity, safer defaults, basic automated verification, and a more polished frontend theme system.

The target outcome is twofold:

- the project should remain practical for personal self-hosting
- a GitHub visitor should be able to clone the repo, understand the prerequisites, configure it, and run it without guessing

This is a hardening and polish pass, not a rewrite.

## Goals

- Make the repository presentable and understandable for public GitHub publication.
- Preserve the current architecture and low-friction local setup.
- Improve startup and configuration behavior so failures are explicit and actionable.
- Add lightweight automated checks appropriate for the current codebase.
- Add system light/dark theme support with a subtle manual override near the bottom of the UI.
- Improve small usability and accessibility details while keeping the current layout recognizable.

## Non-Goals

- Adding authentication or user accounts
- Turning the app into a multi-user or internet-facing secured service
- Migrating to a framework or database-backed architecture
- Reworking the entire visual identity
- Adding heavy infrastructure such as containers, cloud deployment, or a full CI/CD system unless it is clearly low-cost and directly useful

## Recommended Approach

Keep the current Node.js plus static frontend structure and harden it in place.

This approach keeps the app easy to run and easy to understand while addressing the biggest publication risks:

- unclear setup
- runtime files mixed with source control concerns
- weak startup validation
- limited automated verification
- theme behavior that does not follow system preferences

A broader refactor into multiple server modules is intentionally deferred. That kind of reorganization would increase change surface and regression risk without being necessary for a first public release.

## Architecture Direction

### Repository And Packaging

The repo should be adjusted to look like a distributable project instead of a working directory snapshot. Runtime-generated files and directories should not present as source artifacts. The README should be rewritten around a clean quick-start path:

1. install prerequisites
2. install Node dependencies
3. configure the app
4. run the app

The repository should include enough examples and scripts that a user can move from clone to a running app with minimal ambiguity.

### Backend Hardening

The backend should remain a plain Node HTTP server, but its startup and request behavior should be made more defensive:

- configuration loading should validate expected fields and surface clear startup errors
- filesystem prerequisites should be created deterministically
- request parsing and API validation should remain strict and explicit
- error paths should produce useful responses without leaking confusing internal behavior

Where changes are made, they should be small and local rather than architectural.

### Frontend Theme System

The UI should use token-based theming with explicit support for:

- `system`
- `light`
- `dark`

By default, the page should follow `prefers-color-scheme`. A compact control should allow the user to override the scheme and persist that preference in local storage. The control should sit near the bottom of the sidebar so it remains discoverable but visually quiet.

The existing layout, major spacing, and functionality should remain intact. This is a polish pass, not a redesign.

## Concrete Deliverables

### 1. Repository Hygiene

- Improve `.gitignore` so generated runtime data does not pollute the repository.
- Add or update tracked placeholder files only where needed to preserve directory structure.
- Make package metadata more suitable for publication, including scripts that describe intended usage.

### 2. Documentation

- Rewrite `README.md` around public consumption.
- Document prerequisites clearly, especially Node.js and `yt-dlp`.
- Document first-run setup, configuration, and the expected local storage directories.
- Keep deployment notes for systemd, but make local usage the primary path.

### 3. Tooling And Verification

- Add lightweight checks and tests suited to the current stack.
- Prefer Node-native tooling and modest dependencies over heavy frameworks.
- Cover at least the critical server behavior: startup/config expectations and key API responses.

### 4. Backend Quality Improvements

- Strengthen config parsing and default resolution.
- Make invalid config fail fast with readable messages.
- Address obvious low-risk robustness issues discovered during the pass.
- Keep behavior compatible with current usage unless a change clearly improves correctness.

### 5. Frontend Quality Improvements

- Introduce theme tokens for light and dark modes.
- Apply system theme by default.
- Persist a manual theme override.
- Add a subtle bottom-area theme control.
- Improve minor accessibility details such as labels, button semantics, status messaging, and theme-aware contrast where needed.

## Data And State Handling

### Server-Side State

The existing filesystem-based storage remains the source of truth:

- video files in the configured videos directory
- caption files in the configured captions directory
- download history in the configured JSON file
- access and activity logs in configured log files

This pass should not introduce a database or change storage format unless required for correctness. The emphasis is on making the current file-based approach safer and easier to understand.

### Client-Side Theme State

Theme preference should be stored in local storage under a stable key. The resolution order should be:

1. explicit stored preference, if valid
2. system `prefers-color-scheme`
3. default light theme if system preference cannot be determined

The page should expose the active theme through a root-level attribute or equivalent CSS hook so styling stays centralized.

## Error Handling Expectations

### Startup Errors

Startup should fail immediately when required configuration is malformed or unusable. Error messages should tell the operator what is wrong and how to fix it, for example invalid port values or unusable directory/file paths.

### API Errors

Existing JSON error responses should remain consistent. Validation errors should stay explicit and user-correctable. Internal failures should be logged and returned as generic but understandable server errors.

### Frontend Errors

The frontend should continue to show inline status messages for download and deletion operations. Theme initialization should fail safely: if local storage is unavailable or contains invalid data, the page should simply fall back to system/default theme behavior.

## Testing Strategy

Testing should remain lightweight and focused on the highest-value paths:

- config loading and validation
- core API behavior for listing resources and rejecting invalid requests
- any extracted utility logic used for theme or configuration behavior

Frontend behavior does not need a heavy browser test stack for this pass. Theme support can be kept simple enough to verify with targeted JavaScript tests plus manual checks in the browser.

## Implementation Boundaries

The pass should stay disciplined:

- do not introduce a frontend framework
- do not introduce a database
- do not add security claims the app does not actually satisfy
- do not optimize for hypothetical scale

The quality bar is “good public repo with solid local operation,” not “internet-facing production service.”

## Success Criteria

The pass is successful if all of the following are true:

- a new user can understand setup and run the app from the README without guesswork
- repository contents look intentional and clean on GitHub
- startup failures are clearer and safer than before
- basic automated checks exist and pass locally
- the UI follows the system color scheme on first load
- the user can switch theme manually using a subtle bottom-area control
- the override persists across reloads

## Risks And Tradeoffs

- Adding tooling increases initial install time slightly, but this is acceptable if the toolset stays small and directly improves confidence.
- Tightening config validation may reject setups that previously worked by accident. This is acceptable if the error messages are explicit.
- Small backend cleanups may expose hidden assumptions, so verification should focus on the most important API paths and local startup behavior.

## Rollout Notes

This work should be implemented as one focused publication-readiness pass. Within that pass, changes should still be grouped logically:

1. repository/docs/tooling
2. backend validation and robustness
3. frontend theme and polish
4. verification and final cleanup

That ordering keeps the highest-risk behavior changes visible and makes it easier to validate the app incrementally.
