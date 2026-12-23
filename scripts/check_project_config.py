#!/usr/bin/env python3
"""Read-only checks for shared agent instructions, local links and task graph."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
errors = []
required = [
    "AGENTS.md", "CLAUDE.md", "README.md", "PROJECT-CHECKLIST.md",
    "docs/WORKING-AGREEMENT.md", "docs/ARCHITECTURE.md",
    "docs/tasks/TEMPLATE.md", "docs/handoffs/TEMPLATE.md",
    "docs/handoffs/CFG-01-codex.md",
    "docs/handoffs/AUTH-01-codex.md",
    "docs/handoffs/BRAND-01-codex.md",
    "docs/decisions/AUTH-01.md",
]
for name in required:
    if not (ROOT / name).is_file():
        errors.append(f"Missing: {name}")

if errors:
    raise SystemExit("\n".join(errors))

agents = (ROOT / "AGENTS.md").read_text().splitlines()[1:]
claude = (ROOT / "CLAUDE.md").read_text().splitlines()[1:]
if agents != claude:
    errors.append("AGENTS.md and CLAUDE.md procedures differ")
for name in ("AGENTS.md", "CLAUDE.md"):
    body = (ROOT / name).read_text()
    for target in ("docs/WORKING-AGREEMENT.md", "docs/ARCHITECTURE.md", "PROJECT-CHECKLIST.md"):
        if target not in body:
            errors.append(f"{name}: missing reference {target}")

for name in required:
    path = ROOT / name
    for target in re.findall(r"\[[^\]]+\]\(([^)]+)\)", path.read_text()):
        if "://" in target or target.startswith("#"):
            continue
        if not (path.parent / target.split("#", 1)[0]).exists():
            errors.append(f"{name}: broken link {target}")

checklist = (ROOT / "PROJECT-CHECKLIST.md").read_text()
items = re.findall(r"^- \[([ x])\] ([A-Z]+-\d+) — (.+)$", checklist, re.M)
tasks = {task_id: text for _, task_id, text in items}
if len(tasks) != len(items):
    errors.append("Duplicate task IDs")
if not tasks:
    errors.append("No checklist tasks found")
graph = {}
for task_id, body in tasks.items():
    match = re.search(r"Phụ thuộc: ([^.]+)\.", body)
    deps = re.findall(r"[A-Z]+-\d+", match[1]) if match else []
    graph[task_id] = deps
    for dep in deps:
        if dep not in tasks:
            errors.append(f"{task_id}: unknown dependency {dep}")

visited, active = set(), set()


def visit(task_id):
    if task_id in active:
        errors.append(f"Task dependency cycle at {task_id}")
        return
    if task_id in visited:
        return
    active.add(task_id)
    for dep in graph.get(task_id, []):
        visit(dep)
    active.remove(task_id)
    visited.add(task_id)


for task_id in graph:
    visit(task_id)

if errors:
    raise SystemExit("\n".join(errors))
print(f"PASS: {len(required)} documents, matching agent procedures, local links, {len(tasks)} tasks and acyclic dependencies")
