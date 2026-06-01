/** Ghost-text + loading shimmer for inline AI completions (Monaco vs-dark). */
export const INLINE_COMPLETION_MONACO_STYLES = `
.monaco-editor .ghost-text-decoration,
.monaco-editor .ghost-text-decoration-preview,
.monaco-editor .suggest-preview-text .ghost-text {
  color: rgba(167, 139, 250, 0.52) !important;
  font-style: normal !important;
  background: transparent !important;
  border: none !important;
}

.monaco-editor .inline-completion-text-to-replace {
  color: rgba(167, 139, 250, 0.35) !important;
  text-decoration-color: rgba(139, 92, 246, 0.4);
}

.monaco-editor .bl-inline-completion-shimmer {
  background: linear-gradient(
    90deg,
    transparent 0%,
    rgba(139, 92, 246, 0.08) 45%,
    rgba(167, 139, 250, 0.14) 50%,
    rgba(139, 92, 246, 0.08) 55%,
    transparent 100%
  );
  background-size: 200% 100%;
  animation: bl-inline-shimmer 1.1s ease-in-out infinite;
}

@keyframes bl-inline-shimmer {
  0% { background-position: 100% 0; }
  100% { background-position: -100% 0; }
}
`
