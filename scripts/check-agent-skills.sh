#!/usr/bin/env bash
# Fails (exit 1) if a skill required by AGENTS.md / TODO.md Appendix A is not present in this repo.
# The skills are committed (vendored) in .agents/skills (canonical) and .claude/skills (what Claude Code auto-loads); versions are
# pinned in skills-lock.json. Optional extras that are vendored but not required: strategic-compact, tdd-workflow, find-skills,
# backend-patterns (Node/Express — not for the .NET API).
# NOTE: this only checks that skills are INSTALLED. A green run does not mean the repo has a lint/test/CI gate
# (it doesn't yet - see AGENTS.md "State of the repo" and TODO.md NEW-103).
# Wire into CI / a pre-session hook so "agents must follow these skills" is checked, not just written down.
set -u
required=(
  coding-standards frontend-patterns react-patterns react-performance react-testing vite-patterns
  frontend-design-direction frontend-design dotnet-patterns csharp-testing mysql-patterns
  agent-architecture-audit security-review
)
root="$(cd "$(dirname "$0")/.." && pwd)"
missing=()
for s in "${required[@]}"; do
  if [ -f "$root/.agents/skills/$s/SKILL.md" ] || [ -f "$root/.claude/skills/$s/SKILL.md" ]; then
    echo "ok       $s"
  else
    echo "MISSING  $s"; missing+=("$s")
  fi
done
if [ "${#missing[@]}" -gt 0 ]; then
  echo
  echo "${#missing[@]} required skill(s) missing. Restore them from git history; do not install new skills without the owner's approval."
  echo "frontend-design is vendored (upstream deleted it; see .agents/skills/frontend-design/SOURCE.md)."
  exit 1
fi
if [ -d "$root/.agents/skills" ] && [ -d "$root/.claude/skills" ] && ! diff -rq "$root/.agents/skills" "$root/.claude/skills" >/dev/null; then
  echo "WARNING: .agents/skills and .claude/skills differ; keep them identical (.agents/skills is canonical)."
fi
echo "All ${#required[@]} required skills installed."
