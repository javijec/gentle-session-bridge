# Stage 14 — Session administration
Uses the authenticated advanced API on the existing host; no RPC, terminal keystrokes or arbitrary slash commands. The host uses Pi 1.2.0's command-context newSession, switchSession, fork, navigateTree and shutdown. All mutations require enabled external control, trusted project, idle runtime and an exact current session ID. Lifecycle actions return acceptance before dispatch, not completion; the host state exposes sessionOperation. New/resume/fork retire the old bridge identity by design. Rediscover and attach to the new runtime; never retry a mutation automatically on lost receipt.
History is scoped to the current project's session directory, paginated 40 rows, with no session paths sent to clients. Resume accepts only a listed ID and rejects sessions active in the bridge registry. Other non-bridge Pi processes are not detectable. Tree is a flat paginated graph with parent IDs, depth, active branch and leaf; Fork uses a user entry and defaults to before it. Export writes a new Markdown file (exclusive, up to 8 MiB) in the host project, text only, no raw images/hidden reasoning. This is not Pi's HTML exporter. Close asks Pi to shut down; detach is unchanged.
Windows launch uses a fixed cmd START command with cwd and an installed Gentle Shell executable. Unix remains tmux. The installation must autoload the bridge. Real Windows console behavior and replacement lifecycle require live validation.
Protocol:
- session_history / session_tree: optional {offset}; result {sessionId,rows,offset,total}.
- session_new / session_close / session_export: {sessionId}.
- session_resume: {sessionId,target} (historical session ID).
- session_fork: {sessionId,target,position?} (user entry ID).
- session_navigate: {sessionId,target,summarize?} (entry ID).
- lifecycle response {accepted:true,pending:true,action}; state has sessionOperation; export returns relative file name.
